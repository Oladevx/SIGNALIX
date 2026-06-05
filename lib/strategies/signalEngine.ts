import { orderBlocks } from './orderBlocks';
import { supplyDemand } from './supplyDemand';
import { vwapReversion } from './vwapReversion';
import { breakOfStructure } from './breakOfStructure';
import { scoreConfluence } from './confluenceScorer';
import { Candle, Signal } from './types';

/**
 * Signal Aggregator
 * Runs all 4 strategies in parallel
 * De-duplicates signals within 5 candles of each other (keeps highest confidence)
 * Returns Signal[] sorted by confluenceScore descending
 * Logs new signals to the Supabase signals table if userId is provided
 */
export async function executeSignalEngine(
  candles: Candle[],
  instrument: string,
  timeframe: string,
  userId?: string
): Promise<Signal[]> {
  // 1. Run all 4 strategies
  const obSigs = orderBlocks(candles);
  const sdSigs = supplyDemand(candles);
  const vwapSigs = vwapReversion(candles);
  const bosSigs = breakOfStructure(candles);

  // Combine all signals
  const combined = [...obSigs, ...sdSigs, ...vwapSigs, ...bosSigs];

  // 2. De-duplicate signals within 5 candles of each other
  // Sort by confidence descending so we evaluate and keep the highest confidence first
  combined.sort((a, b) => b.confidence - a.confidence);

  const kept: Signal[] = [];
  for (const sig of combined) {
    const isDuplicate = kept.some(
      (k) => Math.abs(k.candleIndex - sig.candleIndex) <= 5 && k.type === sig.type
    );
    if (!isDuplicate) {
      kept.push(sig);
    }
  }

  // 3. Score confluence for each signal and filter out those in the FILTERED tier
  const scoredSignals = kept.map((sig) => {
    const { confluenceScore, tier, confluenceFactors } = scoreConfluence(
      sig,
      candles,
      combined, // Pass the allStrategyResults pool
      timeframe,
      sig.timestamp
    );

    return {
      ...sig,
      confluenceScore,
      confluenceFactors,
      tier,
    };
  });

  // Keep only ELITE and STRONG tiers
  const passedSignals = scoredSignals.filter((s) => s.tier !== 'FILTERED');

  // Sort final results by confluenceScore descending
  passedSignals.sort((a, b) => (b.confluenceScore || 0) - (a.confluenceScore || 0));

  // 4. Log new signals to Supabase if a userId is provided
  if (userId && passedSignals.length > 0) {
    try {
      const { createServerClient } = await import('@/lib/supabase-server');
      const supabase = createServerClient();

      const rows = passedSignals.map((sig) => ({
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

  return passedSignals;
}
