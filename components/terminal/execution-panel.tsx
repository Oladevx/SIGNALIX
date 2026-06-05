'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Terminal,
  TrendingUp,
  TrendingDown,
  DollarSign,
  Zap,
} from 'lucide-react';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

export interface ExecutionPanelProps {
  balance: number | null;
  currentTick: number | null;
  activeInstrument: string;
  onBuy: (lotSize: number, duration: string) => void;
  onSell: (lotSize: number, duration: string) => void;
}

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const DURATIONS = [
  '1t',
  '5t',
  '15t',
  '30t',
  '1m',
  '5m',
  '15m',
  '30m',
  '1h',
] as const;

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function formatPrice(price: number | null): string {
  if (price === null) return '—';
  return price.toFixed(price < 10 ? 5 : 2);
}

function formatBalance(bal: number | null): string {
  if (bal === null) return '—';
  return bal.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  });
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function ExecutionPanel({
  balance,
  currentTick,
  activeInstrument,
  onBuy,
  onSell,
}: ExecutionPanelProps) {
  /* ---------- Local state ---------- */
  const [lotSize, setLotSize] = useState<number>(1);
  const [duration, setDuration] = useState<string>('1m');

  /* ---------- Track tick direction ---------- */
  const prevTickRef = useRef<number | null>(null);
  const [tickDirection, setTickDirection] = useState<'up' | 'down' | 'neutral'>('neutral');

  useEffect(() => {
    if (currentTick === null) return;
    if (prevTickRef.current !== null) {
      if (currentTick > prevTickRef.current) setTickDirection('up');
      else if (currentTick < prevTickRef.current) setTickDirection('down');
      else setTickDirection('neutral');
    }
    prevTickRef.current = currentTick;
  }, [currentTick]);

  const priceColor =
    tickDirection === 'up'
      ? '#00c87a'
      : tickDirection === 'down'
        ? '#ff3d5a'
        : '#ffffff';

  /* ---------- Disabled state ---------- */
  const isDisabled = balance === null || currentTick === null;

  /* ---------- Handlers ---------- */
  const handleBuy = useCallback(() => {
    if (isDisabled) return;
    onBuy(lotSize, duration);
  }, [isDisabled, onBuy, lotSize, duration]);

  const handleSell = useCallback(() => {
    if (isDisabled) return;
    onSell(lotSize, duration);
  }, [isDisabled, onSell, lotSize, duration]);

  /* ---------- Render ---------- */
  return (
    <section
      className="flex w-full flex-col overflow-hidden rounded-xl border backdrop-blur-xl"
      style={{
        background: 'rgba(10, 26, 36, 0.6)',
        borderColor: 'rgba(0, 229, 255, 0.1)',
      }}
    >
      {/* ---- Header ---- */}
      <div
        className="flex items-center gap-2 border-b px-4 py-3"
        style={{ borderColor: 'rgba(0, 229, 255, 0.1)' }}
      >
        <Terminal size={14} className="text-[#00E5FF]" />
        <h2 className="font-[Rajdhani,sans-serif] text-sm font-bold uppercase tracking-widest text-white/90">
          Execution Terminal
        </h2>
      </div>

      <div className="space-y-4 p-4">
        {/* ---- Price & Info Row ---- */}
        <div className="flex items-end justify-between">
          {/* Live price */}
          <div>
            <span className="mb-1 block text-[10px] uppercase tracking-wider text-gray-500">
              Current Price
            </span>
            <span
              className="font-mono text-3xl font-bold transition-colors duration-200"
              style={{ color: priceColor }}
            >
              {formatPrice(currentTick)}
            </span>
          </div>

          {/* Instrument badge */}
          <span
            className="rounded-md px-2 py-1 font-[Rajdhani,sans-serif] text-xs font-bold uppercase tracking-wider"
            style={{
              backgroundColor: 'rgba(0, 229, 255, 0.08)',
              color: '#00E5FF',
              border: '1px solid rgba(0, 229, 255, 0.15)',
            }}
          >
            {activeInstrument}
          </span>
        </div>

        {/* ---- Balance ---- */}
        <div
          className="flex items-center gap-2 rounded-lg border px-3 py-2"
          style={{
            background: 'rgba(0, 200, 122, 0.04)',
            borderColor: 'rgba(0, 200, 122, 0.1)',
          }}
        >
          <DollarSign size={14} className="text-[#00c87a]" />
          <div>
            <span className="block text-[10px] uppercase tracking-wider text-gray-500">
              Account Balance
            </span>
            <span className="font-mono text-sm font-semibold text-white/90">
              {formatBalance(balance)}
            </span>
          </div>
        </div>

        {/* ---- Inputs ---- */}
        <div className="grid grid-cols-2 gap-3">
          {/* Lot size */}
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-wider text-gray-500">
              Stake / Lot Size
            </label>
            <input
              type="number"
              min={0.01}
              step={0.01}
              value={lotSize}
              onChange={(e) => setLotSize(Math.max(0.01, parseFloat(e.target.value) || 0.01))}
              className="w-full border-b bg-transparent pb-1 font-mono text-sm text-white/90 outline-none transition-colors focus:border-[#00E5FF]"
              style={{ borderColor: 'rgba(0, 229, 255, 0.15)' }}
            />
          </div>

          {/* Duration */}
          <div>
            <label className="mb-1 block text-[10px] uppercase tracking-wider text-gray-500">
              Duration
            </label>
            <select
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="w-full appearance-none border-b bg-transparent pb-1 font-mono text-sm text-white/90 outline-none transition-colors focus:border-[#00E5FF]"
              style={{
                borderColor: 'rgba(0, 229, 255, 0.15)',
                // small chevron via background-image
                backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='%2300E5FF'/%3E%3C/svg%3E")`,
                backgroundRepeat: 'no-repeat',
                backgroundPosition: 'right 0 center',
              }}
            >
              {DURATIONS.map((d) => (
                <option key={d} value={d} className="bg-[#040c14] text-white">
                  {d}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* ---- Action Buttons ---- */}
        <div className="grid grid-cols-2 gap-3">
          {/* BUY / RISE */}
          <button
            onClick={handleBuy}
            disabled={isDisabled}
            className="group relative flex items-center justify-center gap-2 rounded-lg py-3 font-[Rajdhani,sans-serif] text-sm font-bold uppercase tracking-wider text-white transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100"
            style={{
              background: isDisabled
                ? 'rgba(0, 200, 122, 0.15)'
                : '#00c87a',
              boxShadow: isDisabled
                ? 'none'
                : '0 0 20px rgba(0, 200, 122, 0.25)',
            }}
            onMouseEnter={(e) => {
              if (!isDisabled)
                (e.currentTarget as HTMLElement).style.boxShadow =
                  '0 0 30px rgba(0, 200, 122, 0.45)';
            }}
            onMouseLeave={(e) => {
              if (!isDisabled)
                (e.currentTarget as HTMLElement).style.boxShadow =
                  '0 0 20px rgba(0, 200, 122, 0.25)';
            }}
          >
            <TrendingUp size={16} />
            BUY / RISE
          </button>

          {/* SELL / FALL */}
          <button
            onClick={handleSell}
            disabled={isDisabled}
            className="group relative flex items-center justify-center gap-2 rounded-lg py-3 font-[Rajdhani,sans-serif] text-sm font-bold uppercase tracking-wider text-white transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100"
            style={{
              background: isDisabled
                ? 'rgba(255, 61, 90, 0.15)'
                : '#ff3d5a',
              boxShadow: isDisabled
                ? 'none'
                : '0 0 20px rgba(255, 61, 90, 0.25)',
            }}
            onMouseEnter={(e) => {
              if (!isDisabled)
                (e.currentTarget as HTMLElement).style.boxShadow =
                  '0 0 30px rgba(255, 61, 90, 0.45)';
            }}
            onMouseLeave={(e) => {
              if (!isDisabled)
                (e.currentTarget as HTMLElement).style.boxShadow =
                  '0 0 20px rgba(255, 61, 90, 0.25)';
            }}
          >
            <TrendingDown size={16} />
            SELL / FALL
          </button>
        </div>

        {/* ---- Quick Stats ---- */}
        <div
          className="grid grid-cols-3 gap-2 rounded-lg border p-3"
          style={{
            background: 'rgba(10, 26, 36, 0.4)',
            borderColor: 'rgba(0, 229, 255, 0.06)',
          }}
        >
          <QuickStat icon={<Zap size={12} />} label="Win Rate" value="—" color="#00E5FF" />
          <QuickStat
            icon={<TrendingUp size={12} />}
            label="Total Trades"
            value="0"
            color="#00ff96"
          />
          <QuickStat
            icon={<Terminal size={12} />}
            label="Active Pos."
            value="0"
            color="#f59e0b"
          />
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/*  Quick Stat Chip                                                    */
/* ------------------------------------------------------------------ */

function QuickStat({
  icon,
  label,
  value,
  color,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  color: string;
}) {
  return (
    <div className="flex flex-col items-center gap-1 text-center">
      <span style={{ color }} className="opacity-60">
        {icon}
      </span>
      <span className="text-[10px] uppercase tracking-wider text-gray-500">{label}</span>
      <span className="font-mono text-xs font-semibold" style={{ color }}>
        {value}
      </span>
    </div>
  );
}
