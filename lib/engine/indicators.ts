import { Candle } from '../strategies/types';
import { calculateATR } from '../strategies/types';
import { detectStructureShifts, StructureShift } from './structure-shifts';

export interface SwingPoint {
  index: number;
  price: number;
  type: 'HIGH' | 'LOW';
  time: number;
}

export interface MarketStructure {
  trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  lastBOSIndex: number | null;
  lastCHoCHIndex: number | null;
  lastSwingHigh: SwingPoint | null;
  lastSwingLow: SwingPoint | null;
  dealingRange: {
    high: number;
    low: number;
    equilibrium: number;
    currentPosition: number; // 0 to 1
    zone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM';
  } | null;
  shifts: StructureShift[];
}

export interface FVGZone {
  index: number;
  type: 'BULLISH' | 'BEARISH';
  gapTop: number;
  gapBottom: number;
  time: number;
}

/**
 * Identify Swing Highs and Swing Lows using a standard 2-bar left and 2-bar right window.
 */
export function findSwings(candles: Candle[]): SwingPoint[] {
  const swings: SwingPoint[] = [];
  const len = candles.length;

  for (let i = 2; i < len - 2; i++) {
    const current = candles[i];
    
    // Swing High
    if (
      current.high > candles[i - 1].high &&
      current.high > candles[i - 2].high &&
      current.high > candles[i + 1].high &&
      current.high > candles[i + 2].high
    ) {
      swings.push({
        index: i,
        price: current.high,
        type: 'HIGH',
        time: current.time,
      });
    }

    // Swing Low
    if (
      current.low < candles[i - 1].low &&
      current.low < candles[i - 2].low &&
      current.low < candles[i + 1].low &&
      current.low < candles[i + 2].low
    ) {
      swings.push({
        index: i,
        price: current.low,
        type: 'LOW',
        time: current.time,
      });
    }
  }

  return swings;
}

/**
 * Calculate Market Structure (BOS, CHoCH, Trend Bias, and Dealing Range)
 */
export function calculateMarketStructure(candles: Candle[], swings: SwingPoint[]): MarketStructure {
  let trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
  let lastBOSIndex: number | null = null;
  let lastCHoCHIndex: number | null = null;

  let lastHigh: SwingPoint | null = null;
  let lastLow: SwingPoint | null = null;

  // We walk through the candles chronologically to build structure state dynamically
  const len = candles.length;
  if (len === 0) {
    return {
      trend: 'NEUTRAL',
      lastBOSIndex: null,
      lastCHoCHIndex: null,
      lastSwingHigh: null,
      lastSwingLow: null,
      dealingRange: null,
      shifts: [],
    };
  }

  // Detect structure shifts (BOS and CHOCH)
  const shifts = detectStructureShifts(candles, swings);

  // Set the latest indices for BOS and CHOCH from the detected shifts list
  const confirmedBOS = shifts.filter((s) => s.type.endsWith('_BOS'));
  const confirmedCHOCH = shifts.filter((s) => s.type.endsWith('_CHOCH'));

  if (confirmedBOS.length > 0) {
    lastBOSIndex = confirmedBOS[confirmedBOS.length - 1].index;
  }
  if (confirmedCHOCH.length > 0) {
    lastCHoCHIndex = confirmedCHOCH[confirmedCHOCH.length - 1].index;
  }

  // Helper arrays for active swings at any given time
  const swingHighs: SwingPoint[] = swings.filter((s) => s.type === 'HIGH');
  const swingLows: SwingPoint[] = swings.filter((s) => s.type === 'LOW');

  // Find the latest active swing points before the end of the data
  lastHigh = swingHighs.length > 0 ? swingHighs[swingHighs.length - 1] : null;
  lastLow = swingLows.length > 0 ? swingLows[swingLows.length - 1] : null;

  // Set current trend bias based on the latest shift type
  if (shifts.length > 0) {
    const latestShift = shifts[shifts.length - 1];
    trend = latestShift.type.startsWith('BULLISH') ? 'BULLISH' : 'BEARISH';
  }

  // Calculate Dealing Range based on the last confirmed Swing High and Low
  let dealingRange: MarketStructure['dealingRange'] = null;
  if (lastHigh && lastLow) {
    const high = lastHigh.price;
    const low = lastLow.price;
    const currentPrice = candles[len - 1].close;
    const range = high - low;
    const equilibrium = low + range * 0.5;
    const currentPosition = range > 0 ? (currentPrice - low) / range : 0.5;

    let zone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM' = 'EQUILIBRIUM';
    if (currentPosition > 0.52) {
      zone = 'PREMIUM';
    } else if (currentPosition < 0.48) {
      zone = 'DISCOUNT';
    }

    dealingRange = {
      high,
      low,
      equilibrium,
      currentPosition,
      zone,
    };
  }

  return {
    trend,
    lastBOSIndex,
    lastCHoCHIndex,
    lastSwingHigh: lastHigh,
    lastSwingLow: lastLow,
    dealingRange,
    shifts,
  };
}

