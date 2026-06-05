import { Candle, Signal } from './types';

function getPipBuffer(price: number): number {
  if (price < 2.0) return 0.0002;
  if (price < 20.0) return 0.02;
  if (price < 200.0) return 0.2;
  return 2.0;
}

export interface VWAPBands {
  vwap: number[];
  upper1: number[];
  lower1: number[];
  upper2: number[];
  lower2: number[];
}

/**
 * Calculates VWAP and its standard deviation bands.
 * Typical price = (high + low + close) / 3
 * Cumulative formula: cum(TP * Vol) / cum(Vol)
 */
export function calculateVWAP(candles: Candle[]): VWAPBands {
  const length = candles.length;
  const vwap: number[] = new Array(length).fill(0);
  const upper1: number[] = new Array(length).fill(0);
  const lower1: number[] = new Array(length).fill(0);
  const upper2: number[] = new Array(length).fill(0);
  const lower2: number[] = new Array(length).fill(0);

  let cumPV = 0;
  let cumV = 0;
  let cumDev2 = 0;

  for (let i = 0; i < length; i++) {
    const c = candles[i];
    const tp = (c.high + c.low + c.close) / 3;
    const v = c.volume || 1;

    cumPV += tp * v;
    cumV += v;
    const currentVwap = cumPV / cumV;
    vwap[i] = currentVwap;

    // Volume-weighted standard deviation
    cumDev2 += v * (tp - currentVwap) ** 2;
    const sd = Math.sqrt(cumDev2 / cumV) || (tp * 0.002); // Fallback standard deviation

    upper1[i] = currentVwap + sd;
    lower1[i] = currentVwap - sd;
    upper2[i] = currentVwap + 2 * sd;
    lower2[i] = currentVwap - 2 * sd;
  }

  return { vwap, upper1, lower1, upper2, lower2 };
}

/**
 * Strategy 3: VWAP Mean Reversion
 * BUY: price touches/crosses -1 SD, return candle closes above -1 SD
 * SELL: mirror at +1 SD
 */
export function vwapReversion(candles: Candle[]): Signal[] {
  const signals: Signal[] = [];
  const length = candles.length;

  if (length < 10) return [];

  const { vwap, upper1, lower1, upper2, lower2 } = calculateVWAP(candles);

  for (let i = 1; i < length; i++) {
    const c = candles[i];
    const buffer = getPipBuffer(c.close);

    // --- 1. BUY SIGNAL ---
    // Low touched/crossed lower1, but close remains above lower1
    const touchesLower1 = c.low <= lower1[i];
    const closesAboveLower1 = c.close > lower1[i];

    if (touchesLower1 && closesAboveLower1) {
      const entry = c.close;
      const tp = vwap[i];
      let sl = lower2[i];

      // Ensure SL is below entry and we have a valid risk ratio
      if (sl >= entry - buffer) {
        sl = entry - 2 * buffer;
      }

      const slDist = entry - sl;
      const tpDist = tp - entry;

      // Only enter if the risk/reward is positive (TP is above entry)
      if (tpDist > 0 && slDist > 0) {
        let confidence = 75;

        // If low touched or breached the extreme -2 SD band, increase confidence
        if (c.low <= lower2[i]) {
          confidence += 15;
        }

        // Add points for bottom wick size
        const wickSize = c.close - c.low;
        const bodySize = c.high - c.low;
        if (bodySize > 0 && wickSize / bodySize > 0.45) {
          confidence += 10;
        }
        confidence = Math.min(100, Math.max(0, confidence));

        signals.push({
          id: `vwap-buy-${i}`,
          strategy: 'Bollinger Bands', // Mapped to 'BOLL' or 'Bollinger Bands'
          type: 'BUY',
          entry,
          tp,
          sl,
          rrRatio: tpDist / slDist,
          confidence,
          candleIndex: i,
          timestamp: c.time,
        });
      }
    }

    // --- 2. SELL SIGNAL ---
    // High touched/crossed upper1, but close remains below upper1
    const touchesUpper1 = c.high >= upper1[i];
    const closesBelowUpper1 = c.close < upper1[i];

    if (touchesUpper1 && closesBelowUpper1) {
      const entry = c.close;
      const tp = vwap[i];
      let sl = upper2[i];

      // Ensure SL is above entry
      if (sl <= entry + buffer) {
        sl = entry + 2 * buffer;
      }

      const slDist = sl - entry;
      const tpDist = entry - tp;

      if (tpDist > 0 && slDist > 0) {
        let confidence = 75;

        if (c.high >= upper2[i]) {
          confidence += 15;
        }

        const wickSize = c.high - c.close;
        const bodySize = c.high - c.low;
        if (bodySize > 0 && wickSize / bodySize > 0.45) {
          confidence += 10;
        }
        confidence = Math.min(100, Math.max(0, confidence));

        signals.push({
          id: `vwap-sell-${i}`,
          strategy: 'Bollinger Bands',
          type: 'SELL',
          entry,
          tp,
          sl,
          rrRatio: tpDist / slDist,
          confidence,
          candleIndex: i,
          timestamp: c.time,
        });
      }
    }
  }

  signals.forEach(s => s.strategy = 'Bollinger Bands');
  return signals;
}
