import { Candle, calculateATR } from '../strategies/types';

export interface SwingPoint {
  index: number;
  price: number;
  type: 'HIGH' | 'LOW';
  time: number;
}

export type SwingLabel = 'HH' | 'LH' | 'HL' | 'LL';

export interface LabeledSwingPoint extends SwingPoint {
  label: SwingLabel;
}

export interface StructureMap {
  highs: LabeledSwingPoint[];
  lows: LabeledSwingPoint[];
  currentRange: {
    high: number;
    low: number;
    equilibrium: number;
    zone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM';
  } | null;
}

export interface MarketStructureAnalysis {
  trend: 'BULLISH' | 'BEARISH' | 'RANGING';
  strength: number;      // 0 - 100
  confidence: number;    // 0 - 100
  swings: LabeledSwingPoint[];
  structureMap: StructureMap;
}

/**
 * Identify swing highs and swing lows using a rolling window.
 * A Swing High is a candle high higher than all highs in the [left, right] window.
 * A Swing Low is a candle low lower than all lows in the [left, right] window.
 */
export function detectSwings(
  candles: Candle[],
  leftWindow: number = 2,
  rightWindow: number = 2
): SwingPoint[] {
  const swings: SwingPoint[] = [];
  const len = candles.length;

  for (let i = leftWindow; i < len - rightWindow; i++) {
    const current = candles[i];

    // Check for Swing High
    let isSwingHigh = true;
    for (let j = i - leftWindow; j <= i + rightWindow; j++) {
      if (j === i) continue;
      if (candles[j].high >= current.high) {
        isSwingHigh = false;
        break;
      }
    }

    if (isSwingHigh) {
      swings.push({
        index: i,
        price: current.high,
        type: 'HIGH',
        time: current.time,
      });
    }

    // Check for Swing Low
    let isSwingLow = true;
    for (let j = i - leftWindow; j <= i + rightWindow; j++) {
      if (j === i) continue;
      if (candles[j].low <= current.low) {
        isSwingLow = false;
        break;
      }
    }

    if (isSwingLow) {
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
 * Chronologically labels swing points as Higher High (HH), Lower High (LH),
 * Higher Low (HL), or Lower Low (LL).
 */
export function labelSwings(swings: SwingPoint[]): LabeledSwingPoint[] {
  const labeled: LabeledSwingPoint[] = [];
  let lastHigh: SwingPoint | null = null;
  let lastLow: SwingPoint | null = null;

  for (const swing of swings) {
    if (swing.type === 'HIGH') {
      let label: SwingLabel = 'HH';
      if (lastHigh) {
        label = swing.price > lastHigh.price ? 'HH' : 'LH';
      }
      labeled.push({ ...swing, label });
      lastHigh = swing;
    } else {
      let label: SwingLabel = 'LL';
      if (lastLow) {
        label = swing.price > lastLow.price ? 'HL' : 'LL';
      }
      labeled.push({ ...swing, label });
      lastLow = swing;
    }
  }

  return labeled;
}

/**
 * Classifies the trend based on the sequence of recent swing points.
 */
export function determineTrend(swings: LabeledSwingPoint[]): 'BULLISH' | 'BEARISH' | 'RANGING' {
  if (swings.length < 4) {
    return 'RANGING';
  }

  // Slice last 6 swings to get current state
  const recentSwings = swings.slice(-6);
  const highs = recentSwings.filter((s) => s.type === 'HIGH');
  const lows = recentSwings.filter((s) => s.type === 'LOW');

  if (highs.length === 0 || lows.length === 0) {
    return 'RANGING';
  }

  let hhCount = highs.filter((h) => h.label === 'HH').length;
  let lhCount = highs.filter((h) => h.label === 'LH').length;
  let hlCount = lows.filter((l) => l.label === 'HL').length;
  let llCount = lows.filter((l) => l.label === 'LL').length;

  const hhRatio = hhCount / highs.length;
  const lhRatio = lhCount / highs.length;
  const hlRatio = hlCount / lows.length;
  const llRatio = llCount / lows.length;

  // Bullish: Clean Higher Highs and Higher Lows
  if (hhRatio >= 0.5 && hlRatio >= 0.5) {
    return 'BULLISH';
  }

  // Bearish: Clean Lower Highs and Lower Lows
  if (lhRatio >= 0.5 && llRatio >= 0.5) {
    return 'BEARISH';
  }

  return 'RANGING';
}

/**
 * Measures the trend's strength (0 - 100%).
 */
export function calculateStructureStrength(
  candles: Candle[],
  swings: LabeledSwingPoint[],
  trend: 'BULLISH' | 'BEARISH' | 'RANGING'
): number {
  if (swings.length === 0) return 0;

  const lookback = 4;
  const highs = swings.filter((s) => s.type === 'HIGH').slice(-lookback);
  const lows = swings.filter((s) => s.type === 'LOW').slice(-lookback);

  if (trend === 'BULLISH') {
    const hhCount = highs.filter((h) => h.label === 'HH').length;
    const hlCount = lows.filter((l) => l.label === 'HL').length;
    const highScore = highs.length > 0 ? (hhCount / highs.length) * 50 : 0;
    const lowScore = lows.length > 0 ? (hlCount / lows.length) * 50 : 0;
    return Math.round(highScore + lowScore);
  }

  if (trend === 'BEARISH') {
    const lhCount = highs.filter((h) => h.label === 'LH').length;
    const llCount = lows.filter((l) => l.label === 'LL').length;
    const highScore = highs.length > 0 ? (lhCount / highs.length) * 50 : 0;
    const lowScore = lows.length > 0 ? (llCount / lows.length) * 50 : 0;
    return Math.round(highScore + lowScore);
  }

  // Ranging: evaluate range height relative to ATR
  const atrArray = calculateATR(candles, 14);
  const currentAtr = atrArray[atrArray.length - 1];
  if (isNaN(currentAtr) || currentAtr === 0) return 50;

  const recentSwings = swings.slice(-8);
  const highPrices = recentSwings.filter((s) => s.type === 'HIGH').map((s) => s.price);
  const lowPrices = recentSwings.filter((s) => s.type === 'LOW').map((s) => s.price);

  if (highPrices.length === 0 || lowPrices.length === 0) return 50;

  const maxHigh = Math.max(...highPrices);
  const minLow = Math.min(...lowPrices);
  const range = maxHigh - minLow;
  const atrRatio = range / currentAtr;

  // Scale: ratio of 10x ATR is 100 strength, 0x is 0
  const strength = Math.min(100, Math.max(0, (atrRatio / 10) * 100));
  return Math.round(strength);
}

/**
 * Calculates trend classification confidence (0 - 100%).
 */
export function calculateConfidence(
  candles: Candle[],
  swings: LabeledSwingPoint[],
  trend: 'BULLISH' | 'BEARISH' | 'RANGING'
): number {
  // Component 1: Swing Density (30%)
  const densityScore = Math.min(30, (swings.length / 6) * 30);

  // Component 2: Trend Continuity (40%)
  let continuityScore = 0;
  const last8 = swings.slice(-8);
  if (trend === 'BULLISH') {
    const alignedHighs = last8.filter((s) => s.type === 'HIGH' && s.label === 'HH').length;
    const alignedLows = last8.filter((s) => s.type === 'LOW' && s.label === 'HL').length;
    const totalH = last8.filter((s) => s.type === 'HIGH').length;
    const totalL = last8.filter((s) => s.type === 'LOW').length;
    const hRatio = totalH > 0 ? alignedHighs / totalH : 0;
    const lRatio = totalL > 0 ? alignedLows / totalL : 0;
    continuityScore = ((hRatio + lRatio) / 2) * 40;
  } else if (trend === 'BEARISH') {
    const alignedHighs = last8.filter((s) => s.type === 'HIGH' && s.label === 'LH').length;
    const alignedLows = last8.filter((s) => s.type === 'LOW' && s.label === 'LL').length;
    const totalH = last8.filter((s) => s.type === 'HIGH').length;
    const totalL = last8.filter((s) => s.type === 'LOW').length;
    const hRatio = totalH > 0 ? alignedHighs / totalH : 0;
    const lRatio = totalL > 0 ? alignedLows / totalL : 0;
    continuityScore = ((hRatio + lRatio) / 2) * 40;
  } else {
    continuityScore = 25; // Ranging base continuity
  }

  // Component 3: Volatility Noise Ratio (30%)
  let noiseScore = 0;
  const atrArray = calculateATR(candles, 14);
  const currentAtr = atrArray[atrArray.length - 1];
  if (!isNaN(currentAtr) && currentAtr > 0 && last8.length >= 2) {
    let totalDistance = 0;
    let count = 0;
    for (let i = 1; i < last8.length; i++) {
      totalDistance += Math.abs(last8[i].price - last8[i - 1].price);
      count++;
    }
    const avgDistance = totalDistance / count;
    const ratio = avgDistance / currentAtr;
    // Ratio of 3x ATR awards full 30 points
    noiseScore = Math.min(30, (ratio / 3) * 30);
  } else {
    noiseScore = 15; // default fallback
  }

  return Math.round(densityScore + continuityScore + noiseScore);
}

/**
 * Maps swing points and current trading ranges.
 */
export function mapStructureLevels(candles: Candle[], swings: LabeledSwingPoint[]): StructureMap {
  const highs = swings.filter((s) => s.type === 'HIGH');
  const lows = swings.filter((s) => s.type === 'LOW');

  let currentRange: StructureMap['currentRange'] = null;
  if (highs.length > 0 && lows.length > 0) {
    const lastHigh = highs[highs.length - 1].price;
    const lastLow = lows[lows.length - 1].price;
    const range = lastHigh - lastLow;
    const equilibrium = lastLow + range * 0.5;

    const currentPrice = candles[candles.length - 1]?.close || equilibrium;
    const position = range > 0 ? (currentPrice - lastLow) / range : 0.5;

    let zone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM' = 'EQUILIBRIUM';
    if (position > 0.52) {
      zone = 'PREMIUM';
    } else if (position < 0.48) {
      zone = 'DISCOUNT';
    }

    currentRange = {
      high: lastHigh,
      low: lastLow,
      equilibrium,
      zone,
    };
  }

  return {
    highs,
    lows,
    currentRange,
  };
}

/**
 * Main entry point of the Synthetic Market Structure Engine.
 * Analyzes market structure from raw candles and returns trend, strength, confidence, and levels.
 */
export function analyzeSyntheticMarketStructure(candles: Candle[]): MarketStructureAnalysis {
  const rawSwings = detectSwings(candles, 2, 2);
  const swings = labelSwings(rawSwings);
  const trend = determineTrend(swings);
  const strength = calculateStructureStrength(candles, swings, trend);
  const confidence = calculateConfidence(candles, swings, trend);
  const structureMap = mapStructureLevels(candles, swings);

  return {
    trend,
    strength,
    confidence,
    swings,
    structureMap,
  };
}