/**
 * Scan for Fair Value Gaps (FVG) in the last N candles.
 */
export function findFairValueGaps(candles: Candle[], lookback: number = 20): FVGZone[] {
  const fvgs: FVGZone[] = [];
  const len = candles.length;
  const start = Math.max(2, len - lookback);

  for (let i = start; i < len; i++) {
    const cPrev2 = candles[i - 2];
    const cPrev1 = candles[i - 1];
    const cCurr = candles[i];

    // Bullish FVG: Low of current candle is greater than the High of two candles ago
    // Also ensures the middle candle is a bullish expansion
    if (cCurr.low > cPrev2.high && cPrev1.close > cPrev1.open) {
      fvgs.push({
        index: i - 1,
        type: 'BULLISH',
        gapBottom: cPrev2.high,
        gapTop: cCurr.low,
        time: cPrev1.time,
      });
    }

    // Bearish FVG: High of current candle is less than the Low of two candles ago
    // Also ensures the middle candle is a bearish expansion
    if (cCurr.high < cPrev2.low && cPrev1.close < cPrev1.open) {
      fvgs.push({
        index: i - 1,
        type: 'BEARISH',
        gapBottom: cCurr.high,
        gapTop: cPrev2.low,
        time: cPrev1.time,
      });
    }
  }

  return fvgs;
}

/**
 * Detect if a Liquidity Sweep occurred recently.
 * A Bullish Sweep: Price sweeps below a recent Swing Low but closes back above it.
 * A Bearish Sweep: Price sweeps above a recent Swing High but closes back below it.
 */
export function detectLiquiditySweeps(
  candles: Candle[],
  swings: SwingPoint[],
  lookback: number = 10
): { type: 'BULLISH' | 'BEARISH'; index: number; sweptPrice: number; time: number }[] {
  const sweeps: { type: 'BULLISH' | 'BEARISH'; index: number; sweptPrice: number; time: number }[] = [];
  const len = candles.length;
  if (len < 3) return [];

  const start = Math.max(0, len - lookback);

  for (let i = start; i < len; i++) {
    const c = candles[i];
    
    // 1. Check for Bullish Liquidity Sweep (Sweeping Lows)
    // Find swing lows that occurred before candle i, and lookback up to 35 candles before that
    const recentLows = swings.filter(
      (s) => s.type === 'LOW' && s.index < i && s.index >= i - 35
    );

    for (const swingLow of recentLows) {
      // Sweep condition: candle low breaks swing low, but candle close stays above swing low
      if (c.low < swingLow.price && c.close > swingLow.price) {
        sweeps.push({
          type: 'BULLISH',
          index: i,
          sweptPrice: swingLow.price,
          time: c.time,
        });
        break; // Only capture one sweep per candle
      }
    }

    // 2. Check for Bearish Liquidity Sweep (Sweeping Highs)
    const recentHighs = swings.filter(
      (s) => s.type === 'HIGH' && s.index < i && s.index >= i - 35
    );

    for (const swingHigh of recentHighs) {
      // Sweep condition: candle high breaks swing high, but candle close stays below swing high
      if (c.high > swingHigh.price && c.close < swingHigh.price) {
        sweeps.push({
          type: 'BEARISH',
          index: i,
          sweptPrice: swingHigh.price,
          time: c.time,
        });
        break;
      }
    }
  }

  return sweeps;
}

