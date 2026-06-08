import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';
import { executeSignalEngine } from '../strategies/signalEngine';
import { getTickTracker } from '../engine/tick-acceleration';
import { estimateSpikeProbability } from '../engine/spike-engine';
import { Candle } from '../strategies/types';
import webpush from 'web-push';

// Initialize Supabase admin client
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// Set VAPID keys for Web Push
const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '';
const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY || '';

if (vapidPublicKey && vapidPrivateKey) {
  webpush.setVapidDetails(
    'mailto:support@signalix.com',
    vapidPublicKey,
    vapidPrivateKey
  );
}

// Config constants
const MONITOR_INSTRUMENTS = ['R_75', 'R_100', 'BOOM500', 'CRASH1000'];
const MONITOR_TIMEFRAMES = ['5m', '15m'];

const TIMEFRAME_GRANULARITY: Record<string, number> = {
  '5m': 300,
  '15m': 900,
};

// Memory Cache: symbol_timeframe -> Candle[]
const candlesCache = new Map<string, Candle[]>();
let ws: WebSocket | null = null;
const tickTracker = getTickTracker();

let institutionalBroadcast: ((data: any) => void) | null = null;

export async function initBackgroundCoordinator(broadcastFn?: (data: any) => void) {
  console.log('[BackgroundCoordinator] Starting background coordinator...');
  if (broadcastFn) {
    institutionalBroadcast = broadcastFn;
  } else if ((global as any).broadcastToInstitutionalClients) {
    institutionalBroadcast = (global as any).broadcastToInstitutionalClients;
  }
  connectToDeriv();
}

function connectToDeriv() {
  const DERIV_WS_URL = 'wss://ws.derivws.com/websockets/v3?app_id=1089';
  console.log('[BackgroundCoordinator] Connecting to Deriv public websocket...');
  ws = new WebSocket(DERIV_WS_URL);

  ws.on('open', () => {
    console.log('[BackgroundCoordinator] Connected to Deriv. Subscribing to feeds...');
    subscribeToMarketFeeds();
  });

  ws.on('message', (rawData: string) => {
    handleIncomingData(rawData);
  });

  ws.on('close', () => {
    console.warn('[BackgroundCoordinator] Connection closed. Reconnecting in 5s...');
    setTimeout(connectToDeriv, 5000);
  });

  ws.on('error', (err: any) => {
    console.error('[BackgroundCoordinator] WebSocket error:', err.message);
  });
}

function subscribeToMarketFeeds() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;

  MONITOR_INSTRUMENTS.forEach((symbol) => {
    // 1. Subscribe to Ticks
    ws?.send(JSON.stringify({
      ticks: symbol,
      subscribe: 1
    }));

    // 2. Subscribe to Candles
    MONITOR_TIMEFRAMES.forEach((tf) => {
      const gran = TIMEFRAME_GRANULARITY[tf];
      ws?.send(JSON.stringify({
        ticks_history: symbol,
        adjust_start_time: 1,
        count: 150,
        end: 'latest',
        granularity: gran,
        style: 'candles',
        subscribe: 1
      }));
    });
  });
}

async function handleIncomingData(rawData: string) {
  try {
    const data = JSON.parse(rawData);

    // ── Handle Ticks ──
    if (data.msg_type === 'tick') {
      const tick = data.tick;
      if (tick) {
        const quote = parseFloat(tick.quote as any);
        const epoch = Number(tick.epoch);
        tickTracker.addTick(tick.symbol, quote, epoch * 1000);
        aggregateCustomCandles(tick.symbol, quote, epoch);
      }
      return;
    }

    // ── Handle Candles ──
    if (data.msg_type === 'candles' || data.msg_type === 'ohlc') {
      const symbol = data.echo_req.ticks_history || data.ohlc?.symbol;
      const granularity = data.echo_req.granularity || data.ohlc?.granularity;
      
      const tf = Object.keys(TIMEFRAME_GRANULARITY).find(
        (key) => TIMEFRAME_GRANULARITY[key] === Number(granularity)
      ) || '5m';

      const cacheKey = `${symbol}_${tf}`;

      if (data.msg_type === 'candles') {
        // Load initial historical candles
        const mapped: Candle[] = data.candles.map((c: any) => ({
          time: c.epoch,
          open: parseFloat(c.open),
          high: parseFloat(c.high),
          low: parseFloat(c.low),
          close: parseFloat(c.close),
          volume: c.volume || 100,
        }));
        candlesCache.set(cacheKey, mapped);
        console.log(`[BackgroundCoordinator] Initialized cache for ${cacheKey} with ${mapped.length} candles.`);
      } else if (data.msg_type === 'ohlc') {
        const ohlc = data.ohlc;
        const currentList = candlesCache.get(cacheKey) || [];
        if (currentList.length === 0) return;

        const lastCandle = currentList[currentList.length - 1];
        const openTime = ohlc.open_time ?? ohlc.epoch;
        
        let isNewCandle = false;

        if (openTime === lastCandle.time) {
          // Update last candle
          lastCandle.close = parseFloat(ohlc.close);
          lastCandle.high = parseFloat(ohlc.high);
          lastCandle.low = parseFloat(ohlc.low);
          currentList[currentList.length - 1] = lastCandle;
        } else if (openTime > lastCandle.time) {
          // Append new closed candle
          isNewCandle = true;
          currentList.push({
            time: openTime,
            open: parseFloat(ohlc.open),
            high: parseFloat(ohlc.high),
            low: parseFloat(ohlc.low),
            close: parseFloat(ohlc.close),
            volume: 100,
          });
          if (currentList.length > 300) {
            currentList.shift();
          }
        }
        candlesCache.set(cacheKey, currentList);

        // Run signal scanning on new closed candle
        if (isNewCandle) {
          await runBackgroundScan(symbol, tf, currentList);
        }
      }
    }
  } catch (err) {
    console.error('[BackgroundCoordinator] Error handling websocket message:', err);
  }
}

