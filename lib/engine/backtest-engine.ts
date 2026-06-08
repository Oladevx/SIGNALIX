import { Candle, Signal } from '../strategies/types';
import { evaluateTradeSetup } from './rejection-engine';
import { orderBlocks } from '../strategies/orderBlocks';
import { supplyDemand } from '../strategies/supplyDemand';
import { vwapReversion } from '../strategies/vwapReversion';
import { breakOfStructure } from '../strategies/breakOfStructure';

export interface BacktestTrade {
  id: string;
  type: 'BUY' | 'SELL';
  strategy: string;
  entryIndex: number;
  entryTime: number;
  entryPrice: number;
  exitIndex?: number;
  exitTime?: number;
  exitPrice?: number;
  sl: number;
  tp: number;
  rrRatio: number;
  confluenceScore: number;
  status: 'WIN' | 'LOSS' | 'OPEN';
  profit: number;
}

export interface BacktestResult {
  trades: BacktestTrade[];
  equityCurve: { time: number; balance: number }[];
  stats: {
    startingBalance: number;
    endingBalance: number;
    totalTrades: number;
    wins: number;
    losses: number;
    winRate: number;
    netProfit: number;
    profitFactor: number;
    maxDrawdownPct: number;
  };
}

/**
 * Historical Backtesting Simulator Engine
 * Sequentially executes strategy rules, filters using Confluence IQ rejections,
 * tracks capital drawdowns, and aggregates final metrics.
 */
