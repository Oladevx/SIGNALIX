import { Candle, Signal } from './types';
import { detectOrderBlocks } from '../engine/order-blocks';

/**
 * Strategy 1: ICT Order Blocks
 * Integrates with the Institutional Order Block Engine.
 * Scans for Accumulation/Distribution blocks and triggers trade setups on zone retests.
 */
export function orderBlocks(candles: Candle[]): Signal[] {
  const signals: Signal[] = [];
  const obList = detectOrderBlocks(candles);

  for (const ob of obList) {
    // Check subsequent candles after departure phase (creation index + 4)
    for (let j = ob.candleIndex + 4; j < candles.length; j++) {
      const c = candles[j];
      const prevC = candles[j - 1];

      let touches = false;
      let prevTouches = false;

      if (ob.type === 'BULLISH') {
        touches = c.low <= ob.top && c.close >= ob.sl;
        prevTouches = prevC ? prevC.low <= ob.top : false;
      } else {
        touches = c.high >= ob.bottom && c.close <= ob.sl;
        prevTouches = prevC ? prevC.high >= ob.bottom : false;
      }

      // Trigger signal on the first bar of a retest touch (zone entry)
      if (touches && !prevTouches) {
        // Only trade fresh or highly active zones (retest count <= 2)
        const currentRetestCount = ob.retestCount;
        if (currentRetestCount <= 2) {
          signals.push({
            id: `${ob.id}-retest-${j}`,
            strategy: 'ICT Order Blocks',
            type: ob.type === 'BULLISH' ? 'BUY' : 'SELL',
            entry: ob.entry,
            tp: ob.tp,
            sl: ob.sl,
            rrRatio: Math.abs(ob.tp - ob.entry) / Math.max(0.00001, Math.abs(ob.entry - ob.sl)),
            confidence: ob.score,
            candleIndex: j,
            timestamp: c.time,
          });
        }
      }
    }
  }

  return signals;
}
