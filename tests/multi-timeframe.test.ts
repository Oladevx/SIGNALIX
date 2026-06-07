import { Candle } from '../lib/strategies/types';
import { calculateMultiTimeframeConfluence } from '../lib/engine/multi-timeframe';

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
      volume: 100,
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

console.log('====================================================');
console.log('THORIX ALPHA: RUNNING MULTI-TIMEFRAME CONFLUENCE TESTS');
console.log('====================================================\n');

// 1. Test 100% Bullish alignment
(function testFullBullishConfluence() {
  const bullishCandles = generateBullishStructureCandles();
  const mtfData = {
    '1d': bullishCandles,
    '4h': bullishCandles,
    '1h': bullishCandles,
    '15m': bullishCandles,
    '5m': bullishCandles,
  };

  const result = calculateMultiTimeframeConfluence(mtfData);

  assert(result.dominantTrend === 'BULLISH', `Dominant trend should be BULLISH, got: ${result.dominantTrend}`);
  assert(result.alignmentScore === 100, `Alignment score should be 100%, got: ${result.alignmentScore}%`);
  assert(result.conflictZones.length === 0, `Should have no conflict zones, got: ${result.conflictZones.length}`);
})();

// 2. Test 100% Bearish alignment
(function testFullBearishConfluence() {
  const bearishCandles = generateBearishStructureCandles();
  const mtfData = {
    '1d': bearishCandles,
    '4h': bearishCandles,
    '1h': bearishCandles,
    '15m': bearishCandles,
    '5m': bearishCandles,
  };

  const result = calculateMultiTimeframeConfluence(mtfData);

  assert(result.dominantTrend === 'BEARISH', `Dominant trend should be BEARISH, got: ${result.dominantTrend}`);
  assert(result.alignmentScore === 100, `Alignment score should be 100%, got: ${result.alignmentScore}%`);
  assert(result.conflictZones.length === 0, `Should have no conflict zones, got: ${result.conflictZones.length}`);
})();

// 3. Test Pullback state
(function testPullbackConfluence() {
  const bullishCandles = generateBullishStructureCandles();
  const bearishCandles = generateBearishStructureCandles();
  
  // Daily & 4H are bullish, but lower timeframes are bearish pullbacks
  const mtfData = {
    '1d': bullishCandles,
    '4h': bullishCandles,
    '1h': bearishCandles,
    '15m': bearishCandles,
    '5m': bearishCandles,
  };

  const result = calculateMultiTimeframeConfluence(mtfData);

  assert(result.dominantTrend === 'BULLISH', `Dominant trend should be BULLISH, got: ${result.dominantTrend}`);
  assert(result.alignmentScore === 55, `Alignment score should be 55% (Daily 30% + 4H 25%), got: ${result.alignmentScore}%`);
  assert(result.timeframeStates['1h'].state === 'PULLBACK', `1H state should be PULLBACK, got: ${result.timeframeStates['1h'].state}`);
  assert(result.timeframeStates['15m'].state === 'PULLBACK', `15M state should be PULLBACK, got: ${result.timeframeStates['15m'].state}`);
  assert(result.timeframeStates['5m'].state === 'PULLBACK', `5M state should be PULLBACK, got: ${result.timeframeStates['5m'].state}`);
  
  // Conflict zones should list pullback alerts
  assert(result.conflictZones.some(z => z.description === '1H Pullback Active'), 'Should flag 1H Pullback Active');
  assert(result.conflictZones.some(z => z.description === '15M Pullback Active'), 'Should flag 15M Pullback Active');
  assert(result.conflictZones.some(z => z.description === '5M Pullback Active'), 'Should flag 5M Pullback Active');
})();

// 4. Test Reversal and Pullback mixed (88% score example)
(function testReversalConfluence() {
  const bullishCandles = generateBullishStructureCandles();
  const bearishCandles = generateBearishStructureCandles();

  // Daily: Bullish (30)
  // 4H: Bullish (25)
  // 1H: Pullback (Bearish) (0)
  // 15m: Reversal (Bullish) (15) -> since 1H is Bearish, triggers reversal bonus (+8)
  // 5m: Bullish (10) -> since 15m is Bullish, does not trigger reversal but counts as Bullish
  // Expected Score: 30 + 25 + 15 + 10 + 8 = 88%
  const mtfData = {
    '1d': bullishCandles,
    '4h': bullishCandles,
    '1h': bearishCandles,
    '15m': bullishCandles,
    '5m': bullishCandles,
  };

  const result = calculateMultiTimeframeConfluence(mtfData);

  assert(result.dominantTrend === 'BULLISH', `Dominant trend should be BULLISH, got: ${result.dominantTrend}`);
  assert(result.alignmentScore === 88, `Alignment score should be 88%, got: ${result.alignmentScore}%`);
  assert(result.timeframeStates['1h'].state === 'PULLBACK', `1H state should be PULLBACK, got: ${result.timeframeStates['1h'].state}`);
  assert(result.timeframeStates['15m'].state === 'REVERSAL', `15M state should be REVERSAL, got: ${result.timeframeStates['15m'].state}`);
  assert(result.timeframeStates['5m'].state === 'BULLISH', `5M state should be BULLISH, got: ${result.timeframeStates['5m'].state}`);
})();

// 5. Test Neutral / Consolidation state
(function testNeutralConfluence() {
  const mtfData = {
    '1d': [],
    '4h': [],
    '1h': [],
    '15m': [],
    '5m': [],
  };

  const result = calculateMultiTimeframeConfluence(mtfData);

  assert(result.dominantTrend === 'NEUTRAL', `Dominant trend should be NEUTRAL, got: ${result.dominantTrend}`);
  assert(result.alignmentScore === 0, `Alignment score should be 0%, got: ${result.alignmentScore}%`);
  assert(result.conflictZones.length === 5, `Should flag consolidation on all 5 timeframes, got: ${result.conflictZones.length}`);
  assert(result.conflictZones.some(z => z.description === '1D Consolidation'), 'Should flag 1D Consolidation');
})();

console.log('\n====================================================');
console.log('✓ ALL MULTI-TIMEFRAME CONFLUENCE TESTS PASSED');
console.log('====================================================');
