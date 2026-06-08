'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase';
import { useTradingStore } from '@/store/trading-store';
import {
  TrendingUp,
  TrendingDown,
  Calendar,
  DollarSign,
  BarChart3,
  Layers,
  Award,
  BookOpen,
  ArrowLeft,
  Trash2,
  Edit3,
  Save,
  Clock,
  Sparkles,
  Search,
  CheckCircle,
  XCircle,
  HelpCircle,
  Activity,
  GraduationCap
} from 'lucide-react';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface TradeRow {
  id: string;
  opened_at: string;
  closed_at: string | null;
  instrument: string;
  type: 'BUY' | 'SELL';
  entry_price: number;
  close_price: number | null;
  pnl_pips: number | null;
  status: 'OPEN' | 'CLOSED';
  notes: string | null;
  strategy: string;
}

/* ------------------------------------------------------------------ */
/*  Mock Data Generator                                               */
/* ------------------------------------------------------------------ */

const GENERATE_MOCK_TRADES = (): TradeRow[] => {
  const strategies = ['ICT Order Blocks', 'Supply & Demand', 'VWAP Reversion', 'Break of Structure'];
  const instruments = ['R_100', 'R_75', 'frxEURUSD', 'frxGBPUSD', 'frxXAUUSD'];
  const mockTrades: TradeRow[] = [];
  const now = new Date();

  // Create 45 trades over the last 90 days
  for (let i = 0; i < 45; i++) {
    const daysAgo = Math.floor(Math.random() * 90) + 1;
    const openedDate = new Date();
    openedDate.setDate(now.getDate() - daysAgo);
    openedDate.setHours(Math.floor(Math.random() * 12) + 8, Math.floor(Math.random() * 60));

    const closedDate = new Date(openedDate);
    closedDate.setMinutes(openedDate.getMinutes() + Math.floor(Math.random() * 240) + 10);

    const instrument = instruments[Math.floor(Math.random() * instruments.length)];
    const type = Math.random() > 0.45 ? 'BUY' : 'SELL';
    
    const isForex = instrument.startsWith('frx');
    let entry_price = 0;
    if (instrument === 'R_100') entry_price = Math.random() * 200 + 400;
    else if (instrument === 'R_75') entry_price = Math.random() * 150 + 250;
    else if (instrument === 'frxEURUSD') entry_price = 1.07000 + Math.random() * 0.0300;
    else if (instrument === 'frxGBPUSD') entry_price = 1.24000 + Math.random() * 0.0400;
    else if (instrument === 'frxXAUUSD') entry_price = 1900.00 + Math.random() * 150.00;

    const precision = isForex ? (instrument === 'frxXAUUSD' ? 2 : 5) : 2;
    entry_price = parseFloat(entry_price.toFixed(precision));

    // Status (majority closed, some open)
    const isClosed = i > 4; 
    let close_price: number | null = null;
    let pnl_pips: number | null = null;
    let status: 'OPEN' | 'CLOSED' = 'OPEN';
    let notes: string | null = null;

    if (isClosed) {
      status = 'CLOSED';
      const isWin = Math.random() > 0.42; // ~58% win rate
      const pipMultiplier = isForex && instrument !== 'frxXAUUSD' ? 0.0001 : 1.0;
      
      let pipChange = Math.floor(Math.random() * 50) + 5; // 5 to 55 pips
      if (!isWin) pipChange = -Math.floor(Math.random() * 30) - 5; // -5 to -35 pips

      pnl_pips = pipChange;
      close_price = type === 'BUY' 
        ? entry_price + (pipChange * pipMultiplier) 
        : entry_price - (pipChange * pipMultiplier);
      close_price = parseFloat(close_price.toFixed(precision));

      const notesOptions = [
        'Clean institutional retest of order block. Executed on mitigation.',
        'S&D zone breakout was aggressive. Target met in London session.',
        'VWAP deviation reversion trade. Close at basis line.',
        'Inside bar breakout on timeframe. S/L trailed tight.',
        'Slight drawdown on initial push. S/L hit due to news volatility.',
        'Incorrect block selection. Need to wait for cleaner displacement.',
        'Re-entry after liquidity sweep. Reached target 1.',
        'Price action consolidated. Closed manually near breakeven.'
      ];
      notes = notesOptions[Math.floor(Math.random() * notesOptions.length)];
    } else {
      notes = 'Position currently running on live feed.';
    }

    mockTrades.push({
      id: `mock-trade-${i}`,
      opened_at: openedDate.toISOString(),
      closed_at: isClosed ? closedDate.toISOString() : null,
      instrument,
      type,
      entry_price,
      close_price,
      pnl_pips,
      status,
      notes,
      strategy: strategies[Math.floor(Math.random() * strategies.length)]
    });
  }

  // Sort trades by Date Descending
  return mockTrades.sort((a, b) => new Date(b.opened_at).getTime() - new Date(a.opened_at).getTime());
};

/* ------------------------------------------------------------------ */
/*  Main Component                                                    */
/* ------------------------------------------------------------------ */

