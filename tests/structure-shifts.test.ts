import { Candle, Signal } from '../lib/strategies/types';
import { detectSwings } from '../lib/engine/market-structure';
import { detectStructureShifts } from '../lib/engine/structure-shifts';
import { evaluateTradeSetup } from '../lib/engine/rejection-engine';

// Helper to generate basic candles
function makeCandle(time: number, open: number, high: number, low: number, close: number): Candle {
  return { time, open, high, low, close, volume: 100 };
}

// Assert helper
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ Passed: ${message}`);
  }
}

console.log('====================================================');
console.log('THORIX ALPHA: RUNNING STRUCTURE SHIFTS TESTS');
console.log('====================================================\n');

// Test 1: Bullish BOS & False Breakout Filtering
(function testBullishBOSAndFalseBreakout() {
  const candles: Candle[] = [
    makeCandle(1000, 50, 52, 48, 51),
    makeCandle(2000, 51, 53, 49, 50),
    makeCandle(3000, 50, 60, 48, 52), // Swing High at 60 (index 2)
    makeCandle(4000, 52, 54, 50, 51),
    makeCandle(5000, 51, 53, 49, 50), // Confirms swing high at index 2 (needs 2 bars right)
    
    // False Breakout (Wick crosses 60, but body closes at 58)
    makeCandle(6000, 50, 62, 48, 58),
    
    // Confirmed Breakout (Body closes at 65)
    makeCandle(7000, 58, 68, 57, 65),
  ];

  const swings = detectSwings(candles, 2, 2);
  const shifts = detectStructureShifts(candles, swings);

  // Swing points should have detected the Swing High at index 2
  assert(swings.some(s => s.index === 2 && s.type === 'HIGH' && s.price === 60), 'Should detect Swing High at 60');

  // Shifts should NOT contain a break at index 5 (wick cross, close inside)
  const falseBreak = shifts.find(s => s.index === 5);
  assert(!falseBreak, 'Wick-only cross at index 5 should NOT trigger BOS (False Breakout Filter)');

  // Shifts should contain a confirmed breakout at index 6
  const confirmedBreak = shifts.find(s => s.index === 6);
  assert(!!confirmedBreak && confirmedBreak.type === 'BULLISH_BOS', 'Body close at index 6 should trigger BULLISH_BOS');
})();

// Test 2: Trend Reversal (CHOCH) Detection
(function testCHOCH() {
  // Setup a bearish environment first
  const candles: Candle[] = [
    makeCandle(1000, 105, 107, 103, 105), // index 0
    makeCandle(2000, 105, 107, 103, 105), // index 1
    makeCandle(3000, 100, 102, 95, 96),   // Swing Low at 95 (index 2)
    makeCandle(4000, 96, 98, 96, 97),     // index 3
    makeCandle(5000, 97, 99, 97, 98),     // index 4 (Confirms swing low at index 2)
    
    // Bearish BOS (breaks swing low at 95, closes at 92)
    makeCandle(6000, 98, 98, 90, 92),     // Trend becomes BEARISH (index 5)
    makeCandle(7000, 92, 94, 91, 93),     // index 6
    makeCandle(8000, 93, 100, 92, 97),    // Swing High at 98 (index 7)
    makeCandle(9000, 97, 97, 94, 95),     // index 8
    makeCandle(10000, 95, 96, 93, 94),    // index 9 (Confirms swing high at index 7)
    
    // Bullish CHOCH (breaks swing high at 98 in BEARISH trend, closes at 102)
    makeCandle(11000, 94, 105, 93, 102),  // Reversal CHOCH (index 10)
  ];

  const swings = detectSwings(candles, 2, 2);
  const shifts = detectStructureShifts(candles, swings);

  // Should have Bearish BOS at index 5
  const bearishBos = shifts.find(s => s.index === 5 && s.type === 'BEARISH_BOS');
  assert(!!bearishBos, 'Should detect BEARISH_BOS at index 5');

  // Should have Bullish CHOCH at index 10
  const bullishChoch = shifts.find(s => s.index === 10 && s.type === 'BULLISH_CHOCH');
  assert(!!bullishChoch, 'Should detect BULLISH_CHOCH at index 10 (trend reversal)');
})();

// Test 3: Score Confluence Integration (+15 bonus points)
(function testScoringConfluence() {
  // Generate a structure with a confirmed BOS
  const candles: Candle[] = [
    makeCandle(1000, 50, 52, 48, 51),
    makeCandle(2000, 51, 53, 49, 50),
    makeCandle(3000, 50, 60, 48, 52), // Swing High at 60 (index 2)
    makeCandle(4000, 52, 54, 50, 51),
    makeCandle(5000, 51, 53, 49, 50), // Confirms swing high
    makeCandle(6000, 50, 68, 48, 65), // Confirmed BOS at index 5
    makeCandle(7000, 65, 67, 63, 64),
    makeCandle(8000, 64, 66, 62, 63),
  ];

  // We need enough candles to satisfy indicators lookback
  const paddedCandles: Candle[] = [];
  for (let i = 0; i < 60; i++) {
    paddedCandles.push(makeCandle(i * 1000, 50, 51, 49, 50));
  }
  // Append our swing structures
  candles.forEach((c, idx) => {
    c.time = (60 + idx) * 1000;
    paddedCandles.push(c);
  });

  const mockSetup: Signal = {
    id: 'test-confluence-setup',
    strategy: 'ICT Order Blocks',
    type: 'BUY',
    entry: 62,
    tp: 72,
    sl: 58, // RR = 2.5
    rrRatio: 2.5,
    confidence: 85,
    candleIndex: paddedCandles.length - 1,
    timestamp: Math.floor(Date.now() / 1000),
  };

  const result = evaluateTradeSetup(mockSetup, paddedCandles);

  // Verify that Structure Shift confluence bonus was applied
  const expectedBOSMax = result.confluenceIQ?.factors.find(f => f.name === 'Structure Shift')?.maxScore || 20;
  const bosBonus = result.penalties.find(p => p.factor === 'Structure Shift');
  assert(!!bosBonus && bosBonus.deduction === -expectedBOSMax, `Should award -${expectedBOSMax} deduction (bonus) for Structure Shift`);

  // Verify score is clamped to 100 max
  assert(result.score <= 100, 'Final setup score must be clamped to 100 max');
})();

console.log('\n====================================================');
console.log('✓ ALL STRUCTURE SHIFTS TESTS PASSED');
console.log('====================================================');
