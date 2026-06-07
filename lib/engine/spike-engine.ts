import { Candle, calculateATR } from '../strategies/types';
import { detectOrderBlocks } from './order-blocks';
import { detectFairValueGaps } from './fvg-engine';
import { calculateVolatilityIntelligence } from './volatility-intelligence';
import { findSwings, calculateMarketStructure, detectLiquiditySweeps } from './indicators';

export type SpikeProbability = 'LOW' | 'MODERATE' | 'HIGH' | 'VERY HIGH';

export interface SpikeFactor {
  name: string;
  score: number;
  maxScore: number;
  details: string;
}

export interface SpikeAnalysis {
  probability: SpikeProbability;
  score: number; // 0 - 100
  factors: SpikeFactor[];
  explanation: string;
  targetPrice: number | null;
}

/**
 * Thorix Alpha - Spike Probability Engine
 * Estimates the likelihood of an imminent spike (upward for Boom, downward for Crash)
 * by aggregating Order Block proximity, FVG proximity, Liquidity hunts, Bollinger squeezes, and Trend.
 */
export function estimateSpikeProbability(candles: Candle[], instrument: string): SpikeAnalysis {
  const isBoom = instrument.toUpperCase().startsWith('BOOM');
  const isCrash = instrument.toUpperCase().startsWith('CRASH');

  if (!isBoom && !isCrash) {
    return {
      probability: 'LOW',
      score: 0,
      factors: [],
      explanation: 'Spike probability engine only applies to synthetic Boom and Crash indices.',
      targetPrice: null,
    };
  }

  const len = candles.length;
  if (len < 50) {
    return {
      probability: 'LOW',
      score: 10,
      factors: [],
      explanation: 'Insufficient historical data (n < 50) to estimate spike probability.',
      targetPrice: null,
    };
  }

  const currentPrice = candles[len - 1].close;
  const atr = calculateATR(candles, 14);
  const currentAtr = atr[len - 1] || 1;

  // 1. Order Block Proximity (30% weight)
  // Boom: Bullish OBs below the price or surrounding it (support)
  // Crash: Bearish OBs above the price or surrounding it (resistance)
  const obs = detectOrderBlocks(candles);
  const targetObs = obs.filter(
    (ob) =>
      !ob.isExhausted &&
      (isBoom
        ? ob.type === 'BULLISH' && ob.bottom <= currentPrice
        : ob.type === 'BEARISH' && ob.top >= currentPrice)
  );

  let obScore = 0;
  let closestOb = null;
  let minObDist = Infinity;

  for (const ob of targetObs) {
    const dist = isBoom ? currentPrice - ob.top : ob.bottom - currentPrice;
    if (dist < minObDist) {
      minObDist = dist;
      closestOb = ob;
    }
  }

  let obDetails = 'No active order blocks in spike zone.';
  let obTarget: number | null = null;

  if (closestOb) {
    obTarget = isBoom ? closestOb.top : closestOb.bottom;
    const normalizedDist = minObDist / currentAtr;
    if (normalizedDist <= 0) {
      obScore = 30;
      obDetails = `Inside ${closestOb.rank} OB (${obTarget.toFixed(2)}).`;
    } else if (normalizedDist <= 2.0) {
      const prox = 1 - normalizedDist / 2.0;
      const rankMultiplier = closestOb.rank === 'INSTITUTIONAL' ? 1.0 : closestOb.rank === 'STRONG' ? 0.9 : 0.7;
      obScore = Math.round(prox * 30 * rankMultiplier);
      obDetails = `Proximity to ${closestOb.rank} OB: ${normalizedDist.toFixed(2)}x ATR.`;
    } else {
      obScore = 0;
      obDetails = `Closest OB is far (${normalizedDist.toFixed(1)}x ATR).`;
    }
  }

  // 2. FVG Proximity (20% weight)
  // Boom: Bullish FVGs below the price or surrounding it (imbalance support)
  // Crash: Bearish FVGs above the price or surrounding it (imbalance resistance)
  const fvgs = detectFairValueGaps(candles);
  const targetFvgs = fvgs.filter(
    (f) =>
      (f.status === 'OPEN' || f.status === 'PARTIAL') &&
      (isBoom
        ? f.type === 'BULLISH' && f.bottom <= currentPrice
        : f.type === 'BEARISH' && f.top >= currentPrice)
  );

  let fvgScore = 0;
  let closestFvg = null;
  let minFvgDist = Infinity;

  for (const f of targetFvgs) {
    const dist = isBoom ? currentPrice - f.top : f.bottom - currentPrice;
    if (dist < minFvgDist) {
      minFvgDist = dist;
      closestFvg = f;
    }
  }

  let fvgDetails = 'No active imbalances in spike zone.';
  let fvgTarget: number | null = null;

  if (closestFvg) {
    fvgTarget = isBoom ? closestFvg.top : closestFvg.bottom;
    const normalizedDist = minFvgDist / currentAtr;
    if (normalizedDist <= 0) {
      fvgScore = 20;
      fvgDetails = `Inside FVG gap (${fvgTarget.toFixed(2)}).`;
    } else if (normalizedDist <= 2.0) {
      const prox = 1 - normalizedDist / 2.0;
      fvgScore = Math.round(prox * 20);
      fvgDetails = `Proximity to active FVG: ${normalizedDist.toFixed(2)}x ATR.`;
    } else {
      fvgScore = 0;
      fvgDetails = `Closest FVG is far (${normalizedDist.toFixed(1)}x ATR).`;
    }
  }

  // 3. Liquidity Sweeps (15% weight)
  // Boom: BULLISH stop hunts swept low and returned
  // Crash: BEARISH stop hunts swept high and returned
  const swings = findSwings(candles);
  const sweeps = detectLiquiditySweeps(candles, swings, 10);
  const recentSweeps = sweeps.filter((s) => (isBoom ? s.type === 'BULLISH' : s.type === 'BEARISH'));

  let sweepScore = 0;
  let sweepDetails = 'No recent liquidity sweeps detected.';
  if (recentSweeps.length > 0) {
    sweepScore = 15;
    sweepDetails = `Recent liquidity hunt (${recentSweeps[0].type}) swept swing level.`;
  }

  // 4. Volatility Squeeze (20% weight)
  // Squeezes lead to coiling springs and subsequent spikes.
  const volAnalysis = calculateVolatilityIntelligence(candles);
  let volScore = 0;
  let volDetails = `Volatility state is ${volAnalysis.state}.`;

  if (volAnalysis.state === 'CONTRACTING') {
    volScore = 20;
    volDetails = 'Market in contracting Bollinger Squeeze. Spike coiling.';
  } else if (volAnalysis.state === 'RANGING') {
    volScore = 10;
    volDetails = 'Volatility is stable, supportive of standard accumulation.';
  } else if (volAnalysis.state === 'EXPLOSIVE') {
    volScore = 5;
    volDetails = 'Explosive expansion active. Spikes are already occurring.';
  } else {
    volScore = 0;
    volDetails = 'Volatility is expanding; higher price noise.';
  }

  // 5. Trend Bias Confluence (15% weight)
  // Boom: BULLISH trend is supportive of upward spikes
  // Crash: BEARISH trend is supportive of downward crashes
  const marketStructure = calculateMarketStructure(candles, swings);
  const trend = marketStructure.trend;
  let trendScore = 0;
  let trendDetails = `Trend bias is ${trend}.`;

  if (isBoom) {
    if (trend === 'BULLISH') {
      trendScore = 15;
      trendDetails = 'Trend bias is BULLISH. continuation spikes highly favored.';
    } else if (trend === 'BEARISH') {
      trendScore = 5;
      trendDetails = 'Trend bias is BEARISH. Reversal spikes have lower probability.';
    } else {
      trendScore = 8;
      trendDetails = 'Trend bias is NEUTRAL.';
    }
  } else if (isCrash) {
    if (trend === 'BEARISH') {
      trendScore = 15;
      trendDetails = 'Trend bias is BEARISH. continuation crashes highly favored.';
    } else if (trend === 'BULLISH') {
      trendScore = 5;
      trendDetails = 'Trend bias is BULLISH. Reversal crashes have lower probability.';
    } else {
      trendScore = 8;
      trendDetails = 'Trend bias is NEUTRAL.';
    }
  }

  // Compute final score and map probability
  const score = Math.min(100, Math.max(0, obScore + fvgScore + sweepScore + volScore + trendScore));

  let probability: SpikeProbability = 'LOW';
  if (score >= 80) {
    probability = 'VERY HIGH';
  } else if (score >= 55) {
    probability = 'HIGH';
  } else if (score >= 30) {
    probability = 'MODERATE';
  }

  const factors: SpikeFactor[] = [
    { name: 'Order Block Proximity', score: obScore, maxScore: 30, details: obDetails },
    { name: 'FVG Imbalance Proximity', score: fvgScore, maxScore: 20, details: fvgDetails },
    { name: 'Liquidity Sweeps', score: sweepScore, maxScore: 15, details: sweepDetails },
    { name: 'Volatility Squeeze', score: volScore, maxScore: 20, details: volDetails },
    { name: 'Trend Bias Confluence', score: trendScore, maxScore: 15, details: trendDetails },
  ];

  // targetPrice is the closest level (OB boundary or FVG boundary)
  let targetPrice: number | null = null;
  if (obTarget !== null && fvgTarget !== null) {
    const obDist = Math.abs(currentPrice - obTarget);
    const fvgDist = Math.abs(currentPrice - fvgTarget);
    targetPrice = obDist < fvgDist ? obTarget : fvgTarget;
  } else {
    targetPrice = obTarget !== null ? obTarget : fvgTarget;
  }

  let explanation = `Spike probability is ${probability} (${score}/100). `;
  if (probability === 'VERY HIGH') {
    explanation += `Price is compressed inside key institutional Order Block and FVG zones. Imminent spike highly likely.`;
  } else if (probability === 'HIGH') {
    explanation += `Strong confluence of squeeze compression and key support/resistance zones. Watch for reaction.`;
  } else if (probability === 'MODERATE') {
    explanation += `Moderate structure or compression. Average spike probability.`;
  } else {
    explanation += `Price is far from active institutional support/resistance block zones. Low reaction likelihood.`;
  }

  return {
    probability,
    score,
    factors,
    explanation,
    targetPrice,
  };
}
