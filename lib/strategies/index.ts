// ─────────────────────────────────────────────────────────────
// Signalix – Strategy barrel export & combined executor
// ─────────────────────────────────────────────────────────────

// Re‑export shared types & helpers
export type { Candle, Signal, StrategyFunction } from './types';
export { calculateATR, calculateSMA, calculateStdDev, clamp } from './types';

// Re‑export new strategies
export { orderBlocks } from './orderBlocks';
export { supplyDemand } from './supplyDemand';
export { vwapReversion, calculateVWAP } from './vwapReversion';
export { breakOfStructure } from './breakOfStructure';

// Re‑export signal engine aggregator
export { executeSignalEngine } from './signalEngine';
