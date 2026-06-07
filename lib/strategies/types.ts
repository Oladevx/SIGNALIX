// ─────────────────────────────────────────────────────────────
// Signalix – Shared strategy types & utility helpers
// ─────────────────────────────────────────────────────────────

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface Signal {
  id: string;
  strategy: string;
  type: 'BUY' | 'SELL';
  entry: number;
  tp: number;         // take profit price
  sl: number;         // stop loss price
  rrRatio: number;    // risk:reward ratio
  confidence: number; // 0-100 (raw strategy confidence)
  candleIndex: number;
  timestamp: number;
  confluenceScore?: number;
  confluenceFactors?: string[];
  tier?: 'ELITE' | 'STRONG' | 'FILTERED';
  grade?: 'A+' | 'A' | 'B' | 'C' | 'REJECTED';
  rejectionReasons?: string[];
  penalties?: { factor: string; deduction: number; details: string }[];
  tradeReadinessScore?: number;
  tradeReadiness?: 'NOT_READY' | 'DEVELOPING' | 'NEAR_READY' | 'READY';
}

/** Signature every strategy module must satisfy. */
export type StrategyFunction = (candles: Candle[]) => Signal[];

// ─────────────────────────────────────────────────────────────
// Shared helper – Average True Range (ATR)
// ─────────────────────────────────────────────────────────────

export function calculateATR(candles: Candle[], period: number = 14): number[] {
  const length = candles.length;
  const atr: number[] = new Array(length).fill(NaN);

  if (length < period + 1) return atr;

  const tr: number[] = new Array(length).fill(0);
  tr[0] = candles[0].high - candles[0].low;

  for (let i = 1; i < length; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    tr[i] = Math.max(
      c.high - c.low,
      Math.abs(c.high - prevClose),
      Math.abs(c.low - prevClose),
    );
  }

  let sum = 0;
  for (let i = 1; i <= period; i++) {
    sum += tr[i];
  }
  atr[period] = sum / period;

  for (let i = period + 1; i < length; i++) {
    atr[i] = (atr[i - 1] * (period - 1) + tr[i]) / period;
  }

  return atr;
}

// ─────────────────────────────────────────────────────────────
// Shared helper – Simple Moving Average
// ─────────────────────────────────────────────────────────────

export function calculateSMA(data: number[], period: number): number[] {
  const length = data.length;
  const sma: number[] = new Array(length).fill(NaN);

  if (length < period) return sma;

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += data[i];
  }
  sma[period - 1] = sum / period;

  for (let i = period; i < length; i++) {
    sum += data[i] - data[i - period];
    sma[i] = sum / period;
  }

  return sma;
}

// ─────────────────────────────────────────────────────────────
// Shared helper – Standard Deviation over a rolling window
// ─────────────────────────────────────────────────────────────

export function calculateStdDev(data: number[], period: number): number[] {
  const length = data.length;
  const sd: number[] = new Array(length).fill(NaN);
  if (length < period) return sd;

  for (let i = period - 1; i < length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sum += data[j];
    }
    const mean = sum / period;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) {
      variance += (data[j] - mean) ** 2;
    }
    sd[i] = Math.sqrt(variance / period);
  }

  return sd;
}

/**
 * Clamp a number between `min` and `max` (inclusive).
 */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
