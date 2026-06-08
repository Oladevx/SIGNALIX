// ─── Signalix Custom Dev Server ─────────────────────────────────────────────
// Wraps the Next.js dev server with a WebSocket proxy at /api/deriv-proxy.
// Run with: node server.js
// ─────────────────────────────────────────────────────────────────────────────

require('tsx');

// Load .env.local manually for the custom server BEFORE requiring coordinator
const fs = require('fs');
let envAppId = '1089';
try {
  if (fs.existsSync('.env.local')) {
    const envContent = fs.readFileSync('.env.local', 'utf-8');
    const lines = envContent.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const firstEq = trimmed.indexOf('=');
      if (firstEq > 0) {
        const key = trimmed.substring(0, firstEq).trim();
        const val = trimmed.substring(firstEq + 1).trim().replace(/^['"]|['"]$/g, '');
        process.env[key] = val;
      }
    }
  }
  if (process.env.DERIV_APP_ID) {
    envAppId = process.env.DERIV_APP_ID;
  }
} catch (err) {
  console.warn('Failed to load .env.local manually:', err.message);
}

const { initBackgroundCoordinator } = require('./lib/deriv/background-coordinator');

const http = require('http');
const { parse } = require('url');
const next = require('next');
const WebSocket = require('ws');

const dev = process.env.NODE_ENV !== 'production';
const hostname = 'localhost';
const port = parseInt(process.env.PORT || '3000', 10);

// Alphanumeric App IDs cannot be used for direct public WebSocket connections on Deriv.
// Fallback to numeric '1089' for the public read-only proxy connection.
const isNumeric = /^\d+$/.test(envAppId);
const proxyAppId = isNumeric ? envAppId : '1089';
const DERIV_WS_URL = `wss://ws.derivws.com/websockets/v3?app_id=${proxyAppId}`;

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const server = http.createServer((req, res) => {
    const parsedUrl = parse(req.url, true);
    handle(req, res, parsedUrl);
  });

  // Initialize Supabase client for token validation
  const { createClient } = require('@supabase/supabase-js');
  const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

  const institutionalClients = [];

  function addInstitutionalClient(clientWs) {
    console.log('[institutional-feed] New institutional client connected');
    institutionalClients.push(clientWs);

    clientWs.send(JSON.stringify({ type: 'WELCOME', message: 'Connected to Signalix Institutional Feed' }));

    clientWs.on('close', () => {
      console.log('[institutional-feed] Institutional client disconnected');
      const index = institutionalClients.indexOf(clientWs);
      if (index !== -1) {
        institutionalClients.splice(index, 1);
      }
    });

    clientWs.on('error', (err) => {
      console.error('[institutional-feed] Institutional client error:', err.message);
      const index = institutionalClients.indexOf(clientWs);
      if (index !== -1) {
        institutionalClients.splice(index, 1);
      }
    });
  }

  function broadcastToInstitutionalClients(data) {
    const message = typeof data === 'string' ? data : JSON.stringify(data);
    let count = 0;
    for (const client of institutionalClients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
        count++;
      }
    }
    if (count > 0) {
      console.log(`[institutional-feed] Broadcasted signal updates to ${count} institutional clients`);
    }
  }

  // Expose on global object
  global.broadcastToInstitutionalClients = broadcastToInstitutionalClients;

  // ── WebSocket upgrade handling ──────────────────────────────────────
  server.on('upgrade', (req, socket, head) => {
    const { pathname, query } = parse(req.url, true);

    if (pathname === '/api/deriv-proxy') {
      // Create a one-off WSS to handle this upgrade
      const wss = new WebSocket.Server({ noServer: true });

      wss.handleUpgrade(req, socket, head, (clientWs) => {
        console.log('[deriv-proxy] Client connected');

        // ── Connect upstream to Deriv ─────────────────────────────────
        const derivWs = new WebSocket(DERIV_WS_URL);

        derivWs.on('open', () => {
          console.log('[deriv-proxy] Connected to Deriv upstream');
        });

        // ── Proxy: client → Deriv ─────────────────────────────────────
        clientWs.on('message', (data) => {
          if (derivWs.readyState === WebSocket.OPEN) {
            derivWs.send(data.toString());
          }
        });

        // ── Proxy: Deriv → client ─────────────────────────────────────
        derivWs.on('message', (data) => {
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(data.toString());
          }
        });

        // ── Close handling ────────────────────────────────────────────
        clientWs.on('close', (code, reason) => {
          console.log(`[deriv-proxy] Client disconnected (code: ${code})`);
          if (derivWs.readyState === WebSocket.OPEN || derivWs.readyState === WebSocket.CONNECTING) {
            derivWs.close();
          }
        });

        derivWs.on('close', (code, reason) => {
          console.log(`[deriv-proxy] Deriv upstream closed (code: ${code})`);
          if (clientWs.readyState === WebSocket.OPEN || clientWs.readyState === WebSocket.CONNECTING) {
            clientWs.close();
          }
        });

        // ── Error handling ────────────────────────────────────────────
        clientWs.on('error', (err) => {
          console.error('[deriv-proxy] Client WebSocket error:', err.message);
          if (derivWs.readyState === WebSocket.OPEN) {
            derivWs.close();
          }
        });

        derivWs.on('error', (err) => {
          console.error('[deriv-proxy] Deriv upstream error:', err.message);
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.close();
          }
        });
      });
    } else if (pathname === '/api/trading/institutional-feed') {
      const token = query.token;
      if (!token) {
        console.log('[institutional-feed] Connection rejected: No token provided');
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      supabase
        .from('profiles')
        .select('user_id')
        .eq('deriv_token', token)
        .maybeSingle()
        .then(({ data, error }) => {
          if (error || !data) {
            console.log('[institutional-feed] Authentication failed for token:', token);
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
          }

          console.log('[institutional-feed] Client authenticated successfully, user:', data.user_id);
          const wss = new WebSocket.Server({ noServer: true });
          wss.handleUpgrade(req, socket, head, (clientWs) => {
            addInstitutionalClient(clientWs);
          });
        })
        .catch((err) => {
          console.error('[institutional-feed] Auth error:', err.message);
          socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
          socket.destroy();
        });
    }
  });

  server.listen(port, () => {
    console.log(
      `\n  ⚡ Signalix server ready on http://${hostname}:${port}\n` +
      `  📡 Deriv WebSocket proxy active at ws://${hostname}:${port}/api/deriv-proxy\n` +
      `  💼 Institutional WebSocket feed active at ws://${hostname}:${port}/api/trading/institutional-feed\n`
    );
    // Start server-side background coordinator daemon
    initBackgroundCoordinator(broadcastToInstitutionalClients);
  });
});
