import { Candle } from '../lib/strategies/types';
import { analyzeSyntheticMarketStructure } from '../lib/engine/market-structure';

// Simple assertions framework
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ Passed: ${message}`);
  }
}

// Generate smooth candles by interpolating price between defined swings
function generateInterpolatedCandles(
  points: { index: number; price: number; type: 'HIGH' | 'LOW' | 'START' | 'END' }[]
): Candle[] {
  const candles: Candle[] = [];
  const totalCandles = points[points.length - 1].index + 1;

  let pointIdx = 0;
  for (let i = 0; i < totalCandles; i++) {
    while (pointIdx < points.length - 1 && i > points[pointIdx + 1].index) {
      pointIdx++;
    }

    const startPoint = points[pointIdx];
    const endPoint = points[pointIdx + 1];

    const t = (i - startPoint.index) / (endPoint.index - startPoint.index);
    const price = startPoint.price + (endPoint.price - startPoint.price) * t;

    // Small waves noise
    const wave = Math.sin(i * 0.5) * 0.2;
    const open = price - 0.5 + wave;
    const close = price + 0.5 + wave;
    const high = Math.max(open, close) + 0.3;
    const low = Math.min(open, close) - 0.3;

    candles.push({
      time: Math.floor(Date.now() / 1000) - (totalCandles - i) * 60,
      open,
      high,
      low,
      close,
    });
  }

  // Enforce precise swings at the defined indices
  for (const pt of points) {
    if (pt.type === 'START' || pt.type === 'END') continue;

    const c = candles[pt.index];
    if (pt.type === 'HIGH') {
      c.high = pt.price;
      c.close = pt.price - 0.5;
      c.open = pt.price - 1.5;
      c.low = pt.price - 2.0;

      // Ensure adjacent candles are lower
      candles[pt.index - 1].high = pt.price - 1.0;
      candles[pt.index - 2].high = pt.price - 2.0;
      candles[pt.index + 1].high = pt.price - 1.0;
      candles[pt.index + 2].high = pt.price - 2.0;
    } else {
      c.low = pt.price;
      c.close = pt.price + 0.5;
      c.open = pt.price + 1.5;
      c.high = pt.price + 2.0;

      // Ensure adjacent candles are higher
      candles[pt.index - 1].low = pt.price + 1.0;
      candles[pt.index - 2].low = pt.price + 2.0;
      candles[pt.index + 1].low = pt.price + 1.0;
      candles[pt.index + 2].low = pt.price + 2.0;
    }
  }

  return candles;
}

function generateBullishStructureCandles(): Candle[] {
  return generateInterpolatedCandles([
    { index: 0, price: 100, type: 'START' },
    { index: 15, price: 80, type: 'LOW' },
    { index: 30, price: 150, type: 'HIGH' },
    { index: 45, price: 110, type: 'LOW' }, // HL (110 > 80)
    { index: 60, price: 180, type: 'HIGH' }, // HH (180 > 150)
    { index: 75, price: 140, type: 'LOW' }, // HL (140 > 110)
    { index: 90, price: 210, type: 'HIGH' }, // HH (210 > 180)
    { index: 99, price: 200, type: 'END' },
  ]);
}

function generateBearishStructureCandles(): Candle[] {
  return generateInterpolatedCandles([
    { index: 0, price: 200, type: 'START' },
    { index: 15, price: 220, type: 'HIGH' },
    { index: 30, price: 150, type: 'LOW' },
    { index: 45, price: 180, type: 'HIGH' }, // LH (180 < 220)
    { index: 60, price: 120, type: 'LOW' }, // LL (120 < 150)
    { index: 75, price: 145, type: 'HIGH' }, // LH (145 < 180)
    { index: 90, price: 90, type: 'LOW' }, // LL (90 < 120)
    { index: 99, price: 100, type: 'END' },
  ]);
}

function generateRangingStructureCandles(): Candle[] {
  return generateInterpolatedCandles([
    { index: 0, price: 100, type: 'START' },
    { index: 15, price: 120, type: 'HIGH' },
    { index: 30, price: 85, type: 'LOW' },
    { index: 45, price: 125, type: 'HIGH' }, // HH
    { index: 60, price: 80, type: 'LOW' }, // LL (mixed/expanding range)
    { index: 75, price: 115, type: 'HIGH' }, // LH
    { index: 90, price: 90, type: 'LOW' }, // HL
    { index: 99, price: 100, type: 'END' },
  ]);
}

console.log('====================================================');
console.log('THORIX ALPHA: RUNNING SYNTHETIC MARKET STRUCTURE ENGINE TESTS');
console.log('====================================================\n');

// 1. Test Bullish Structure
(function testBullishStructure() {
  const candles = generateBullishStructureCandles();
  const analysis = analyzeSyntheticMarketStructure(candles);

  console.log('Bullish Trend:', analysis.trend);
  console.log('Bullish Strength:', analysis.strength);
  console.log('Bullish Confidence:', analysis.confidence);

  assert(analysis.trend === 'BULLISH', 'Should classify trend as BULLISH');
  assert(analysis.strength >= 75, 'Bullish trend strength should be >= 75');
  assert(analysis.confidence >= 50, 'Bullish trend confidence should be >= 50');

  // Verify labels
  const hhSwings = analysis.swings.filter((s) => s.label === 'HH');
  const hlSwings = analysis.swings.filter((s) => s.label === 'HL');
  assert(hhSwings.length >= 2, 'Should detect multiple Higher Highs');
  assert(hlSwings.length >= 2, 'Should detect multiple Higher Lows');
})();

// 2. Test Bearish Structure
(function testBearishStructure() {
  const candles = generateBearishStructureCandles();
  const analysis = analyzeSyntheticMarketStructure(candles);

  console.log('Bearish Trend:', analysis.trend);
  console.log('Bearish Strength:', analysis.strength);
  console.log('Bearish Confidence:', analysis.confidence);

  assert(analysis.trend === 'BEARISH', 'Should classify trend as BEARISH');
  assert(analysis.strength >= 75, 'Bearish trend strength should be >= 75');
  assert(analysis.confidence >= 50, 'Bearish trend confidence should be >= 50');

  // Verify labels
  const lhSwings = analysis.swings.filter((s) => s.label === 'LH');
  const llSwings = analysis.swings.filter((s) => s.label === 'LL');
  assert(lhSwings.length >= 2, 'Should detect multiple Lower Highs');
  assert(llSwings.length >= 2, 'Should detect multiple Lower Lows');
})();

// 3. Test Ranging Structure
(function testRangingStructure() {
  const candles = generateRangingStructureCandles();
  const analysis = analyzeSyntheticMarketStructure(candles);

  console.log('Ranging Trend:', analysis.trend);
  console.log('Ranging Strength:', analysis.strength);
  console.log('Ranging Confidence:', analysis.confidence);

  assert(analysis.trend === 'RANGING', 'Should classify trend as RANGING');
})();

console.log('\n====================================================');
console.log('✓ ALL SYNTHETIC MARKET STRUCTURE ENGINE TESTS PASSED');
console.log('====================================================');
