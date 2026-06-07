import { Candle, Signal } from '../lib/strategies/types';
import { calculateMultiTimeframeConfluence } from '../lib/engine/multi-timeframe';
import { calculateTradeReadiness } from '../lib/engine/readiness';
import {
  STRONG_CONVICTION_SPREAD,
  WEAK_CONVICTION_SPREAD,
  READINESS_READY_MIN,
  READINESS_NEAR_READY_MIN
} from '../thorix.config';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ Passed: ${message}`);
  }
}

// Helper to generate candles with a specific swing pattern
function generateTestCandles(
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

  for (const pt of points) {
    if (pt.type === 'START' || pt.type === 'END') continue;
    const c = candles[pt.index];
    if (pt.type === 'HIGH') {
      c.high = pt.price;
      c.close = pt.price - 0.5;
      c.open = pt.price - 1.5;
      c.low = pt.price - 2.0;
      if (pt.index > 1) {
        candles[pt.index - 1].high = pt.price - 1.0;
        candles[pt.index - 2].high = pt.price - 2.0;
      }
      if (pt.index < totalCandles - 2) {
        candles[pt.index + 1].high = pt.price - 1.0;
        candles[pt.index + 2].high = pt.price - 2.0;
      }
    } else {
      c.low = pt.price;
      c.close = pt.price + 0.5;
      c.open = pt.price + 1.5;
      c.high = pt.price + 2.0;
      if (pt.index > 1) {
        candles[pt.index - 1].low = pt.price + 1.0;
        candles[pt.index - 2].low = pt.price + 2.0;
      }
      if (pt.index < totalCandles - 2) {
        candles[pt.index + 1].low = pt.price + 1.0;
        candles[pt.index + 2].low = pt.price + 2.0;
      }
    }
  }

  return candles;
}

const bullishCandles = generateTestCandles([
  { index: 0, price: 100, type: 'START' },
  { index: 15, price: 80, type: 'LOW' },
  { index: 30, price: 150, type: 'HIGH' },
  { index: 45, price: 110, type: 'LOW' },
  { index: 60, price: 180, type: 'HIGH' },
  { index: 75, price: 140, type: 'LOW' },
  { index: 90, price: 210, type: 'HIGH' },
  { index: 99, price: 200, type: 'END' },
]);

const bearishCandles = generateTestCandles([
  { index: 0, price: 200, type: 'START' },
  { index: 15, price: 220, type: 'HIGH' },
  { index: 30, price: 150, type: 'LOW' },
  { index: 45, price: 180, type: 'HIGH' },
  { index: 60, price: 120, type: 'LOW' },
  { index: 75, price: 145, type: 'HIGH' },
  { index: 90, price: 90, type: 'LOW' },
  { index: 99, price: 100, type: 'END' },
]);

console.log('====================================================');
console.log('THORIX ALPHA: RUNNING EXTENDED MULTI-TIMEFRAME & READY TESTS');
console.log('====================================================\n');

// 1. Test Dual-Scoring and Metrics
(function testDualScoringAndMetrics() {
  const mtfData = {
    '1d': bullishCandles,
    '4h': bullishCandles,
    '1h': bearishCandles, // conflict/pullback
    '15m': bullishCandles,
    '5m': bullishCandles,
  };

  const result = calculateMultiTimeframeConfluence(mtfData);

  console.log('--- MTF Analysis Results ---');
  console.log(`dominantMTFBias: ${result.dominantMTFBias}`);
  console.log(`bullishMTFScore: ${result.bullishMTFScore}`);
  console.log(`bearishMTFScore: ${result.bearishMTFScore}`);
  console.log(`confidenceSpread: ${result.confidenceSpread}`);
  console.log(`biasStrength: ${result.biasStrength}`);
  console.log(`directionalConfidence: ${result.directionalConfidence}`);
  console.log(`agreementPercentage: ${result.agreementPercentage}%`);
  console.log(`conflictLevel: ${result.conflictLevel}`);
  console.log(`mtfVerdict: ${result.mtfVerdict}`);
  console.log(`marketRegime: ${result.marketRegime}`);

  assert(result.dominantMTFBias === 'Bullish', 'Dominant MTF bias should be Bullish');
  assert(result.bullishMTFScore > result.bearishMTFScore, 'Bullish MTF score should be greater than Bearish MTF score');
  assert(result.confidenceSpread === Math.abs(result.bullishMTFScore - result.bearishMTFScore), 'Confidence spread should match absolute difference');
  assert(result.agreementPercentage === 80, 'Agreement percentage should be 80% (4 out of 5 timeframes aligned)');
  assert(result.mtfVerdict === 'Trade', 'Verdict should be Trade for aligned macro bias and sufficient spread');
  assert(result.marketRegime === 'TRENDING' || result.marketRegime === 'CONTRACTING', 'Regime should be TRENDING or CONTRACTING');
  assert(result.conflictZones.length > 0, 'Should have active conflict zones due to 1H pullback');
  assert(result.conflictZones[0].conflictLevel !== undefined, 'Conflict zones should have conflictLevel quantified');
})();

// 2. Test Neutral & Squeeze regimes
(function testNeutralRegimes() {
  const emptyData = {
    '1d': [],
    '4h': [],
    '1h': [],
    '15m': [],
    '5m': [],
  };

  const result = calculateMultiTimeframeConfluence(emptyData);

  assert(result.dominantMTFBias === 'Neutral', 'Should be Neutral dominant bias');
  assert(result.mtfVerdict === 'Do Not Trade', 'Verdict should be Do Not Trade');
  assert(result.marketRegime === 'RANGING', 'Default regime should be RANGING');
})();

// 3. Test Trade Readiness Engine
(function testTradeReadiness() {
  const signal: Signal = {
    id: 'test-ready',
    strategy: 'ICT Order Blocks',
    type: 'BUY',
    entry: 140, // Inside or near recent swing low
    tp: 210,
    sl: 120,
    rrRatio: 3.5,
    confidence: 80,
    candleIndex: 99,
    timestamp: Math.floor(Date.now() / 1000)
  };

  const analysis = calculateTradeReadiness(signal, bullishCandles);

  console.log('\n--- Trade Readiness Results ---');
  console.log(`Readiness Score: ${analysis.score}/100`);
  console.log(`Readiness State: ${analysis.state}`);
  analysis.details.forEach(d => {
    console.log(` - ${d.factor}: ${d.score}/${d.maxScore} (${d.info})`);
  });

  assert(analysis.score >= 0 && analysis.score <= 100, 'Readiness score should be in 0-100 range');
  assert(analysis.state !== undefined, 'Readiness state should be defined');
  assert(analysis.details.length === 5, 'Should have details for 5 readiness factors');
})();

console.log('\n====================================================');
console.log('✓ ALL EXTENDED MULTI-TIMEFRAME & READY TESTS PASSED');
console.log('====================================================');
