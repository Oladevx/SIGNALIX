import { Candle } from '../lib/strategies/types';
import { estimateSpikeProbability } from '../lib/engine/spike-engine';

// Assert helper
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ Passed: ${message}`);
  }
}

// Helper to make a candle
function makeCandle(time: number, open: number, high: number, low: number, close: number, volume = 100): Candle {
  return { time, open, high, low, close, volume };
}

console.log('====================================================');
console.log('THORIX ALPHA: RUNNING SPIKE PROBABILITY TESTS');
console.log('====================================================\n');

// Test 1: Standard Non-applicable index checks (e.g., Volatility 100 Index)
(function testNonApplicableInstrument() {
  const candles: Candle[] = [];
  for (let i = 0; i < 60; i++) {
    candles.push(makeCandle(i * 1000, 100, 101, 99, 100));
  }

  const result = estimateSpikeProbability(candles, 'R_100');
  assert(result.probability === 'LOW', `Should return LOW for normal indices, got: ${result.probability}`);
  assert(result.score === 0, `Should return 0 score for normal indices, got: ${result.score}`);
})();

// Test 2: Boom index spike probability calculation (proximity to Bullish OB)
(function testBoomSpikeProbability() {
  const candles: Candle[] = [];
  
  // 1. Generate padding candles to establish stable ATR and structures
  for (let i = 0; i < 40; i++) {
    candles.push(makeCandle(i * 1000, 100, 101, 99, 100));
  }

  // 2. Generate a Bullish OB structure
  // Red candle followed by strong upward departure
  candles.push(makeCandle(40000, 100, 101, 95, 96)); // index 40 (OB candidate)
  candles.push(makeCandle(41000, 96, 115, 96, 114, 300)); // index 41 (high volume, strong displacement)
  candles.push(makeCandle(42000, 114, 116, 113, 115, 200)); // index 42 (FVG open top is 113)

  // 3. Price drifts back down near the top of the OB (top of red candle is 100)
  for (let i = 43; i < 55; i++) {
    candles.push(makeCandle(i * 1000, 115 - (i - 42) * 1.2, 116, 114 - (i - 42) * 1.2, 115 - (i - 42) * 1.2));
  }
  
  // Last candle (index 54) close is around 100.6, which is very close to OB top boundary of 100.
  const result = estimateSpikeProbability(candles, 'BOOM1000');

  assert(result.score > 20, `Spike score should be elevated close to OB zone, got: ${result.score}`);
  assert(result.probability !== 'LOW', `Spike probability should not be LOW close to OB zone, got: ${result.probability}`);
  assert(result.targetPrice !== null, `Should identify target price level, got: ${result.targetPrice}`);
})();

// Test 3: Crash index spike probability calculation (proximity to Bearish OB)
(function testCrashSpikeProbability() {
  const candles: Candle[] = [];
  
  // 1. Generate padding candles
  for (let i = 0; i < 40; i++) {
    candles.push(makeCandle(i * 1000, 100, 101, 99, 100));
  }

  // 2. Generate a Bearish OB structure
  // Green candle followed by strong downward drop
  candles.push(makeCandle(40000, 100, 105, 99, 104)); // index 40 (OB candidate)
  candles.push(makeCandle(41000, 104, 104, 85, 86, 300)); // index 41 (strong displacement down)
  candles.push(makeCandle(42000, 86, 87, 84, 85, 200));

  // 3. Price drifts back up near the bottom of the OB (bottom of green candle is 99)
  for (let i = 43; i < 55; i++) {
    candles.push(makeCandle(i * 1000, 85 + (i - 42) * 1.1, 86 + (i - 42) * 1.1, 84, 85 + (i - 42) * 1.1));
  }
  
  // Last candle close is around 98.2, which is very close to Bearish OB bottom boundary of 99.
  const result = estimateSpikeProbability(candles, 'CRASH500');
  
  assert(result.score > 20, `Spike score should be elevated close to Bearish OB zone, got: ${result.score}`);
  assert(result.probability !== 'LOW', `Spike probability should not be LOW, got: ${result.probability}`);
  assert(result.targetPrice !== null, 'Should identify target price level');
})();

console.log('\n====================================================');
console.log('✓ ALL SPIKE PROBABILITY ENGINE TESTS PASSED');
console.log('====================================================');
