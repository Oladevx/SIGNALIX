// ─── Signalix Custom Dev Server ─────────────────────────────────────────────
// Wraps the Next.js dev server with a WebSocket proxy at /api/deriv-proxy.
// Run with: node server.js
// ─────────────────────────────────────────────────────────────────────────────

const http = require('http');
const { parse } = require('url');
const next = require('next');
const WebSocket = require('ws');

const dev = process.env.NODE_ENV !== 'production';
const hostname = 'localhost';
const port = parseInt(process.env.PORT || '3000', 10);

// Load .env.local manually for the custom server
const fs = require('fs');
let envAppId = '1089';
try {
  const envContent = fs.readFileSync('.env.local', 'utf-8');
  const match = envContent.match(/DERIV_APP_ID=([a-zA-Z0-9_-]+)/);
  if (match) {
    envAppId = match[1];
  }
} catch (err) {}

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

  // ── WebSocket upgrade handling ──────────────────────────────────────
  server.on('upgrade', (req, socket, head) => {
    const { pathname } = parse(req.url, true);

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
    }
    // For all other upgrade paths (e.g. Next.js HMR /_next/webpack-hmr),
    // do nothing — Next.js handles them internally via the http server.
  });

  server.listen(port, () => {
    console.log(
      `\n  ⚡ Signalix server ready on http://${hostname}:${port}\n` +
      `  📡 Deriv WebSocket proxy active at ws://${hostname}:${port}/api/deriv-proxy\n`
    );
  });
});
