import { Candle } from '../lib/strategies/types';
import { runBacktestSimulation } from '../lib/engine/backtest-engine';

// Simple assertions framework
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${message}`);
    process.exit(1);
  } else {
    console.log(`✓ Passed: ${message}`);
  }
}

// Generate basic mock candles
function generateMockCandles(count: number): Candle[] {
  const candles: Candle[] = [];
  let price = 100;
  for (let i = 0; i < count; i++) {
    const change = Math.sin(i * 0.15) * 1.5 + (Math.random() - 0.5) * 0.5;
    const open = price;
    const close = price + change;
    const high = Math.max(open, close) + 0.5;
    const low = Math.min(open, close) - 0.5;

    candles.push({
      time: Math.floor(Date.now() / 1000) - (count - i) * 60,
      open,
      high,
      low,
      close,
      volume: 100,
    });
    price = close;
  }
  return candles;
}

console.log('====================================================');
console.log('THORIX ALPHA: RUNNING BACKTEST SIMULATOR TESTS');
console.log('====================================================\n');

// 1. Test simulation execution
(function testSimulationRun() {
  const candles = generateMockCandles(200);
  const result = runBacktestSimulation(candles, 'ALL', 70);

  console.log('Starting Balance:', result.stats.startingBalance);
  console.log('Ending Balance:', result.stats.endingBalance);
  console.log('Total Trades Executed:', result.stats.totalTrades);
  console.log('Wins:', result.stats.wins);
  console.log('Losses:', result.stats.losses);
  console.log('Win Rate:', result.stats.winRate, '%');
  console.log('Net Profit:', result.stats.netProfit);
  console.log('Profit Factor:', result.stats.profitFactor);
  console.log('Max Drawdown:', result.stats.maxDrawdownPct, '%');
  console.log('Trades List Length:', result.trades.length);
  console.log('Equity Curve Length:', result.equityCurve.length);

  assert(result.stats.startingBalance === 10000, 'Starting balance should be $10,000');
  assert(result.stats.totalTrades === result.stats.wins + result.stats.losses, 'Total trades must equal wins + losses');
  assert(
    Math.abs(result.stats.endingBalance - result.stats.startingBalance - result.stats.netProfit) < 0.01,
    'Net Profit must equal Ending Balance - Starting Balance'
  );
  assert(result.equityCurve.length > 0, 'Equity curve must contain entries');
})();

// 2. Test strategy filtering
(function testStrategyFiltering() {
  const candles = generateMockCandles(200);
  
  // Run with 'EMA' strategy filter
  const resultEMA = runBacktestSimulation(candles, 'EMA', 70);
  const invalidStrategyTrades = resultEMA.trades.filter(t => t.strategy !== 'ICT Order Blocks' && !t.strategy.includes('EMA'));
  assert(invalidStrategyTrades.length === 0, 'Strategy filtering must exclude non-matching setups');

  // Run with 'S/R' strategy filter
  const resultSR = runBacktestSimulation(candles, 'S/R', 70);
  const invalidSRTrades = resultSR.trades.filter(t => t.strategy !== 'Break of Structure' && !t.strategy.includes('BOS') && !t.strategy.includes('S/R'));
  assert(invalidSRTrades.length === 0, 'Strategy filtering S/R must exclude other setups');
})();

// 3. Test confidence threshold gating
(function testConfidenceGating() {
  const candles = generateMockCandles(300);
  
  // Run with low threshold (50) vs high threshold (85)
  const resultLow = runBacktestSimulation(candles, 'ALL', 50);
  const resultHigh = runBacktestSimulation(candles, 'ALL', 85);

  console.log('Trades at 50% Threshold:', resultLow.stats.totalTrades);
  console.log('Trades at 85% Threshold:', resultHigh.stats.totalTrades);

  assert(
    resultLow.stats.totalTrades >= resultHigh.stats.totalTrades,
    'Lower confidence threshold should result in equal or more trades taken'
  );
})();

console.log('\n====================================================');
console.log('✓ ALL BACKTEST SIMULATOR ENGINE TESTS PASSED');
console.log('====================================================');