export function runBacktestSimulation(
  candles: Candle[],
  strategyFilter: string = 'ALL',
  confidenceThreshold: number = 70
): BacktestResult {
  const trades: BacktestTrade[] = [];
  const startBalance = 10000;
  let balance = startBalance;
  const equityCurve: { time: number; balance: number }[] = [
    { time: candles[0]?.time || 0, balance: startBalance }
  ];

  if (candles.length < 50) {
    return {
      trades: [],
      equityCurve,
      stats: {
        startingBalance: startBalance,
        endingBalance: balance,
        totalTrades: 0,
        wins: 0,
        losses: 0,
        winRate: 0,
        netProfit: 0,
        profitFactor: 0,
        maxDrawdownPct: 0,
      }
    };
  }

  // 1. Run all strategies across historical candle series
  const obSigs = orderBlocks(candles);
  const sdSigs = supplyDemand(candles);
  const vwapSigs = vwapReversion(candles);
  const bosSigs = breakOfStructure(candles);

  const rawSignals = [...obSigs, ...sdSigs, ...vwapSigs, ...bosSigs];

  // Map strategy names for filtering
  const getStrategyKey = (name: string): string => {
    const sName = name.toUpperCase();
    if (sName.includes('EMA') || sName.includes('ORDER BLOCK') || sName.includes('ICT')) return 'EMA';
    if (sName.includes('RSI') || sName.includes('SUPPLY') || sName.includes('DEMAND')) return 'RSI';
    if (sName.includes('BOLL') || sName.includes('BOLLINGER') || sName.includes('VWAP')) return 'BOLLINGER';
    if (sName.includes('SUPPORT') || sName.includes('S/R') || sName.includes('STRUCTURE') || sName.includes('BOS')) return 'S/R';
    return name;
  };

  // Group raw signals by candleIndex for fast index lookup
  const signalsByIdx = new Map<number, Signal[]>();
  for (const sig of rawSignals) {
    if (strategyFilter !== 'ALL') {
      const key = getStrategyKey(sig.strategy);
      if (key !== strategyFilter && sig.strategy !== strategyFilter) {
        continue;
      }
    }
    const idx = sig.candleIndex;
    if (!signalsByIdx.has(idx)) {
      signalsByIdx.set(idx, []);
    }
    signalsByIdx.get(idx)!.push(sig);
  }

  let activeTrade: {
    id: string;
    type: 'BUY' | 'SELL';
    strategy: string;
    entryPrice: number;
    sl: number;
    tp: number;
    rrRatio: number;
    confluenceScore: number;
    entryIndex: number;
    entryTime: number;
    riskAmount: number;
  } | null = null;

  let peakBalance = startBalance;
  let maxDrawdownPct = 0;
  let wins = 0;
  let losses = 0;
  let totalWinProfit = 0;
  let totalLossValue = 0;

  // 2. Loop chronologically through historical series
  for (let i = 50; i < candles.length; i++) {
    const candle = candles[i];

    // Check active position outcomes first
    if (activeTrade) {
      let isClosed = false;
      let profit = 0;
      let exitPrice = 0;

      if (activeTrade.type === 'BUY') {
        if (candle.low <= activeTrade.sl) {
          isClosed = true;
          exitPrice = activeTrade.sl;
          profit = -activeTrade.riskAmount;
        } else if (candle.high >= activeTrade.tp) {
          isClosed = true;
          exitPrice = activeTrade.tp;
          profit = activeTrade.riskAmount * activeTrade.rrRatio;
        }
      } else {
        if (candle.high >= activeTrade.sl) {
          isClosed = true;
          exitPrice = activeTrade.sl;
          profit = -activeTrade.riskAmount;
        } else if (candle.low <= activeTrade.tp) {
          isClosed = true;
          exitPrice = activeTrade.tp;
          profit = activeTrade.riskAmount * activeTrade.rrRatio;
        }
      }

      if (isClosed) {
        balance += profit;
        if (profit > 0) {
          wins++;
          totalWinProfit += profit;
        } else {
          losses++;
          totalLossValue += Math.abs(profit);
        }

        const index = trades.findIndex(t => t.id === activeTrade!.id);
        if (index !== -1) {
          trades[index] = {
            ...trades[index],
            exitIndex: i,
            exitTime: candle.time,
            exitPrice,
            status: profit > 0 ? 'WIN' : 'LOSS',
            profit,
          };
        }

        if (balance > peakBalance) {
          peakBalance = balance;
        } else {
          const dd = ((peakBalance - balance) / peakBalance) * 100;
          if (dd > maxDrawdownPct) {
            maxDrawdownPct = dd;
          }
        }

        equityCurve.push({ time: candle.time, balance });
        activeTrade = null;
      }
    }

    // Check for new signals if no active position
    if (!activeTrade && i < candles.length - 1) {
      const candidates = signalsByIdx.get(i) || [];
      if (candidates.length > 0) {
        candidates.sort((a, b) => b.confidence - a.confidence);
        const rawSig = candidates[0];

        const candlesSlice = candles.slice(0, i + 1);
        const evalResult = evaluateTradeSetup(rawSig, candlesSlice);

        if (!evalResult.isRejected && evalResult.score >= confidenceThreshold) {
          const riskAmount = balance * 0.02; // Risk 2% of current balance per trade
          const slDist = Math.abs(rawSig.entry - rawSig.sl);
          const tpDist = Math.abs(rawSig.tp - rawSig.entry);
          const rr = slDist > 0 ? (tpDist / slDist) : 0;

          if (rr >= 1.5) {
            const tradeId = `bt_${rawSig.strategy.replace(/\s+/g, '_')}_${i}`;
            activeTrade = {
              id: tradeId,
              type: rawSig.type,
              strategy: rawSig.strategy,
              entryPrice: rawSig.entry,
              sl: rawSig.sl,
              tp: rawSig.tp,
              rrRatio: rr,
              confluenceScore: evalResult.score,
              entryIndex: i,
              entryTime: candle.time,
              riskAmount,
            };

            trades.push({
              id: tradeId,
              type: rawSig.type,
              strategy: rawSig.strategy,
              entryIndex: i,
              entryTime: candle.time,
              entryPrice: rawSig.entry,
              sl: rawSig.sl,
              tp: rawSig.tp,
              rrRatio: rr,
              confluenceScore: evalResult.score,
              status: 'OPEN',
              profit: 0,
            });
          }
        }
      }
    }
  }

  // Handle open trade remaining at the end of history
  if (activeTrade) {
    const lastCandle = candles[candles.length - 1];
    const index = trades.findIndex(t => t.id === activeTrade!.id);
    if (index !== -1) {
      trades[index] = {
        ...trades[index],
        exitIndex: candles.length - 1,
        exitTime: lastCandle.time,
        exitPrice: lastCandle.close,
        status: 'OPEN',
        profit: 0,
      };
    }
  }

  const netProfit = balance - startBalance;
  const totalTrades = wins + losses;
  const winRate = totalTrades > 0 ? Math.round((wins / totalTrades) * 100) : 0;
  const profitFactor = totalLossValue > 0 ? parseFloat((totalWinProfit / totalLossValue).toFixed(2)) : totalWinProfit > 0 ? 99.9 : 0;

  return {
    trades,
    equityCurve,
    stats: {
      startingBalance: startBalance,
      endingBalance: balance,
      totalTrades,
      wins,
      losses,
      winRate,
      netProfit,
      profitFactor,
      maxDrawdownPct: parseFloat(maxDrawdownPct.toFixed(2)),
    }
  };
}
