import { Candle, Signal } from '../lib/strategies/types';
import { calculateConfluenceIQ } from '../lib/engine/confluence-iq';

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

console.log('====================================================');
console.log('THORIX ALPHA: RUNNING CONFLUENCE IQ ENGINE TESTS');
console.log('====================================================\n');

// 1. Test 100% Perfect / High-confluence setup
(function testPerfectSetup() {
  const candles = generateBullishStructureCandles();
  
  // 1. Force a liquidity sweep at index 91 (sweeps low of index 75 which is 140)
  candles[91] = { time: 91000, open: 145, high: 148, low: 138, close: 144, volume: 100 }; // sweep
  
  // 2. Form a Bullish OB at index 93:
  // i = 93 (OB candidate): close < open, low 140, high 150
  candles[93] = { time: 93000, open: 148, high: 150, low: 140, close: 141, volume: 100 }; 
  // i+1 = 94:
  candles[94] = { time: 94000, open: 141, high: 165, low: 141, close: 164, volume: 300 }; // strong departure
  // i+2 = 95: low 152 > candles[93].high (150) -> creates active FVG
  candles[95] = { time: 95000, open: 164, high: 166, low: 152, close: 165, volume: 150 }; 
  // i+3 = 96:
  candles[96] = { time: 96000, open: 165, high: 172, low: 160, close: 171, volume: 150 };
  
  // Subsequent candles stay above OB bottom (140)
  candles[97] = { time: 97000, open: 171, high: 175, low: 162, close: 173, volume: 100 };
  candles[98] = { time: 98000, open: 173, high: 176, low: 165, close: 174, volume: 100 };
  candles[99] = { time: 99000, open: 174, high: 178, low: 166, close: 176, volume: 100 };
  
  // Set setup entry inside the OB (e.g. 141) and FVG (e.g. 153)
  const setup: Signal = {
    id: 'test_setup_1',
    strategy: 'ICT_OB_FVG',
    type: 'BUY',
    entry: 141, // Inside OB zone (140-150) and close to FVG (150-152)
    tp: 160,
    sl: 135,
    rrRatio: 3.17,
    confidence: 80,
    candleIndex: 99,
    timestamp: Date.now() / 1000,
  };

  const result = calculateConfluenceIQ(setup, candles);

  console.log('Perfect Setup Score:', result.score);
  console.log('Perfect Setup Grade:', result.grade);
  console.log('Perfect Setup Rejection Reasons:', result.rejectionReasons);
  console.log('Explanation:', result.explanation);

  assert(result.isRejected === false, 'Setup should not be rejected');
  assert(result.grade === 'A+' || result.grade === 'A', `Grade should be high, got: ${result.grade}`);
  assert(result.score >= 80, `Confluence IQ score should be high, got: ${result.score}`);
  
  // Verify that Trend, BOS, CHOCH, Liquidity, OB are scored positively
  const factors = result.factors.reduce((acc, f) => {
    acc[f.name] = f.score;
    return acc;
  }, {} as Record<string, number>);

  assert(factors['Trend Alignment'] > 0, 'Trend Alignment score should be > 0');
  assert(factors['Structure Shift'] > 0, 'Structure Shift score should be > 0');
  assert(factors['Liquidity Sweeps'] > 0, 'Liquidity Sweeps score should be > 0');
  assert(factors['Order Block Proximity'] > 0, 'Order Block Proximity score should be > 0');
})();

// 2. Test Risk-to-Reward Override Rejection
(function testRiskToRewardOverride() {
  const candles = generateBullishStructureCandles();
  const setup: Signal = {
    id: 'test_setup_poor_rr',
    strategy: 'ICT_OB_FVG',
    type: 'BUY',
    entry: 141,
    tp: 145, // TP is too close
    sl: 135,
    rrRatio: 0.4, // (145-141)/(141-135) = 4/6 = 0.67 < 1.5
    confidence: 80,
    candleIndex: 99,
    timestamp: Date.now() / 1000,
  };

  const result = calculateConfluenceIQ(setup, candles);

  assert(result.isRejected === true, 'Poor RR setup must be rejected');
  assert(result.score === 0, `Score must be forced to 0, got: ${result.score}`);
  assert(result.grade === 'REJECTED', `Grade must be REJECTED, got: ${result.grade}`);
  assert(result.rejectionReasons.includes('❌ Poor RR'), 'Rejection reasons must include Poor RR');
})();

// 3. Test Weak Confluence Rejection
(function testWeakConfluenceRejection() {
  const candles = generateBullishStructureCandles();
  // Provide flat empty/ranging candles with no trend, no BOS, no CHOCH, no OB, no FVG
  const flatCandles: Candle[] = [];
  for (let i = 0; i < 50; i++) {
    flatCandles.push({
      time: i * 1000,
      open: 100,
      high: 101,
      low: 99,
      close: 100,
      volume: 50,
    });
  }

  const setup: Signal = {
    id: 'test_setup_weak',
    strategy: 'ICT_OB_FVG',
    type: 'BUY',
    entry: 100,
    tp: 110,
    sl: 95,
    rrRatio: 2.0,
    confidence: 50,
    candleIndex: 49,
    timestamp: Date.now() / 1000,
  };

  const result = calculateConfluenceIQ(setup, flatCandles);

  console.log('Weak Setup Score:', result.score);
  console.log('Weak Setup Rejection Reasons:', result.rejectionReasons);

  assert(result.isRejected === true, 'Weak setup must be rejected');
  assert(result.grade === 'REJECTED', `Grade must be REJECTED, got: ${result.grade}`);
  assert(result.score < 60, `Score must be below 60, got: ${result.score}`);
  assert(result.rejectionReasons.includes('❌ Weak Confluence'), 'Must log Weak Confluence');
})();

// 4. Test Grade Assignments mapping
(function testGradeAssignments() {
  const candles = generateBullishStructureCandles();
  
  // Helper to verify grade assignment based on score
  const setup: Signal = {
    id: 'test_setup_boundary',
    strategy: 'ICT_OB_FVG',
    type: 'BUY',
    entry: 141,
    tp: 160,
    sl: 135,
    rrRatio: 3.17,
    confidence: 80,
    candleIndex: 99,
    timestamp: Date.now() / 1000,
  };

  const result = calculateConfluenceIQ(setup, candles);
  
  if (result.score >= 90) {
    assert(result.grade === 'A+', 'Score >= 90 should be Grade A+');
  } else if (result.score >= 80) {
    assert(result.grade === 'A', 'Score 80-89 should be Grade A');
  } else if (result.score >= 70) {
    assert(result.grade === 'B', 'Score 70-79 should be Grade B');
  } else if (result.score >= 60) {
    assert(result.grade === 'C', 'Score 60-69 should be Grade C');
  }
})();

console.log('\n====================================================');
console.log('✓ ALL CONFLUENCE IQ ENGINE TESTS PASSED');
console.log('====================================================');
