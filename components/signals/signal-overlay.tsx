'use client';

import React, { useMemo } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Target,
  Shield,
  Clock,
  Activity,
  Radar,
} from 'lucide-react';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

export type SignalStrategy = 'EMA' | 'RSI' | 'BOLLINGER' | 'S/R';
export type SignalType = 'BUY' | 'SELL';
export type SignalStatus = 'PENDING' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export interface Signal {
  id: string;
  strategy: SignalStrategy;
  type: SignalType;
  instrument: string;
  entryPrice: number;
  takeProfit: number;
  stopLoss: number;
  rrRatio: number;
  confluenceScore: number; // 0–100
  timeframe: string;
  status: SignalStatus;
  createdAt: string | number | Date;
  confluenceFactors?: string[];
  tier?: 'ELITE' | 'STRONG' | 'FILTERED';
}

export interface SignalOverlayProps {
  signals: Signal[];
  activeStrategy: string; // strategy name or 'ALL'
}

/* ------------------------------------------------------------------ */
/*  Colour maps                                                        */
/* ------------------------------------------------------------------ */

const STRATEGY_COLORS: Record<SignalStrategy, string> = {
  EMA: '#00E5FF',
  RSI: '#f59e0b',
  BOLLINGER: '#a855f7',
  'S/R': '#ec4899',
};

const TYPE_COLORS: Record<SignalType, string> = {
  BUY: '#00c87a',
  SELL: '#ff3d5a',
};

const STATUS_MAP: Record<SignalStatus, { color: string; label: string }> = {
  PENDING: { color: '#facc15', label: 'PENDING' },
  ACTIVE: { color: '#00E5FF', label: 'ACTIVE' },
  COMPLETED: { color: '#00ff96', label: 'COMPLETED' },
  CANCELLED: { color: '#6b7280', label: 'CANCELLED' },
};

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function relativeTime(date: string | number | Date): string {
  const now = Date.now();
  const then = new Date(date).getTime();
  const diffSec = Math.max(0, Math.floor((now - then) / 1000));

  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

function formatPrice(price: number): string {
  return price.toFixed(price < 10 ? 5 : 2);
}

/* ------------------------------------------------------------------ */
/*  Sub-components                                                     */
/* ------------------------------------------------------------------ */

function StrategyBadge({ strategy }: { strategy: SignalStrategy }) {
  const bg = STRATEGY_COLORS[strategy] ?? '#00E5FF';
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
      style={{ backgroundColor: `${bg}20`, color: bg, border: `1px solid ${bg}40` }}
    >
      {strategy}
    </span>
  );
}

function TypeBadge({ type }: { type: SignalType }) {
  const bg = TYPE_COLORS[type];
  const Icon = type === 'BUY' ? TrendingUp : TrendingDown;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
      style={{ backgroundColor: `${bg}20`, color: bg, border: `1px solid ${bg}40` }}
    >
      <Icon size={10} />
      {type}
    </span>
  );
}

function StatusDot({ status }: { status: SignalStatus }) {
  const { color, label } = STATUS_MAP[status];
  return (
    <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider" style={{ color }}>
      <span
        className="inline-block h-1.5 w-1.5 rounded-full"
        style={{
          backgroundColor: color,
          boxShadow: status === 'ACTIVE' ? `0 0 6px ${color}` : undefined,
        }}
      />
      {label}
    </span>
  );
}

function TierBadge({ tier }: { tier?: 'ELITE' | 'STRONG' | 'FILTERED' }) {
  if (!tier || tier === 'FILTERED') return null;
  const isElite = tier === 'ELITE';
  const color = isElite ? '#ff3d5a' : '#f59e0b';
  const glow = isElite ? '0 0 10px rgba(255, 61, 90, 0.6)' : 'none';

  return (
    <span
      className="inline-flex items-center rounded px-1.5 py-0.5 text-[9px] font-bold tracking-wider"
      style={{
        backgroundColor: `${color}15`,
        color: color,
        border: `1px solid ${color}35`,
        boxShadow: glow,
        textShadow: isElite ? `0 0 4px ${color}` : 'none',
      }}
    >
      {tier}
    </span>
  );
}

