import { NextRequest, NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@supabase/auth-helpers-nextjs';
import { cookies } from 'next/headers';
import { runBacktestSimulation } from '@/lib/engine/backtest-engine';
import WebSocket from 'ws';

const TIMEFRAME_GRANULARITY: Record<string, number> = {
  '1m': 60,
  '3m': 180,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '2h': 7200,
  '4h': 14400,
  '1D': 86400,
  '1d': 86400,
};

function fetchCandlesFromWS(symbol: string, granularity: number, count: number): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('wss://ws.derivws.com/websockets/v3?app_id=1089');
    
    const timeout = setTimeout(() => {
      ws.terminate();
      reject(new Error('Deriv WebSocket candles request timed out'));
    }, 15000);

    ws.on('open', () => {
      ws.send(JSON.stringify({
        ticks_history: symbol,
        adjust_start_time: 1,
        count: count,
        end: 'latest',
        granularity: granularity,
        style: 'candles'
      }));
    });

    ws.on('message', (rawData: string) => {
      try {
        const data = JSON.parse(rawData);
        if (data.error) {
          clearTimeout(timeout);
          ws.close();
          reject(new Error(data.error.message || 'Deriv API error'));
          return;
        }
        if (data.msg_type === 'candles') {
          clearTimeout(timeout);
          ws.close();
          const mapped = data.candles.map((c: any) => ({
            time: Number(c.epoch),
            open: parseFloat(c.open),
            high: parseFloat(c.high),
            low: parseFloat(c.low),
            close: parseFloat(c.close),
            volume: Number(c.volume || 100),
          }));
          resolve(mapped);
        }
      } catch (err) {
        clearTimeout(timeout);
        ws.close();
        reject(err);
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timeout);
      ws.terminate();
      reject(err);
    });
  });
}

function generateMockHistoricalCandles(instrument: string, count: number, timeframe: string): any[] {
  const candlesList: any[] = [];
  const basePrice = instrument.includes('frx') ? 1.08250 : 150.0;
  const step = instrument.includes('frx') ? 0.00015 : 0.8;
  let price = basePrice;
  const nowEpoch = Math.floor(Date.now() / 1000);
  const timeStep = TIMEFRAME_GRANULARITY[timeframe] || 60;
  const startEpoch = nowEpoch - count * timeStep;

  for (let i = 0; i < count; i++) {
    const open = price;
    const change = (Math.random() - 0.49) * step;
    const close = price + change;
    const high = Math.max(open, close) + Math.random() * (step * 0.3);
    const low = Math.min(open, close) - Math.random() * (step * 0.3);

    candlesList.push({
      time: startEpoch + i * timeStep,
      open,
      high,
      low,
      close,
      volume: 100,
    });

    price = close;
  }
  return candlesList;
}

export async function POST(request: NextRequest) {
  try {
    const supabase = createRouteHandlerClient({ cookies });

    // ── Auth check ──────────────────────────────────────────────────────
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      return NextResponse.json(
        { error: 'Unauthorized. Please sign in to run backtests.' },
        { status: 401 }
      );
    }

    // ── Parse options ───────────────────────────────────────────────────
    const body = await request.json();
    const {
      instrument = 'R_75',
      timeframe = '15m',
      strategy = 'ALL',
      confidenceThreshold = 70,
      candleCount = 1000
    } = body;

    const count = Math.min(Math.max(candleCount, 100), 5000);
    const granularity = TIMEFRAME_GRANULARITY[timeframe] || 900;

    let candles: any[] = [];
    let isMock = false;

    // Fetch from Deriv WebSocket public channel or generate mock fallback
    try {
      candles = await fetchCandlesFromWS(instrument, granularity, count);
    } catch (wsErr: any) {
      console.warn(`[backtest/POST] WebSocket fetch failed, falling back to mock:`, wsErr.message);
      candles = generateMockHistoricalCandles(instrument, count, timeframe);
      isMock = true;
    }

    // Run backtest simulation
    const result = runBacktestSimulation(candles, strategy, confidenceThreshold);

    return NextResponse.json({
      success: true,
      isMock,
      stats: result.stats,
      trades: result.trades,
      equityCurve: result.equityCurve,
      candlesCount: candles.length
    });
  } catch (err: any) {
    console.error('[backtest/POST] Unhandled error:', err);
    return NextResponse.json(
      { error: err.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
