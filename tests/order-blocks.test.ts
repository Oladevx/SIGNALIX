import { Candle } from '../lib/strategies/types';
import { detectOrderBlocks } from '../lib/engine/order-blocks';

// Simple assertions framework
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ Passed: ${message}`);
  }
}

// Helper to generate mock candle data
function generateBaseCandles(count: number, price: number = 100): Candle[] {
  const candles: Candle[] = [];
  for (let i = 0; i < count; i++) {
    candles.push({
      time: Math.floor(Date.now() / 1000) - (count - i) * 60,
      open: price,
      high: price + 0.1,
      low: price - 0.1,
      close: price,
      volume: 100,
    });
  }
  return candles;
}

console.log('====================================================');
console.log('THORIX ALPHA: RUNNING ORDER BLOCK ENGINE TESTS');
console.log('====================================================\n');

// ─────────────────────────────────────────────────────────────
// Test Case 1: Detect Bullish Order Block & Rank Weak
// ─────────────────────────────────────────────────────────────
(function testBullishOBWeak() {
  const candles = generateBaseCandles(30, 100);
  
  // Set up Bullish OB candle at index 20 (bearish body)
  candles[20] = {
    time: candles[20].time,
    open: 100,
    high: 100.2,
    low: 99.8,
    close: 99.7,
    volume: 100,
  };
  
  // Departure candles (strong bullish move)
  // ATR is very small (~0.2), so a move from 99.7 to 101.5 is ~9x ATR!
  candles[21] = { time: candles[21].time, open: 99.7, high: 100.5, low: 99.6, close: 100.4, volume: 100 };
  candles[22] = { time: candles[22].time, open: 100.4, high: 101.0, low: 100.1, close: 100.9, volume: 100 };
  candles[23] = { time: candles[23].time, open: 100.9, high: 101.6, low: 100.4, close: 101.5, volume: 100 };

  const obs = detectOrderBlocks(candles);
  
  assert(obs.length > 0, 'Should detect at least one order block candidate');
  const bullishOB = obs.find(ob => ob.type === 'BULLISH');
  assert(!!bullishOB, 'Should identify a Bullish OB');
  assert(bullishOB!.candleIndex === 20, 'Bullish OB must be centered at index 20');
  assert(bullishOB!.rank === 'WEAK', `Displacement with no volume footprint or BOS should rank WEAK (Got: ${bullishOB!.rank})`);
})();

// ─────────────────────────────────────────────────────────────
// Test Case 2: Rank Institutional OB (High Volume + FVG)
// ─────────────────────────────────────────────────────────────
(function testInstitutionalRank() {
  const candles = generateBaseCandles(30, 100);
  
  // High volume average
  for (let idx = 0; idx < 20; idx++) {
    candles[idx].volume = 100;
  }

  // Bullish OB candle at index 20
  candles[20] = {
    time: candles[20].time,
    open: 100,
    high: 100.2,
    low: 99.8,
    close: 99.6,
    volume: 100,
  };
  
  // Massive volume departure & FVG formation
  // FVG: candles[22].low > candles[20].high (100.8 > 100.2)
  candles[21] = { time: candles[21].time, open: 99.6, high: 100.8, low: 99.5, close: 100.7, volume: 300 };
  candles[22] = { time: candles[22].time, open: 100.7, high: 101.8, low: 100.8, close: 101.7, volume: 400 };
  candles[23] = { time: candles[23].time, open: 101.7, high: 102.8, low: 101.7, close: 102.6, volume: 300 };

  const obs = detectOrderBlocks(candles);
  const ob = obs.find(o => o.candleIndex === 20);
  assert(!!ob, 'Should detect OB at index 20');
  
  // High volume signature: average departure volume (333) / avgVolume (100) = 3.33x
  assert(ob!.volumeSignature > 2.0, 'Volume signature should be registered as high');
  assert(ob!.rank === 'INSTITUTIONAL' || ob!.rank === 'STRONG', `Should rank STRONG or INSTITUTIONAL (Got: ${ob!.rank})`);
})();

// ─────────────────────────────────────────────────────────────
// Test Case 3: Retest Mitigation & Exhaustion Checks
// ─────────────────────────────────────────────────────────────
(function testRetestAndMitigation() {
  const candles = generateBaseCandles(35, 100);
  
  // Bullish OB candle at index 20
  candles[20] = {
    time: candles[20].time,
    open: 100,
    high: 100.2, // OB zone top
    low: 99.5,   // OB zone bottom
    close: 99.6,
    volume: 100,
  };
  
  // Departure move
  candles[21] = { time: candles[21].time, open: 99.6, high: 101.0, low: 99.5, close: 100.9, volume: 100 };
  candles[22] = { time: candles[22].time, open: 100.9, high: 101.8, low: 100.8, close: 101.7, volume: 100 };
  candles[23] = { time: candles[23].time, open: 101.7, high: 102.5, low: 101.6, close: 102.4, volume: 100 };

  // Retest touch at candle 30: price dips to 100.1 (inside zone 99.5 - 100.2)
  candles[30] = {
    time: candles[30].time,
    open: 102.0,
    high: 102.1,
    low: 100.1, // Dips inside OB
    close: 101.9,
    volume: 100,
  };

  // Exhaustion past SL (99.5 - buffer) at candle 34
  candles[34] = {
    time: candles[34].time,
    open: 100.0,
    high: 100.1,
    low: 99.0,
    close: 99.2, // Closes below bottom zone border
    volume: 100,
  };

  const obs = detectOrderBlocks(candles);
  const ob = obs.find(o => o.candleIndex === 20);
  
  assert(!!ob, 'Should find candidate OB');
  assert(ob!.isMitigated === true, 'OB must be marked mitigated after retest touch');
  assert(ob!.retestCount >= 1, `Retest count must be at least 1 (Got: ${ob!.retestCount})`);
  assert(ob!.isExhausted === true, 'OB zone must be marked exhausted after price closes below SL boundary');
})();

console.log('\n====================================================');
console.log('✓ ALL ORDER BLOCK ENGINE TESTS PASSED');
console.log('====================================================');
