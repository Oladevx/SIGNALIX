import { Candle, Signal } from '../lib/strategies/types';
import { evaluateTradeSetup } from '../lib/engine/rejection-engine';

// Helper to generate mock candle data
function generateCandles(
  count: number,
  type: 'BULLISH' | 'BEARISH' | 'NEUTRAL',
  startPrice: number = 100
): Candle[] {
  const candles: Candle[] = [];
  let price = startPrice;

  for (let i = 0; i < count; i++) {
    let open = price;
    let close = price;
    let high = price;
    let low = price;

    if (type === 'BULLISH') {
      price += 1.5;
      close = price;
      high = price + 0.5;
      low = open - 0.2;
    } else if (type === 'BEARISH') {
      price -= 1.5;
      close = price;
      high = open + 0.2;
      low = price - 0.5;
    } else {
      // NEUTRAL / Ranging
      const change = Math.sin(i) * 0.5;
      price += change;
      close = price;
      high = Math.max(open, close) + 0.1;
      low = Math.min(open, close) - 0.1;
    }

    candles.push({
      time: Math.floor(Date.now() / 1000) - (count - i) * 60,
      open,
      high,
      low,
      close,
      volume: 100,
    });
  }

  return candles;
}

// Helper to generate candles that naturally form swing points for Premium/Discount range calculations
function generateCandlesWithSwings(): Candle[] {
  const candles = generateCandles(80, 'NEUTRAL', 100);
  
  // Make index 30 a clear Swing High (200)
  candles[30].high = 200;
  candles[30].close = 195;
  candles[29].high = 180;
  candles[28].high = 170;
  candles[31].high = 180;
  candles[32].high = 170;

  // Make index 50 a clear Swing Low (50)
  candles[50].low = 50;
  candles[50].close = 55;
  candles[49].low = 70;
  candles[48].low = 80;
  candles[51].low = 70;
  candles[52].low = 80;
  
  // Ensure that subsequent candles remain ranging inside the 50-200 limits
  for (let i = 53; i < candles.length; i++) {
    candles[i].open = 100;
    candles[i].close = 105;
    candles[i].high = 110;
    candles[i].low = 95;
  }
  
  return candles;
}

// Simple assertions framework
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ Passed: ${message}`);
  }
}

console.log('====================================================');
console.log('THORIX ALPHA: RUNNING ENGINE UNIT TESTS');
console.log('====================================================\n');

// ─────────────────────────────────────────────────────────────
// Test Case 1: Insufficient Risk-Reward Ratio (RR < 1.5)
// ─────────────────────────────────────────────────────────────
(function testPoorRiskReward() {
  const candles = generateCandles(80, 'BULLISH');
  const mockSetup: Signal = {
    id: 'test-poor-rr',
    strategy: 'ICT Order Blocks',
    type: 'BUY',
    entry: 150,
    tp: 152, // 2 points profit
    sl: 148, // 2 points stop loss (1:1 RR)
    rrRatio: 1.0,
    confidence: 80,
    candleIndex: 79,
    timestamp: Math.floor(Date.now() / 1000),
  };

  const result = evaluateTradeSetup(mockSetup, candles);
  assert(result.grade === 'REJECTED', 'Setup with RR < 1.5 must be REJECTED');
  assert(
    result.rejectionReasons.includes('❌ Poor RR'),
    'Setup with RR < 1.5 must have rejection reason "❌ Poor RR"'
  );
})();

// ─────────────────────────────────────────────────────────────
// Test Case 2: Contradicting Timeframes (Buying in Premium Zone)
// ─────────────────────────────────────────────────────────────
(function testBuyInPremium() {
  const candles = generateCandlesWithSwings();
  
  // Dealing range: High=200, Low=50. Equilibrium=125.
  // Buy at 170 (Premium Zone)
  const mockSetup: Signal = {
    id: 'test-premium-buy',
    strategy: 'ICT Order Blocks',
    type: 'BUY',
    entry: 170, // entry in Premium
    tp: 195,
    sl: 160, // 2.5 RR
    rrRatio: 2.5,
    confidence: 85,
    candleIndex: 79,
    timestamp: Math.floor(Date.now() / 1000),
  };

  const result = evaluateTradeSetup(mockSetup, candles);
  // Buying at premium zone is a contradiction, should yield penalty and rejection reason
  assert(
    result.rejectionReasons.includes('❌ Premium/Discount Mismatch'),
    'Buying in Premium zone must report "❌ Premium/Discount Mismatch"'
  );
})();

// ─────────────────────────────────────────────────────────────
// Test Case 3: Weak Structure (Flat ranging market)
// ─────────────────────────────────────────────────────────────
(function testWeakStructure() {
  const candles = generateCandles(80, 'NEUTRAL');
  const mockSetup: Signal = {
    id: 'test-weak-struct',
    strategy: 'Supply & Demand',
    type: 'BUY',
    entry: 100,
    tp: 105,
    sl: 98,
    rrRatio: 2.5,
    confidence: 80,
    candleIndex: 79,
    timestamp: Math.floor(Date.now() / 1000),
  };

  const result = evaluateTradeSetup(mockSetup, candles);
  assert(
    result.rejectionReasons.includes('❌ Weak Structure'),
    'Ranging consolidation must report "❌ Weak Structure"'
  );
})();

// ─────────────────────────────────────────────────────────────
// Test Case 4: No BOS
// ─────────────────────────────────────────────────────────────
(function testNoBOS() {
  const candles = generateCandles(80, 'NEUTRAL');
  const mockSetup: Signal = {
    id: 'test-no-bos',
    strategy: 'Break of Structure',
    type: 'BUY',
    entry: 100,
    tp: 105,
    sl: 98,
    rrRatio: 2.5,
    confidence: 80,
    candleIndex: 79,
    timestamp: Math.floor(Date.now() / 1000),
  };

  const result = evaluateTradeSetup(mockSetup, candles);
  assert(
    result.rejectionReasons.includes('❌ No BOS/CHOCH Shift'),
    'Neutral trend structure must report "❌ No BOS/CHOCH Shift"'
  );
})();

console.log('\n====================================================');
console.log('✓ ALL TEST CASES PASSED SUCCESSFULLY');
console.log('====================================================');
