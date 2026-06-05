import { Candle, Signal } from './types';

function getPipBuffer(price: number): number {
  if (price < 2.0) return 0.0002;
  if (price < 20.0) return 0.02;
  if (price < 200.0) return 0.2;
  return 2.0;
}

export function emaCrossover(candles: Candle[]): Signal[] {
  // Empty array or placeholder if other parts reference it
  return [];
}

/**
 * Strategy 1: ICT Order Blocks
 * Scan for BEARISH ORDER BLOCKS: last bullish candle before strong bearish move
 * Scan for BULLISH ORDER BLOCKS: last bearish candle before strong bullish move
 * 'Strong move' = next 3 candles move > 1.5x average candle range
 */
export function orderBlocks(candles: Candle[]): Signal[] {
  const signals: Signal[] = [];
  const length = candles.length;
  const period = 20;

  if (length < period + 5) return [];

  // Calculate Average Candle Range (ACR) for each bar
  const acr: number[] = new Array(length).fill(0);
  for (let i = 0; i < length; i++) {
    let sum = 0;
    const count = Math.min(i + 1, period);
    for (let j = i - count + 1; j <= i; j++) {
      sum += candles[j].high - candles[j].low;
    }
    acr[i] = sum / count;
  }

  // Scan for retests and trigger signals
  for (let j = 5; j < length; j++) {
    const buffer = getPipBuffer(candles[j].close);

    // Lookback for formed Order Blocks (we look back up to 50 bars)
    const lookbackStart = Math.max(0, j - 50);
    const lookbackEnd = j - 4; // Need at least 3 candles for the move (i+1, i+2, i+3)

    for (let i = lookbackStart; i <= lookbackEnd; i++) {
      const obCandle = candles[i];
      const nextCandle = candles[i + 1];
      const thirdCandle = candles[i + 3];

      // ACR at order block formation
      const currentAcr = acr[i];

      // --- 1. BULLISH ORDER BLOCK (Last bearish candle before strong bullish move) ---
      if (obCandle.close < obCandle.open) {
        // Breakout move: close of third candle after ob minus open of first breakout candle
        const move = thirdCandle.close - nextCandle.open;
        const isStrong = move > 1.5 * currentAcr;

        if (isStrong) {
          // Check if this OB has already been invalidated (price closed below SL) before candle j
          let invalidated = false;
          const sl = obCandle.low - buffer;
          const entry = obCandle.high;

          for (let k = i + 4; k < j; k++) {
            if (candles[k].close < sl) {
              invalidated = true;
              break;
            }
          }

          if (!invalidated) {
            // Check if candle j is the FIRST clean retest of this Bullish OB
            // Low of j touches/crosses Entry (obCandle.high), but close of j remains above SL
            const touchesZone = candles[j].low <= entry;
            const holdsSL = candles[j].close >= sl;

            if (touchesZone && holdsSL) {
              // Ensure it is the first test (no previous candle between i+4 and j-1 has touched/crossed the entry)
              let isFirstTest = true;
              for (let k = i + 4; k < j; k++) {
                if (candles[k].low <= entry) {
                  isFirstTest = false;
                  break;
                }
              }

              if (isFirstTest) {
                // Find next significant high for TP, fallback to 2.5x SL distance
                const slDist = entry - sl;
                let tp = entry + 2.5 * slDist;
                for (let k = i - 1; k >= Math.max(0, i - 30); k--) {
                  if (candles[k].high > entry && candles[k].high > candles[k - 1]?.high && candles[k].high > candles[k + 1]?.high) {
                    if (candles[k].high >= entry + 1.5 * slDist) {
                      tp = candles[k].high;
                      break;
                    }
                  }
                }

                // Confidence Calculation
                let confidence = 70;
                // Add points for move strength
                const strengthRatio = move / currentAcr;
                confidence += Math.min(15, Math.floor((strengthRatio - 1.5) * 15));
                // Add points for rejection wick on trigger candle
                const wickSize = candles[j].close - candles[j].low;
                const bodySize = candles[j].high - candles[j].low;
                if (bodySize > 0 && wickSize / bodySize > 0.4) {
                  confidence += 15;
                }
                confidence = Math.min(100, Math.max(0, confidence));

                signals.push({
                  id: `ob-bullish-${i}-${j}`,
                  strategy: 'EMA', // We normalize this to 'EMA' or 'EMA Crossover' for short-code alignment
                  type: 'BUY',
                  entry,
                  tp,
                  sl,
                  rrRatio: slDist > 0 ? (tp - entry) / slDist : 2.5,
                  confidence,
                  candleIndex: j,
                  timestamp: candles[j].time,
                });
              }
            }
          }
        }
      }

      // --- 2. BEARISH ORDER BLOCK (Last bullish candle before strong bearish move) ---
      if (obCandle.close > obCandle.open) {
        // Breakout move: open of first breakout candle minus close of third candle
        const move = nextCandle.open - thirdCandle.close;
        const isStrong = move > 1.5 * currentAcr;

        if (isStrong) {
          let invalidated = false;
          const sl = obCandle.high + buffer;
          const entry = obCandle.low;

          for (let k = i + 4; k < j; k++) {
            if (candles[k].close > sl) {
              invalidated = true;
              break;
            }
          }

          if (!invalidated) {
            // Check if candle j is the first clean retest of Bearish OB
            // High of j touches/crosses Entry, close is below SL
            const touchesZone = candles[j].high >= entry;
            const holdsSL = candles[j].close <= sl;

            if (touchesZone && holdsSL) {
              let isFirstTest = true;
              for (let k = i + 4; k < j; k++) {
                if (candles[k].high >= entry) {
                  isFirstTest = false;
                  break;
                }
              }

              if (isFirstTest) {
                const slDist = sl - entry;
                let tp = entry - 2.5 * slDist;
                for (let k = i - 1; k >= Math.max(0, i - 30); k--) {
                  if (candles[k].low < entry && candles[k].low < candles[k - 1]?.low && candles[k].low < candles[k + 1]?.low) {
                    if (candles[k].low <= entry - 1.5 * slDist) {
                      tp = candles[k].low;
                      break;
                    }
                  }
                }

                let confidence = 70;
                const strengthRatio = move / currentAcr;
                confidence += Math.min(15, Math.floor((strengthRatio - 1.5) * 15));
                
                const wickSize = candles[j].high - candles[j].close;
                const bodySize = candles[j].high - candles[j].low;
                if (bodySize > 0 && wickSize / bodySize > 0.4) {
                  confidence += 15;
                }
                confidence = Math.min(100, Math.max(0, confidence));

                signals.push({
                  id: `ob-bearish-${i}-${j}`,
                  strategy: 'EMA',
                  type: 'SELL',
                  entry,
                  tp,
                  sl,
                  rrRatio: slDist > 0 ? (entry - tp) / slDist : 2.5,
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
  }

  // Set correct strategy name for each signal
  signals.forEach(s => s.strategy = 'EMA Crossover');
  return signals;
}