async function runBackgroundScan(instrument: string, timeframe: string, candles: Candle[]) {
  try {
    console.log(`[BackgroundCoordinator] Running background signal scan for ${instrument} (${timeframe})...`);
    
    // Run engine once for this dataset
    const result = await executeSignalEngine(candles, instrument, timeframe);

    // Broadcast results to institutional WebSocket clients
    if (institutionalBroadcast) {
      console.log(`[BackgroundCoordinator] Broadcasting scan updates for ${instrument} (${timeframe}) to institutional feed...`);
      institutionalBroadcast({
        type: 'SCAN_UPDATE',
        instrument,
        timeframe,
        data: {
          signals: result.signals,
          rejections: result.rejections,
          marketStructure: result.marketStructure,
          orderBlocks: result.orderBlocks,
          fvgs: result.fvgs,
          volatilityAnalysis: result.volatilityAnalysis,
          spikeAnalysis: result.spikeAnalysis,
          mtfConfluence: result.mtfConfluence
        },
        timestamp: Math.floor(Date.now() / 1000)
      });
    }

    // Fetch all profiles with valid tokens to persist signals to
    const { data: profiles, error } = await supabase
      .from('profiles')
      .select('user_id')
      .not('deriv_token', 'is', null);

    if (error || !profiles || profiles.length === 0) {
      return;
    }
    
    if (result.signals.length > 0) {
      console.log(`[BackgroundCoordinator] Confirmed ${result.signals.length} signals for ${instrument}. Persisting to active users...`);
      
      // Save signal to database for each active user profile
      for (const profile of profiles) {
        for (const sig of result.signals) {
          const score = sig.confluenceScore || sig.confidence || 0;
          if (score < 80) continue; // High-confluence threshold gating

          const { data: insertedSignal, error: insertError } = await supabase
            .from('signals')
            .insert({
              user_id: profile.user_id,
              strategy: sig.strategy,
              instrument,
              timeframe,
              type: sig.type,
              entry: sig.entry,
              tp: sig.tp,
              sl: sig.sl,
              rr_ratio: sig.rrRatio,
              confluence_score: score,
              status: 'PENDING',
              created_at: new Date(sig.timestamp * 1000).toISOString(),
            })
            .select()
            .single();

          if (insertError) {
            console.error(`[BackgroundCoordinator] Failed to insert signal for user ${profile.user_id}:`, insertError.message);
          } else {
            // Trigger browser push notification
            await sendPushNotification(profile.user_id, {
              title: `🎯 High Confluence ${sig.type} Signal!`,
              body: `${sig.strategy} setup detected on ${instrument} (${timeframe}). Entry: ${sig.entry}`,
              icon: '/icon.png',
              data: {
                url: '/dashboard',
                signalId: insertedSignal.id,
              }
            });
          }
        }
      }
    }
  } catch (err) {
    console.error(`[BackgroundCoordinator] Scan failed for ${instrument} (${timeframe}):`, err);
  }
}