/**
 * Scan the last N candles (default 15) to see if a Break of Structure in the setup direction has occurred.
 */
export function checkRecentBOS(
  candles: Candle[],
  swings: SwingPoint[],
  direction: 'BUY' | 'SELL',
  lookback: number = 15
): boolean {
  const len = candles.length;
  if (len < 3) return false;
  const start = Math.max(0, len - lookback);

  if (direction === 'BUY') {
    const swingHighs = swings.filter((s) => s.type === 'HIGH');
    if (swingHighs.length === 0) return false;

    for (let i = start; i < len; i++) {
      const activeSwingsBeforeI = swingHighs.filter((s) => s.index < i - 1);
      if (activeSwingsBeforeI.length === 0) continue;
      const latestSwingBeforeI = activeSwingsBeforeI[activeSwingsBeforeI.length - 1];
      if (candles[i].close > latestSwingBeforeI.price && candles[i - 1].close <= latestSwingBeforeI.price) {
        return true;
      }
    }
  } else {
    const swingLows = swings.filter((s) => s.type === 'LOW');
    if (swingLows.length === 0) return false;

    for (let i = start; i < len; i++) {
      const activeSwingsBeforeI = swingLows.filter((s) => s.index < i - 1);
      if (activeSwingsBeforeI.length === 0) continue;
      const latestSwingBeforeI = activeSwingsBeforeI[activeSwingsBeforeI.length - 1];
      if (candles[i].close < latestSwingBeforeI.price && candles[i - 1].close >= latestSwingBeforeI.price) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Compare execution timeframe setup direction against higher timeframe (HTF) 50 SMA trend slope.
 */
export function checkHTFTrendAlignment(
  candles: Candle[],
  direction: 'BUY' | 'SELL'
): boolean {
  const len = candles.length;
  if (len < 65) return true; // Not enough history to verify HTF trend; default to aligned

  let sumCurrent = 0;
  for (let i = len - 50; i < len; i++) {
    sumCurrent += candles[i].close;
  }
  const smaCurrent = sumCurrent / 50;

  let sumPrev = 0;
  for (let i = len - 65; i < len - 15; i++) {
    sumPrev += candles[i].close;
  }
  const smaPrev = sumPrev / 50;

  const isSmaBullish = smaCurrent > smaPrev;
  return direction === 'BUY' ? isSmaBullish : !isSmaBullish;
}

/**
 * Check if market structure is strong (true) or weak (false).
 * Structure is considered weak if market trend is neutral or range is extremely compressed compared to ATR.
 */
export function checkStructureStrength(
  candles: Candle[],
  swings: SwingPoint[],
  marketStructureTrend: string
): boolean {
  const len = candles.length;
  if (len < 20) return false;

  if (marketStructureTrend === 'NEUTRAL') {
    return false; // Lacks directional movement
  }

  const swingHighs = swings.filter((s) => s.type === 'HIGH');
  const swingLows = swings.filter((s) => s.type === 'LOW');
  if (swingHighs.length === 0 || swingLows.length === 0) return false;

  const lastHigh = swingHighs[swingHighs.length - 1].price;
  const lastLow = swingLows[swingLows.length - 1].price;
  const range = lastHigh - lastLow;

  const atrArray = calculateATR(candles, 14);
  const currentAtr = atrArray[atrArray.length - 1];
  if (isNaN(currentAtr) || currentAtr === 0) return true;

  // Weak if dealing range size is smaller than 1.5x ATR
  if (range < 1.5 * currentAtr) {
    return false;
  }

  return true;
}
