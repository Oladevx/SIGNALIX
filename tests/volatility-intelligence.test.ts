import { Candle } from '../lib/strategies/types';
import { calculateVolatilityIntelligence } from '../lib/engine/volatility-intelligence';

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
console.log('THORIX ALPHA: RUNNING VOLATILITY INTELLIGENCE TESTS');
console.log('====================================================\n');

// Test 1: Ranging state and basic scoring bounds
(function testRangingState() {
  const candles: Candle[] = [];
  // Generate 80 candles with stable range
  for (let i = 0; i < 80; i++) {
    candles.push(makeCandle(i * 1000, 100, 101, 99, 100));
  }

  const result = calculateVolatilityIntelligence(candles);
  
  assert(result.state === 'RANGING', `Should be RANGING state, got ${result.state}`);
  assert(result.volatilityScore >= 0 && result.volatilityScore <= 100, `Volatility score out of bounds: ${result.volatilityScore}`);
  assert(result.momentumScore >= 0 && result.momentumScore <= 100, `Momentum score out of bounds: ${result.momentumScore}`);
  assert(result.impulseStrength >= 0 && result.impulseStrength <= 100, `Impulse strength out of bounds: ${result.impulseStrength}`);
  assert(result.confidence >= 20 && result.confidence <= 100, `Confidence score out of bounds: ${result.confidence}`);
})();

// Test 2: Contracting squeeze state
(function testContractingState() {
  const candles: Candle[] = [];
  
  // Phase 1: High volatility (first 60 candles)
  for (let i = 0; i < 60; i++) {
    const isEven = i % 2 === 0;
    const high = isEven ? 110 : 105;
    const low = isEven ? 90 : 95;
    const close = isEven ? 105 : 95;
    candles.push(makeCandle(i * 1000, 100, high, low, close));
  }
  
  // Phase 2: Compression / Contracting (last 10 candles)
  // Progressively narrower ranges
  for (let i = 60; i < 70; i++) {
    const scale = Math.max(0.1, 1 - (i - 60) / 10); // Range decreases to 10% of start
    const offset = 5 * scale;
    candles.push(makeCandle(
      i * 1000,
      100,
      100 + offset,
      100 - offset,
      i % 2 === 0 ? 100 + offset / 2 : 100 - offset / 2
    ));
  }

  const result = calculateVolatilityIntelligence(candles);
  assert(result.state === 'CONTRACTING', `Should detect CONTRACTING state in squeeze, got ${result.state}`);
})();

// Test 3: Trending state detection
(function testTrendingState() {
  const candles: Candle[] = [];
  
  // Base candles (first 70 candles)
  for (let i = 0; i < 70; i++) {
    candles.push(makeCandle(i * 1000, 100, 101, 99, 100));
  }
  
  // Add a steady upward trend over the last 15 candles
  let currentPrice = 100;
  for (let i = 70; i < 85; i++) {
    const nextPrice = currentPrice + 3.0; // Steady increase
    candles.push(makeCandle(i * 1000, currentPrice, nextPrice + 0.5, currentPrice - 0.5, nextPrice));
    currentPrice = nextPrice;
  }

  const result = calculateVolatilityIntelligence(candles);
  assert(result.state === 'TRENDING' || result.state === 'EXPANDING', `Should be TRENDING or EXPANDING under steady movement, got ${result.state}`);
  assert(result.momentumScore >= 50, `Momentum score should be elevated under steady trend, got ${result.momentumScore}`);
})();

// Test 4: Explosive state detection
(function testExplosiveState() {
  const candles: Candle[] = [];
  
  // Base stable volatility (first 75 candles)
  for (let i = 0; i < 75; i++) {
    candles.push(makeCandle(i * 1000, 100, 101, 99, 100, 50));
  }
  
  // Add massive volume and price spike on last candle
  candles.push(makeCandle(75000, 100, 150, 99, 145, 1000));

  const result = calculateVolatilityIntelligence(candles);
  assert(result.state === 'EXPLOSIVE', `Should detect EXPLOSIVE state on large body/volume spike, got ${result.state}`);
  assert(result.impulseStrength >= 70, `Impulse strength should be high under explosive breakout, got ${result.impulseStrength}`);
})();

console.log('\n====================================================');
console.log('✓ ALL VOLATILITY INTELLIGENCE TESTS PASSED');
console.log('====================================================');
