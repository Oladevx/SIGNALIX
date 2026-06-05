// ---------------------------------------------------------------------------
// Zustand global trading store
// ---------------------------------------------------------------------------

import { create } from 'zustand';

// ── Domain types ───────────────────────────────────────────────────────────

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface Signal {
  id: string;
  type: 'BUY' | 'SELL';
  strategy: string;
  instrument: string;
  timeframe: string;
  entry: number;
  tp: number;
  sl: number;
  rr_ratio: number;
  time: number;
  confidence: number;
  /** Whether the signal has been acted on */
  executed: boolean;
  confluenceScore?: number;
  confluenceFactors?: string[];
  tier?: 'ELITE' | 'STRONG' | 'FILTERED';
}

export interface Trade {
  id: string;
  contractId?: number;
  instrument: string;
  type: 'BUY' | 'SELL';
  entryPrice: number;
  exitPrice?: number;
  stake: number;
  payout?: number;
  profit?: number;
  status: 'open' | 'won' | 'lost' | 'sold' | 'pending';
  openTime: number;
  closeTime?: number;
  strategy: string;
  signalId?: string;
}

// ── State shape ────────────────────────────────────────────────────────────

interface TradingState {
  // Market data
  candles: Candle[];
  currentTick: number | null;

  // Signals & trades
  signals: Signal[];
  trades: Trade[];

  // Active selections
  activeInstrument: string;
  activeTimeframe: string;
  activeStrategy: string;

  // Connection / account
  isConnected: boolean;
  balance: number | null;
  userId: string | null;
}

// ── Actions ────────────────────────────────────────────────────────────────

interface TradingActions {
  // Candles
  setCandles: (candles: Candle[]) => void;
  addCandle: (candle: Candle) => void;
  updateLastCandle: (candle: Partial<Candle>) => void;

  // Tick
  setCurrentTick: (tick: number | null) => void;

  // Signals
  setSignals: (signals: Signal[]) => void;
  addSignal: (signal: Signal) => void;

  // Trades
  setTrades: (trades: Trade[]) => void;
  addTrade: (trade: Trade) => void;
  updateTrade: (id: string, update: Partial<Trade>) => void;

  // Selections
  setActiveInstrument: (instrument: string) => void;
  setActiveTimeframe: (timeframe: string) => void;
  setActiveStrategy: (strategy: string) => void;

  // Connection / account
  setConnected: (connected: boolean) => void;
  setBalance: (balance: number | null) => void;
  setUserId: (userId: string | null) => void;

  // Full reset
  reset: () => void;
}

// ── Initial state ──────────────────────────────────────────────────────────

const initialState: TradingState = {
  candles: [],
  currentTick: null,
  signals: [],
  trades: [],
  activeInstrument: 'R_100',
  activeTimeframe: '1m',
  activeStrategy: 'ALL',
  isConnected: false,
  balance: null,
  userId: null,
};

// ── Store ──────────────────────────────────────────────────────────────────

export const useTradingStore = create<TradingState & TradingActions>(
  (set) => ({
    ...initialState,

    // ── Candles ────────────────────────────────────────────────────────

    setCandles: (candles) => set({ candles }),

    addCandle: (candle) =>
      set((state) => ({ candles: [...state.candles, candle] })),

    updateLastCandle: (update) =>
      set((state) => {
        if (state.candles.length === 0) return state;
        const updated = [...state.candles];
        const last = updated[updated.length - 1];
        updated[updated.length - 1] = { ...last, ...update };
        return { candles: updated };
      }),

    // ── Tick ───────────────────────────────────────────────────────────

    setCurrentTick: (tick) => set({ currentTick: tick }),

    // ── Signals ────────────────────────────────────────────────────────

    setSignals: (signals) => set({ signals }),

    addSignal: (signal) =>
      set((state) => ({ signals: [signal, ...state.signals] })),

    // ── Trades ─────────────────────────────────────────────────────────

    setTrades: (trades) => set({ trades }),

    addTrade: (trade) =>
      set((state) => ({ trades: [trade, ...state.trades] })),

    updateTrade: (id, update) =>
      set((state) => ({
        trades: state.trades.map((t) =>
          t.id === id ? { ...t, ...update } : t,
        ),
      })),

    // ── Selections ─────────────────────────────────────────────────────

    setActiveInstrument: (instrument) =>
      set({ activeInstrument: instrument }),

    setActiveTimeframe: (timeframe) => set({ activeTimeframe: timeframe }),

    setActiveStrategy: (strategy) => set({ activeStrategy: strategy }),

    // ── Connection / account ───────────────────────────────────────────

    setConnected: (connected) => set({ isConnected: connected }),

    setBalance: (balance) => set({ balance }),

    setUserId: (userId) => set({ userId }),

    // ── Reset ──────────────────────────────────────────────────────────

    reset: () => set(initialState),
  }),
);