export default function JournalPage() {
  const supabase = createClient();
  const { activeInstrument } = useTradingStore();

  const [trades, setTrades] = useState<TradeRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [isMockData, setIsMockData] = useState<boolean>(false);
  
  // Filtering & Sorting
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedStrategy, setSelectedStrategy] = useState<string>('ALL');
  const [selectedInstrument, setSelectedInstrument] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'date' | 'pnl' | 'asset'>('date');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  // Expanded Log row
  const [expandedTradeId, setExpandedTradeId] = useState<string | null>(null);
  const [editedNotes, setEditedNotes] = useState<string>('');
  const [saveLoadingId, setSaveLoadingId] = useState<string | null>(null);
  const [scrollTop, setScrollTop] = useState<number>(0);

  // Heatmap Tooltip State
  const [hoveredDay, setHoveredDay] = useState<{
    date: string;
    pnl: number;
    count: number;
    x: number;
    y: number;
  } | null>(null);

  /* ---------- Fetch Data ---------- */
  useEffect(() => {
    const fetchJournalData = async () => {
      setLoading(true);
      try {
        const { data: { session } } = await supabase.auth.getSession();
        
        let fetchedTrades: any[] = [];
        if (session) {
          const { data, error } = await supabase
            .from('trades')
            .select(`
              id,
              opened_at,
              closed_at,
              instrument,
              type,
              entry_price,
              close_price,
              pnl_pips,
              status,
              notes,
              signals(strategy)
            `)
            .eq('user_id', session.user.id)
            .order('opened_at', { ascending: false });

          if (!error && data && data.length > 0) {
            fetchedTrades = data.map((t: any) => ({
              id: t.id,
              opened_at: t.opened_at,
              closed_at: t.closed_at,
              instrument: t.instrument,
              type: t.type,
              entry_price: Number(t.entry_price),
              close_price: t.close_price ? Number(t.close_price) : null,
              pnl_pips: t.pnl_pips ? Number(t.pnl_pips) : null,
              status: t.status,
              notes: t.notes,
              strategy: t.signals?.strategy || 'Manual Entry'
            }));
            setIsMockData(false);
          }
        }

        // Fallback to rich mock data if no database trades found
        if (fetchedTrades.length === 0) {
          fetchedTrades = GENERATE_MOCK_TRADES();
          setIsMockData(true);
        }

        setTrades(fetchedTrades);
      } catch (err) {
        console.error('[Journal Fetch Error]', err);
        setTrades(GENERATE_MOCK_TRADES());
        setIsMockData(true);
      } finally {
        setLoading(false);
      }
    };

    fetchJournalData();
  }, [supabase]);

  /* ---------- Calculation Metrics ---------- */
  const closedTrades = useMemo(() => {
    return trades.filter((t) => t.status === 'CLOSED');
  }, [trades]);

  const stats = useMemo(() => {
    const total = closedTrades.length;
    if (total === 0) {
      return { winRate: 0, total: 0, profitFactor: 0, avgWin: 0, avgLoss: 0, expectancy: 0 };
    }

    const wins = closedTrades.filter((t) => (t.pnl_pips || 0) > 0);
    const losses = closedTrades.filter((t) => (t.pnl_pips || 0) < 0);
    
    const winRate = (wins.length / total) * 100;
    
    const grossProfit = wins.reduce((sum, t) => sum + (t.pnl_pips || 0), 0);
    const grossLoss = Math.abs(losses.reduce((sum, t) => sum + (t.pnl_pips || 0), 0));
    
    const profitFactor = grossLoss === 0 ? grossProfit : grossProfit / grossLoss;
    
    const avgWin = wins.length === 0 ? 0 : grossProfit / wins.length;
    const avgLoss = losses.length === 0 ? 0 : -grossLoss / losses.length;
    
    // Expectancy = (Win% * AvgWin) - (Loss% * Abs(AvgLoss))
    const expectancy = (winRate / 100) * avgWin + ((100 - winRate) / 100) * avgLoss;

    return {
      winRate,
      total,
      profitFactor,
      avgWin,
      avgLoss,
      expectancy
    };
  }, [closedTrades]);

  /* ---------- Equity Curve Calculation ---------- */
  const equityPoints = useMemo(() => {
    // Cumulative P/L chronologically (oldest to newest)
    const sortedChronological = [...closedTrades].sort(
      (a, b) => new Date(a.closed_at || a.opened_at).getTime() - new Date(b.closed_at || b.opened_at).getTime()
    );

    let cumulative = 0;
    const points = [0]; // starts at 0

    sortedChronological.forEach((t) => {
      cumulative += t.pnl_pips || 0;
      points.push(cumulative);
    });

    return points;
  }, [closedTrades]);

  // SVG parameters for equity path
  const svgPathData = useMemo(() => {
    if (equityPoints.length <= 1) return { d: '', zeroY: 100 };

    const max = Math.max(...equityPoints, 10);
    const min = Math.min(...equityPoints, -10);
    const range = max - min || 1;

    const width = 1000;
    const height = 200;
    const padding = 15;
    const usableHeight = height - padding * 2;

    const coords = equityPoints.map((val, idx) => {
      const x = (idx / (equityPoints.length - 1)) * width;
      // Invert Y since 0 is at top
      const y = height - padding - ((val - min) / range) * usableHeight;
      return `${x},${y}`;
    });

    const d = `M ${coords.join(' L ')}`;
    const zeroY = height - padding - ((0 - min) / range) * usableHeight;

    return { d, zeroY };
  }, [equityPoints]);

  /* ---------- Strategy Breakdown ---------- */
  const strategyStats = useMemo(() => {
    const groups: Record<string, { total: number; wins: number; pips: number; rrSum: number; rrCount: number }> = {};
    
    closedTrades.forEach((t) => {
      const strat = t.strategy || 'Manual Entry';
      if (!groups[strat]) {
        groups[strat] = { total: 0, wins: 0, pips: 0, rrSum: 0, rrCount: 0 };
      }
      
      groups[strat].total += 1;
      if ((t.pnl_pips || 0) > 0) groups[strat].wins += 1;
      groups[strat].pips += t.pnl_pips || 0;
      
      // Assign dummy RR ratios if not explicitly present in signal (for visual consistency)
      const simulatedRR = strat === 'ICT Order Blocks' ? 2.5 : strat === 'Supply & Demand' ? 3.0 : strat === 'VWAP Reversion' ? 1.8 : 2.2;
      groups[strat].rrSum += simulatedRR;
      groups[strat].rrCount += 1;
    });

    return Object.entries(groups).map(([name, data]) => {
      const wr = data.total === 0 ? 0 : (data.wins / data.total) * 100;
      const avgRR = data.rrCount === 0 ? 0 : data.rrSum / data.rrCount;
      return {
        name,
        total: data.total,
        winRate: wr,
        avgRR,
        pips: data.pips
      };
    });
  }, [closedTrades]);

  /* ---------- Calendar Heatmap Setup ---------- */
  // Group daily closed profit/loss
  const dailyMetrics = useMemo(() => {
    const map = new Map<string, { pnl: number; count: number }>();
    closedTrades.forEach((t) => {
      if (!t.closed_at) return;
      const dateStr = t.closed_at.substring(0, 10); // YYYY-MM-DD
      const existing = map.get(dateStr) || { pnl: 0, count: 0 };
      map.set(dateStr, {
        pnl: existing.pnl + (t.pnl_pips || 0),
        count: existing.count + 1
      });
    });
    return map;
  }, [closedTrades]);

  // Create 53 weeks aligned Sunday-Saturday (371 cells)
  const heatmapDays = useMemo(() => {
    const today = new Date();
    const cells: Date[] = [];
    
    // Shift back 364 days ago
    const startDate = new Date();
    startDate.setDate(today.getDate() - 364);
    const startDayOfWeek = startDate.getDay();
    // Shift back to Sunday of that starting week
    startDate.setDate(startDate.getDate() - startDayOfWeek);

    for (let i = 0; i < 371; i++) {
      const d = new Date(startDate);
      d.setDate(startDate.getDate() + i);
      cells.push(d);
    }
    return cells;
  }, []);

  const heatmapMonths = useMemo(() => {
    // Find column indexes for months labels
    const labels: { text: string; colIdx: number }[] = [];
    let lastMonth = -1;

    heatmapDays.forEach((date, idx) => {
      const colIdx = Math.floor(idx / 7);
      const rowIdx = idx % 7;
      if (rowIdx === 0) { // Sunday of each column
        const month = date.getMonth();
        if (month !== lastMonth) {
          const text = date.toLocaleString('default', { month: 'short' });
          // Ensure we don't crowd label spaces too closely
          if (labels.length === 0 || colIdx - labels[labels.length - 1].colIdx > 2) {
            labels.push({ text, colIdx });
            lastMonth = month;
          }
        }
      }
    });
    return labels;
  }, [heatmapDays]);

  /* ---------- Table Filters & Sorts ---------- */
  const filteredAndSortedTrades = useMemo(() => {
    let result = [...trades];

    // Search query match notes or strategies
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      result = result.filter(
        (t) =>
          t.instrument.toLowerCase().includes(term) ||
          t.strategy.toLowerCase().includes(term) ||
          (t.notes && t.notes.toLowerCase().includes(term))
      );
    }

    // Filter strategy
    if (selectedStrategy !== 'ALL') {
      result = result.filter((t) => t.strategy === selectedStrategy);
    }

    // Filter instrument
    if (selectedInstrument !== 'ALL') {
      result = result.filter((t) => t.instrument === selectedInstrument);
    }

    // Sort operations
    result.sort((a, b) => {
      let multiplier = sortOrder === 'desc' ? -1 : 1;
      
      if (sortBy === 'date') {
        const timeA = new Date(a.opened_at).getTime();
        const timeB = new Date(b.opened_at).getTime();
        return (timeA - timeB) * multiplier;
      }
      if (sortBy === 'pnl') {
        const valA = a.pnl_pips || 0;
        const valB = b.pnl_pips || 0;
        return (valA - valB) * multiplier;
      }
      if (sortBy === 'asset') {
        return a.instrument.localeCompare(b.instrument) * multiplier;
      }
      return 0;
    });

    return result;
  }, [trades, searchTerm, selectedStrategy, selectedInstrument, sortBy, sortOrder]);

  const uniqueInstruments = useMemo(() => {
    return Array.from(new Set(trades.map((t) => t.instrument)));
  }, [trades]);

  const uniqueStrategies = useMemo(() => {
    return Array.from(new Set(trades.map((t) => t.strategy)));
  }, [trades]);

  // Virtualization Calculations
  const rowHeights = useMemo(() => {
    return filteredAndSortedTrades.map((t) => (t.id === expandedTradeId ? 222 : 42));
  }, [filteredAndSortedTrades, expandedTradeId]);

  const { offsets, totalHeight } = useMemo(() => {
    const offsets = [0];
    let current = 0;
    for (let i = 0; i < rowHeights.length; i++) {
      current += rowHeights[i];
      offsets.push(current);
    }
    return { offsets, totalHeight: current };
  }, [rowHeights]);

  const viewportHeight = 450;

  const { startIndex, endIndex, topSpacerHeight, bottomSpacerHeight } = useMemo(() => {
    let start = 0;
    while (start < filteredAndSortedTrades.length && offsets[start + 1] <= scrollTop) {
      start++;
    }
    start = Math.max(0, start - 2);

    let end = start;
    while (end < filteredAndSortedTrades.length && offsets[end] < scrollTop + viewportHeight) {
      end++;
    }
    end = Math.min(filteredAndSortedTrades.length - 1, end + 2);

    const topSpacer = offsets[start] || 0;
    const bottomSpacer = Math.max(0, totalHeight - (offsets[end + 1] || 0));

    return {
      startIndex: start,
      endIndex: end,
      topSpacerHeight: topSpacer,
      bottomSpacerHeight: bottomSpacer,
    };
  }, [offsets, scrollTop, totalHeight, filteredAndSortedTrades.length]);

  const visibleTrades = useMemo(() => {
    return filteredAndSortedTrades.slice(startIndex, endIndex + 1);
  }, [filteredAndSortedTrades, startIndex, endIndex]);

  /* ---------- Expanded Row Actions ---------- */
  const handleToggleRow = (trade: TradeRow) => {
    if (expandedTradeId === trade.id) {
      setExpandedTradeId(null);
      setEditedNotes('');
    } else {
      setExpandedTradeId(trade.id);
      setEditedNotes(trade.notes || '');
    }
  };

  const handleSaveNotes = async (tradeId: string) => {
    setSaveLoadingId(tradeId);
    try {
      const cleanNotes = editedNotes.trim() === '' ? null : editedNotes.trim();
      
      if (!isMockData) {
        const { error } = await supabase
          .from('trades')
          .update({ notes: cleanNotes })
          .eq('id', tradeId);

        if (error) throw error;
      }

      // Sync local state
      setTrades((prev) =>
        prev.map((t) => (t.id === tradeId ? { ...t, notes: cleanNotes } : t))
      );

      // Flash success visual indicator
      alert('Journal notes updated successfully.');
      setExpandedTradeId(null);
    } catch (err: any) {
      console.error('[Save Notes Error]', err);
      alert(`Failed to save journal notes: ${err.message || 'Database error'}`);
    } finally {
      setSaveLoadingId(null);
    }
  };

  /* ---------- Heatmap Tooltip Triggers ---------- */
  const handleHeatmapMouseEnter = (
    e: React.MouseEvent<HTMLDivElement>,
    date: string,
    pnl: number,
    count: number
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const containerRect = e.currentTarget.parentElement?.parentElement?.getBoundingClientRect();
    const x = rect.left - (containerRect?.left || 0) + rect.width / 2;
    const y = rect.top - (containerRect?.top || 0) - 35; // Position above the cell
    setHoveredDay({ date, pnl, count, x, y });
  };

  const handleHeatmapMouseLeave = () => {
    setHoveredDay(null);
  };

  return (
    <div
      className="flex flex-col h-screen w-screen overflow-hidden select-none font-sans text-white bg-[#040c14] custom-scrollbar"
      style={{ background: '#040c14' }}
    >
      {/* ============================================================ */}
      {/*  HEADER PANEL                                                */}
      {/* ============================================================ */}
      <header
        className="flex items-center justify-between px-4 shrink-0"
        style={{
          height: 56,
          borderBottom: '1px solid rgba(0, 229, 255, 0.08)',
          background: 'rgba(4, 12, 20, 0.95)',
        }}
      >
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="flex items-center gap-1.5 px-3 py-1 rounded bg-white/5 hover:bg-[#00E5FF]/10 text-white/70 hover:text-[#00E5FF] transition-all text-xs font-mono font-bold border border-white/5 hover:border-[#00E5FF]/20"
          >
            <ArrowLeft size={13} /> TERMINAL
          </Link>
          <Link
            href="/dashboard/academy"
            className="flex items-center gap-1.5 px-3 py-1 rounded bg-white/5 hover:bg-[#00E5FF]/10 text-white/70 hover:text-[#00E5FF] transition-all text-xs font-mono font-bold border border-white/5 hover:border-[#00E5FF]/20"
          >
            <GraduationCap size={13} /> ACADEMY
          </Link>
          <span className="text-gray-500">|</span>
          <div className="flex flex-col">
            <span
              className="text-md font-bold tracking-widest font-[Rajdhani,sans-serif]"
              style={{
                color: '#00E5FF',
                textShadow: '0 0 10px rgba(0, 229, 255, 0.4)',
              }}
            >
              SIGNALIX TRADING JOURNAL
            </span>
            <span className="text-[9px] text-gray-500 font-mono tracking-wider">
              PERFORMANCE AUDITING ENGINE
            </span>
          </div>
        </div>

        {/* Sync Mode indicator */}
        <div className="flex items-center gap-2">
          {isMockData ? (
            <span className="text-[10px] bg-amber-500/10 text-amber-400 px-2 py-0.5 rounded font-mono uppercase tracking-widest border border-amber-500/20 flex items-center gap-1.5 animate-pulse">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              SIMULATED DATA
            </span>
          ) : (
            <span className="text-[10px] bg-[#00ff96]/10 text-[#00ff96] px-2 py-0.5 rounded font-mono uppercase tracking-widest border border-[#00ff96]/20 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#00ff96] shadow-[0_0_8px_#00ff96]" />
              LIVE METRICS
            </span>
          )}
          <span className="text-[10px] bg-white/5 text-gray-500 px-1.5 py-0.5 rounded font-mono">
            {trades.length} ROWS
          </span>
        </div>
      </header>

      {/* ============================================================ */}
      {/*  SCROLLABLE BODY CONTAINER                                   */}
      {/* ============================================================ */}
      <main className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
        {loading ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 py-20">
            <span className="animate-spin inline-block w-8 h-8 border-3 border-[#00E5FF] border-t-transparent rounded-full" />
            <span className="text-xs text-gray-400 font-mono tracking-widest animate-pulse">AUDITING PERFORMANCE LEDGERS...</span>
          </div>
        ) : (
          <>
            {/* ============================================================ */}
            {/*  SECTION 1: STATS GRID                                       */}
            {/* ============================================================ */}
            <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
              {/* Win Rate */}
              <div className="rounded-lg border border-white/[0.04] bg-white/[0.01] p-3 flex flex-col relative overflow-hidden group hover:border-[#00E5FF]/20 transition-all duration-200">
                <div className="absolute top-0 right-0 p-1.5 text-white/5 group-hover:text-[#00E5FF]/10 transition-colors">
                  <Award size={26} />
                </div>
                <span className="text-[9px] uppercase tracking-wider text-gray-500 font-bold mb-1">Win Rate</span>
                <span className="text-xl font-bold font-mono text-[#00ff96] tracking-tight">
                  {stats.winRate.toFixed(1)}%
                </span>
                <span className="text-[8.5px] text-gray-500 mt-1">Closed trades outcome</span>
              </div>

              {/* Total Trades */}
              <div className="rounded-lg border border-white/[0.04] bg-white/[0.01] p-3 flex flex-col relative overflow-hidden group hover:border-[#00E5FF]/20 transition-all duration-200">
                <div className="absolute top-0 right-0 p-1.5 text-white/5 group-hover:text-[#00E5FF]/10 transition-colors">
                  <Calendar size={26} />
                </div>
                <span className="text-[9px] uppercase tracking-wider text-gray-500 font-bold mb-1">Total Trades</span>
                <span className="text-xl font-bold font-mono text-white/90 tracking-tight">
                  {stats.total} <span className="text-xs text-gray-500 font-normal">CLOSED</span>
                </span>
                <span className="text-[8.5px] text-gray-500 mt-1">{trades.length - stats.total} active positions running</span>
              </div>

              {/* Profit Factor */}
              <div className="rounded-lg border border-white/[0.04] bg-white/[0.01] p-3 flex flex-col relative overflow-hidden group hover:border-[#00E5FF]/20 transition-all duration-200">
                <div className="absolute top-0 right-0 p-1.5 text-white/5 group-hover:text-[#00E5FF]/10 transition-colors">
                  <DollarSign size={26} />
                </div>
                <span className="text-[9px] uppercase tracking-wider text-gray-500 font-bold mb-1">Profit Factor</span>
                <span
                  className="text-xl font-bold font-mono tracking-tight"
                  style={{ color: stats.profitFactor >= 1.0 ? '#00ff96' : '#ff3d5a' }}
                >
                  {stats.profitFactor.toFixed(2)}
                </span>
                <span className="text-[8.5px] text-gray-500 mt-1">Gross Profit / Gross Loss</span>
              </div>

              {/* Average Win */}
              <div className="rounded-lg border border-white/[0.04] bg-white/[0.01] p-3 flex flex-col relative overflow-hidden group hover:border-[#00E5FF]/20 transition-all duration-200">
                <div className="absolute top-0 right-0 p-1.5 text-white/5 group-hover:text-[#00E5FF]/10 transition-colors">
                  <TrendingUp size={26} />
                </div>
                <span className="text-[9px] uppercase tracking-wider text-gray-500 font-bold mb-1">Avg Win</span>
                <span className="text-xl font-bold font-mono text-[#00ff96] tracking-tight">
                  +{stats.avgWin.toFixed(1)} <span className="text-[10px] text-gray-500">pips</span>
                </span>
                <span className="text-[8.5px] text-gray-500 mt-1">Mean of profitable logs</span>
              </div>

              {/* Average Loss */}
              <div className="rounded-lg border border-white/[0.04] bg-white/[0.01] p-3 flex flex-col relative overflow-hidden group hover:border-[#00E5FF]/20 transition-all duration-200">
                <div className="absolute top-0 right-0 p-1.5 text-white/5 group-hover:text-[#00E5FF]/10 transition-colors">
                  <TrendingDown size={26} />
                </div>
                <span className="text-[9px] uppercase tracking-wider text-gray-500 font-bold mb-1">Avg Loss</span>
                <span className="text-xl font-bold font-mono text-[#ff3d5a] tracking-tight">
                  {stats.avgLoss.toFixed(1)} <span className="text-[10px] text-gray-500">pips</span>
                </span>
                <span className="text-[8.5px] text-gray-500 mt-1">Mean of deficit logs</span>
              </div>

              {/* Expectancy */}
              <div className="rounded-lg border border-white/[0.04] bg-white/[0.01] p-3 flex flex-col relative overflow-hidden group hover:border-[#00E5FF]/20 transition-all duration-200">
                <div className="absolute top-0 right-0 p-1.5 text-white/5 group-hover:text-[#00E5FF]/10 transition-colors">
                  <Layers size={26} />
                </div>
                <span className="text-[9px] uppercase tracking-wider text-gray-500 font-bold mb-1">Expectancy</span>
                <span
                  className="text-xl font-bold font-mono tracking-tight"
                  style={{ color: stats.expectancy >= 0 ? '#00ff96' : '#ff3d5a' }}
                >
                  {stats.expectancy >= 0 ? '+' : ''}{stats.expectancy.toFixed(1)}{' '}
                  <span className="text-[10px] text-gray-500">pips</span>
                </span>
                <span className="text-[8.5px] text-gray-500 mt-1">Net expectation per trade</span>
              </div>
            </section>

            {/* ============================================================ */}
            {/*  SECTION 2: EQUITY CURVE LINE CHART                          */}
            {/* ============================================================ */}
            <section className="rounded-lg border border-white/[0.04] bg-white/[0.01] p-4 flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-[11px] font-bold uppercase tracking-widest text-[#00E5FF] flex items-center gap-1.5 font-[Rajdhani,sans-serif]">
                  <Activity size={12} /> Cumulative Profit & Loss Curve
                </h3>
                <span className="text-[9px] font-mono text-gray-500">
                  {equityPoints.length - 1} data intervals plotted (pips cumulative)
                </span>
              </div>

              <div className="relative w-full h-[200px] bg-[#040c14] border border-[#0a1a24] rounded-lg overflow-hidden flex items-center justify-center">
                {equityPoints.length <= 1 ? (
                  <span className="text-xs text-gray-500 italic">No closed trades to calculate equity curve</span>
                ) : (
                  <svg
                    width="100%"
                    height="100%"
                    viewBox="0 0 1000 200"
                    preserveAspectRatio="none"
                    className="overflow-visible"
                  >
                    <defs>
                      <linearGradient id="equity-line-grad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset={`${(svgPathData.zeroY / 200) * 100}%`} stopColor="#00c87a" />
                        <stop offset={`${(svgPathData.zeroY / 200) * 100}%`} stopColor="#ff3d5a" />
                      </linearGradient>
                    </defs>

                    {/* Zero baseline */}
                    <line
                      x1="0"
                      y1={svgPathData.zeroY}
                      x2="1000"
                      y2={svgPathData.zeroY}
                      stroke="rgba(255, 255, 255, 0.08)"
                      strokeWidth="1.5"
                      strokeDasharray="4 4"
                    />
                    <text
                      x="10"
                      y={svgPathData.zeroY - 4}
                      fill="rgba(255,255,255,0.25)"
                      fontSize="9"
                      fontFamily="monospace"
                      letterSpacing="0.05em"
                    >
                      BASELINE // ZERO LEVEL
                    </text>

                    {/* Path line */}
                    <path
                      d={svgPathData.d}
                      fill="none"
                      stroke="url(#equity-line-grad)"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />

                    {/* Peak & Valley values */}
                    <circle
                      cx="0"
                      cy="185" // approximate bottom start
                      r="1.5"
                      fill="rgba(255,255,255,0.1)"
                    />
                  </svg>
                )}
              </div>
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* ============================================================ */}
              {/*  SECTION 3: STRATEGY BREAKDOWN (5 cols)                      */}
              {/* ============================================================ */}
              <section className="lg:col-span-5 rounded-lg border border-white/[0.04] bg-white/[0.01] p-4 flex flex-col">
                <h3 className="text-[11px] font-bold uppercase tracking-widest text-[#00E5FF] mb-4 flex items-center gap-1.5 font-[Rajdhani,sans-serif]">
                  <Layers size={12} /> Strategy Distribution Breakdown
                </h3>

                {strategyStats.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center text-xs text-gray-500 italic py-10">
                    No trades logged under strategies.
                  </div>
                ) : (
                  <div className="space-y-4 flex-1 flex flex-col justify-center">
                    {strategyStats.map((strat) => (
                      <div key={strat.name} className="border-b border-[#0a1a24] last:border-0 pb-3 last:pb-0">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="font-bold text-xs text-white/90 font-[Rajdhani,sans-serif]">
                            {strat.name}
                          </span>
                          <span
                            className="text-[9.5px] font-mono font-bold"
                            style={{ color: strat.pips >= 0 ? '#00ff96' : '#ff3d5a' }}
                          >
                            {strat.pips >= 0 ? '+' : ''}{strat.pips} pips ({strat.total} trades)
                          </span>
                        </div>

                        <div className="space-y-1.5">
                          {/* Win rate bar */}
                          <div>
                            <div className="flex justify-between text-[8.5px] uppercase tracking-wider text-gray-500">
                              <span>Win Rate</span>
                              <span className="text-white font-mono">{strat.winRate.toFixed(1)}%</span>
                            </div>
                            <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-gradient-to-r from-[#00c87a] to-[#00ff96]"
                                style={{ width: `${strat.winRate}%` }}
                              />
                            </div>
                          </div>

                          {/* Avg RR bar */}
                          <div>
                            <div className="flex justify-between text-[8.5px] uppercase tracking-wider text-gray-500">
                              <span>Avg Risk:Reward</span>
                              <span className="text-white font-mono">1:{strat.avgRR.toFixed(1)}</span>
                            </div>
                            <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                              {/* Scale relative to max RR 5.0 */}
                              <div
                                className="h-full bg-gradient-to-r from-[#00E5FF]/40 to-[#00E5FF]"
                                style={{ width: `${(strat.avgRR / 5) * 100}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* ============================================================ */}
              {/*  SECTION 5: CALENDAR HEATMAP (7 cols)                       */}
              {/* ============================================================ */}
              <section className="lg:col-span-7 rounded-lg border border-white/[0.04] bg-white/[0.01] p-4 flex flex-col relative">
                <h3 className="text-[11px] font-bold uppercase tracking-widest text-[#00E5FF] mb-4 flex items-center gap-1.5 font-[Rajdhani,sans-serif]">
                  <Calendar size={12} /> Daily PNL Calendar Heatmap
                </h3>

                <div className="flex-1 flex flex-col justify-center min-h-[140px]">
                  {/* Heatmap Grid Wrapper */}
                  <div className="relative self-center max-w-full overflow-x-auto select-none custom-scrollbar">
                    
                    {/* Floating Heatmap Tooltip */}
                    {hoveredDay && (
                      <div
                        className="absolute z-10 bg-[#040c14] border border-[#00E5FF]/30 text-white rounded p-1.5 shadow-xl text-[9px] pointer-events-none font-mono"
                        style={{
                          left: hoveredDay.x,
                          top: hoveredDay.y,
                          transform: 'translateX(-50%)',
                          boxShadow: '0 0 10px rgba(0, 229, 255, 0.25)',
                        }}
                      >
                        <strong className="text-white">{hoveredDay.date}</strong>
                        <div className="flex gap-2.5 mt-1 border-t border-white/5 pt-1">
                          <span>Trades: <strong className="text-white">{hoveredDay.count}</strong></span>
                          <span>PNL:{' '}
                            <strong style={{ color: hoveredDay.pnl > 0 ? '#00c87a' : hoveredDay.pnl < 0 ? '#ff3d5a' : '#8892a0' }}>
                              {hoveredDay.pnl > 0 ? '+' : ''}{hoveredDay.pnl.toFixed(1)} pips
                            </strong>
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Months header labels row */}
                    <div className="h-4 flex text-[8px] font-mono text-gray-500 mb-1 relative w-[540px]">
                      {heatmapMonths.map((m) => (
                        <div
                          key={`${m.text}-${m.colIdx}`}
                          className="absolute"
                          style={{ left: `${m.colIdx * 10}px` }}
                        >
                          {m.text}
                        </div>
                      ))}
                    </div>

                    {/* Columns grid */}
                    <div
                      className="grid grid-flow-col grid-rows-7 gap-[2px] w-[540px]"
                      onMouseLeave={handleHeatmapMouseLeave}
                    >
                      {heatmapDays.map((cellDate, cellIdx) => {
                        const dateStr = cellDate.toISOString().substring(0, 10);
                        const metric = dailyMetrics.get(dateStr) || { pnl: 0, count: 0 };
                        
                        // Pick color intensity based on PNL scale
                        let bgColor = 'rgba(255,255,255,0.03)';
                        let borderColor = 'rgba(255,255,255,0.01)';
                        
                        if (metric.pnl > 0) {
                          if (metric.pnl < 15) {
                            bgColor = 'rgba(0, 200, 122, 0.2)'; // 20% emerald
                            borderColor = 'rgba(0, 200, 122, 0.1)';
                          } else if (metric.pnl < 35) {
                            bgColor = 'rgba(0, 200, 122, 0.4)'; // 40%
                            borderColor = 'rgba(0, 200, 122, 0.2)';
                          } else if (metric.pnl < 60) {
                            bgColor = 'rgba(0, 200, 122, 0.65)'; // 65%
                            borderColor = 'rgba(0, 200, 122, 0.3)';
                          } else {
                            bgColor = 'rgba(0, 200, 122, 0.95)'; // 95%
                            borderColor = 'rgba(0, 200, 122, 0.5)';
                          }
                        } else if (metric.pnl < 0) {
                          const absPnl = Math.abs(metric.pnl);
                          if (absPnl < 15) {
                            bgColor = 'rgba(255, 61, 90, 0.2)';
                            borderColor = 'rgba(255, 61, 90, 0.1)';
                          } else if (absPnl < 35) {
                            bgColor = 'rgba(255, 61, 90, 0.4)';
                          } else if (absPnl < 60) {
                            bgColor = 'rgba(255, 61, 90, 0.65)';
                          } else {
                            bgColor = 'rgba(255, 61, 90, 0.95)';
                          }
                        }

                        return (
                          <div
                            key={cellIdx}
                            onMouseEnter={(e) =>
                              handleHeatmapMouseEnter(e, cellDate.toLocaleDateString(), metric.pnl, metric.count)
                            }
                            className="w-[8px] h-[8px] rounded-[1px] transition-all hover:scale-[1.25] hover:z-10 cursor-pointer"
                            style={{
                              backgroundColor: bgColor,
                              border: `1px solid ${borderColor}`,
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>
                  
                  {/* Heatmap Legend */}
                  <div className="flex justify-between items-center text-[8.5px] text-gray-500 font-mono mt-3.5 max-w-[540px] self-center w-full">
                    <div className="flex gap-2 items-center">
                      <span>Row labels: Sun → Sat</span>
                    </div>
                    <div className="flex gap-1 items-center">
                      <span>Loss</span>
                      <div className="w-[8px] h-[8px] rounded-[1px] bg-[rgba(255,61,90,0.95)]" />
                      <div className="w-[8px] h-[8px] rounded-[1px] bg-[rgba(255,61,90,0.4)]" />
                      <div className="w-[8px] h-[8px] rounded-[1px] bg-[rgba(255,255,255,0.03)] border border-white/5" />
                      <div className="w-[8px] h-[8px] rounded-[1px] bg-[rgba(0,200,122,0.4)]" />
                      <div className="w-[8px] h-[8px] rounded-[1px] bg-[rgba(0,200,122,0.95)]" />
                      <span>Profit</span>
                    </div>
                  </div>
                </div>
              </section>
            </div>

            {/* ============================================================ */}
            {/*  SECTION 4: TRADE LOG TABLE                                 */}
            {/* ============================================================ */}
            <section className="rounded-lg border border-white/[0.04] bg-white/[0.01] p-4 flex flex-col">
              
              {/* Controls bar */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
                <h3 className="text-[11px] font-bold uppercase tracking-widest text-[#00E5FF] flex items-center gap-1.5 font-[Rajdhani,sans-serif]">
                  <BookOpen size={12} /> Audit Log Ledger
                </h3>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Search */}
                  <div className="relative">
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Search note/asset..."
                      className="bg-[#040c14] border border-[#0a1a24] rounded px-2.5 py-1 text-[10px] pl-7 font-mono focus:outline-none focus:border-[#00E5FF]/40 text-white placeholder-gray-600"
                    />
                    <Search size={10} className="absolute left-2.5 top-2 text-gray-600" />
                  </div>

                  {/* Strategy Select */}
                  <select
                    value={selectedStrategy}
                    onChange={(e) => setSelectedStrategy(e.target.value)}
                    className="bg-[#040c14] border border-[#0a1a24] rounded px-2 py-1 text-[10px] font-mono text-white/80 focus:outline-none"
                  >
                    <option value="ALL">All Strategies</option>
                    {uniqueStrategies.map((strat) => (
                      <option key={strat} value={strat}>
                        {strat}
                      </option>
                    ))}
                  </select>

                  {/* Instrument Select */}
                  <select
                    value={selectedInstrument}
                    onChange={(e) => setSelectedInstrument(e.target.value)}
                    className="bg-[#040c14] border border-[#0a1a24] rounded px-2 py-1 text-[10px] font-mono text-white/80 focus:outline-none"
                  >
                    <option value="ALL">All Instruments</option>
                    {uniqueInstruments.map((inst) => (
                      <option key={inst} value={inst}>
                        {inst}
                      </option>
                    ))}
                  </select>

                  {/* Sort toggle */}
                  <button
                    onClick={() => {
                      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
                    }}
                    className="px-2 py-1 border border-[#0a1a24] rounded bg-[#040c14] text-[9.5px] font-mono text-white/70 hover:text-white"
                  >
                    {sortOrder.toUpperCase()}
                  </button>
                </div>
              </div>

              {/* Table wrapper */}
              <div className="border border-[#0a1a24] rounded-lg overflow-hidden">
                <div
                  className="overflow-x-auto overflow-y-auto custom-scrollbar"
                  style={{ height: viewportHeight }}
                  onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
                >
                  <table className="w-full text-left border-collapse text-[10.5px]">
                    <thead className="sticky top-0 bg-[#040c14] z-10 shadow-[0_1px_0_rgba(0,229,255,0.08)]">
                      <tr className="bg-[#0a1a24]/90 border-b border-[#0a1a24] font-mono text-gray-500 uppercase text-[9px] tracking-wider">
                        <th
                          className="p-3 cursor-pointer hover:text-white"
                          onClick={() => setSortBy('date')}
                        >
                          Date {sortBy === 'date' && (sortOrder === 'asc' ? '▲' : '▼')}
                        </th>
                        <th
                          className="p-3 cursor-pointer hover:text-white"
                          onClick={() => setSortBy('asset')}
                        >
                          Asset {sortBy === 'asset' && (sortOrder === 'asc' ? '▲' : '▼')}
                        </th>
                        <th className="p-3">Type</th>
                        <th className="p-3">Strategy</th>
                        <th className="p-3">Entry</th>
                        <th className="p-3">Close</th>
                        <th
                          className="p-3 cursor-pointer hover:text-white"
                          onClick={() => setSortBy('pnl')}
                        >
                          PNL {sortBy === 'pnl' && (sortOrder === 'asc' ? '▲' : '▼')}
                        </th>
                        <th className="p-3">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAndSortedTrades.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="p-6 text-center text-gray-500 italic">
                            No logs found matching selected filters.
                          </td>
                        </tr>
                      ) : (
                        <>
                          {topSpacerHeight > 0 && (
                            <tr style={{ height: topSpacerHeight }}>
                              <td colSpan={8} style={{ padding: 0, border: 0 }} />
                            </tr>
                          )}
                          {visibleTrades.map((trade) => {
                            const isWin = (trade.pnl_pips || 0) > 0;
                            const isLoss = (trade.pnl_pips || 0) < 0;
                            const isExpanded = expandedTradeId === trade.id;
                            
                            return (
                              <React.Fragment key={trade.id}>
                                <tr
                                  onClick={() => handleToggleRow(trade)}
                                  className="border-b border-[#0a1a24] hover:bg-white/[0.02] cursor-pointer transition-colors duration-150"
                                  style={{
                                    background: isExpanded ? 'rgba(0, 229, 255, 0.02)' : 'transparent',
                                    height: 42,
                                  }}
                                >
                                  <td className="p-3 font-mono text-white/80">
                                    {new Date(trade.opened_at).toLocaleDateString()}
                                  </td>
                                  <td className="p-3 font-bold font-mono text-[#00E5FF]">
                                    {trade.instrument}
                                  </td>
                                  <td className="p-3 font-mono">
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                        trade.type === 'BUY'
                                          ? 'bg-[#00c87a]/10 text-[#00c87a]'
                                          : 'bg-[#ff3d5a]/10 text-[#ff3d5a]'
                                      }`}
                                    >
                                      {trade.type}
                                    </span>
                                  </td>
                                  <td className="p-3 font-[Rajdhani,sans-serif] font-bold text-white/95">
                                    {trade.strategy}
                                  </td>
                                  <td className="p-3 font-mono text-white/70">{trade.entry_price}</td>
                                  <td className="p-3 font-mono text-white/70">
                                    {trade.close_price !== null ? trade.close_price : '—'}
                                  </td>
                                  <td
                                    className="p-3 font-mono font-bold"
                                    style={{ color: isWin ? '#00ff96' : isLoss ? '#ff3d5a' : '#8892a0' }}
                                  >
                                    {trade.pnl_pips !== null 
                                      ? `${trade.pnl_pips > 0 ? '+' : ''}${trade.pnl_pips} pips`
                                      : '—'
                                    }
                                  </td>
                                  <td className="p-3 font-mono">
                                    <span
                                      className={`text-[8.5px] px-1.5 py-0.5 rounded font-bold ${
                                        trade.status === 'CLOSED'
                                          ? 'bg-white/5 text-gray-400'
                                          : 'bg-[#00E5FF]/10 text-[#00E5FF] border border-[#00E5FF]/20 animate-pulse'
                                      }`}
                                    >
                                      {trade.status}
                                    </span>
                                  </td>
                                </tr>

                                {/* Expandable Journal Note row */}
                                {isExpanded && (
                                  <tr className="bg-white/[0.01]" style={{ height: 180 }}>
                                    <td colSpan={8} className="p-4 border-b border-[#0a1a24] bg-[#040c14]/40">
                                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                                        {/* Left block: extra stats */}
                                        <div className="space-y-1.5 text-[9.5px] font-mono text-gray-500 lg:border-r lg:border-[#0a1a24] lg:pr-6">
                                          <h4 className="text-[10px] font-bold text-white/95 uppercase tracking-wider mb-2 flex items-center gap-1 font-[Rajdhani,sans-serif]">
                                            <Clock size={11} /> Extra Metadata
                                          </h4>
                                          <div className="flex justify-between">
                                            <span>Opened:</span>
                                            <span className="text-white/75">{new Date(trade.opened_at).toLocaleString()}</span>
                                          </div>
                                          <div className="flex justify-between">
                                            <span>Closed:</span>
                                            <span className="text-white/75">
                                              {trade.closed_at ? new Date(trade.closed_at).toLocaleString() : 'Running'}
                                            </span>
                                          </div>
                                          <div className="flex justify-between">
                                            <span>Strategy tag:</span>
                                            <span className="text-[#00E5FF] font-bold">{trade.strategy}</span>
                                          </div>
                                          <div className="flex justify-between">
                                            <span>Record Key:</span>
                                            <span className="text-[8.5px] truncate max-w-[150px]" title={trade.id}>
                                              {trade.id}
                                            </span>
                                          </div>
                                        </div>

                                        {/* Right block: journal notes */}
                                        <div className="lg:col-span-2 space-y-2.5">
                                          <h4 className="text-[10px] font-bold text-[#00E5FF] uppercase tracking-wider flex items-center gap-1 font-[Rajdhani,sans-serif]">
                                            <Edit3 size={11} /> Journal Observations & Notes
                                          </h4>
                                          <textarea
                                            value={editedNotes}
                                            onChange={(e) => setEditedNotes(e.target.value)}
                                            placeholder="Log execution mistakes, psychological states, or setup confirmations..."
                                            rows={3}
                                            className="w-full bg-[#040c14] border border-[#0a1a24] rounded-lg p-2 text-[10px] font-mono text-white placeholder-gray-700 focus:outline-none focus:border-[#00E5FF]/40"
                                          />
                                          <div className="flex justify-end gap-2">
                                            <button
                                              type="button"
                                              onClick={() => setExpandedTradeId(null)}
                                              className="px-3 py-1 rounded border border-white/5 hover:bg-white/5 text-xs text-white/60 hover:text-white transition-all font-[Rajdhani,sans-serif] uppercase tracking-wider font-bold"
                                            >
                                              Collapse
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleSaveNotes(trade.id)}
                                              disabled={saveLoadingId === trade.id}
                                              className="flex items-center gap-1.5 px-4.5 py-1 rounded bg-[#00E5FF]/15 hover:bg-[#00E5FF]/25 border border-[#00E5FF]/40 text-[#00E5FF] hover:text-white transition-all font-[Rajdhani,sans-serif] font-bold text-xs uppercase tracking-wider disabled:opacity-50"
                                            >
                                              {saveLoadingId === trade.id ? (
                                                <>
                                                  <span className="animate-spin inline-block w-3 h-3 border-2 border-[#00E5FF] border-t-transparent rounded-full" />
                                                  SAVING...
                                                </>
                                              ) : (
                                                <>
                                                  <Save size={12} />
                                                  SAVE NOTES
                                                </>
                                              )}
                                            </button>
                                          </div>
                                        </div>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })}
                          {bottomSpacerHeight > 0 && (
                            <tr style={{ height: bottomSpacerHeight }}>
                              <td colSpan={8} style={{ padding: 0, border: 0 }} />
                            </tr>
                          )}
                        </>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
