import { Candle } from '../strategies/types';
import { calculateATR } from '../strategies/types';
import { findSwings, calculateMarketStructure } from './indicators';

export type OBRank = 'WEAK' | 'MODERATE' | 'STRONG' | 'INSTITUTIONAL';

export interface OrderBlock {
  id: string;
  type: 'BULLISH' | 'BEARISH';
  entry: number;           // closest boundary to current price (Bullish: Top of zone; Bearish: Bottom of zone)
  sl: number;              // invalidation level (Bullish: Bottom of zone minus buffer; Bearish: Top of zone plus buffer)
  tp: number;              // profit target
  rank: OBRank;
  score: number;           // 0 to 100
  top: number;             // top price boundary
  bottom: number;          // bottom price boundary
  candleIndex: number;     // creation index
  time: number;            // creation timestamp
  volumeSignature: number; // multiplier of departure volume vs average volume
  displacement: number;    // departure move size in ATR multiples
  retestCount: number;
  isMitigated: boolean;
  isExhausted: boolean;    // price closed past SL
  reactionStrength: number;// ATR-based strength
  explanation: string;
}

function getPipBuffer(price: number): number {
  if (price < 2.0) return 0.0002;
  if (price < 20.0) return 0.02;
  if (price < 200.0) return 0.2;
  return 2.0;
}

/**
 * Institutional Order Block Engine
 * Scans historical candlestick data to identify accumulation/distribution zones.
 * Ranks zones as Weak, Moderate, Strong, or Institutional based on displacement, volume, and structural breaks.
 * Tracks freshness, mitigation, and retest metrics dynamically.
 */
