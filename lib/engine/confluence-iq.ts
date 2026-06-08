import { Candle, Signal, calculateATR, calculateSMA } from '../strategies/types';
import {
  findSwings,
  calculateMarketStructure,
  detectLiquiditySweeps,
  checkHTFTrendAlignment,
  checkStructureStrength
} from './indicators';
import { detectFairValueGaps } from './fvg-engine';
import { calculateVolatilityIntelligence } from './volatility-intelligence';
import { detectOrderBlocks, OrderBlock } from './order-blocks';
import { MultiTimeframeAnalysis } from './multi-timeframe';
import { estimateSpikeProbability } from './spike-engine';

export interface ConfluenceFactor {
  name: string;
  score: number;
  maxScore: number;
  details: string;
}

export interface ConfluenceIQResult {
  score: number; // 0 - 100
  grade: 'A+' | 'A' | 'B' | 'C' | 'REJECTED';
  isRejected: boolean;
  factors: ConfluenceFactor[];
  rejectionReasons: string[];
  explanation: string;
}

/**
 * Thorix Confluence IQ Engine
 * Evaluates trade setups based on a strict 100-point weight distribution.
 * Generates transparent reason breakdowns, grades, and risk compliance audits.
 */
export function calculateConfluenceIQ(
  setup: Signal,
  candles: Candle[],
  mtfResult?: MultiTimeframeAnalysis,
  instrument?: string
): ConfluenceIQResult {
  const rejectionReasons: string[] = [];
  const len = candles.length;

  if (len < 20) {
    return {
      score: 0,
      grade: 'REJECTED',
      isRejected: true,
      factors: [],
      rejectionReasons: ['❌ Insufficient History'],
      explanation: 'Insufficient historical data (n < 20) to run Confluence IQ analysis.',
    };
  }

  const currentPrice = candles[len - 1].close;
  const atrArray = calculateATR(candles, 14);
  const currentAtr = atrArray[len - 1] || 1.0;

  // 1. Calculate SMC Metrics
  const swings = findSwings(candles);
  const marketStructure = calculateMarketStructure(candles, swings);
  const sweeps = detectLiquiditySweeps(candles, swings, 10);
  const activeObs = detectOrderBlocks(candles);
  const activeFvgs = detectFairValueGaps(candles);
  const volAnalysis = calculateVolatilityIntelligence(candles);

  // Lookback window for recent structural shifts (last 15 candles)
  const lookback = 15;
  const cutoffIndex = len - 1 - lookback;
  const recentShifts = (marketStructure.shifts || []).filter((s) => s.index >= cutoffIndex);

  // ───────────────────────────────────────────────────────────────────────────
  // Self-Correcting Dynamic Weights (ML Regime Classification)
  // ───────────────────────────────────────────────────────────────────────────
  let maxTrend = 30;
  let maxShift = 20; // BOS / CHOCH (merged Structure Shift)
  let maxLiq = 10;
  let maxOB = 20;
  let maxFVG = 10;
  let maxContinuation = 10;

  const regime = volAnalysis.state;

  if (regime === 'RANGING' || regime === 'CONTRACTING') {
    // Range-Bound Regime: De-escalate trend indicators, boost support/resistance, blocks and sweeps
    maxTrend = 10;
    maxShift = 10;
    maxLiq = 25;
    maxOB = 35;
    maxFVG = 10;
    maxContinuation = 10;
  } else if (regime === 'TRENDING' || regime === 'EXPANDING' || regime === 'EXPLOSIVE') {
    // Trending/Breakout Regime: Escalated significance for structural trend alignment and swing shifts
    maxTrend = 30;
    maxShift = 20;
    maxLiq = 10;
    maxOB = 20;
    maxFVG = 10;
    maxContinuation = 10;
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Factor 1: Trend Alignment (maxTrend points max)
  // ───────────────────────────────────────────────────────────────────────────
  let trendScore = 0;
  let trendDetails = '';
  let isTrendAligned = false;

  if (mtfResult) {
    const bias = mtfResult.dominantMTFBias;
    const agreement = mtfResult.agreementPercentage;
    
    isTrendAligned = (setup.type === 'BUY' && bias === 'Bullish') || (setup.type === 'SELL' && bias === 'Bearish');
    
    if (isTrendAligned) {
      trendScore = Math.round(maxTrend * (agreement / 100));
      trendDetails = `Dominant MTF bias is aligned (${bias}) with ${agreement}% agreement (Score: ${trendScore}/${maxTrend}).`;
    } else {
      trendScore = 0;
      trendDetails = `Dominant MTF bias is counter-trend or neutral (${bias}) (Score: 0/${maxTrend}).`;
    }
  } else {
    // Fallback for backward compatibility
    isTrendAligned = checkHTFTrendAlignment(candles, setup.type);
    trendScore = isTrendAligned ? maxTrend : 0;
    trendDetails = isTrendAligned
      ? 'HTF trend (SMA slope) is aligned with setup direction.'
      : 'HTF trend (SMA slope) opposes setup direction.';
  }

  if (!isTrendAligned) {
    rejectionReasons.push('❌ Contradicting Timeframes');
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Factor 2: Structure Shift (maxShift points max) - Merged & Mutually Exclusive
  // ───────────────────────────────────────────────────────────────────────────
  const hasBOS = recentShifts.some(
    (s) => setup.type === 'BUY' ? s.type === 'BULLISH_BOS' : s.type === 'BEARISH_BOS'
  );
  const hasCHOCH = recentShifts.some(
    (s) => setup.type === 'BUY' ? s.type === 'BULLISH_CHOCH' : s.type === 'BEARISH_CHOCH'
  );

  let shiftScore = 0;
  let shiftDetails = '';
  const hasShift = hasBOS || hasCHOCH;

  if (hasBOS && isTrendAligned) {
    shiftScore = maxShift;
    shiftDetails = 'Break of Structure (BOS) confirmed trend continuation.';
  } else if (hasCHOCH && !isTrendAligned) {
    shiftScore = maxShift;
    shiftDetails = 'Change of Character (CHOCH) confirmed trend reversal.';
  } else if (hasShift) {
    shiftScore = Math.round(maxShift * 0.7);
    shiftDetails = `Structure shift detected (${hasBOS ? 'BOS' : 'CHOCH'}) but trend alignment is non-standard.`;
  } else {
    shiftScore = 0;
    shiftDetails = 'No recent Break of Structure or Change of Character detected.';
  }

  if (!hasShift) {
    rejectionReasons.push('❌ No BOS/CHOCH Shift');
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Factor 3: Liquidity Sweeps (maxLiq points max)
  // ───────────────────────────────────────────────────────────────────────────
  const matchingSweeps = sweeps.filter((s) =>
    setup.type === 'BUY' ? s.type === 'BULLISH' : s.type === 'BEARISH'
  );
  const liqScore = matchingSweeps.length > 0 ? maxLiq : 0;
  const liqDetails = matchingSweeps.length > 0
    ? `Liquidity hunt swept key swing ${setup.type === 'BUY' ? 'low' : 'high'} level.`
    : 'No recent liquidity sweeps or stop hunts detected.';
  if (matchingSweeps.length === 0) {
    rejectionReasons.push('❌ No Liquidity Sweep');
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Factor 4: Order Block Proximity (maxOB points max)
  // ───────────────────────────────────────────────────────────────────────────
  const matchingObs = activeObs.filter(
    (ob) => !ob.isExhausted && ob.type === (setup.type === 'BUY' ? 'BULLISH' : 'BEARISH')
  );
  let obScore = 0;
  let obDetails = 'No active order blocks identified in the execution zone.';

  if (matchingObs.length > 0) {
    let minObDist = Infinity;
    let closestOb: OrderBlock | null = null;

    for (const ob of matchingObs) {
      let dist = 0;
      if (setup.entry >= ob.bottom && setup.entry <= ob.top) {
        dist = 0;
      } else if (setup.entry < ob.bottom) {
        dist = ob.bottom - setup.entry;
      } else {
        dist = setup.entry - ob.top;
      }

      if (dist < minObDist) {
        minObDist = dist;
        closestOb = ob;
      }
    }

    if (closestOb) {
      const normalizedDist = minObDist / currentAtr;
      if (normalizedDist === 0) {
        obScore = maxOB;
        obDetails = `Entry inside matching ${closestOb.rank} Order Block.`;
      } else if (normalizedDist <= 1.5) {
        const prox = 1 - normalizedDist / 1.5;
        const rankMultiplier = closestOb.rank === 'INSTITUTIONAL' ? 1.0 : closestOb.rank === 'STRONG' ? 0.9 : 0.7;
        obScore = Math.round(prox * maxOB * rankMultiplier);
        obDetails = `Entry is close to active ${closestOb.rank} OB: ${normalizedDist.toFixed(2)}x ATR.`;
      } else {
        obScore = 0;
        obDetails = `Closest matching OB is far (${normalizedDist.toFixed(1)}x ATR).`;
      }
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Factor 5: FVG Imbalance Proximity (maxFVG points max)
  // ───────────────────────────────────────────────────────────────────────────
  const matchingFvgs = activeFvgs.filter(
    (f) => (f.status === 'OPEN' || f.status === 'PARTIAL') && f.type === (setup.type === 'BUY' ? 'BULLISH' : 'BEARISH')
  );
  let fvgScore = 0;
  let fvgDetails = 'No active Fair Value Gaps found in signal direction.';

  if (matchingFvgs.length > 0) {
    let minFvgDist = Infinity;
    let closestFvg = null;

    for (const f of matchingFvgs) {
      let dist = 0;
      if (setup.entry >= f.bottom && setup.entry <= f.top) {
        dist = 0;
      } else if (setup.entry < f.bottom) {
        dist = f.bottom - setup.entry;
      } else {
        dist = setup.entry - f.top;
      }

      if (dist < minFvgDist) {
        minFvgDist = dist;
        closestFvg = f;
      }
    }

    if (closestFvg) {
      const normalizedDist = minFvgDist / currentAtr;
      if (normalizedDist === 0) {
        fvgScore = maxFVG;
        fvgDetails = 'Entry inside active Fair Value Gap.';
      } else if (normalizedDist <= 1.5) {
        const prox = 1 - normalizedDist / 1.5;
        fvgScore = Math.round(prox * maxFVG);
        fvgDetails = `Entry is close to FVG imbalance: ${normalizedDist.toFixed(2)}x ATR.`;
      } else {
        fvgScore = 0;
        fvgDetails = `Closest active FVG is far (${normalizedDist.toFixed(1)}x ATR).`;
      }
    }
  }
  if (matchingFvgs.length === 0) {
    rejectionReasons.push('❌ No Active FVG');
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Factor 6: Trend Continuation Bonus (maxContinuation points max) - NEW
  // ───────────────────────────────────────────────────────────────────────────
  let continuationScore = 0;
  let continuationDetails = 'Trend continuation bonus conditions not met.';
  const isStrongTrend = isTrendAligned && (mtfResult ? mtfResult.agreementPercentage >= 80 : true);
  const isTestingFreshZone = (obScore >= Math.round(maxOB * 0.5)) || (fvgScore >= Math.round(maxFVG * 0.5));

  if (isStrongTrend && isTestingFreshZone) {
    continuationScore = maxContinuation;
    continuationDetails = `Trend continuation bonus awarded: trading a fresh zone in a strong trend (Agreement: ${mtfResult ? mtfResult.agreementPercentage : 100}%).`;
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Precision Filter Veto Gates (Rejection-First Framework)
  // ───────────────────────────────────────────────────────────────────────────
  let isVetoed = false;

  // Gate 1: Conflict Squeeze Veto (spread < 30)
  if (mtfResult) {
    if (mtfResult.confidenceSpread < 30 || mtfResult.dominantMTFBias === 'Neutral') {
      isVetoed = true;
      rejectionReasons.push('❌ Timeframe Conflict');
    }
  }

  // Gate 2: Premium/Discount Zone Veto
  if (marketStructure.dealingRange) {
    const { high, low } = marketStructure.dealingRange;
    const range = high - low;
    const position = range > 0 ? (setup.entry - low) / range : 0.5;
    
    // Check if breakout strategy with high volume is active
    const expVol = candles[len - 1].volume || 1;
    const volumes = candles.map((c) => c.volume || 1);
    const avgVolume20 = calculateSMA(volumes, 20)[len - 1] || 1;
    const volumeSig = expVol / avgVolume20;
    
    const isBreakoutStrategy = setup.strategy === 'Support/Resistance';
    const hasDisplacement = (setup.type === 'BUY' 
      ? candles[len - 1].close - candles[len - 1].open 
      : candles[len - 1].open - candles[len - 1].close) >= 1.5 * currentAtr;
    const isStrongBreakout = isBreakoutStrategy && volumeSig >= 2.0 && hasDisplacement;

    if (!isStrongBreakout) {
      if (setup.type === 'BUY' && position > 0.52) {
        isVetoed = true;
        rejectionReasons.push('❌ Premium/Discount Mismatch');
      } else if (setup.type === 'SELL' && position < 0.48) {
        isVetoed = true;
        rejectionReasons.push('❌ Premium/Discount Mismatch');
      }
    }
  }

  // Gate 3: Structure Strength Veto
  const isStructureStrong = checkStructureStrength(candles, swings, marketStructure.trend);
  if (!isStructureStrong) {
    isVetoed = true;
    rejectionReasons.push('❌ Weak Structure');
  }

  // Gate 4: Volatility Squeeze Veto
  if (volAnalysis.state === 'CONTRACTING') {
    isVetoed = true;
    rejectionReasons.push('❌ Volatility Squeeze');
  }

  // Gate 5: Boom/Crash Counter-Spike Veto
  if (instrument) {
    const isBoom = instrument.toUpperCase().startsWith('BOOM');
    const isCrash = instrument.toUpperCase().startsWith('CRASH');
    if (isBoom || isCrash) {
      const spikeAnalysis = estimateSpikeProbability(candles, instrument);
      if (spikeAnalysis.score > 70) {
        if (isBoom && setup.type === 'SELL') {
          isVetoed = true;
          rejectionReasons.push('❌ Counter-Spike Exposure');
        } else if (isCrash && setup.type === 'BUY') {
          isVetoed = true;
          rejectionReasons.push('❌ Counter-Spike Exposure');
        }
      }
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Score Summation & Grade Assigning
  // ───────────────────────────────────────────────────────────────────────────
  let score = Math.max(0, Math.min(100, trendScore + shiftScore + liqScore + obScore + fvgScore + continuationScore));
  
  // Apply absolute veto override
  if (isVetoed) {
    score = 0;
  }

  let isRejected = score < 60 || isVetoed;
  let grade: ConfluenceIQResult['grade'] = 'REJECTED';

  if (score >= 90) grade = 'A+';
  else if (score >= 80) grade = 'A';
  else if (score >= 70) grade = 'B';
  else if (score >= 60) grade = 'C';

  if (score < 60) {
    rejectionReasons.push('❌ Weak Confluence');
  }

  // Strict Risk-to-Reward Override Check
  if (setup.rrRatio < 1.5) {
    score = 0;
    grade = 'REJECTED';
    isRejected = true;
    rejectionReasons.push('❌ Poor RR');
  }

  // Unique list of reasons
  const uniqueReasons = Array.from(new Set(rejectionReasons));

  // Explanation summary
  let explanation = '';
  if (isRejected) {
    explanation = `Setup rejected with score ${score}/100 (Grade REJECTED). Failed to meet the minimum quality threshold of 60 points or lacked necessary risk parameters.`;
  } else {
    explanation = `Setup confirmed with Grade ${grade} (${score}/100 pts). High-quality SMC structural confluence verified.`;
  }

  const factors: ConfluenceFactor[] = [
    { name: 'Trend Alignment', score: trendScore, maxScore: maxTrend, details: trendDetails },
    { name: 'Structure Shift', score: shiftScore, maxScore: maxShift, details: shiftDetails },
    { name: 'Liquidity Sweeps', score: liqScore, maxScore: maxLiq, details: liqDetails },
    { name: 'Order Block Proximity', score: obScore, maxScore: maxOB, details: obDetails },
    { name: 'FVG Imbalance Proximity', score: fvgScore, maxScore: maxFVG, details: fvgDetails },
    { name: 'Trend Continuation Bonus', score: continuationScore, maxScore: maxContinuation, details: continuationDetails },
  ];

  return {
    score,
    grade,
    isRejected,
    factors,
    rejectionReasons: uniqueReasons,
    explanation,
  };
}
