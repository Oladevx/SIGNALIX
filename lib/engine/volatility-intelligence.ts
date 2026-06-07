import { Candle, calculateATR, calculateSMA, calculateStdDev } from '../strategies/types';

export type MarketVolatilityState = 'TRENDING' | 'RANGING' | 'EXPANDING' | 'CONTRACTING' | 'EXPLOSIVE';

export interface VolatilityAnalysis {
  state: MarketVolatilityState;
  volatilityScore: number;  // 0 - 100
  momentumScore: number;    // 0 - 100
  impulseStrength: number;  // 0 - 100
  confidence: number;      // 0 - 100
  explanation: string;
}

/**
 * Volatility Intelligence Engine
 * Classifies market conditions (Trending, Ranging, Expanding, Contracting, Explosive)
 * based on Bollinger Squeeze, ATR expansions, and Rate of Change momentum velocity.
 */
export function calculateVolatilityIntelligence(candles: Candle[]): VolatilityAnalysis {
  const len = candles.length;
  if (len < 50) {
    return {
      state: 'RANGING',
      volatilityScore: 30,
      momentumScore: 20,
      impulseStrength: 10,
      confidence: 50,
      explanation: 'Insufficient historical data to analyze volatility profile (requires n >= 50).',
    };
  }

  const t = len - 1;
  const currentCandle = candles[t];

  // 1. Calculate base indicators
  const atr = calculateATR(candles, 14);
  const curAtr = atr[t] || 1;

  const closes = candles.map((c) => c.close);
  const middleBand = calculateSMA(closes, 20);
  const stdDevs = calculateStdDev(closes, 20);

  // Calculate Bollinger Bandwidths
  const bandwidths: number[] = new Array(len).fill(NaN);
  for (let i = 19; i < len; i++) {
    const mb = middleBand[i];
    const sd = stdDevs[i];
    bandwidths[i] = (mb !== undefined && !isNaN(mb) && mb > 0 && sd !== undefined && !isNaN(sd)) ? (4 * sd) / mb : NaN;
  }

  const curBandwidth = bandwidths[t] || 0;
  
  const cleanBandwidths = bandwidths.filter((v) => !isNaN(v));
  const bwSma = calculateSMA(cleanBandwidths, 20);
  const avgBandwidth = bwSma[bwSma.length - 1] || 0.01;

  const cleanAtr = atr.filter((v) => !isNaN(v));
  const atrSma50 = calculateSMA(cleanAtr, 50);
  const avgAtr50 = atrSma50[atrSma50.length - 1] || 1;

  const atrSma20 = calculateSMA(cleanAtr, 20);
  const avgAtr20 = atrSma20[atrSma20.length - 1] || 1;

  // 2. Calculate Volatility Score (0 - 100)
  const volRatio = curAtr / avgAtr50;
  const volatilityScore = Math.min(100, Math.max(0, Math.round(volRatio * 50)));

  // 3. Calculate Momentum Score (0 - 100)
  // Normalized 10-period Rate of Change (ROC) vs ATR
  const rocVal = Math.abs(currentCandle.close - candles[t - 10].close);
  const momRatio = rocVal / curAtr;
  const momentumScore = Math.min(100, Math.max(0, Math.round((momRatio / 4.0) * 100)));

  // 4. Calculate Impulse Strength (0 - 100)
  // Current candle body size vs ATR
  const bodySize = Math.abs(currentCandle.close - currentCandle.open);
  const impRatio = bodySize / curAtr;
  const impulseStrength = Math.min(100, Math.max(0, Math.round((impRatio / 2.0) * 100)));

  // 5. Classify Volatility State
  const bwRatio = curBandwidth / avgBandwidth;
  const atrRatio = curAtr / avgAtr20;

  let state: MarketVolatilityState = 'RANGING';
  let explanation = 'Market is consolidated within standard statistical bands.';

  if (bwRatio >= 1.25 && impulseStrength >= 65) {
    state = 'EXPLOSIVE';
    explanation = 'Extreme structural expansion detected. High risk of slippage.';
  } else if (atrRatio > 1.05 && bwRatio > 1.05) {
    state = 'EXPANDING';
    explanation = 'Volatility is increasing as trading ranges widen.';
  } else if (atrRatio < 0.95 && bwRatio < 0.95) {
    state = 'CONTRACTING';
    explanation = 'Bollinger Squeeze detected. Low volatility consolidation preceding potential breakout.';
  } else if (momentumScore >= 60 && volatilityScore >= 40) {
    state = 'TRENDING';
    explanation = 'Directional momentum verified with average or expanding volatility.';
  }

  // 6. Calculate Confidence (0 - 100%)
  // Component 1: Volume Support (30%)
  const volumes = candles.map((c) => c.volume || 100);
  const avgVolume20 = calculateSMA(volumes, 20)[t] || 100;
  const volRatioMetric = currentCandle.volume ? currentCandle.volume / avgVolume20 : 1.0;
  let comp1 = 15;
  if ((state === 'EXPLOSIVE' || state === 'EXPANDING') && volRatioMetric > 1.2) {
    comp1 = 30;
  } else if (state === 'RANGING' && volRatioMetric < 1.0) {
    comp1 = 30;
  } else if (volRatioMetric > 0.9 && volRatioMetric < 1.1) {
    comp1 = 20;
  }

  // Component 2: Indicator Concordance (40%)
  // Same sign of slope between Bollinger bandwidth and ATR
  const bwSlope = curBandwidth - (bandwidths[t - 1] || 0);
  const atrSlope = curAtr - (atr[t - 1] || 0);
  const comp2 = (bwSlope * atrSlope >= 0) ? 40 : 15;

  // Component 3: Data Density (30%)
  const comp3 = Math.min(30, (len / 100) * 30);

  const confidence = Math.min(100, Math.max(20, Math.round(comp1 + comp2 + comp3)));

  return {
    state,
    volatilityScore,
    momentumScore,
    impulseStrength,
    confidence,
    explanation,
  };
}
