import { Candle, Signal } from './types';

function getPipBuffer(price: number): number {
  if (price < 2.0) return 0.0002;
  if (price < 20.0) return 0.02;
  if (price < 200.0) return 0.2;
  return 2.0;
}

function isSwingHigh(candles: Candle[], i: number): boolean {
  if (i < 2 || i >= candles.length - 2) return false;
  const h = candles[i].high;
  return (
    h > candles[i - 1].high &&
    h > candles[i - 2].high &&
    h > candles[i + 1].high &&
    h > candles[i + 2].high
  );
}

function isSwingLow(candles: Candle[], i: number): boolean {
  if (i < 2 || i >= candles.length - 2) return false;
  const l = candles[i].low;
  return (
    l < candles[i - 1].low &&
    l < candles[i - 2].low &&
    l < candles[i + 1].low &&
    l < candles[i + 2].low
  );
}

/**
 * Strategy 4: Break of Structure (BOS)
 * Tracks swing highs/lows.
 * BULLISH BOS: price closes above previous swing high.
 *   Breaker Block = last bearish candle before breakout.
 *   Entry: top of breaker block body.
 *   SL: bottom of breaker block body - buffer.
 *   TP: next swing high.
 * Trend filter: only take BOS signals in HTF trend direction (using SMA 50).
 */
export function breakOfStructure(candles: Candle[]): Signal[] {
  const signals: Signal[] = [];
  const length = candles.length;
  const smaPeriod = 50;

  if (length < smaPeriod + 5) return [];

  // Calculate SMA 50 for trend filter
  const sma: number[] = new Array(length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < smaPeriod; i++) {
    sum += candles[i].close;
  }
  sma[smaPeriod - 1] = sum / smaPeriod;

  for (let i = smaPeriod; i < length; i++) {
    sum += candles[i].close - candles[i - smaPeriod].close;
    sma[i] = sum / smaPeriod;
  }

  // Pre-calculate swing highs and lows
  const swingHighs: { index: number; high: number }[] = [];
  const swingLows: { index: number; low: number }[] = [];

  for (let i = 2; i < length - 2; i++) {
    if (isSwingHigh(candles, i)) {
      swingHighs.push({ index: i, high: candles[i].high });
    }
    if (isSwingLow(candles, i)) {
      swingLows.push({ index: i, low: candles[i].low });
    }
  }

  // Scan for breakout events (candles j)
  // We can only check breakouts of swings that were confirmed before candle j (i.e. swing index <= j - 3)
  for (let j = smaPeriod; j < length; j++) {
    const buffer = getPipBuffer(candles[j].close);
    const trend = candles[j].close > sma[j] ? 'BULLISH' : 'BEARISH';

    // --- 1. BULLISH BOS ---
    if (trend === 'BULLISH') {
      // Find the most recent confirmed swing high before j
      const activeSwings = swingHighs.filter((s) => s.index <= j - 3);
      if (activeSwings.length > 0) {
        const prevSwing = activeSwings[activeSwings.length - 1];

        // Breakout trigger: candle j closes above the swing high, previous candle closed below it
        const didBreak = candles[j].close > prevSwing.high && candles[j - 1].close <= prevSwing.high;

        if (didBreak) {
          // Breaker Block: Find the last bearish candle (close < open) before breakout started (scanning back 15 bars)
          let bbIdx = -1;
          for (let k = j - 1; k >= Math.max(0, j - 15); k--) {
            if (candles[k].close < candles[k].open) {
              bbIdx = k;
              break;
            }
          }

          if (bbIdx !== -1) {
            const bb = candles[bbIdx];
            const entry = Math.max(bb.open, bb.close);
            const sl = Math.min(bb.open, bb.close) - buffer;
            const slDist = entry - sl;

            if (slDist > 0) {
              // Target: next swing high (higher than entry)
              let tp = entry + 2.5 * slDist;
              // Look for a higher historical swing high
              for (let k = activeSwings.length - 2; k >= 0; k--) {
                if (activeSwings[k].high > entry) {
                  tp = activeSwings[k].high;
                  break;
                }
              }

              let confidence = 75;
              // Add points for breakout strength
              if (candles[j].close - prevSwing.high > currentBarAcr(candles, j) * 0.5) {
                confidence += 15;
              }
              // Add points for trend slope
              if (sma[j] > sma[j - 5]) {
                confidence += 10;
              }
              confidence = Math.min(100, Math.max(0, confidence));

              signals.push({
                id: `bos-bullish-${j}`,
                strategy: 'Support/Resistance', // Mapped to 'S/R' or 'Support/Resistance'
                type: 'BUY',
                entry,
                tp,
                sl,
                rrRatio: (tp - entry) / slDist,
                confidence,
                candleIndex: j,
                timestamp: candles[j].time,
              });
            }
          }
        }
      }
    }

    // --- 2. BEARISH BOS ---
    if (trend === 'BEARISH') {
      const activeSwings = swingLows.filter((s) => s.index <= j - 3);
      if (activeSwings.length > 0) {
        const prevSwing = activeSwings[activeSwings.length - 1];

        const didBreak = candles[j].close < prevSwing.low && candles[j - 1].close >= prevSwing.low;

        if (didBreak) {
          // Breaker Block: Last bullish candle before breakout
          let bbIdx = -1;
          for (let k = j - 1; k >= Math.max(0, j - 15); k--) {
            if (candles[k].close > candles[k].open) {
              bbIdx = k;
              break;
            }
          }

          if (bbIdx !== -1) {
            const bb = candles[bbIdx];
            const entry = Math.min(bb.open, bb.close);
            const sl = Math.max(bb.open, bb.close) + buffer;
            const slDist = sl - entry;

            if (slDist > 0) {
              // Target: next swing low
              let tp = entry - 2.5 * slDist;
              for (let k = activeSwings.length - 2; k >= 0; k--) {
                if (activeSwings[k].low < entry) {
                  tp = activeSwings[k].low;
                  break;
                }
              }

              let confidence = 75;
              if (prevSwing.low - candles[j].close > currentBarAcr(candles, j) * 0.5) {
                confidence += 15;
              }
              if (sma[j] < sma[j - 5]) {
                confidence += 10;
              }
              confidence = Math.min(100, Math.max(0, confidence));

              signals.push({
                id: `bos-bearish-${j}`,
                strategy: 'Support/Resistance',
                type: 'SELL',
                entry,
                tp,
                sl,
                rrRatio: (entry - tp) / slDist,
                confidence,
                candleIndex: j,
                timestamp: candles[j].time,
              });
            }
          }
        }
      }
    }
  }

  signals.forEach(s => s.strategy = 'Support/Resistance');
  return signals;
}

function currentBarAcr(candles: Candle[], i: number): number {
  let sum = 0;
  const count = Math.min(i + 1, 20);
  for (let j = i - count + 1; j <= i; j++) {
    sum += candles[j].high - candles[j].low;
  }
  return sum / count;
}
