import { Candle } from '../strategies/types';
import { calculateATR } from '../strategies/types';
import { findSwings, calculateMarketStructure } from './indicators';

export type FVGStatus = 'OPEN' | 'PARTIAL' | 'FILLED';

export interface FairValueGap {
  id: string;
  type: 'BULLISH' | 'BEARISH';
  top: number;              // original top boundary
  bottom: number;           // original bottom boundary
  originalSize: number;     // original height
  remainingTop: number;     // unfilled top boundary
  remainingBottom: number;  // unfilled bottom boundary
  candleIndex: number;      // index of middle expansion candle (i-1)
  time: number;             // creation timestamp
  status: FVGStatus;
  fillPercentage: number;   // 0% to 100%
  score: number;            // confluence score (0-100)
  explanation: string;
}

/**
 * Fair Value Gap (FVG) Engine
 * Scans historical candle data to detect bullish and bearish imbalances.
 * Tracks subsequent price action to determine if gaps are Open, Partially Filled, or Filled.
 * Scores gaps based on size relative to ATR, volume, and structure shift confluence.
 */
export function detectFairValueGaps(candles: Candle[]): FairValueGap[] {
  const fvgs: FairValueGap[] = [];
  const len = candles.length;
  const volumePeriod = 20;

  if (len < volumePeriod + 5) return [];

  // 1. Pre-calculate indicators
  const atr = calculateATR(candles, 14);

  // Volume average
  const avgVolume: number[] = new Array(len).fill(0);
  let volSum = 0;
  for (let i = 0; i < volumePeriod; i++) {
    volSum += candles[i].volume || 1;
  }
  avgVolume[volumePeriod - 1] = volSum / volumePeriod;
  for (let i = volumePeriod; i < len; i++) {
    volSum += (candles[i].volume || 1) - (candles[i - volumePeriod].volume || 1);
    avgVolume[i] = volSum / volumePeriod;
  }

  // Find structure swings and shifts
  const swings = findSwings(candles);
  const structure = calculateMarketStructure(candles, swings);
  const shifts = structure.shifts || [];

  // 2. Scan for FVG formations (i represents the third candle of the pattern: index i-2, i-1, i)
  for (let i = volumePeriod; i < len; i++) {
    const cPrev2 = candles[i - 2];
    const cPrev1 = candles[i - 1]; // Middle expansion candle
    const cCurr = candles[i];
    const currentAtr = atr[i - 1] || atr[i] || 1;

    // A. BULLISH FVG
    if (cCurr.low > cPrev2.high && cPrev1.close > cPrev1.open) {
      const top = cCurr.low;
      const bottom = cPrev2.high;
      const originalSize = top - bottom;

      if (originalSize > 0) {
        // Compute volume signature
        const expVol = cPrev1.volume || 1;
        const avgVolAtI = avgVolume[i - 1] || 1;
        const volumeSignature = expVol / avgVolAtI;

        // Check for structure shift confluence (BOS/CHOCH within i-2 to i+3)
        const hasShift = shifts.some((s) => s.index >= i - 2 && s.index <= i + 3 && s.type.startsWith('BULLISH'));

        // Quant scoring out of 100
        let score = 0;

        // 1. Size vs ATR (Max 40)
        const sizeRatio = originalSize / currentAtr;
        if (sizeRatio >= 2.0) score += 40;
        else if (sizeRatio >= 1.0) score += 30;
        else if (sizeRatio >= 0.5) score += 15;
        else score += 5;

        // 2. Volume signature (Max 35)
        if (volumeSignature >= 2.0) score += 35;
        else if (volumeSignature >= 1.5) score += 25;
        else if (volumeSignature >= 1.2) score += 15;
        else score += 5;

        // 3. Structural shift confluence (Max 25)
        if (hasShift) score += 25;

        fvgs.push({
          id: `fvg-bullish-${i - 1}`,
          type: 'BULLISH',
          top,
          bottom,
          originalSize,
          remainingTop: top,
          remainingBottom: bottom,
          candleIndex: i - 1,
          time: cPrev1.time,
          status: 'OPEN',
          fillPercentage: 0,
          score,
          explanation: `Bullish FVG (Imbalance) identified. Size: ${sizeRatio.toFixed(2)}x ATR. Score: ${score}.`,
        });
      }
    }

    // B. BEARISH FVG
    if (cCurr.high < cPrev2.low && cPrev1.close < cPrev1.open) {
      const top = cPrev2.low;
      const bottom = cCurr.high;
      const originalSize = top - bottom;

      if (originalSize > 0) {
        // Compute volume signature
        const expVol = cPrev1.volume || 1;
        const avgVolAtI = avgVolume[i - 1] || 1;
        const volumeSignature = expVol / avgVolAtI;

        // Check for structure shift confluence
        const hasShift = shifts.some((s) => s.index >= i - 2 && s.index <= i + 3 && s.type.startsWith('BEARISH'));

        let score = 0;

        // 1. Size vs ATR (Max 40)
        const sizeRatio = originalSize / currentAtr;
        if (sizeRatio >= 2.0) score += 40;
        else if (sizeRatio >= 1.0) score += 30;
        else if (sizeRatio >= 0.5) score += 15;
        else score += 5;

        // 2. Volume signature (Max 35)
        if (volumeSignature >= 2.0) score += 35;
        else if (volumeSignature >= 1.5) score += 25;
        else if (volumeSignature >= 1.2) score += 15;
        else score += 5;

        // 3. Structural shift confluence (Max 25)
        if (hasShift) score += 25;

        fvgs.push({
          id: `fvg-bearish-${i - 1}`,
          type: 'BEARISH',
          top,
          bottom,
          originalSize,
          remainingTop: top,
          remainingBottom: bottom,
          candleIndex: i - 1,
          time: cPrev1.time,
          status: 'OPEN',
          fillPercentage: 0,
          score,
          explanation: `Bearish FVG (Imbalance) identified. Size: ${sizeRatio.toFixed(2)}x ATR. Score: ${score}.`,
        });
      }
    }
  }

  // 3. Track mitigation/fill states chronologically from the candle after FVG creation
  for (const fvg of fvgs) {
    for (let j = fvg.candleIndex + 2; j < len; j++) {
      const c = candles[j];

      if (fvg.status === 'FILLED') break;

      if (fvg.type === 'BULLISH') {
        // Price low touches or crosses under the remaining bottom
        if (c.low <= fvg.bottom) {
          fvg.status = 'FILLED';
          fvg.remainingTop = fvg.bottom;
          fvg.fillPercentage = 100;
        } else if (c.low < fvg.remainingTop) {
          fvg.status = 'PARTIAL';
          fvg.remainingTop = c.low;
          fvg.fillPercentage = Math.round(((fvg.top - fvg.remainingTop) / fvg.originalSize) * 100);
        }
      } else {
        // Price high touches or crosses over the remaining top
        if (c.high >= fvg.top) {
          fvg.status = 'FILLED';
          fvg.remainingBottom = fvg.top;
          fvg.fillPercentage = 100;
        } else if (c.high > fvg.remainingBottom) {
          fvg.status = 'PARTIAL';
          fvg.remainingBottom = c.high;
          fvg.fillPercentage = Math.round(((fvg.remainingBottom - fvg.bottom) / fvg.originalSize) * 100);
        }
      }
    }
  }

  return fvgs;
}