export function detectOrderBlocks(candles: Candle[]): OrderBlock[] {
  const orderBlocks: OrderBlock[] = [];
  const len = candles.length;
  const volumePeriod = 20;

  if (len < volumePeriod + 5) return [];

  // 1. Pre-calculate indicators (ATR, swings, structure shifts)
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

  // 2. Scan for Order Block formations (i)
  // We scan up to len - 4 because we need at least 3 departure candles (i+1, i+2, i+3)
  for (let i = volumePeriod; i < len - 4; i++) {
    const obCandle = candles[i];
    const nextCandle = candles[i + 1];
    const departureCandle = candles[i + 3];
    const currentAtr = atr[i];
    const buffer = getPipBuffer(obCandle.close);

    if (isNaN(currentAtr) || currentAtr === 0) continue;

    // A. BULLISH ORDER BLOCK (Last bearish candle before strong bullish move)
    if (obCandle.close < obCandle.open) {
      const move = departureCandle.close - nextCandle.open;
      const displacement = move / currentAtr;

      // Displacement threshold of at least 1.0 ATR to be considered a candidate
      if (displacement >= 1.0) {
        // Calculate volume signature (average volume of next 3 candles compared to 20-period average volume at i)
        const departureVol = ((candles[i + 1].volume || 1) + (candles[i + 2].volume || 1) + (candles[i + 3].volume || 1)) / 3;
        const avgVolAtI = avgVolume[i] || 1;
        const volumeSignature = departureVol / avgVolAtI;

        // Ingest top/bottom boundaries of the OB zone
        const top = obCandle.high;
        const bottom = obCandle.low;
        const entry = top;
        const sl = bottom - buffer;
        const slDist = entry - sl;
        const tp = entry + 2.5 * slDist;

        // Check for FVG formation in the departure phase (between i and i+3)
        let hasFVG = false;
        for (let k = i + 2; k <= i + 3; k++) {
          if (candles[k].low > candles[k - 2].high) {
            hasFVG = true;
            break;
          }
        }

        // Check for structure break (BOS/CHOCH) in the departure phase (index i+1 to i+6)
        const hasBOS = shifts.some((s) => s.index >= i + 1 && s.index <= i + 6 && s.type.startsWith('BULLISH'));

        // Quant scoring out of 100
        let score = 0;
        
        // 1. Displacement factor (Max 30)
        if (displacement >= 3.0) score += 30;
        else if (displacement >= 2.0) score += 20;
        else if (displacement >= 1.5) score += 10;
        else score += 5;

        // 2. Volume signature (Max 25)
        if (volumeSignature >= 2.0) score += 25;
        else if (volumeSignature >= 1.5) score += 15;
        else if (volumeSignature >= 1.2) score += 10;
        else score += 5;

        // 3. Structural shift confluence (Max 30)
        if (hasBOS) score += 30;

        // 4. Fair Value Gap presence (Max 15)
        if (hasFVG) score += 15;

        // Assign Rank
        let rank: OBRank = 'WEAK';
        if (score >= 85) rank = 'INSTITUTIONAL';
        else if (score >= 60) rank = 'STRONG';
        else if (score >= 40) rank = 'MODERATE';

        orderBlocks.push({
          id: `ob-bullish-${i}`,
          type: 'BULLISH',
          entry,
          sl,
          tp,
          rank,
          score,
          top,
          bottom,
          candleIndex: i,
          time: obCandle.time,
          volumeSignature,
          displacement,
          retestCount: 0,
          isMitigated: false,
          isExhausted: false,
          reactionStrength: displacement,
          explanation: `Bullish accumulation block identified. Displacement: ${displacement.toFixed(2)}x ATR. Rank: ${rank}.`,
        });
      }
    }

    // B. BEARISH ORDER BLOCK (Last bullish candle before strong bearish move)
    if (obCandle.close > obCandle.open) {
      const move = nextCandle.open - departureCandle.close;
      const displacement = move / currentAtr;

      if (displacement >= 1.0) {
        const departureVol = ((candles[i + 1].volume || 1) + (candles[i + 2].volume || 1) + (candles[i + 3].volume || 1)) / 3;
        const avgVolAtI = avgVolume[i] || 1;
        const volumeSignature = departureVol / avgVolAtI;

        const top = obCandle.high;
        const bottom = obCandle.low;
        const entry = bottom;
        const sl = top + buffer;
        const slDist = sl - entry;
        const tp = entry - 2.5 * slDist;

        let hasFVG = false;
        for (let k = i + 2; k <= i + 3; k++) {
          if (candles[k].high < candles[k - 2].low) {
            hasFVG = true;
            break;
          }
        }

        const hasBOS = shifts.some((s) => s.index >= i + 1 && s.index <= i + 6 && s.type.startsWith('BEARISH'));

        let score = 0;
        if (displacement >= 3.0) score += 30;
        else if (displacement >= 2.0) score += 20;
        else if (displacement >= 1.5) score += 10;
        else score += 5;

        if (volumeSignature >= 2.0) score += 25;
        else if (volumeSignature >= 1.5) score += 15;
        else if (volumeSignature >= 1.2) score += 10;
        else score += 5;

        if (hasBOS) score += 30;
        if (hasFVG) score += 15;

        let rank: OBRank = 'WEAK';
        if (score >= 85) rank = 'INSTITUTIONAL';
        else if (score >= 60) rank = 'STRONG';
        else if (score >= 40) rank = 'MODERATE';

        orderBlocks.push({
          id: `ob-bearish-${i}`,
          type: 'BEARISH',
          entry,
          sl,
          tp,
          rank,
          score,
          top,
          bottom,
          candleIndex: i,
          time: obCandle.time,
          volumeSignature,
          displacement,
          retestCount: 0,
          isMitigated: false,
          isExhausted: false,
          reactionStrength: displacement,
          explanation: `Bearish distribution block identified. Displacement: ${displacement.toFixed(2)}x ATR. Rank: ${rank}.`,
        });
      }
    }
  }

  // 3. Track mitigation, exhaustion, and retests chronologically
  // For each order block, scan all candles from i+4 to the current latest candle
  for (const ob of orderBlocks) {
    let previouslyInZone = false;

    for (let j = ob.candleIndex + 4; j < len; j++) {
      const c = candles[j];

      // A. Check for Invalidation/Exhaustion (candle closes past stop loss)
      if (ob.type === 'BULLISH' && c.close < ob.sl) {
        ob.isExhausted = true;
        ob.isMitigated = true;
        break;
      }
      if (ob.type === 'BEARISH' && c.close > ob.sl) {
        ob.isExhausted = true;
        ob.isMitigated = true;
        break;
      }

      // B. Retest check (price touches or enters the OB zone)
      let touchesZone = false;
      if (ob.type === 'BULLISH') {
        // Price low crosses under top zone border
        touchesZone = c.low <= ob.top;
      } else {
        // Price high crosses over bottom zone border
        touchesZone = c.high >= ob.bottom;
      }

      if (touchesZone) {
        // First touch triggers mitigation
        ob.isMitigated = true;
        
        // Count retest if it entered from outside the zone
        if (!previouslyInZone) {
          ob.retestCount++;
          previouslyInZone = true;
        }
      } else {
        // Price left the zone, reset state to track next reentry
        previouslyInZone = false;
      }
    }
  }

  return orderBlocks;
}