function ConfluenceBar({ score, tier }: { score: number; tier?: 'ELITE' | 'STRONG' | 'FILTERED' }) {
  const clamped = Math.min(100, Math.max(0, score));
  let barColor =
    clamped >= 75 ? '#00ff96' : clamped >= 50 ? '#00E5FF' : clamped >= 25 ? '#f59e0b' : '#ff3d5a';

  if (tier === 'ELITE') {
    barColor = '#ff3d5a';
  } else if (tier === 'STRONG') {
    barColor = '#f59e0b';
  }

  return (
    <div className="flex items-center gap-2">
      <span className="text-[10px] uppercase tracking-wider text-gray-500">Confluence</span>
      <div className="relative h-1.5 w-16 overflow-hidden rounded-full bg-white/5">
        <div
          className="absolute inset-y-0 left-0 rounded-full transition-all duration-500"
          style={{
            width: `${clamped}%`,
            backgroundColor: barColor,
            boxShadow: tier === 'ELITE' ? '0 0 6px rgba(255, 61, 90, 0.6)' : undefined,
          }}
        />
      </div>
      <span className="font-mono text-[10px]" style={{ color: barColor }}>
        {clamped}%
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Signal Card                                                        */
/* ------------------------------------------------------------------ */

function SignalCard({ signal }: { signal: Signal }) {
  return (
    <div
      className="animate-signal-fade-in rounded-lg border p-3 transition-colors hover:border-[#00E5FF]/20"
      style={{
        background: 'rgba(10, 26, 36, 0.45)',
        borderColor: 'rgba(0, 229, 255, 0.08)',
      }}
    >
      {/* Top row — badges */}
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <StrategyBadge strategy={signal.strategy} />
          <TypeBadge type={signal.type} />
          <TierBadge tier={signal.tier} />
        </div>
        <StatusDot status={signal.status} />
      </div>

      {/* Instrument */}
      <p className="mb-2 font-[Rajdhani,sans-serif] text-sm font-semibold tracking-wide text-white/90">
        {signal.instrument}
      </p>

      {/* Prices */}
      <div className="mb-2 grid grid-cols-3 gap-2 text-[11px]">
        <div>
          <span className="flex items-center gap-1 text-gray-500">
            <Activity size={10} /> Entry
          </span>
          <span className="font-mono text-white/80">{formatPrice(signal.entryPrice)}</span>
        </div>
        <div>
          <span className="flex items-center gap-1 text-[#00ff96]/70">
            <Target size={10} /> TP
          </span>
          <span className="font-mono text-[#00ff96]">{formatPrice(signal.takeProfit)}</span>
        </div>
        <div>
          <span className="flex items-center gap-1 text-[#ff3d5a]/70">
            <Shield size={10} /> SL
          </span>
          <span className="font-mono text-[#ff3d5a]">{formatPrice(signal.stopLoss)}</span>
        </div>
      </div>

      {/* Meta row */}
      <div className="mb-2 flex items-center justify-between text-[10px]">
        <ConfluenceBar score={signal.confluenceScore} tier={signal.tier} />
      </div>

      {/* Confluence Factors */}
      {signal.confluenceFactors && signal.confluenceFactors.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1">
          {signal.confluenceFactors.map((factor, idx) => (
            <span
              key={idx}
              className="inline-flex items-center gap-1 rounded bg-white/5 px-1.5 py-0.5 text-[9px] font-mono text-white/60 border border-white/5"
            >
              <span className="text-[#00c87a] font-bold">✓</span> {factor}
            </span>
          ))}
        </div>
      )}

      {/* Bottom row */}
      <div className="flex items-center justify-between text-[10px] text-gray-500">
        <div className="flex items-center gap-3">
          <span className="font-mono text-white/60">RR {signal.rrRatio.toFixed(1)}</span>
          <span
            className="rounded bg-white/5 px-1.5 py-0.5 font-mono uppercase"
            style={{ color: '#00E5FF' }}
          >
            {signal.timeframe}
          </span>
        </div>
        <span className="flex items-center gap-1">
          <Clock size={10} />
          {relativeTime(signal.createdAt)}
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Main Component                                                     */
/* ------------------------------------------------------------------ */

export default function SignalOverlay({ signals, activeStrategy }: SignalOverlayProps) {
  const filtered = useMemo(() => {
    if (activeStrategy === 'ALL') return signals;
    return signals.filter((s) => s.strategy === activeStrategy);
  }, [signals, activeStrategy]);

  return (
    <aside
      className="flex h-full w-full flex-col overflow-hidden rounded-xl border backdrop-blur-xl"
      style={{
        background: 'rgba(10, 26, 36, 0.6)',
        borderColor: 'rgba(0, 229, 255, 0.1)',
      }}
    >
      {/* ---- Header ---- */}
      <div
        className="flex items-center justify-between border-b px-4 py-3"
        style={{ borderColor: 'rgba(0, 229, 255, 0.1)' }}
      >
        <div className="flex items-center gap-2">
          {/* Pulsing dot */}
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#00E5FF] opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-[#00E5FF]" />
          </span>
          <h2 className="font-[Rajdhani,sans-serif] text-sm font-bold uppercase tracking-widest text-white/90">
            Signal Feed
          </h2>
        </div>

        {/* Count badge */}
        <span
          className="rounded-full px-2 py-0.5 font-mono text-[10px] font-bold"
          style={{
            backgroundColor: 'rgba(0, 229, 255, 0.1)',
            color: '#00E5FF',
            border: '1px solid rgba(0, 229, 255, 0.2)',
          }}
        >
          {filtered.length}
        </span>
      </div>

      {/* ---- Signal List ---- */}
      <div className="custom-scrollbar flex-1 space-y-2 overflow-y-auto p-3">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-gray-500">
            <Radar size={32} className="opacity-40" />
            <span className="font-[Rajdhani,sans-serif] text-xs uppercase tracking-widest">
              No Active Signals
            </span>
          </div>
        ) : (
          filtered.map((signal) => <SignalCard key={signal.id} signal={signal} />)
        )}
      </div>

      {/* ---- Inline keyframes (scoped via global style tag) ---- */}
      <style jsx global>{`
        @keyframes signal-fade-in {
          from {
            opacity: 0;
            transform: translateY(8px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        .animate-signal-fade-in {
          animation: signal-fade-in 0.35s ease-out both;
        }

        /* Thin custom scrollbar */
        .custom-scrollbar::-webkit-scrollbar {
          width: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(0, 229, 255, 0.15);
          border-radius: 2px;
        }
      `}</style>
    </aside>
  );
}
