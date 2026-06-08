import { orderBlocks } from './orderBlocks';
import { supplyDemand } from './supplyDemand';
import { vwapReversion } from './vwapReversion';
import { breakOfStructure } from './breakOfStructure';
import { Candle, Signal } from './types';
import { evaluateTradeSetup, RejectionResult } from '../engine/rejection-engine';
import { findSwings, calculateMarketStructure, MarketStructure } from '../engine/indicators';
import { detectOrderBlocks, OrderBlock } from '../engine/order-blocks';
import { detectFairValueGaps, FairValueGap } from '../engine/fvg-engine';
import { calculateVolatilityIntelligence, VolatilityAnalysis } from '../engine/volatility-intelligence';
import { estimateSpikeProbability, SpikeAnalysis } from '../engine/spike-engine';
import { calculateMultiTimeframeConfluence, MultiTimeframeAnalysis } from '../engine/multi-timeframe';

export interface EngineResult {
  signals: Signal[];
  rejections: RejectionResult[];
  marketStructure: MarketStructure;
  orderBlocks: OrderBlock[];
  fvgs: FairValueGap[];
  volatilityAnalysis: VolatilityAnalysis;
  spikeAnalysis: SpikeAnalysis;
  mtfConfluence?: MultiTimeframeAnalysis;
}

/**
 * Thorix Alpha - Advanced Signal & Rejection Aggregator
 * Runs all strategies, passes setups through the multi-stage Rejection Engine,
 * saves confirmed setups (score >= 80) to Supabase, and logs rejections to the feed.
 */
export async function executeSignalEngine(
  candles: Candle[],
  instrument: string,
  timeframe: string,
  userId?: string,
  multiTimeframeCandles?: Record<string, Candle[]>
): Promise<EngineResult> {
  // 1. Run all 4 strategies to find potential setups
  const obSigs = orderBlocks(candles);
  const sdSigs = supplyDemand(candles);
  const vwapSigs = vwapReversion(candles);
  const bosSigs = breakOfStructure(candles);

  // Combine all signals
  const combined = [...obSigs, ...sdSigs, ...vwapSigs, ...bosSigs];

  // Get all active order blocks
  const activeOrderBlocks = detectOrderBlocks(candles);

  // Get all active Fair Value Gaps
  const activeFvgs = detectFairValueGaps(candles);

  // 2. De-duplicate signals within 5 candles of each other (keep highest confidence)
  combined.sort((a, b) => b.confidence - a.confidence);

  const keptRawSignals: Signal[] = [];
  for (const sig of combined) {
    const isDuplicate = keptRawSignals.some(
      (k) => Math.abs(k.candleIndex - sig.candleIndex) <= 5 && k.type === sig.type
    );
    if (!isDuplicate) {
      keptRawSignals.push(sig);
    }
  }

  // Veto conflicting BUY/SELL signals within 5 candles of each other (mutual exclusivity filter)
  const conflictIndices = new Set<number>();
  for (let i = 0; i < keptRawSignals.length; i++) {
    for (let j = i + 1; j < keptRawSignals.length; j++) {
      const sigA = keptRawSignals[i];
      const sigB = keptRawSignals[j];
      if (Math.abs(sigA.candleIndex - sigB.candleIndex) <= 5 && sigA.type !== sigB.type) {
        conflictIndices.add(i);
        conflictIndices.add(j);
      }
    }
  }

  const purifiedRawSignals = keptRawSignals.filter((_, idx) => !conflictIndices.has(idx));

  // 3. Process through the Rejection Engine
  const confirmedSignals: Signal[] = [];
  const rejections: RejectionResult[] = [];

  const mtfConfluence = multiTimeframeCandles
    ? calculateMultiTimeframeConfluence(multiTimeframeCandles)
    : undefined;

  for (const rawSig of purifiedRawSignals) {
    const evalResult = evaluateTradeSetup(rawSig, candles, mtfConfluence, instrument);
    
    if (evalResult.isRejected) {
      rejections.push(evalResult);
    } else {
      // Map evaluation results to confirmed Signal properties
      const confirmed: Signal = {
        ...rawSig,
        confluenceScore: evalResult.score,
        confluenceFactors: evalResult.penalties.map((p) => p.factor),
        tier: evalResult.score >= 90 ? 'ELITE' : 'STRONG',
        grade: evalResult.grade,
        penalties: evalResult.penalties,
      };
      confirmedSignals.push(confirmed);
    }
  }

  // Calculate current market structure of the latest candles for HUD rendering
  const swings = findSwings(candles);
  const marketStructure = calculateMarketStructure(candles, swings);

  // Calculate volatility intelligence
  const volatilityAnalysis = calculateVolatilityIntelligence(candles);

  // Calculate spike probability
  const spikeAnalysis = estimateSpikeProbability(candles, instrument);

  // Sort confirmed signals by confluenceScore descending
  confirmedSignals.sort((a, b) => (b.confluenceScore || 0) - (a.confluenceScore || 0));

  // 4. Log confirmed signals to Supabase if userId is provided
  if (userId && confirmedSignals.length > 0) {
    try {
      const { createServerClient } = await import('@/lib/supabase-server');
      const supabase = createServerClient();

      const rows = confirmedSignals.map((sig) => ({
        user_id: userId,
        strategy: sig.strategy,
        instrument,
        timeframe,
        type: sig.type,
        entry: sig.entry,
        tp: sig.tp,
        sl: sig.sl,
        rr_ratio: sig.rrRatio,
        confluence_score: sig.confluenceScore || sig.confidence,
        status: 'PENDING',
        created_at: new Date(sig.timestamp * 1000).toISOString(),
      }));

      const { error } = await supabase.from('signals').insert(rows);
      if (error) {
        console.error('[signalEngine] Supabase signals logging error:', error);
      }
    } catch (err) {
      console.error('[signalEngine] Failed to connect to Supabase server:', err);
    }
  }

  return {
    signals: confirmedSignals,
    rejections,
    marketStructure,
    orderBlocks: activeOrderBlocks,
    fvgs: activeFvgs,
    volatilityAnalysis,
    spikeAnalysis,
    mtfConfluence,
  };
}
