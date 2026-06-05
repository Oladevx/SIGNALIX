import { Candle, Signal } from './types';
import { calculateATR } from './types';

function getKeyLevelThresholds(price: number) {
  if (price < 2.0) {
    return { grid: 0.0050, threshold: 0.0005 }; // Forex EUR/USD: 5 pips = 0.0005
  }
  if (price < 20.0) {
    return { grid: 0.5, threshold: 0.05 };
  }
  if (price < 200.0) {
    return { grid: 5.0, threshold: 0.5 };
  }
  return { grid: 50.0, threshold: 5.0 }; // Volatility indices, crypto, etc.
}

/**
 * Score a signal's confluence based on 7 filters.
 * Returns the final score, the calculated tier, and an array of active confluence factors.
 */
export function scoreConfluence(
  signal: Signal,
  candles: Candle[],
  allStrategyResults: Signal[],
  timeframe: string,
  sessionTime: number
): {
  confluenceScore: number;
  tier: 'ELITE' | 'STRONG' | 'FILTERED';
  confluenceFactors: string[];
} {
  let score = 0;
  const factors: string[] = [];
  const idx = signal.candleIndex;

  if (idx < 0 || idx >= candles.length) {
    return { confluenceScore: 0, tier: 'FILTERED', confluenceFactors: [] };
  }

  // --- Filter 1: Multi-Strategy Agreement (+25) ---
  // If there are 2+ signals within 5 candles of the same direction
  const nearbyMatches = allStrategyResults.filter(
    (s) =>
      s.id !== signal.id &&
      s.type === signal.type &&
      Math.abs(s.candleIndex - idx) <= 5
  );
  if (nearbyMatches.length > 0) {
    score += 25;
    factors.push('2+ strategies agree');
  }

  // --- Filter 2: HTF Bias (+20) ---
  // Determine trend from candles[idx-30..idx] slope
  const startIdx = Math.max(0, idx - 30);
  if (idx > startIdx) {
    const isBullishHTF = candles[idx].close > candles[startIdx].close;
    const matchesBias =
      (signal.type === 'BUY' && isBullishHTF) ||
      (signal.type === 'SELL' && !isBullishHTF);

    if (matchesBias) {
      score += 20;
      factors.push('HTF aligned');
    }
  }

  // --- Filter 3: Key Level (+15) ---
  // Check if entry price is within 5 pips of round number, or 20-candle high/low
  const { grid, threshold } = getKeyLevelThresholds(signal.entry);
  
  // 3a. Round number check
  const remainder = signal.entry % grid;
  const distToRoundNum = Math.min(remainder, grid - remainder);
  const isRoundNum = distToRoundNum <= threshold;

  // 3b. Highest high of last 20 candles
  let isRecentHigh = false;
  const start20 = Math.max(0, idx - 20);
  if (idx > start20) {
    const high20 = Math.max(...candles.slice(start20, idx).map((c) => c.high));
    isRecentHigh = Math.abs(signal.entry - high20) <= threshold;
  }

  // 3c. Lowest low of last 20 candles
  let isRecentLow = false;
  if (idx > start20) {
    const low20 = Math.min(...candles.slice(start20, idx).map((c) => c.low));
    isRecentLow = Math.abs(signal.entry - low20) <= threshold;
  }

  if (isRoundNum || isRecentHigh || isRecentLow) {
    score += 15;
    factors.push('Key level support/resistance');
  }

  // --- Filter 4: Candle Pattern (+15) ---
  // Pin bar (wick > 2x body), Engulfing (body > previous body), or inside bar breakout
  const c = candles[idx];
  const range = c.high - c.low;
  const body = Math.abs(c.close - c.open);
  
  let isPinBar = false;
  if (body > 0) {
    const wick = range - body;
    isPinBar = wick > 2 * body;
  }

  let isEngulfing = false;
  if (idx > 0) {
    const prevC = candles[idx - 1];
    const prevBody = Math.abs(prevC.close - prevC.open);
    isEngulfing = body > prevBody && 
                  ((signal.type === 'BUY' && c.close > c.open) || 
                   (signal.type === 'SELL' && c.close < c.open));
  }

  let isInsideBarBreakout = false;
  if (idx > 1) {
    const prevC = candles[idx - 1];
    const priorC = candles[idx - 2];
    const isInside = prevC.high < priorC.high && prevC.low > priorC.low;
    const brokeOut = (signal.type === 'BUY' && c.close > prevC.high) ||
                     (signal.type === 'SELL' && c.close < prevC.low);
    isInsideBarBreakout = isInside && brokeOut;
  }

  if (isPinBar || isEngulfing || isInsideBarBreakout) {
    score += 15;
    factors.push('Candle pattern confirmation');
  }

  // --- Filter 5: RR Quality (+10) ---
  if (signal.rrRatio >= 2.0) {
    score += 10;
    factors.push('High risk-reward ratio');
  } else if (signal.rrRatio >= 1.5) {
    score += 5;
    factors.push('Moderate risk-reward ratio');
  }

  // --- Filter 6: Session Filter (+10) ---
  // London: 08:00-12:00 UTC, New York: 13:00-17:00 UTC
  const date = new Date(sessionTime * 1000);
  const hours = date.getUTCHours();
  const isLondon = hours >= 8 && hours < 12;
  const isNewYork = hours >= 13 && hours < 17;

  if (isLondon) {
    score += 10;
    factors.push('London session');
  } else if (isNewYork) {
    score += 10;
    factors.push('New York session');
  }

  // --- Filter 7: Volatility Check (+5) ---
  const atr = calculateATR(candles, 14);
  const currentAtr = atr[idx];
  if (!isNaN(currentAtr)) {
    const isForex = signal.entry < 2.0;
    const isValidVolatility = isForex
      ? currentAtr >= 0.0005 && currentAtr <= 0.0050
      : currentAtr >= 0.5 && currentAtr <= 50.0;

    if (isValidVolatility) {
      score += 5;
      factors.push('Healthy volatility');
    }
  }

  // --- Determine Tier ---
  let tier: 'ELITE' | 'STRONG' | 'FILTERED' = 'FILTERED';
  if (score >= 75) {
    tier = 'ELITE';
  } else if (score >= 50) {
    tier = 'STRONG';
  }

  return {
    confluenceScore: score,
    tier,
    confluenceFactors: factors,
  };
}
