import { Candle, Signal } from './types';

function getPipBuffer(price: number): number {
  if (price < 2.0) return 0.0002;
  if (price < 20.0) return 0.02;
  if (price < 200.0) return 0.2;
  return 2.0;
}

/**
 * Strategy 2: Supply & Demand Zones
 * DEMAND ZONE: 3+ candles with small bodies (consolidation) followed by strong bullish breakout
 * SUPPLY ZONE: 3+ candles with small bodies followed by strong bearish breakout
 * Fresh zones = higher confidence. Mitigated zones (3+ tests) = excluded.
 */
export function supplyDemand(candles: Candle[]): Signal[] {
  const signals: Signal[] = [];
  const length = candles.length;
  const period = 20;

  if (length < period + 5) return [];

  // Calculate Average Candle Range (ACR)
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

    // Look back to find supply/demand zones that have been formed in the past
    // We look back up to 60 candles
    const lookbackStart = Math.max(2, j - 60);
    const lookbackEnd = j - 2;

    for (let i = lookbackStart; i <= lookbackEnd; i++) {
      // Look back for a consolidation block of at least 3 candles ending at index i
      // We check blocks of length k = 3, 4, or 5
      for (let k = 3; k <= 5; k++) {
        if (i - k + 1 < 0) continue;

        let isConsolidation = true;
        const currentAcr = acr[i];

        for (let idx = i - k + 1; idx <= i; idx++) {
          const body = Math.abs(candles[idx].close - candles[idx].open);
          // Body is considered small if it is less than 0.6x ACR
          if (body > 0.6 * currentAcr) {
            isConsolidation = false;
            break;
          }
        }

        if (!isConsolidation) continue;

        // Breakout candle is at i + 1
        const breakoutCandle = candles[i + 1];
        const breakoutAcr = acr[i + 1];

        // --- 1. DEMAND ZONE FORMATION (Strong Bullish Breakout) ---
        const isBullishBreakout = (breakoutCandle.close - breakoutCandle.open) > 1.2 * breakoutAcr;
        if (isBullishBreakout) {
          // Identify zone low & high
          let zoneLow = Infinity;
          let zoneHigh = -Infinity;
          for (let idx = i - k + 1; idx <= i; idx++) {
            if (candles[idx].low < zoneLow) zoneLow = candles[idx].low;
            if (candles[idx].high > zoneHigh) zoneHigh = candles[idx].high;
          }
          zoneLow -= buffer; // Apply buffer to the zone bottom (SL)

          const entry = zoneHigh;
          const sl = zoneLow;
          const zoneHeight = zoneHigh - zoneLow;
          const tp = entry + 2.0 * zoneHeight;

          // Check if this zone has been invalidated (price closed below SL) before candle j
          let invalidated = false;
          for (let idx = i + 2; idx < j; idx++) {
            if (candles[idx].close < sl) {
              invalidated = true;
              break;
            }
          }

          if (!invalidated) {
            // Count tests of this zone between i+2 and j-1
            let testCount = 0;
            for (let idx = i + 2; idx < j; idx++) {
              if (candles[idx].low <= entry) {
                testCount++;
              }
            }

            // Exclude mitigated zones (tested 3+ times already)
            if (testCount < 3) {
              // Trigger signal at candle j on first or second test
              const touchesZone = candles[j].low <= entry;
              const holdsSL = candles[j].close >= sl;
              const isFirstOrSecondTest = (testCount === 0 && candles[j].low <= entry) || (testCount === 1 && candles[j].low <= entry);

              // We only trigger if it touches this candle and it matches the test count
              let isTrigger = false;
              if (touchesZone && holdsSL) {
                // To prevent multiple triggers on the same test, make sure candle j is the start of a touch
                // i.e., candle j-1 did NOT touch, or it is the first time we touch since breakout
                const prevTouched = candles[j - 1].low <= entry;
                if (!prevTouched) {
                  isTrigger = true;
                }
              }

              if (isTrigger) {
                // Fresh zone test = higher confidence
                const confidence = testCount === 0 ? 90 : 70;

                signals.push({
                  id: `sd-demand-${i}-${j}`,
                  strategy: 'Institutional Supply & Demand', // Short-code mapped to 'RSI'
                  type: 'BUY',
                  entry,
                  tp,
                  sl,
                  rrRatio: zoneHeight > 0 ? (tp - entry) / zoneHeight : 2.0,
                  confidence,
                  candleIndex: j,
                  timestamp: candles[j].time,
                });
              }
            }
          }
        }

        // --- 2. SUPPLY ZONE FORMATION (Strong Bearish Breakout) ---
        const isBearishBreakout = (breakoutCandle.open - breakoutCandle.close) > 1.2 * breakoutAcr;
        if (isBearishBreakout) {
          let zoneLow = Infinity;
          let zoneHigh = -Infinity;
          for (let idx = i - k + 1; idx <= i; idx++) {
            if (candles[idx].low < zoneLow) zoneLow = candles[idx].low;
            if (candles[idx].high > zoneHigh) zoneHigh = candles[idx].high;
          }
          zoneHigh += buffer; // Apply buffer to the zone top (SL)

          const entry = zoneLow;
          const sl = zoneHigh;
          const zoneHeight = zoneHigh - zoneLow;
          const tp = entry - 2.0 * zoneHeight;

          // Check if this zone has been invalidated (price closed above SL) before candle j
          let invalidated = false;
          for (let idx = i + 2; idx < j; idx++) {
            if (candles[idx].close > sl) {
              invalidated = true;
              break;
            }
          }

          if (!invalidated) {
            let testCount = 0;
            for (let idx = i + 2; idx < j; idx++) {
              if (candles[idx].high >= entry) {
                testCount++;
              }
            }

            if (testCount < 3) {
              const touchesZone = candles[j].high >= entry;
              const holdsSL = candles[j].close <= sl;

              let isTrigger = false;
              if (touchesZone && holdsSL) {
                const prevTouched = candles[j - 1].high >= entry;
                if (!prevTouched) {
                  isTrigger = true;
                }
              }

              if (isTrigger) {
                const confidence = testCount === 0 ? 90 : 70;

                signals.push({
                  id: `sd-supply-${i}-${j}`,
                  strategy: 'Institutional Supply & Demand',
                  type: 'SELL',
                  entry,
                  tp,
                  sl,
                  rrRatio: zoneHeight > 0 ? (entry - tp) / zoneHeight : 2.0,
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

  // Final normalization of strategy names
  signals.forEach(s => s.strategy = 'Institutional Supply & Demand');
  return signals;
}
