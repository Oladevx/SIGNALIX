import { Candle, Signal } from '../strategies/types';
import { calculateATR } from '../strategies/types';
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
  mtfResult?: MultiTimeframeAnalysis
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
  let maxTrend = 15;
  let maxBOS = 15;
  let maxCHOCH = 15;
  let maxLiq = 20;
  let maxOB = 15;
  let maxFVG = 10;
  let maxVol = 5;
  let maxMom = 5;

  const regime = volAnalysis.state;

  if (regime === 'RANGING' || regime === 'CONTRACTING') {
    // Range-Bound Regime: De-escalate trend indicators, boost support/resistance, blocks and sweeps
    maxTrend = 5;
    maxBOS = 10;
    maxCHOCH = 10;
    maxLiq = 25;
    maxOB = 25;
    maxFVG = 10;
    maxVol = 10;
    maxMom = 5;
  } else if (regime === 'TRENDING' || regime === 'EXPANDING' || regime === 'EXPLOSIVE') {
    // Trending/Breakout Regime: Escalated significance for structural trend alignment and swing shifts
    maxTrend = 25;
    maxBOS = 20;
    maxCHOCH = 15;
    maxLiq = 10;
    maxOB = 10;
    maxFVG = 10;
    maxVol = 5;
    maxMom = 5;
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
  // Factor 2: Break of Structure (maxBOS points max)
  // ───────────────────────────────────────────────────────────────────────────
  const hasBOS = recentShifts.some(
    (s) => setup.type === 'BUY' ? s.type === 'BULLISH_BOS' : s.type === 'BEARISH_BOS'
  );
  const bosScore = hasBOS ? maxBOS : 0;
  const bosDetails = hasBOS
    ? 'Break of Structure (BOS) confirmed in setup direction.'
    : 'No active Break of Structure in setup direction within lookback.';
  if (!hasBOS) {
    rejectionReasons.push('❌ No BOS');
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Factor 3: Change of Character (maxCHOCH points max)
  // ───────────────────────────────────────────────────────────────────────────
  const hasCHOCH = recentShifts.some(
    (s) => setup.type === 'BUY' ? s.type === 'BULLISH_CHOCH' : s.type === 'BEARISH_CHOCH'
  );
  const chochScore = hasCHOCH ? maxCHOCH : 0;
  const chochDetails = hasCHOCH
    ? 'Change of Character (CHOCH) trend reversal confirmed.'
    : 'No recent Change of Character trend reversal detected.';

  // ───────────────────────────────────────────────────────────────────────────
  // Factor 4: Liquidity Sweeps (maxLiq points max)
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
  // Factor 5: Order Block Proximity (maxOB points max)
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
  // Factor 6: FVG Imbalance Proximity (maxFVG points max)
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
  // Factor 7: Volatility State (maxVol points max)
  // ───────────────────────────────────────────────────────────────────────────
  let volScore = maxVol;
  let volDetails = `Volatility environment is favorable (State: ${volAnalysis.state}).`;
  if (volAnalysis.state === 'CONTRACTING') {
    volScore = 0;
    volDetails = 'Market in contracting Bollinger Squeeze. Low breakout probability.';
    rejectionReasons.push('❌ Contracting Squeeze');
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Factor 8: Momentum Strength (maxMom points max)
  // ───────────────────────────────────────────────────────────────────────────
  let momScore = 0;
  let momDetails = 'Favorable directional momentum velocity is not established.';
  if (volAnalysis.momentumScore >= 55) {
    momScore = maxMom;
    momDetails = `Strong momentum velocity confirmed (Score: ${volAnalysis.momentumScore}/100).`;
  } else if (volAnalysis.momentumScore >= 35) {
    momScore = Math.round(maxMom * 0.6);
    momDetails = `Moderate momentum velocity detected (Score: ${volAnalysis.momentumScore}/100).`;
  }

  // Check structure strength for warning alerts
  const isStructureStrong = checkStructureStrength(candles, swings, marketStructure.trend);
  if (!isStructureStrong) {
    rejectionReasons.push('❌ Weak Structure');
  }

  // Check dealing zone mismatch warning
  if (marketStructure.dealingRange) {
    const { high, low } = marketStructure.dealingRange;
    const range = high - low;
    const setupPosition = range > 0 ? (setup.entry - low) / range : 0.5;
    const isBuyInPremium = setup.type === 'BUY' && setupPosition > 0.52;
    const isSellInDiscount = setup.type === 'SELL' && setupPosition < 0.48;

    if (isBuyInPremium || isSellInDiscount) {
      if (!rejectionReasons.includes('❌ Contradicting Timeframes')) {
        rejectionReasons.push('❌ Contradicting Timeframes');
      }
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Score Summation & Grade Assigning
  // ───────────────────────────────────────────────────────────────────────────
  let score = Math.max(0, Math.min(100, trendScore + bosScore + chochScore + liqScore + obScore + fvgScore + volScore + momScore));
  let isRejected = score < 60;
  let grade: ConfluenceIQResult['grade'] = 'REJECTED';

  if (score >= 90) grade = 'A+';
  else if (score >= 80) grade = 'A';
  else if (score >= 70) grade = 'B';
  else if (score >= 60) grade = 'C';

  if (isRejected) {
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
    { name: 'Break of Structure (BOS)', score: bosScore, maxScore: maxBOS, details: bosDetails },
    { name: 'Change of Character (CHOCH)', score: chochScore, maxScore: maxCHOCH, details: chochDetails },
    { name: 'Liquidity Sweeps', score: liqScore, maxScore: maxLiq, details: liqDetails },
    { name: 'Order Block Proximity', score: obScore, maxScore: maxOB, details: obDetails },
    { name: 'FVG Imbalance Proximity', score: fvgScore, maxScore: maxFVG, details: fvgDetails },
    { name: 'Volatility State', score: volScore, maxScore: maxVol, details: volDetails },
    { name: 'Momentum Strength', score: momScore, maxScore: maxMom, details: momDetails },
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
