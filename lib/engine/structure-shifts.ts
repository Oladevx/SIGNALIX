import { Candle } from '../strategies/types';
import { SwingPoint } from './indicators';

export interface StructureShift {
  time: number;
  index: number;
  type: 'BULLISH_BOS' | 'BEARISH_BOS' | 'BULLISH_CHOCH' | 'BEARISH_CHOCH';
  price: number;
  levelBroken: number;
  isConfirmed: boolean;
}

/**
 * Chronologically detects Break of Structure (BOS) and Change of Character (CHOCH).
 * Filters out false breakouts by requiring a candle body close past the swing level.
 */
export function detectStructureShifts(candles: Candle[], swings: SwingPoint[]): StructureShift[] {
  const shifts: StructureShift[] = [];
  if (candles.length < 5 || swings.length === 0) return [];

  // Track active swing points and their broken status
  interface ActiveSwing extends SwingPoint {
    broken: boolean;
  }

  const activeHighs: ActiveSwing[] = swings
    .filter((s) => s.type === 'HIGH')
    .map((s) => ({ ...s, broken: false }));

  const activeLows: ActiveSwing[] = swings
    .filter((s) => s.type === 'LOW')
    .map((s) => ({ ...s, broken: false }));

  let currentTrend: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';

  // Walk chronologically starting after the first few candles
  for (let i = 2; i < candles.length; i++) {
    const c = candles[i];
    const prevC = candles[i - 1];

    // Find confirmed swing points formed up to candle i-2 (avoiding future leakage)
    const availableHighs = activeHighs.filter((h) => h.index <= i - 2 && !h.broken);
    const availableLows = activeLows.filter((l) => l.index <= i - 2 && !l.broken);

    const activeHigh = availableHighs[availableHighs.length - 1];
    const activeLow = availableLows[availableLows.length - 1];

    // 1. Bullish breakout detection (Body close above the active swing high)
    if (activeHigh && c.close > activeHigh.price && prevC.close <= activeHigh.price) {
      const isChoch = currentTrend === 'BEARISH';
      const shiftType = isChoch ? 'BULLISH_CHOCH' : 'BULLISH_BOS';

      shifts.push({
        time: c.time,
        index: i,
        type: shiftType,
        price: c.close,
        levelBroken: activeHigh.price,
        isConfirmed: true,
      });

      // Mark broken
      activeHigh.broken = true;
      currentTrend = 'BULLISH';
    }

    // 2. Bearish breakout detection (Body close below the active swing low)
    if (activeLow && c.close < activeLow.price && prevC.close >= activeLow.price) {
      const isChoch = currentTrend === 'BULLISH';
      const shiftType = isChoch ? 'BEARISH_CHOCH' : 'BEARISH_BOS';

      shifts.push({
        time: c.time,
        index: i,
        type: shiftType,
        price: c.close,
        levelBroken: activeLow.price,
        isConfirmed: true,
      });

      // Mark broken
      activeLow.broken = true;
      currentTrend = 'BEARISH';
    }
  }

  return shifts;
}