async function sendPushNotification(userId: string, payload: any) {
  try {
    const { data: profile } = await supabase
      .from('profiles')
      .select('push_subscription')
      .eq('user_id', userId)
      .maybeSingle();

    if (profile?.push_subscription) {
      const sub = JSON.parse(profile.push_subscription);
      await webpush.sendNotification(sub, JSON.stringify(payload));
      console.log(`[BackgroundCoordinator] Push alert dispatched to user ${userId}`);
    }
  } catch (err) {
    console.error(`[BackgroundCoordinator] Failed to send push alert to user ${userId}:`, err);
  }
}

interface CustomAccumulator {
  open: number;
  high: number;
  low: number;
  close: number;
  time: number;
  volume: number;
}

const customAccumulators = new Map<string, CustomAccumulator>();

async function aggregateCustomCandles(symbol: string, quote: number, epoch: number) {
  // 1. Minute candle (3m) aggregation
  const tf3m = '3m';
  const interval3m = 180; // seconds
  const candleTime3m = epoch - (epoch % interval3m);
  const accumKey3m = `${symbol}_${tf3m}_accum`;
  const cacheKey3m = `${symbol}_${tf3m}`;

  let accum3m = customAccumulators.get(accumKey3m);
  if (!accum3m) {
    accum3m = {
      open: quote,
      high: quote,
      low: quote,
      close: quote,
      time: candleTime3m,
      volume: 1,
    };
    customAccumulators.set(accumKey3m, accum3m);
  } else if (accum3m.time === candleTime3m) {
    accum3m.high = Math.max(accum3m.high, quote);
    accum3m.low = Math.min(accum3m.low, quote);
    accum3m.close = quote;
    accum3m.volume += 1;
  } else if (candleTime3m > accum3m.time) {
    // 3m candle closed!
    const closedCandle: Candle = {
      time: accum3m.time,
      open: accum3m.open,
      high: accum3m.high,
      low: accum3m.low,
      close: accum3m.close,
      volume: accum3m.volume,
    };
    
    // Save to cache
    const currentList = candlesCache.get(cacheKey3m) || [];
    currentList.push(closedCandle);
    if (currentList.length > 300) currentList.shift();
    candlesCache.set(cacheKey3m, currentList);

    // Save to database
    await saveCandleToDatabase(symbol, tf3m, closedCandle);

    // Run background scan on closed candle
    await runBackgroundScan(symbol, tf3m, currentList);

    // Start new accumulator
    accum3m.open = quote;
    accum3m.high = quote;
    accum3m.low = quote;
    accum3m.close = quote;
    accum3m.time = candleTime3m;
    accum3m.volume = 1;
  }

  // 2. Tick candle (100t) aggregation
  const tf100t = '100t';
  const accumKey100t = `${symbol}_${tf100t}_accum`;
  const cacheKey100t = `${symbol}_${tf100t}`;

  let accum100t = customAccumulators.get(accumKey100t);
  if (!accum100t) {
    accum100t = {
      open: quote,
      high: quote,
      low: quote,
      close: quote,
      time: epoch,
      volume: 1,
    };
    customAccumulators.set(accumKey100t, accum100t);
  } else {
    accum100t.high = Math.max(accum100t.high, quote);
    accum100t.low = Math.min(accum100t.low, quote);
    accum100t.close = quote;
    accum100t.volume += 1;

    if (accum100t.volume >= 100) {
      // 100t candle closed!
      const closedCandle: Candle = {
        time: accum100t.time,
        open: accum100t.open,
        high: accum100t.high,
        low: accum100t.low,
        close: accum100t.close,
        volume: accum100t.volume,
      };

      // Save to cache
      const currentList = candlesCache.get(cacheKey100t) || [];
      currentList.push(closedCandle);
      if (currentList.length > 300) currentList.shift();
      candlesCache.set(cacheKey100t, currentList);

      // Save to database
      await saveCandleToDatabase(symbol, tf100t, closedCandle);

      // Run background scan
      await runBackgroundScan(symbol, tf100t, currentList);

      // Start new accumulator
      customAccumulators.delete(accumKey100t);
    }
  }
}

async function saveCandleToDatabase(symbol: string, timeframe: string, candle: Candle) {
  try {
    const { error } = await supabase.from('custom_candles').insert({
      instrument: symbol,
      timeframe: timeframe,
      time: candle.time,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      volume: candle.volume,
    });
    if (error && !error.message.includes('relation "custom_candles" does not exist')) {
      console.warn(`[BackgroundCoordinator] DB warning saving custom candle: ${error.message}`);
    }
  } catch (err: any) {
    console.warn(`[BackgroundCoordinator] DB error saving custom candle:`, err.message);
  }
}
