import { Candle } from '../lib/strategies/types';
import { detectFairValueGaps } from '../lib/engine/fvg-engine';

// Helper to generate basic candles
function makeCandle(time: number, open: number, high: number, low: number, close: number, volume: number = 100): Candle {
  return { time, open, high, low, close, volume };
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
console.log('THORIX ALPHA: RUNNING FAIR VALUE GAP ENGINE TESTS');
console.log('====================================================\n');

// Test 1: Bullish FVG Detection and Tracking progression
(function testBullishFVGProgression() {
  const candles: Candle[] = [];
  
  // Pad candles to establish volume and ATR average baseline
  for (let i = 0; i < 30; i++) {
    candles.push(makeCandle(i * 1000, 100, 101, 99, 100, 100));
  }

  // Add Bullish FVG pattern (C30, C31, C32)
  // Candle 30 High = 101
  // Candle 31 Bullish expansion (100 -> 115, volume 250)
  // Candle 32 Low = 105
  candles.push(makeCandle(30000, 100, 101, 99, 100, 100)); // index 30
  candles.push(makeCandle(31000, 100, 115, 100, 114, 250)); // index 31
  candles.push(makeCandle(32000, 114, 116, 105, 115, 100)); // index 32

  // 1. Detect FVG after creation
  let fvgs = detectFairValueGaps(candles);
  assert(fvgs.length === 1, 'Should detect exactly 1 FVG');
  let fvg = fvgs[0];
  assert(fvg.type === 'BULLISH', 'Detected FVG must be BULLISH');
  assert(fvg.bottom === 101 && fvg.top === 105, 'FVG boundaries must be 101 and 105');
  assert(fvg.status === 'OPEN', 'Initial FVG status must be OPEN');
  assert(fvg.fillPercentage === 0, 'Initial fill percentage must be 0%');

  // 2. Add candle that doesn't touch the gap (Low = 110)
  candles.push(makeCandle(33000, 115, 117, 110, 114, 100)); // index 33
  fvgs = detectFairValueGaps(candles);
  fvg = fvgs[0];
  assert(fvg.status === 'OPEN', 'FVG must remain OPEN when untouched');

  // 3. Add candle that partially fills the gap (Low = 103)
  candles.push(makeCandle(34000, 114, 115, 103, 104, 100)); // index 34
  fvgs = detectFairValueGaps(candles);
  fvg = fvgs[0];
  assert(fvg.status === 'PARTIAL', 'FVG must become PARTIAL on touch');
  assert(fvg.remainingTop === 103, 'Remaining top boundary must update to 103');
  assert(fvg.fillPercentage === 50, 'Fill percentage must be 50% (half of 4-pip gap)');

  // 4. Add candle that completely fills the gap (Low = 100)
  candles.push(makeCandle(35000, 104, 106, 100, 101, 100)); // index 35
  fvgs = detectFairValueGaps(candles);
  fvg = fvgs[0];
  assert(fvg.status === 'FILLED', 'FVG must become FILLED');
  assert(fvg.fillPercentage === 100, 'Fill percentage must be 100%');
})();

// Test 2: Bearish FVG Detection and Tracking progression
(function testBearishFVGProgression() {
  const candles: Candle[] = [];
  
  // Pad candles
  for (let i = 0; i < 30; i++) {
    candles.push(makeCandle(i * 1000, 100, 101, 99, 100, 100));
  }

  // Add Bearish FVG pattern (C30, C31, C32)
  // Candle 30 Low = 99
  // Candle 31 Bearish expansion (100 -> 85, volume 300)
  // Candle 32 High = 95
  candles.push(makeCandle(30000, 100, 101, 99, 100, 100)); // index 30
  candles.push(makeCandle(31000, 100, 100, 85, 86, 300)); // index 31
  candles.push(makeCandle(32000, 86, 95, 84, 85, 100));  // index 32

  // 1. Detect FVG after creation
  let fvgs = detectFairValueGaps(candles);
  assert(fvgs.length === 1, 'Should detect exactly 1 Bearish FVG');
  let fvg = fvgs[0];
  assert(fvg.type === 'BEARISH', 'Detected FVG must be BEARISH');
  assert(fvg.bottom === 95 && fvg.top === 99, 'FVG boundaries must be 95 and 99');
  assert(fvg.status === 'OPEN', 'Initial Bearish FVG status must be OPEN');

  // 2. Add candle that partially fills the gap (High = 97)
  candles.push(makeCandle(33000, 85, 97, 83, 90, 100)); // index 33
  fvgs = detectFairValueGaps(candles);
  fvg = fvgs[0];
  assert(fvg.status === 'PARTIAL', 'Bearish FVG must become PARTIAL');
  assert(fvg.remainingBottom === 97, 'Remaining bottom boundary must update to 97');
  assert(fvg.fillPercentage === 50, 'Fill percentage must be 50%');

  // 3. Add candle that completely fills the gap (High = 100)
  candles.push(makeCandle(34000, 90, 100, 89, 91, 100)); // index 34
  fvgs = detectFairValueGaps(candles);
  fvg = fvgs[0];
  assert(fvg.status === 'FILLED', 'Bearish FVG must become FILLED');
})();

// Test 3: Confluence Scoring Criteria Verification
(function testScoringCriteria() {
  const candles: Candle[] = [];
  
  // Pad candles
  for (let i = 0; i < 30; i++) {
    candles.push(makeCandle(i * 1000, 100, 101, 99, 100, 100));
  }

  // Add Bullish FVG with normal volume
  // Gap size = 2 (103 to 105), volume = 100 (ratio = 1.0)
  candles.push(makeCandle(30000, 100, 103, 99, 102, 100)); // index 30
  candles.push(makeCandle(31000, 102, 108, 102, 107, 100)); // index 31
  candles.push(makeCandle(32000, 107, 109, 105, 108, 100)); // index 32

  const fvgs = detectFairValueGaps(candles);
  assert(fvgs.length >= 1, 'Should detect at least one FVG');
  const targetFvg = fvgs.find(f => f.candleIndex === 31);
  assert(!!targetFvg, 'Should find FVG created at index 31');
  const score = targetFvg?.score;
  
  // Normal FVG score: size is moderate, volume signature is weak (1.0), no BOS
  // Size vs ATR: size = 2, ATR = 2.41. Size/ATR = 0.83 -> size score 15.
  // Volume ratio = 1.0 -> volume score 5.
  // Structure shifts = 0 -> structure score 0.
  // Expected Score = 15 + 5 + 0 = 20.
  assert(score === 20, `Expected score of 20, got: ${score}`);
})();

console.log('\n====================================================');
console.log('✓ ALL FAIR VALUE GAP ENGINE TESTS PASSED');
console.log('====================================================');
