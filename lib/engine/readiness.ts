import { Candle, Signal, calculateATR } from '../strategies/types';
import { detectOrderBlocks } from './order-blocks';
import { detectFairValueGaps } from './fvg-engine';
import { findSwings, calculateMarketStructure, detectLiquiditySweeps } from './indicators';
import { calculateVolatilityIntelligence } from './volatility-intelligence';
import {
  READINESS_READY_MIN,
  READINESS_NEAR_READY_MIN,
  READINESS_DEVELOPING_MIN
} from '../../thorix.config';

export type TradeReadiness = 'NOT_READY' | 'DEVELOPING' | 'NEAR_READY' | 'READY';

export interface ReadinessAnalysis {
  score: number; // 0 - 100
  state: TradeReadiness;
  details: { factor: string; score: number; maxScore: number; info: string }[];
}

/**
 * Thorix Alpha - Trade Readiness Engine
 * Evaluates whether a setup has reached mature entry criteria.
 */
export function calculateTradeReadiness(setup: Signal, candles: Candle[]): ReadinessAnalysis {
  const details: ReadinessAnalysis['details'] = [];
  const len = candles.length;

  if (len < 20) {
    return {
      score: 0,
      state: 'NOT_READY',
      details: [{ factor: 'History', score: 0, maxScore: 100, info: 'Insufficient history.' }]
    };
  }

  const currentPrice = candles[len - 1].close;
  const atrArray = calculateATR(candles, 14);
  const currentAtr = atrArray[len - 1] || 1.0;

  // 1. Order Block Proximity (30 points max)
  const activeObs = detectOrderBlocks(candles);
  const matchingObs = activeObs.filter(
    (ob) => !ob.isExhausted && ob.type === (setup.type === 'BUY' ? 'BULLISH' : 'BEARISH')
  );

  let obScore = 0;
  let obInfo = 'No active matching Order Block nearby.';

  if (matchingObs.length > 0) {
    let minObDist = Infinity;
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
      }
    }

    const normalizedDist = minObDist / currentAtr;
    if (normalizedDist === 0) {
      obScore = 30;
      obInfo = 'Price currently testing inside active matching OB.';
    } else if (normalizedDist <= 1.5) {
      const prox = 1 - normalizedDist / 1.5;
      obScore = Math.round(prox * 30);
      obInfo = `OB proximity within range: ${normalizedDist.toFixed(2)}x ATR.`;
    } else {
      obScore = 0;
      obInfo = `Closest OB is far: ${normalizedDist.toFixed(1)}x ATR.`;
    }
  }
  details.push({ factor: 'Order Block Proximity', score: obScore, maxScore: 30, info: obInfo });

  // 2. FVG Imbalance Proximity (20 points max)
  const activeFvgs = detectFairValueGaps(candles);
  const matchingFvgs = activeFvgs.filter(
    (f) => (f.status === 'OPEN' || f.status === 'PARTIAL') && f.type === (setup.type === 'BUY' ? 'BULLISH' : 'BEARISH')
  );

  let fvgScore = 0;
  let fvgInfo = 'No active imbalances nearby.';

  if (matchingFvgs.length > 0) {
    let minFvgDist = Infinity;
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
      }
    }

    const normalizedDist = minFvgDist / currentAtr;
    if (normalizedDist === 0) {
      fvgScore = 20;
      fvgInfo = 'Price testing inside active FVG imbalance.';
    } else if (normalizedDist <= 1.5) {
      const prox = 1 - normalizedDist / 1.5;
      fvgScore = Math.round(prox * 20);
      fvgInfo = `FVG proximity within range: ${normalizedDist.toFixed(2)}x ATR.`;
    } else {
      fvgScore = 0;
      fvgInfo = `Closest FVG is far: ${normalizedDist.toFixed(1)}x ATR.`;
    }
  }
  details.push({ factor: 'FVG Proximity', score: fvgScore, maxScore: 20, info: fvgInfo });

  // 3. Recent Liquidity Sweeps (20 points max)
  const swings = findSwings(candles);
  const sweeps = detectLiquiditySweeps(candles, swings, 10);
  const matchingSweeps = sweeps.filter((s) =>
    setup.type === 'BUY' ? s.type === 'BULLISH' : s.type === 'BEARISH'
  );

  let sweepScore = 0;
  let sweepInfo = 'No recent sweeps detected.';

  if (matchingSweeps.length > 0) {
    const minSweepAge = len - 1 - matchingSweeps[matchingSweeps.length - 1].index;
    if (minSweepAge <= 5) {
      sweepScore = 20;
      sweepInfo = `Liquidity swept recently (${minSweepAge} candles ago).`;
    } else {
      sweepScore = 10;
      sweepInfo = `Liquidity swept ${minSweepAge} candles ago.`;
    }
  }
  details.push({ factor: 'Liquidity Sweeps', score: sweepScore, maxScore: 20, info: sweepInfo });

  // 4. Structure Break Trigger (15 points max)
  const marketStructure = calculateMarketStructure(candles, swings);
  const recentShifts = (marketStructure.shifts || []).filter(
    (s) => setup.type === 'BUY' ? s.type.startsWith('BULLISH') : s.type.startsWith('BEARISH')
  );

  let triggerScore = 0;
  let triggerInfo = 'No recent structural shift triggers.';

  if (recentShifts.length > 0) {
    const lastShiftAge = len - 1 - recentShifts[recentShifts.length - 1].index;
    if (lastShiftAge <= 3) {
      triggerScore = 15;
      triggerInfo = `BOS/CHOCH entry trigger confirmed recently (${lastShiftAge} candles ago).`;
    } else if (lastShiftAge <= 8) {
      triggerScore = 8;
      triggerInfo = `BOS/CHOCH entry trigger confirmed ${lastShiftAge} candles ago.`;
    } else {
      triggerScore = 0;
      triggerInfo = `Last entry trigger is stale (${lastShiftAge} candles ago).`;
    }
  }
  details.push({ factor: 'Structure Break Trigger', score: triggerScore, maxScore: 15, info: triggerInfo });

  // 5. Volatility/Momentum Alignment (15 points max)
  const volAnalysis = calculateVolatilityIntelligence(candles);
  let volScore = 0;
  let volInfo = 'Contracting Bollinger squeeze restricts trade readiness.';

  if (volAnalysis.state !== 'CONTRACTING') {
    if (volAnalysis.momentumScore >= 55) {
      volScore = 15;
      volInfo = `Favorable volatility (${volAnalysis.state}) and strong momentum (${volAnalysis.momentumScore}/100).`;
    } else if (volAnalysis.momentumScore >= 35) {
      volScore = 8;
      volInfo = `Favorable volatility (${volAnalysis.state}) and moderate momentum (${volAnalysis.momentumScore}/100).`;
    } else {
      volScore = 0;
      volInfo = `Favorable volatility (${volAnalysis.state}) but weak momentum.`;
    }
  }
  details.push({ factor: 'Volatility/Momentum', score: volScore, maxScore: 15, info: volInfo });

  // Compute final score
  const score = Math.min(100, Math.max(0, obScore + fvgScore + sweepScore + triggerScore + volScore));

  // Determine state classification
  let state: TradeReadiness = 'NOT_READY';
  if (score >= READINESS_READY_MIN) {
    state = 'READY';
  } else if (score >= READINESS_NEAR_READY_MIN) {
    state = 'NEAR_READY';
  } else if (score >= READINESS_DEVELOPING_MIN) {
    state = 'DEVELOPING';
  }

  return {
    score,
    state,
    details
  };
}
