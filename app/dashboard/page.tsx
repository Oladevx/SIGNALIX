'use client';

import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase';
import {
  Activity,
  Wifi,
  WifiOff,
  Settings,
  LogOut,
  BarChart3,
  Radio,
  ChevronDown,
  TrendingUp,
  TrendingDown,
  Target,
  Shield,
  Clock,
  Briefcase,
  Layers,
  Percent,
  Sliders,
  DollarSign,
  Play,
  CheckCircle,
  HelpCircle,
  Plus,
  Minus,
  Sparkles,
  Award,
  BookOpen,
  X,
  Volume2,
  VolumeX,
  Bell,
  Trash2,
  Terminal,
  Sun,
  Moon,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';

import { playSignalChime, playAlertChime } from '@/lib/alerts/audio';

import TradingChart from '@/components/chart/trading-chart';
import { BrokerModal, CliTerminal } from '@/components/terminal';
import { useTradingStore } from '@/store/trading-store';
import { getDerivClient, DERIV_INSTRUMENTS } from '@/lib/deriv/client';
import { TIMEFRAME_MAP } from '@/lib/deriv/types';

/* ------------------------------------------------------------------ */
/*  Constants & Config                                                */
/* ------------------------------------------------------------------ */

const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h', '1D'] as const;

interface StrategyCard {
  id: 'EMA' | 'RSI' | 'BOLLINGER' | 'S/R';
  shortcode: string;
  name: string;
  desc: string;
  winRate: string;
}

const STRATEGIES_LIST: StrategyCard[] = [
  {
    id: 'EMA',
    shortcode: 'EMA',
    name: 'ICT Order Blocks',
    desc: 'Scans institutional blocks and triggers on unmitigated retests.',
    winRate: '74.2%',
  },
  {
    id: 'RSI',
    shortcode: 'RSI',
    name: 'Supply & Demand',
    desc: 'Finds consolidation bases and triggers breakout pullbacks.',
    winRate: '71.5%',
  },
  {
    id: 'BOLLINGER',
    shortcode: 'BOLL',
    name: 'VWAP Reversion',
    desc: 'Mean reversion triggers aligned with key standard deviation bands.',
    winRate: '68.7%',
  },
  {
    id: 'S/R',
    shortcode: 'S/R',
    name: 'Break of Structure',
    desc: 'Swing breakouts and breaker blocks filtered by long-term trend.',
    winRate: '73.1%',
  },
];

/* ------------------------------------------------------------------ */
/*  Demo Simulator Helpers                                            */
/* ------------------------------------------------------------------ */

const getTimeframeSeconds = (tf: string): number => {
  const norm = tf.toLowerCase();
  if (norm.endsWith('m')) return (parseInt(norm, 10) || 1) * 60;
  if (norm.endsWith('h')) return (parseInt(norm, 10) || 1) * 3600;
  if (norm.endsWith('d')) return (parseInt(norm, 10) || 1) * 86400;
  return 60;
};

const INSTRUMENT_PROPERTIES: Record<string, { basePrice: number; step: number }> = {
  'frxEURUSD': { basePrice: 1.08250, step: 0.00015 },
  'frxGBPUSD': { basePrice: 1.27500, step: 0.00018 },
  'frxXAUUSD': { basePrice: 2350.00, step: 0.4 },
  'R_75': { basePrice: 125000.00, step: 15.0 },
  'R_100': { basePrice: 285000.00, step: 35.0 },
  'BOOM1000': { basePrice: 10250.00, step: 1.5 },
  'BOOM500': { basePrice: 3120.00, step: 0.8 },
  'CRASH1000': { basePrice: 5350.00, step: 1.2 },
  'CRASH500': { basePrice: 30006.00, step: 4.5 },
};

function generateMockHistoricalCandles(
  instrument: string,
  count: number = 100,
  timeStep: number = 60
): any[] {
  const candlesList: any[] = [];
  const props = INSTRUMENT_PROPERTIES[instrument] || { basePrice: 150.0, step: 0.8 };
  let price = props.basePrice;
  const step = props.step;

  const nowEpoch = Math.floor(Date.now() / 1000);
  const startEpoch = nowEpoch - count * timeStep;
  const alignedStart = startEpoch - (startEpoch % timeStep);

  const isCrash = instrument.toUpperCase().startsWith('CRASH');
  const isBoom = instrument.toUpperCase().startsWith('BOOM');

  for (let i = 0; i < count; i++) {
    const open = price;
    let change = 0;

    if (isCrash) {
      // 95% chance of slow upward drift, 5% chance of crash drop
      const shouldCrash = Math.random() < 0.05;
      if (shouldCrash) {
        change = -step * (10 + Math.random() * 20);
      } else {
        change = step * (0.1 + Math.random() * 0.3);
      }
    } else if (isBoom) {
      // 95% chance of slow downward drift, 5% chance of spike up
      const shouldSpike = Math.random() < 0.05;
      if (shouldSpike) {
        change = step * (10 + Math.random() * 20);
      } else {
        change = -step * (0.1 + Math.random() * 0.3);
      }
    } else {
      // Normal random walk
      change = (Math.random() - 0.49) * step;
    }

    const close = price + change;
    let high = Math.max(open, close) + Math.random() * (step * 0.3);
    let low = Math.min(open, close) - Math.random() * (step * 0.3);

    // Make sure high/low cover spikes/crashes
    high = Math.max(open, close, high);
    low = Math.min(open, close, low);

    candlesList.push({
      time: alignedStart + i * timeStep,
      open,
      high,
      low,
      close,
    });

    price = close;
  }

  return candlesList;
}

/* ------------------------------------------------------------------ */
/*  Main Page Component                                                */
/* ------------------------------------------------------------------ */

export default function DashboardPage() {
  const router = useRouter();
  const supabase = createClient();

  /* ---------- store ---------- */
  const {
    activeInstrument,
    activeTimeframe,
    activeStrategy,
    isConnected,
    balance,
    candles,
    signals,
    rejections,
    marketStructure,
    orderBlocks,
    fvgs,
    currentTick,
    setActiveInstrument,
    setActiveTimeframe,
    setActiveStrategy,
    setCandles,
    setConnected,
    setBalance,
    setUserId,
    setSignals,
    volatilityAnalysis,
    spikeAnalysis,
    mtfConfluence,
  } = useTradingStore();

  /* ---------- Local State ---------- */
  const [portalConfig, setPortalConfig] = useState<{
    portal_name: string;
    logo_url: string | null;
    primary_color: string;
    secondary_color: string;
    daily_drawdown_limit: number;
    max_drawdown_limit: number;
  }>({
    portal_name: 'Thorix Alpha Portal',
    logo_url: null,
    primary_color: '#00E5FF',
    secondary_color: '#040c14',
    daily_drawdown_limit: 5.0,
    max_drawdown_limit: 10.0,
  });

  // Dynamically inject custom styles for white-labeling
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const root = document.documentElement;
      if (portalConfig.primary_color) {
        root.style.setProperty('--color-primary', portalConfig.primary_color);
        root.style.setProperty('--primary', portalConfig.primary_color);
      }
      if (portalConfig.secondary_color) {
        root.style.setProperty('--color-secondary', portalConfig.secondary_color);
        root.style.setProperty('--secondary', portalConfig.secondary_color);
      }
    }
  }, [portalConfig]);

  const [isConnectingOverlay, setIsConnectingOverlay] = useState(true);
  const [draggedPrices, setDraggedPrices] = useState<{ entry: number; tp: number; sl: number } | null>(null);
  const [manualPlannerActive, setManualPlannerActive] = useState(false);
  const [manualPrices, setManualPrices] = useState<{ entry: number; tp: number; sl: number } | null>(null);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const scanTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const demoIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastMtfFetchTimeRef = useRef<number>(0);
  const mtfCandlesCacheRef = useRef<Record<string, any[]> | undefined>(undefined);
  const lastMessageTimeRef = useRef<number>(Date.now());
  const tokenRef = useRef<string>('');
  const [activeTab, setActiveTab] = useState<'positions' | 'history' | 'stats' | 'terminal' | 'backtest'>('positions');
  const [backtestLoading, setBacktestLoading] = useState(false);
  const [backtestResults, setBacktestResults] = useState<any | null>(null);
  const [backtestInstrument, setBacktestInstrument] = useState('R_75');
  const [backtestTimeframe, setBacktestTimeframe] = useState('15m');
  const [backtestStrategy, setBacktestStrategy] = useState('ALL');
  const [backtestConfidence, setBacktestConfidence] = useState(70);
  const [backtestCandles, setBacktestCandles] = useState(1000);

  const runHistoricalBacktest = async () => {
    setBacktestLoading(true);
    setBacktestResults(null);
    try {
      const response = await fetch('/api/trading/backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instrument: backtestInstrument,
          timeframe: backtestTimeframe,
          strategy: backtestStrategy,
          confidenceThreshold: backtestConfidence,
          candleCount: backtestCandles,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to complete backtest');
      }
      setBacktestResults(data);
    } catch (err: any) {
      console.error('[runHistoricalBacktest Error]', err);
      alert(`Backtest Simulation Failed: ${err.message}`);
    } finally {
      setBacktestLoading(false);
    }
  };
  const [showRightSidebar, setShowRightSidebar] = useState<boolean>(true);
  const [showBottomPanel, setShowBottomPanel] = useState<boolean>(true);
  const [confidenceThreshold, setConfidenceThreshold] = useState<number>(70);
  
  // TradingView layout states
  const [activeRightTab, setActiveRightTab] = useState<'hud' | 'rejections' | 'ai' | 'alerts'>('hud');
  const [showSymbolDropdown, setShowSymbolDropdown] = useState(false);
  const [showConfidenceDropdown, setShowConfidenceDropdown] = useState(false);
  const [showVolumeDropdown, setShowVolumeDropdown] = useState(false);
  const [showMobileSettings, setShowMobileSettings] = useState(false);
  const [symbolSearch, setSymbolSearch] = useState('');
  const [symbolTab, setSymbolTab] = useState<'all' | 'forex' | 'synthetic'>('all');
  // enabledStrategies removed

  // Trade Execution Modal State
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [modalDirection, setModalDirection] = useState<'BUY' | 'SELL'>('BUY');
  const [modalStake, setModalStake] = useState<number>(10);
  const [modalDuration, setModalDuration] = useState<string>('1m');
  const [modalPreFilled, setModalPreFilled] = useState(false);
  const [executionResult, setExecutionResult] = useState<{
    contractId: number;
    transactionId: number;
    direction: 'BUY' | 'SELL';
    amount: number;
    instrument: string;
  } | null>(null);

  // Deriv Token State
  const [tempToken, setTempToken] = useState('');
  const [showTokenModal, setShowTokenModal] = useState(false);
  const [tokenLoading, setTokenLoading] = useState(false);
  const [token, setToken] = useState('');

  // Sync token ref to avoid stale closures in event listeners
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);

  // Open Positions State
  const [openPositions, setOpenPositions] = useState<any[]>([]);
  const [positionsLoading, setPositionsLoading] = useState(false);
  const [stats, setStats] = useState({
    winRate: '72.4%',
    profitFactor: '1.95',
    streak: '4 wins',
    totalPips: '+1,840 pips',
    totalTrades: 0,
  });

  // AI Market Intelligence Layer States
  const [aiAnalysis, setAiAnalysis] = useState<any | null>(null);
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [lastAiRunTime, setLastAiRunTime] = useState<number>(0);
  const [aiError, setAiError] = useState<string | null>(null);
  const [cooldownRemaining, setCooldownRemaining] = useState<number>(0);

  // AI Cooldown countdown effect
  useEffect(() => {
    if (lastAiRunTime === 0) return;
    const interval = setInterval(() => {
      const elapsed = Date.now() - lastAiRunTime;
      const remaining = Math.max(0, Math.ceil((30000 - elapsed) / 1000));
      setCooldownRemaining(remaining);
      if (remaining === 0) {
        clearInterval(interval);
      }
    }, 200);
    return () => clearInterval(interval);
  }, [lastAiRunTime]);

  // Reset AI Analysis on instrument or timeframe change
  useEffect(() => {
    setAiAnalysis(null);
    setAiError(null);
  }, [activeInstrument, activeTimeframe]);

  const runAiAnalysis = useCallback(async () => {
    const now = Date.now();
    if (now - lastAiRunTime < 30000) {
      const remaining = Math.ceil((30000 - (now - lastAiRunTime)) / 1000);
      alert(`Rate limit: Please wait ${remaining}s before requesting another AI analysis.`);
      return;
    }

    if (candles.length === 0) {
      setAiError('No historical market data loaded yet.');
      return;
    }

    setAiLoading(true);
    setAiError(null);

    try {
      const response = await fetch('/api/signals/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candles,
          instrument: activeInstrument,
          timeframe: activeTimeframe,
        }),
      });

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || errData.details || 'Failed to analyze market structure');
      }

      const data = await response.json();
      setAiAnalysis(data);
      setLastAiRunTime(now);
      setCooldownRemaining(30);
    } catch (err: any) {
      console.error('[AI Analysis Error]', err);
      setAiError(err.message || 'An error occurred during AI analysis');
    } finally {
      setAiLoading(false);
    }
  }, [candles, activeInstrument, activeTimeframe, lastAiRunTime]);

  // ─── Alerts & Sounds System States ──────────────────────────────────────────
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(0.5);
  const [toasts, setToasts] = useState<any[]>([]);
  const [priceAlerts, setPriceAlerts] = useState<any[]>([]);
  
  // Input fields for adding manual alerts
  const [alertPriceInput, setAlertPriceInput] = useState<string>('');
  const [alertDirectionInput, setAlertDirectionInput] = useState<'above' | 'below'>('above');

  // Theme Mode state & toggle
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const nextTheme = prev === 'dark' ? 'light' : 'dark';
      localStorage.setItem('signalix_theme', nextTheme);
      if (nextTheme === 'light') {
        document.documentElement.classList.add('light');
      } else {
        document.documentElement.classList.remove('light');
      }
      return nextTheme;
    });
  }, []);

  // Bottom Panel Height Resizing State
  const [bottomPanelHeight, setBottomPanelHeight] = useState<number>(256);
  const isDraggingRef = useRef<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const startResizing = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingRef.current = true;
    setIsDragging(true);
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDraggingRef.current) return;
      const newHeight = window.innerHeight - e.clientY;
      // Impose boundaries: min 60px, max 80% of window height
      if (newHeight >= 60 && newHeight <= window.innerHeight * 0.8) {
        setBottomPanelHeight(newHeight);
      }
    };

    const handleMouseUp = () => {
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        setIsDragging(false);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  // Sidebar/Footer toggle handlers with local storage persistence
  const toggleRightSidebar = useCallback(() => {
    setShowRightSidebar((prev) => {
      const newVal = !prev;
      localStorage.setItem('signalix_show_right_sidebar', String(newVal));
      return newVal;
    });
  }, []);

  const handleRightTabClick = useCallback((tab: 'hud' | 'rejections' | 'ai' | 'alerts') => {
    setShowRightSidebar((prevOpen) => {
      const isSameTab = activeRightTab === tab;
      const nextOpen = isSameTab ? !prevOpen : true;
      localStorage.setItem('signalix_show_right_sidebar', String(nextOpen));
      return nextOpen;
    });
    setActiveRightTab(tab);
  }, [activeRightTab]);

  const toggleBottomPanel = useCallback(() => {
    setShowBottomPanel((prev) => {
      const newVal = !prev;
      localStorage.setItem('signalix_show_bottom_panel', String(newVal));
      return newVal;
    });
  }, []);

  // Refs for inside callbacks to prevent stale closures
  const priceAlertsRef = useRef<any[]>([]);
  const isMutedRef = useRef<boolean>(false);
  const volumeRef = useRef<number>(0.5);

  useEffect(() => {
    priceAlertsRef.current = priceAlerts;
  }, [priceAlerts]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);

  // Request browser push notification permission
  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        Notification.requestPermission();
      }
    }
  }, []);

  // Load alert settings from Local Storage on mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedAlerts = localStorage.getItem('signalix_price_alerts');
      if (savedAlerts) {
        try {
          setPriceAlerts(JSON.parse(savedAlerts));
        } catch (e) {
          console.error('[Price Alerts Load Error]', e);
        }
      }
      const savedMute = localStorage.getItem('signalix_muted');
      if (savedMute) {
        setIsMuted(savedMute === 'true');
      }
      const savedVolume = localStorage.getItem('signalix_volume');
      if (savedVolume) {
        setVolume(parseFloat(savedVolume));
      }
      const savedTheme = localStorage.getItem('signalix_theme') as 'dark' | 'light' | null;
      if (savedTheme) {
        setTheme(savedTheme);
        if (savedTheme === 'light') {
          document.documentElement.classList.add('light');
        } else {
          document.documentElement.classList.remove('light');
        }
      }
      const savedRightSidebar = localStorage.getItem('signalix_show_right_sidebar');
      if (savedRightSidebar) {
        setShowRightSidebar(savedRightSidebar === 'true');
      }
      const savedBottomPanel = localStorage.getItem('signalix_show_bottom_panel');
      if (savedBottomPanel) {
        setShowBottomPanel(savedBottomPanel === 'true');
      }
    }
  }, []);

  // Update helper functions
  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const newVal = !prev;
      localStorage.setItem('signalix_muted', String(newVal));
      return newVal;
    });
  }, []);

  const updateVolume = useCallback((val: number) => {
    setVolume(val);
    localStorage.setItem('signalix_volume', String(val));
  }, []);

  const triggerToast = useCallback((toast: any) => {
    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => {
      const updated = [...prev, { ...toast, id }];
      return updated.slice(-3); // Cap at 3 toasts
    });
    // Auto dismiss after 8 seconds
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 8000);
  }, []);

  const triggerSignalAlert = useCallback((sig: any) => {
    // Prevent alerting on historical data (signals older than 2 minutes)
    const isFresh = (Date.now() / 1000) - sig.time < 120;
    if (!isFresh) return;

    // 1. Web Audio sine wave ascending/descending chime
    playSignalChime(sig.type, volumeRef.current, isMutedRef.current);

    // 2. Browser background push alert if confluence > 80
    const confScore = sig.confluenceScore !== undefined ? sig.confluenceScore : (sig.confidence || 0);
    if (
      confScore > 80 &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      const bodyText = `${sig.type} setup on ${sig.instrument} (${sig.timeframe}) via ${sig.strategy}. Entry: ${sig.entry}`;
      new Notification(`New Signal: ${sig.type} ${sig.instrument}`, {
        body: bodyText,
      });
    }

    // 3. Slide-in toast
    triggerToast({
      id: sig.id,
      type: 'signal',
      strategy: sig.strategy,
      instrument: sig.instrument,
      direction: sig.type,
      entry: sig.entry,
      score: confScore,
      tier: sig.tier || (confScore >= 75 ? 'ELITE' : 'STRONG'),
    });
  }, [triggerToast]);

  const checkPriceAlerts = useCallback((symbol: string, currentPrice: number) => {
    const activeAlerts = priceAlertsRef.current;
    if (activeAlerts.length === 0) return;

    const triggeredIds: string[] = [];
    const remainingAlerts: any[] = [];

    activeAlerts.forEach((alert) => {
      if (alert.instrument !== symbol) {
        remainingAlerts.push(alert);
        return;
      }

      let crossed = false;
      if (alert.direction === 'above' && currentPrice >= alert.targetPrice) {
        crossed = true;
      } else if (alert.direction === 'below' && currentPrice <= alert.targetPrice) {
        crossed = true;
      }

      if (crossed) {
        triggeredIds.push(alert.id);

        // 1. Play alert tone (double triangle beep)
        playAlertChime(volumeRef.current, isMutedRef.current);

        // 2. Trigger toast
        triggerToast({
          type: 'price_alert',
          instrument: alert.instrument,
          direction: alert.direction,
          price: alert.targetPrice,
          currentPrice,
        });

        // 3. Trigger Browser push alert
        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          new Notification(`Alert Crossed: ${alert.instrument}`, {
            body: `${alert.instrument} crossed ${alert.direction} target ${alert.targetPrice} (Price: ${currentPrice})`,
          });
        }
      } else {
        remainingAlerts.push(alert);
      }
    });

    if (triggeredIds.length > 0) {
      setPriceAlerts(remainingAlerts);
      localStorage.setItem('signalix_price_alerts', JSON.stringify(remainingAlerts));
    }
  }, [triggerToast]);

  const handleAddPriceAlert = useCallback((e: React.FormEvent) => {
    e.preventDefault();
    const price = parseFloat(alertPriceInput);
    if (isNaN(price) || price <= 0) {
      alert('Please enter a valid target price.');
      return;
    }

    const newAlert = {
      id: Math.random().toString(36).substring(2, 9),
      instrument: activeInstrument,
      targetPrice: price,
      direction: alertDirectionInput,
      isTriggered: false,
    };

    setPriceAlerts((prev) => {
      const updated = [...prev, newAlert];
      localStorage.setItem('signalix_price_alerts', JSON.stringify(updated));
      return updated;
    });

    setAlertPriceInput('');
  }, [alertPriceInput, alertDirectionInput, activeInstrument]);

  const handleDeletePriceAlert = useCallback((id: string) => {
    setPriceAlerts((prev) => {
      const updated = prev.filter((a) => a.id !== id);
      localStorage.setItem('signalix_price_alerts', JSON.stringify(updated));
      return updated;
    });
  }, []);

  // Active stream references
  const tickSubIdRef = useRef<string | null>(null);
  const candleSubIdRef = useRef<string | null>(null);
  const activeInstrumentRef = useRef<string>(activeInstrument);
  const activeTimeframeRef = useRef<string>(activeTimeframe);

  // Sync ref values for callbacks
  useEffect(() => {
    activeInstrumentRef.current = activeInstrument;
  }, [activeInstrument]);

  useEffect(() => {
    activeTimeframeRef.current = activeTimeframe;
  }, [activeTimeframe]);

  // Dismiss Connecting Overlay on connection success or token entry modal opening
  useEffect(() => {
    if (isConnected || showTokenModal) {
      setIsConnectingOverlay(false);
    }
  }, [isConnected, showTokenModal]);



  /* ---------- Real-Time signal generation scanning ---------- */
  const runSignalScan = useCallback(async (symbol: string, timeframe: string, candlesList: any[]) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const now = Date.now();
      const isLive = getDerivClient().isConnected;
      const shouldFetchMtf = !mtfCandlesCacheRef.current || (isLive ? (now - lastMtfFetchTimeRef.current > 30000) : true);

      if (shouldFetchMtf) {
        if (isLive) {
          try {
            const client = getDerivClient();
            const tfs = ['5m', '15m', '1h', '4h', '1d'];
            const fetchPromises = tfs.map(async (tf) => {
              const gran = TIMEFRAME_MAP[tf] || 60;
              const hist = await client.getCandles(symbol, gran, 100);
              return {
                tf,
                candles: hist.map((c) => ({
                  time: c.epoch,
                  open: c.open,
                  high: c.high,
                  low: c.low,
                  close: c.close,
                })),
              };
            });
            const results = await Promise.all(fetchPromises);
            const cache: Record<string, any[]> = {};
            for (const res of results) {
              cache[res.tf] = res.candles;
            }
            mtfCandlesCacheRef.current = cache;
            lastMtfFetchTimeRef.current = now;
          } catch (err) {
            console.error('[runSignalScan MTF fetch error]', err);
          }
        } else {
          // Simulator: generate mock candles for all 5 timeframes in parallel
          mtfCandlesCacheRef.current = {
            '5m': generateMockHistoricalCandles(symbol, 100, TIMEFRAME_MAP['5m']),
            '15m': generateMockHistoricalCandles(symbol, 100, TIMEFRAME_MAP['15m']),
            '1h': generateMockHistoricalCandles(symbol, 100, TIMEFRAME_MAP['1h']),
            '4h': generateMockHistoricalCandles(symbol, 100, TIMEFRAME_MAP['4h']),
            '1d': generateMockHistoricalCandles(symbol, 100, TIMEFRAME_MAP['1d']),
          };
          lastMtfFetchTimeRef.current = now;
        }
      }

      const response = await fetch('/api/signals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instrument: symbol,
          timeframe,
          candles: candlesList,
          multiTimeframeCandles: mtfCandlesCacheRef.current,
        }),
      });

      const data = await response.json();
      const store = useTradingStore.getState();

      if (data.volatilityAnalysis) {
        store.setVolatilityAnalysis(data.volatilityAnalysis);
      }

      if (data.spikeAnalysis) {
        store.setSpikeAnalysis(data.spikeAnalysis);
      }

      if (data.mtfConfluence) {
        store.setMtfConfluence(data.mtfConfluence);
      }

      if (data.marketStructure) {
        store.setMarketStructure(data.marketStructure);
      }

      if (data.rejections) {
        store.setRejections(data.rejections);
      }

      if (data.orderBlocks) {
        store.setOrderBlocks(data.orderBlocks);
      }

      if (data.fvgs) {
        store.setFvgs(data.fvgs);
      }

      if (data.signals) {
        const formatted = data.signals.map((s: any) => ({
          id: s.id,
          type: s.type,
          strategy: s.strategy,
          instrument: s.instrument || symbol,
          timeframe: s.timeframe || timeframe,
          entry: s.entry,
          tp: s.tp,
          sl: s.sl,
          rr_ratio: s.rrRatio,
          time: s.timestamp,
          confidence: s.confluenceScore,
          confluenceScore: s.confluenceScore,
          confluenceFactors: s.confluenceFactors,
          tier: s.tier,
          grade: s.grade,
          rejectionReasons: s.rejectionReasons,
          penalties: s.penalties || [],
          executed: false,
        }));

        // Merge and deduplicate
        const existing = store.signals || [];
        const filteredNew = formatted.filter((f: any) => !existing.some((e: any) => e.id === f.id));
        if (filteredNew.length > 0) {
          store.setSignals([...filteredNew, ...existing]);
          filteredNew.forEach((sig: any) => {
            triggerSignalAlert(sig);
          });
        }
      }
    } catch (err) {
      console.error('[runSignalScan Error]', err);
    }
  }, [supabase]);

  /* ---------- load historical candles & subscribe to streams ---------- */
  const loadHistoricalAndSubscribe = useCallback(async (symbol: string, timeframe: string) => {
    const client = getDerivClient();
    if (!client.isConnected) return;

    try {
      const tfKey = timeframe.toLowerCase();
      const granularity = TIMEFRAME_MAP[tfKey] || 60;

      // 1. Fetch historical candles
      const histCandles = await client.getCandles(symbol, granularity, 2000);
      const mappedCandles = histCandles.map((c) => ({
        time: c.epoch,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }));
      setCandles(mappedCandles);

      // Trigger initial scan on historical data
      runSignalScan(symbol, timeframe, mappedCandles);

      // 2. Unsubscribe old streams
      if (tickSubIdRef.current) {
        await client.unsubscribe(tickSubIdRef.current);
        tickSubIdRef.current = null;
      }
      if (candleSubIdRef.current) {
        await client.unsubscribe(candleSubIdRef.current);
        candleSubIdRef.current = null;
      }

      // 3. Subscribe to new tick and candle streams
      const tickSubId = await client.subscribeTicks(symbol);
      tickSubIdRef.current = tickSubId;

      const candleSubId = await client.subscribeCandles(symbol, granularity);
      candleSubIdRef.current = candleSubId;

    } catch (err) {
      console.error('[loadHistoricalAndSubscribe Error]', err);
    }
  }, [setCandles, runSignalScan]);

  /* ---------- Start Demo Simulator Mode ---------- */
  const startDemoSimulator = useCallback((symbol: string, timeframe: string) => {
    // 1. Clear existing interval
    if (demoIntervalRef.current) {
      clearInterval(demoIntervalRef.current);
      demoIntervalRef.current = null;
    }

    // 2. Generate initial historical candles
    const tfSeconds = getTimeframeSeconds(timeframe);
    const mockCandles = generateMockHistoricalCandles(symbol, 2000, tfSeconds);
    setCandles(mockCandles);

    // Initial signal scan on mock data
    runSignalScan(symbol, timeframe, mockCandles);

    // 3. Start simulation tick interval
    const props = INSTRUMENT_PROPERTIES[symbol] || { basePrice: 150.0, step: 0.8 };
    const step = props.step;
    const intervalTime = 2000; // tick every 2 seconds

    const isCrash = symbol.toUpperCase().startsWith('CRASH');
    const isBoom = symbol.toUpperCase().startsWith('BOOM');

    demoIntervalRef.current = setInterval(() => {
      const store = useTradingStore.getState();
      const currentList = [...store.candles];
      if (currentList.length === 0) return;

      const lastCandle = { ...currentList[currentList.length - 1] };
      const nowEpoch = Math.floor(Date.now() / 1000);

      // Check if time to roll over to next candle
      const hasLapsed = nowEpoch - lastCandle.time >= tfSeconds;

      let tickChange = 0;
      if (isCrash) {
        // 1.5% chance of crash drop
        const shouldCrash = Math.random() < 0.015;
        if (shouldCrash) {
          tickChange = -step * (8 + Math.random() * 15);
        } else {
          // Slight upward drift
          tickChange = step * 0.05 + (Math.random() - 0.5) * step * 0.1;
        }
      } else if (isBoom) {
        // 1.5% chance of spike up
        const shouldSpike = Math.random() < 0.015;
        if (shouldSpike) {
          tickChange = step * (8 + Math.random() * 15);
        } else {
          // Slight downward drift
          tickChange = -step * 0.05 + (Math.random() - 0.5) * step * 0.1;
        }
      } else {
        // Normal random walk
        tickChange = (Math.random() - 0.49) * step;
      }

      const newPrice = lastCandle.close + tickChange;

      if (hasLapsed) {
        // Create new candle
        const newCandle = {
          time: lastCandle.time + tfSeconds,
          open: lastCandle.close,
          high: Math.max(lastCandle.close, newPrice) + Math.random() * (step * 0.2),
          low: Math.min(lastCandle.close, newPrice) - Math.random() * (step * 0.2),
          close: newPrice,
        };
        const updatedList = [...currentList.slice(1), newCandle];
        setCandles(updatedList);
        runSignalScan(symbol, timeframe, updatedList);
      } else {
        // Update existing candle
        lastCandle.close = newPrice;
        lastCandle.high = Math.max(lastCandle.high, newPrice);
        lastCandle.low = Math.min(lastCandle.low, newPrice);
        currentList[currentList.length - 1] = lastCandle;
        setCandles(currentList);
      }

      // Sync live tick indicators on the dashboard
      store.setCurrentTick(newPrice);
    }, intervalTime);
  }, [runSignalScan, setCandles]);

  /* ---------- Fetch Open Positions ---------- */
  const fetchPositions = useCallback(async () => {
    const client = getDerivClient();
    if (!client.isConnected) return;
    try {
      setPositionsLoading(true);
      const positions = await client.getOpenPositions();
      setOpenPositions(positions || []);
    } catch (err) {
      console.error('[fetchPositions Error]', err);
    } finally {
      setPositionsLoading(false);
    }
  }, []);

  /* ---------- Initialize Sessions ---------- */
  useEffect(() => {
    const initializeSession = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        router.push('/login');
        return;
      }
      setUserId(session.user.id);

      // Fetch white-label portal configurations
      try {
        const response = await fetch('/api/prop-firm/config');
        if (response.ok) {
          const configData = await response.json();
          if (configData && !configData.error) {
            setPortalConfig(configData);
          }
        }
      } catch (e) {
        console.error('[Dashboard mount] Failed to fetch white-label config:', e);
      }

      // Fetch signals from Supabase database
      const { data: signalData } = await supabase
        .from('signals')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(100);

      if (signalData) {
        const mapped = signalData.map((s) => {
          const score = Number(s.confluence_score || 0);
          return {
            id: s.id,
            type: s.type as 'BUY' | 'SELL',
            strategy: s.strategy,
            instrument: s.instrument,
            timeframe: s.timeframe,
            entry: Number(s.entry),
            tp: Number(s.tp),
            sl: Number(s.sl),
            rr_ratio: Number(s.rr_ratio),
            time: Math.floor(new Date(s.created_at).getTime() / 1000),
            confidence: score,
            executed: s.status !== 'PENDING',
            confluenceScore: score,
            confluenceFactors: [],
            tier: (score >= 75 ? 'ELITE' : 'STRONG') as 'ELITE' | 'STRONG',
            grade: s.grade || ((score >= 90) ? 'A+' : (score >= 80) ? 'A' : (score >= 70) ? 'B' : 'C'),
            rejectionReasons: s.rejection_reasons || [],
          };
        });
        setSignals(mapped);
        setStats((prev) => ({
          ...prev,
          totalTrades: mapped.length,
          totalPips: `+${mapped.length * 12} pips`,
        }));
      }

      // Query token from profiles
      const { data: profile } = await supabase
        .from('profiles')
        .select('deriv_token')
        .eq('user_id', session.user.id)
        .maybeSingle();

      if (profile?.deriv_token) {
        setToken(profile.deriv_token);
        
        const client = getDerivClient();
        client.onOpen = () => setConnected(true);
        client.onClose = () => {
          setConnected(false);
          setBalance(null);
        };
        client.onAuthFailure = async () => {
          await supabase
            .from('profiles')
            .update({ deriv_token: null })
            .eq('user_id', session.user.id);
          setToken('');
          setConnected(false);
          setBalance(null);
          setShowTokenModal(true);
        };
        client.onBalance = (bal) => {
          setBalance(bal.balance);
        };
        client.onTick = (tick) => {
          lastMessageTimeRef.current = Date.now();
          if (tick.symbol === activeInstrumentRef.current) {
            useTradingStore.getState().setCurrentTick(tick.quote);
          }
          checkPriceAlerts(tick.symbol, tick.quote);
        };
        client.onCandle = (candle) => {
          lastMessageTimeRef.current = Date.now();
          const storeCandles = useTradingStore.getState().candles;
          if (storeCandles.length > 0) {
            const lastCandle = storeCandles[storeCandles.length - 1];
            if (candle.openTime === lastCandle.time) {
              useTradingStore.getState().updateLastCandle(candle);
            } else if (candle.openTime > lastCandle.time) {
              const newCandles = [
                ...storeCandles,
                {
                  time: candle.openTime,
                  open: candle.open,
                  high: candle.high,
                  low: candle.low,
                  close: candle.close,
                }
              ];
              useTradingStore.getState().setCandles(newCandles);
            }

            // Debounce signal scan (500ms after last candle update)
            if (scanTimeoutRef.current) {
              clearTimeout(scanTimeoutRef.current);
            }
            scanTimeoutRef.current = setTimeout(() => {
              const latestCandles = useTradingStore.getState().candles;
              runSignalScan(activeInstrumentRef.current, activeTimeframeRef.current, latestCandles);
            }, 500);
          }
        };

        try {
          await client.connect(profile.deriv_token);
          await client.getBalance();
          loadHistoricalAndSubscribe(activeInstrumentRef.current, activeTimeframeRef.current);
          fetchPositions();
        } catch (err) {
          console.error('[Deriv connect error]', err);
          startDemoSimulator(activeInstrumentRef.current, activeTimeframeRef.current);
        }
      } else {
        setShowTokenModal(true);
        startDemoSimulator(activeInstrumentRef.current, activeTimeframeRef.current);
      }
    };

    initializeSession();

    return () => {
      const client = getDerivClient();
      client.disconnect();
      if (demoIntervalRef.current) {
        clearInterval(demoIntervalRef.current);
        demoIntervalRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- trigger stream subscription updates ---------- */
  useEffect(() => {
    const client = getDerivClient();
    if (client.isConnected) {
      loadHistoricalAndSubscribe(activeInstrument, activeTimeframe);
    } else {
      startDemoSimulator(activeInstrument, activeTimeframe);
    }
  }, [activeInstrument, activeTimeframe, isConnected, loadHistoricalAndSubscribe, startDemoSimulator]);

  /* ---------- clear demo simulator when connected ---------- */
  useEffect(() => {
    if (isConnected && demoIntervalRef.current) {
      clearInterval(demoIntervalRef.current);
      demoIntervalRef.current = null;
    }
  }, [isConnected]);

  /* ---------- Reactivate connection on visibility / focus change (light speed recovery) ---------- */
  useEffect(() => {
    const handleReactivation = async () => {
      if (document.visibilityState === 'visible') {
        const client = getDerivClient();
        const now = Date.now();
        const timeSinceLastMessage = now - lastMessageTimeRef.current;
        
        // If client is connected to Deriv, but hasn't received ticks for >12s, it's a zombie socket
        const isZombie = client.isConnected && timeSinceLastMessage > 12000;
        
        if (!client.isConnected || isZombie) {
          if (tokenRef.current) {
            console.log('[Visibility Reactivation] Reconnecting Deriv client (zombie/offline)...');
            try {
              if (isZombie) {
                client.disconnect();
              }
              await client.connect(tokenRef.current);
              await client.getBalance();
              await loadHistoricalAndSubscribe(activeInstrumentRef.current, activeTimeframeRef.current);
              fetchPositions();
            } catch (err) {
              console.error('[Visibility Reactivation Error]', err);
            }
          } else {
            // Simulator Mode Reactivation: Refresh simulator ticks
            console.log('[Visibility Reactivation] Refreshing demo simulator ticks...');
            startDemoSimulator(activeInstrumentRef.current, activeTimeframeRef.current);
          }
        }
      }
    };

    document.addEventListener('visibilitychange', handleReactivation);
    window.addEventListener('focus', handleReactivation);
    return () => {
      document.removeEventListener('visibilitychange', handleReactivation);
      window.removeEventListener('focus', handleReactivation);
    };
  }, [loadHistoricalAndSubscribe, startDemoSimulator, fetchPositions]);

  /* ---------- Periodic open positions polling ---------- */
  useEffect(() => {
    const client = getDerivClient();
    if (!client.isConnected || activeTab !== 'positions') return;
    
    fetchPositions();
    const interval = setInterval(fetchPositions, 6000);
    return () => clearInterval(interval);
  }, [fetchPositions, activeTab]);

  /* ---------- Save Deriv configuration token ---------- */
  const handleSaveToken = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanToken = tempToken.trim();
    if (!cleanToken) return;

    setTokenLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const client = getDerivClient();
      client.onOpen = () => setConnected(true);
      client.onClose = () => {
        setConnected(false);
        setBalance(null);
      };
      client.onAuthFailure = async () => {
        await supabase
          .from('profiles')
          .update({ deriv_token: null })
          .eq('user_id', session.user.id);
        setToken('');
        setConnected(false);
        setBalance(null);
        setShowTokenModal(true);
      };
      client.onBalance = (bal) => {
        setBalance(bal.balance);
      };
      client.onTick = (tick) => {
        lastMessageTimeRef.current = Date.now();
        if (tick.symbol === activeInstrumentRef.current) {
          useTradingStore.getState().setCurrentTick(tick.quote);
        }
        checkPriceAlerts(tick.symbol, tick.quote);
      };
      client.onCandle = (candle) => {
        lastMessageTimeRef.current = Date.now();
        const storeCandles = useTradingStore.getState().candles;
        if (storeCandles.length > 0) {
          const lastCandle = storeCandles[storeCandles.length - 1];
          if (candle.openTime === lastCandle.time) {
            useTradingStore.getState().updateLastCandle(candle);
          } else if (candle.openTime > lastCandle.time) {
            const newCandles = [
              ...storeCandles,
              {
                time: candle.openTime,
                open: candle.open,
                high: candle.high,
                low: candle.low,
                close: candle.close,
              }
            ];
            useTradingStore.getState().setCandles(newCandles);
          }

          // Debounce signal scan (500ms after last candle update)
          if (scanTimeoutRef.current) {
            clearTimeout(scanTimeoutRef.current);
          }
          scanTimeoutRef.current = setTimeout(() => {
            const latestCandles = useTradingStore.getState().candles;
            runSignalScan(activeInstrumentRef.current, activeTimeframeRef.current, latestCandles);
          }, 500);
        }
      };

      await client.connect(cleanToken);

      await supabase
        .from('profiles')
        .upsert(
          { user_id: session.user.id, deriv_token: cleanToken },
          { onConflict: 'user_id' }
        );

      setToken(cleanToken);
      setShowTokenModal(false);
      await client.getBalance();
      loadHistoricalAndSubscribe(activeInstrumentRef.current, activeTimeframeRef.current);
      fetchPositions();
    } catch (err: any) {
      console.error('[handleSaveToken Error]', err);
      alert(`Invalid API Token or connection error: ${err.message || 'Verification failed'}`);
    } finally {
      setTokenLoading(false);
    }
  };

  /* ---------- Close Live Position Contract ---------- */
  const handleClosePosition = async (contractId: number) => {
    const client = getDerivClient();
    if (!client.isConnected) return;
    try {
      await client.sellContract(contractId);
      alert(`Contract ${contractId} closed successfully.`);
      fetchPositions();
      await client.getBalance();
    } catch (err: any) {
      alert(`Failed to close contract: ${err.message || 'Unknown error'}`);
    }
  };

  /* ---------- Direct Terminal Trade Execution ---------- */
  const handleTerminalTrade = useCallback(async (direction: 'BUY' | 'SELL', stake: number, duration: string) => {
    const client = getDerivClient();
    if (!client.isConnected) {
      alert('Deriv client is not connected.');
      return;
    }
    try {
      const durVal = parseInt(duration, 10) || 1;
      const durUnit = duration.replace(/[0-9]/g, '') || 'm';

      const response = await client.buyContract({
        buy: 1,
        price: stake,
        parameters: {
          amount: stake,
          basis: 'stake',
          contract_type: direction === 'BUY' ? 'CALL' : 'PUT',
          currency: client.accountInfo?.currency || 'USD',
          duration: durVal,
          duration_unit: durUnit,
          symbol: activeInstrumentRef.current,
        }
      });
      
      triggerToast({
        type: 'trade_success',
        direction,
        amount: stake,
        instrument: activeInstrumentRef.current,
        contractId: response.buy.contract_id,
      });

      fetchPositions();
      await client.getBalance();
    } catch (err: any) {
      console.error('[TERMINAL TRADE ERROR]', err);
      alert(`Terminal Trade Execution Failed: ${err.message || 'Unknown error'}`);
    }
  }, [fetchPositions, triggerToast]);

  /* ---------- Confirm Execution Contract ---------- */
  const handleConfirmTrade = async () => {
    const client = getDerivClient();
    if (!client.isConnected) {
      alert('Deriv client is not connected.');
      return;
    }
    try {
      const durVal = parseInt(modalDuration, 10) || 1;
      const durUnit = modalDuration.replace(/[0-9]/g, '') || 'm';

      const response = await client.buyContract({
        buy: 1,
        price: modalStake,
        parameters: {
          amount: modalStake,
          basis: 'stake',
          contract_type: modalDirection === 'BUY' ? 'CALL' : 'PUT',
          currency: client.accountInfo?.currency || 'USD',
          duration: durVal,
          duration_unit: durUnit,
          symbol: activeInstrument,
        }
      });
      
      setExecutionResult({
        contractId: response.buy.contract_id,
        transactionId: response.buy.transaction_id,
        direction: modalDirection,
        amount: modalStake,
        instrument: activeInstrument,
      });

      // Update positions & balance
      fetchPositions();
      await client.getBalance();
    } catch (err: any) {
      console.error('[CONFIRM TRADE ERROR]', err);
      alert(`Failed to execute trade: ${err.message || 'Unknown error'}`);
    }
  };

  /* ---------- Logout ---------- */
  const handleLogout = useCallback(async () => {
    const client = getDerivClient();
    client.disconnect();
    await supabase.auth.signOut();
    router.push('/login');
  }, [supabase, router]);

  /* ---------- Filtered instruments for symbol selector ---------- */
  const filteredInstruments = useMemo(() => {
    return DERIV_INSTRUMENTS.filter((inst) => {
      const labelMatch = inst.label.toLowerCase().includes(symbolSearch.toLowerCase());
      const symbolMatch = inst.symbol.toLowerCase().includes(symbolSearch.toLowerCase());
      const matchesSearch = labelMatch || symbolMatch;
      
      if (symbolTab === 'forex') {
        return matchesSearch && (inst.type === 'forex' || inst.type === 'commodity');
      }
      if (symbolTab === 'synthetic') {
        return matchesSearch && inst.type === 'synthetic';
      }
      return matchesSearch;
    });
  }, [symbolSearch, symbolTab]);

  /* ---------- Map signals for dashboard logic ---------- */
  const overlaySignals = useMemo(() => {
    return (signals || []).map((s) => {
      let overlayStrat: 'EMA' | 'RSI' | 'BOLLINGER' | 'S/R' = 'EMA';
      const sName = s.strategy.toUpperCase();
      if (sName.includes('EMA') || sName.includes('ORDER BLOCK') || sName.includes('ICT')) overlayStrat = 'EMA';
      else if (sName.includes('RSI') || sName.includes('SUPPLY') || sName.includes('DEMAND')) overlayStrat = 'RSI';
      else if (sName.includes('BOLL') || sName.includes('BOLLINGER') || sName.includes('VWAP')) overlayStrat = 'BOLLINGER';
      else if (sName.includes('SUPPORT') || sName.includes('S/R') || sName.includes('STRUCTURE') || sName.includes('BOS')) overlayStrat = 'S/R';

      return {
        id: s.id,
        strategy: overlayStrat,
        strategyName: s.strategy,
        type: s.type as 'BUY' | 'SELL',
        instrument: s.instrument,
        entryPrice: s.entry,
        takeProfit: s.tp,
        stopLoss: s.sl,
        rrRatio: s.rr_ratio || 2.5,
        confluenceScore: s.confluenceScore !== undefined ? s.confluenceScore : (s.confidence || 0),
        timeframe: s.timeframe,
        status: (s.executed ? 'ACTIVE' : 'PENDING') as 'PENDING' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED',
        createdAt: s.time * 1000,
        confluenceFactors: s.confluenceFactors || [],
        tier: s.tier || ((s.confluenceScore || s.confidence || 0) >= 75 ? 'ELITE' : 'STRONG') as 'ELITE' | 'STRONG' | 'FILTERED',
        grade: s.grade,
        penalties: s.penalties || [],
        tradeReadinessScore: s.tradeReadinessScore,
        tradeReadiness: s.tradeReadiness,
      };
    });
  }, [signals]);

  /* ---------- Find Latest Active Signal ---------- */
  const latestSignal = useMemo(() => {
    // Filter active instrument and check if strategy is active
    const filtered = overlaySignals.filter((s) => {
      const matchesFilter = activeStrategy === 'ALL' || s.strategy === activeStrategy || (activeStrategy === 'BOLL' && s.strategy === 'BOLLINGER');
      return s.instrument === activeInstrument && matchesFilter && s.confluenceScore >= confidenceThreshold;
    });
    return filtered[0] || null;
  }, [overlaySignals, activeInstrument, activeStrategy, confidenceThreshold]);

  /* ---------- Live Price Calculation ---------- */
  const livePrice = currentTick !== null ? currentTick : (candles[candles.length - 1]?.close || 1.08432);

  /* ---------- Manual Planner dummy signal ---------- */
  const manualSignal = useMemo(() => {
    if (!manualPlannerActive) return null;
    const isBuy = modalDirection === 'BUY';
    const entry = manualPrices?.entry || livePrice;
    const sl = manualPrices?.sl || (isBuy ? entry * 0.99 : entry * 1.01);
    const tp = manualPrices?.tp || (isBuy ? entry * 1.02 : entry * 0.98);

    return {
      id: 'MANUAL_PLANNER',
      strategy: 'MANUAL',
      strategyName: 'Manual Planner',
      type: (isBuy ? 'BUY' : 'SELL') as 'BUY' | 'SELL',
      instrument: activeInstrument,
      entryPrice: entry,
      takeProfit: tp,
      stopLoss: sl,
      rrRatio: Math.abs(tp - entry) / Math.abs(entry - sl),
      confluenceScore: 100,
      timeframe: activeTimeframe,
      status: 'PENDING' as const,
      createdAt: Date.now(),
      confluenceFactors: ['Manual levels set'],
      tier: 'ELITE' as const,
      grade: 'A+' as const,
    };
  }, [manualPlannerActive, livePrice, modalDirection, manualPrices, activeInstrument, activeTimeframe]);

  /* ---------- Find Active Planner Signal ---------- */
  const activePlannerSignal = manualPlannerActive ? manualSignal : latestSignal;

  /* ---------- Map chart signals ---------- */
  const chartSignals = useMemo(() => {
    const baseSignals = overlaySignals
      .filter((s) => s.instrument === activeInstrument && s.confluenceScore >= confidenceThreshold)
      .map((s) => {
        const isLatest = latestSignal && s.id === latestSignal.id;
        return {
          type: s.type,
          entry: isLatest && draggedPrices ? draggedPrices.entry : s.entryPrice,
          tp: isLatest && draggedPrices ? draggedPrices.tp : s.takeProfit,
          sl: isLatest && draggedPrices ? draggedPrices.sl : s.stopLoss,
          time: Math.floor(s.createdAt / 1000),
          strategy: s.strategyName || 'UNKNOWN',
        };
      });

    if (manualPlannerActive && manualSignal) {
      const entry = draggedPrices ? draggedPrices.entry : manualSignal.entryPrice;
      const tp = draggedPrices ? draggedPrices.tp : manualSignal.takeProfit;
      const sl = draggedPrices ? draggedPrices.sl : manualSignal.stopLoss;
      baseSignals.push({
        type: manualSignal.type,
        entry,
        tp,
        sl,
        time: Math.floor(manualSignal.createdAt / 1000),
        strategy: manualSignal.strategyName,
      });
    }

    return baseSignals;
  }, [overlaySignals, activeInstrument, confidenceThreshold, latestSignal, draggedPrices, manualPlannerActive, manualSignal]);

  // Reset dragged prices when latestSignal changes or when manual planner toggles
  useEffect(() => {
    if (manualPlannerActive) {
      if (manualPrices) {
        setDraggedPrices(manualPrices);
      } else {
        const isBuy = modalDirection === 'BUY';
        const entry = livePrice;
        const sl = isBuy ? entry * 0.99 : entry * 1.01;
        const tp = isBuy ? entry * 1.02 : entry * 0.98;
        const initialManual = { entry, tp, sl };
        setManualPrices(initialManual);
        setDraggedPrices(initialManual);
      }
    } else if (latestSignal) {
      setDraggedPrices({
        entry: latestSignal.entryPrice,
        tp: latestSignal.takeProfit,
        sl: latestSignal.stopLoss,
      });
    } else {
      setDraggedPrices(null);
    }
  }, [latestSignal?.id, latestSignal?.entryPrice, latestSignal?.takeProfit, latestSignal?.stopLoss, manualPlannerActive, livePrice, modalDirection]);

  /* ---------- Risk and Stake Calculations ---------- */
  const riskMetrics = useMemo(() => {
    if (!activePlannerSignal || !draggedPrices) return null;
    const isBuy = activePlannerSignal.type === 'BUY';
    const entry = draggedPrices.entry;
    const tp = draggedPrices.tp;
    const sl = draggedPrices.sl;

    const slDist = Math.abs(entry - sl);
    const tpDist = Math.abs(tp - entry);

    // Reward to Risk Ratio
    const rr = slDist > 0 ? (tpDist / slDist) : 0;

    // Account Balance Risk calculation (2%)
    const userBalance = balance !== null ? balance : 10000;
    const maxRiskDollars = userBalance * 0.02;

    // stake size recommendation
    let recommendedStake = 10;
    if (slDist > 0) {
      recommendedStake = maxRiskDollars * (entry / slDist);
      // Cap at 10% of balance or min $1
      recommendedStake = Math.max(1, Math.min(recommendedStake, userBalance * 0.1));
    }

    return {
      entry,
      tp,
      sl,
      slDist,
      tpDist,
      rr,
      maxRiskDollars,
      recommendedStake,
    };
  }, [activePlannerSignal, draggedPrices, balance]);

  const handleRiskLevelsChange = useCallback((entry: number, tp: number, sl: number) => {
    setDraggedPrices({ entry, tp, sl });
    if (manualPlannerActive) {
      setManualPrices({ entry, tp, sl });
    }
  }, [manualPlannerActive]);
  const firstPrice = candles[0]?.open || livePrice;
  const changePct = ((livePrice - firstPrice) / firstPrice) * 100;
  const isChangePositive = changePct >= 0;
  const tickSpread = activeInstrument.includes('frx') ? 0.00014 : 0.65;
  const bidPrice = livePrice - tickSpread / 2;
  const askPrice = livePrice + tickSpread / 2;
  const pricePrecision = activeInstrument.startsWith('frx') ? 5 : 2;

  /* ---------- AI Briefing metrics calculations ---------- */
  const aiBriefing = useMemo(() => {
    if (candles.length === 0) {
      return { bias: 'NEUTRAL', support: '—', resistance: '—', status: 'MONITORING' };
    }
    const lastClose = candles[candles.length - 1].close;
    const startBiasIdx = Math.max(0, candles.length - 30);
    const startClose = candles[startBiasIdx].close;
    const bias = lastClose > startClose ? 'BULLISH' : 'BEARISH';
    
    const recentCandles = candles.slice(-20);
    const highs = recentCandles.map(c => c.high);
    const lows = recentCandles.map(c => c.low);
    const support = Math.min(...lows);
    const resistance = Math.max(...highs);
    
    return {
      bias,
      support: support.toFixed(activeInstrument.startsWith('frx') ? 5 : 2),
      resistance: resistance.toFixed(activeInstrument.startsWith('frx') ? 5 : 2),
      status: bias === 'BULLISH' ? 'STRONG BUY BIAS' : 'STRONG SELL BIAS',
    };
  }, [candles, activeInstrument]);

  /* ---------- Open Modal Triggers ---------- */
  const openExecutionModal = (dir: 'BUY' | 'SELL', preFill = false) => {
    setExecutionResult(null);
    setModalDirection(dir);
    setModalPreFilled(preFill);
    if (preFill && latestSignal) {
      setModalStake(10);
      setModalDuration('1m');
    }
    setShowConfirmModal(true);
  };

  const handleExecutePlannedTrade = () => {
    if (!activePlannerSignal || !draggedPrices) return;
    const isBuy = activePlannerSignal.type === 'BUY';
    const recommended = riskMetrics?.recommendedStake || 10;
    
    setExecutionResult(null);
    setModalDirection(isBuy ? 'BUY' : 'SELL');
    setModalPreFilled(true);
    setModalStake(Math.round(recommended * 100) / 100);
    setModalDuration('1m');
    setShowConfirmModal(true);
  };

  const [mt5RoutingLoading, setMt5RoutingLoading] = useState(false);
  const handleRouteToMT5Bridge = async () => {
    if (!activePlannerSignal || !draggedPrices) return;
    const isBuy = activePlannerSignal.type === 'BUY';
    const volume = riskMetrics?.recommendedStake || 1.0;
    
    setMt5RoutingLoading(true);
    try {
      const response = await fetch('/api/trading/mt5-bridge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: isBuy ? 'buy' : 'sell',
          symbol: activeInstrument,
          volume: Math.round((volume / 100) * 100) / 100, // normalized volume representation
          sl: draggedPrices.sl,
          tp: draggedPrices.tp,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to route trade to MT5');
      }

      triggerToast({
        id: Math.random().toString(36).substring(2, 9),
        type: 'mt5_success',
        message: data.message || `MT5 position routed successfully. Ticket: ${data.ticket}`,
        ticket: data.ticket,
        symbol: data.symbol,
        volume: data.volume,
        action: data.action,
        sl: data.sl,
        tp: data.tp,
      });
    } catch (err: any) {
      console.error('[MT5 Bridge Route Error]', err);
      alert(`MT5 Routing Failure: ${err.message || 'Bridge is currently unreachable.'}`);
    } finally {
      setMt5RoutingLoading(false);
    }
  };

  const activeInstObj = DERIV_INSTRUMENTS.find((i) => i.symbol === activeInstrument);
  const activeInstLabel = activeInstObj ? activeInstObj.label : activeInstrument;

  // Keyboard Shortcuts Keydown Listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      if (
        activeTag === 'INPUT' ||
        activeTag === 'TEXTAREA' ||
        document.activeElement?.hasAttribute('contenteditable')
      ) {
        return;
      }

      const key = e.key.toUpperCase();

      if (e.altKey && key === 'L') {
        e.preventDefault();
        // Left strategy config sidebar is deleted
      } else if (e.altKey && key === 'R') {
        e.preventDefault();
        toggleRightSidebar();
      } else if (e.altKey && key === 'B') {
        e.preventDefault();
        toggleBottomPanel();
      } else if (key === 'C') {
        e.preventDefault();
        if (openPositions.length > 0) {
          handleClosePosition(openPositions[0].contract_id);
        }
      } else if (key === '1') {
        e.preventDefault();
        setActiveStrategy('EMA');
      } else if (key === '2') {
        e.preventDefault();
        setActiveStrategy('RSI');
      } else if (key === '3') {
        e.preventDefault();
        setActiveStrategy('BOLL');
      } else if (key === '4') {
        e.preventDefault();
        setActiveStrategy('S/R');
      } else if (key === 'M') {
        e.preventDefault();
        toggleMute();
      } else if (key === 'R') {
        e.preventDefault();
        runAiAnalysis();
      } else if (e.key === '?') {
        e.preventDefault();
        setShowShortcutsModal((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openExecutionModal, handleClosePosition, openPositions, setActiveStrategy, toggleMute, runAiAnalysis, toggleRightSidebar, toggleBottomPanel]);

  return (
    <div className="flex h-screen w-screen overflow-hidden select-none bg-[var(--bg-primary)] text-[var(--text-primary)]">
      {/* LEFT NAVIGATION BAR */}
      <aside className="hidden md:flex w-14 bg-[var(--bg-secondary)] border-r border-[var(--border-color)] flex flex-col items-center py-4 justify-between shrink-0">
        <div className="flex flex-col items-center gap-6 w-full">
          {/* Logo Icon */}
          {portalConfig.logo_url ? (
            <img src={portalConfig.logo_url} alt={portalConfig.portal_name} className="w-8 h-8 rounded-lg object-contain shadow-lg shadow-[#00f0ff]/10" />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-[#8a2be2] to-[#00f0ff] flex items-center justify-center shadow-lg shadow-[#00f0ff]/10 animate-pulse">
              <span className="font-display font-bold text-sm tracking-wider text-white">
                {portalConfig.portal_name.charAt(0).toUpperCase()}
              </span>
            </div>
          )}
          
          {/* Navigation Group */}
          <nav className="flex flex-col items-center gap-4 w-full">
            <button 
              className="p-2.5 rounded-lg text-[#00f0ff] bg-black/5 dark:bg-white/5 border border-[#00f0ff]/20 shadow-md shadow-[#00f0ff]/5"
              title="Trading Chart Console"
            >
              <Activity size={18} />
            </button>
            <Link 
              href="/dashboard/journal" 
              className="p-2.5 rounded-lg text-gray-500 hover:text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/5 border border-transparent transition-all"
              title="Trading Journal"
            >
              <BookOpen size={18} />
            </Link>
          </nav>
        </div>

        {/* Bottom actions */}
        <div className="flex flex-col items-center gap-4 w-full">
          {/* Theme Toggle */}
          <button
            onClick={toggleTheme}
            className="p-2.5 rounded-lg text-gray-500 hover:text-[#00f0ff] hover:bg-black/5 dark:hover:bg-white/5 transition-all"
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          {/* Mute alerts */}
          <button
            onClick={toggleMute}
            className="p-2.5 rounded-lg text-gray-500 hover:text-[#00f0ff] hover:bg-black/5 dark:hover:bg-white/5 transition-all"
            title={isMuted ? 'Unmute alerts' : 'Mute alerts'}
          >
            {isMuted ? <VolumeX size={18} className="text-[#ef4444]" /> : <Volume2 size={18} className="text-[#10b981]" />}
          </button>
          
          {/* Token Config */}
          <button
            onClick={() => {
              setTempToken(token);
              setShowTokenModal(true);
            }}
            className="p-2.5 rounded-lg text-gray-500 hover:text-[#00f0ff] hover:bg-black/5 dark:hover:bg-white/5 transition-all"
            title="Deriv Token Configuration"
          >
            <Settings size={18} />
          </button>
          
          {/* Logout */}
          <button
            onClick={handleLogout}
            className="p-2.5 rounded-lg text-gray-500 hover:text-[#ef4444] hover:bg-red-500/10 transition-all border border-transparent hover:border-red-500/20"
            title="Logout"
          >
            <LogOut size={18} />
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT SPACE */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* ============================================================ */}
        {/*  TOPBAR                                                      */}
        {/* ============================================================ */}
        <header
          className="flex items-center justify-between px-3 md:px-4 shrink-0 bg-[var(--bg-secondary)]/80 border-b border-[var(--border-color)] gap-2 relative z-30"
          style={{ height: 50 }}
        >
          {/* Left Side: Logo (mobile) + Symbol Selector & Timeframe group */}
          <div className="flex items-center gap-2 md:gap-3">
            {/* Mobile Logo */}
            <div className="flex md:hidden mr-1 shrink-0">
              {portalConfig.logo_url ? (
                <img src={portalConfig.logo_url} alt={portalConfig.portal_name} className="w-7 h-7 rounded object-contain shadow-md" />
              ) : (
                <div className="w-7 h-7 rounded bg-gradient-to-tr from-[#8a2be2] to-[#00f0ff] flex items-center justify-center shadow-md">
                  <span className="font-display font-bold text-xs text-white">
                    {portalConfig.portal_name.charAt(0).toUpperCase()}
                  </span>
                </div>
              )}
            </div>
            {/* Symbol selector dropdown */}
            <div className="relative">
              <button
                onClick={() => setShowSymbolDropdown(!showSymbolDropdown)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-white/5 border border-white/10 hover:bg-white/10 hover:text-white transition-all text-xs font-mono font-bold text-[#00f0ff]"
              >
                <span>{activeInstLabel}</span>
                <ChevronDown size={12} className={`transition-transform duration-200 ${showSymbolDropdown ? 'rotate-180' : ''}`} />
              </button>
              
              {showSymbolDropdown && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowSymbolDropdown(false)} />
                  <div className="absolute top-full mt-2 left-0 z-50 w-72 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] shadow-2xl glass-panel p-3 flex flex-col gap-2 max-h-[360px]">
                    <input
                      type="text"
                      placeholder="Search symbol..."
                      value={symbolSearch}
                      onChange={(e) => setSymbolSearch(e.target.value)}
                      className="w-full bg-black/30 border border-white/10 rounded px-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#00f0ff] font-mono"
                      autoFocus
                    />
                    
                    <div className="flex gap-1 border-b border-white/5 pb-1">
                      {(['all', 'forex', 'synthetic'] as const).map((tab) => (
                        <button
                          key={tab}
                          onClick={() => setSymbolTab(tab)}
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider transition-all ${
                            symbolTab === tab 
                              ? 'bg-[#00f0ff]/10 text-[#00f0ff]' 
                              : 'text-gray-400 hover:text-white hover:bg-white/5'
                          }`}
                        >
                          {tab}
                        </button>
                      ))}
                    </div>
                    
                    <div className="flex-1 overflow-y-auto custom-scrollbar space-y-1 pr-0.5 select-none max-h-[220px]">
                      {filteredInstruments.length === 0 ? (
                        <div className="text-[10px] text-gray-500 italic text-center py-4">
                          No matching instruments
                        </div>
                      ) : (
                        filteredInstruments.map((inst) => (
                          <button
                            key={inst.symbol}
                            onClick={() => {
                              setActiveInstrument(inst.symbol);
                              setShowSymbolDropdown(false);
                              setSymbolSearch('');
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded transition-all text-left font-mono text-[11px] ${
                              activeInstrument === inst.symbol
                                ? 'bg-[#00f0ff]/10 text-[#00f0ff] border border-[#00f0ff]/20 font-bold'
                                : 'text-gray-300 hover:bg-white/5 hover:text-white border border-transparent'
                            }`}
                          >
                            <span>{inst.label}</span>
                            <span className="text-[8px] text-gray-500 uppercase tracking-wider font-sans font-bold">
                              {inst.type}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Timeframe Selector inline button group */}
            <div className="flex items-center gap-0.5 bg-white/5 p-0.5 rounded border border-white/5">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  onClick={() => setActiveTimeframe(tf)}
                  className="px-2 py-0.5 rounded font-mono text-[10px] transition-all"
                  style={{
                    background: activeTimeframe === tf ? 'rgba(0, 229, 255, 0.12)' : 'transparent',
                    color: activeTimeframe === tf ? '#00E5FF' : (theme === 'light' ? 'var(--text-muted)' : 'rgba(255, 255, 255, 0.45)'),
                    border: activeTimeframe === tf ? '1px solid rgba(0, 229, 255, 0.25)' : '1px solid transparent',
                  }}
                >
                  {tf}
                </button>
              ))}
            </div>

            {/* Confidence Limit Popover */}
            <div className="relative hidden md:block">
              <button
                onClick={() => setShowConfidenceDropdown(!showConfidenceDropdown)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-white/5 border border-white/10 text-xs text-gray-300 hover:text-white hover:bg-white/10"
                title="Confidence Threshold Limit"
              >
                <Sliders size={13} className="text-[#00E5FF]" />
                <span className="hidden lg:inline font-mono text-[11px]">Conf: {confidenceThreshold}%</span>
              </button>
              {showConfidenceDropdown && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowConfidenceDropdown(false)} />
                  <div className="absolute top-full mt-2 left-0 z-50 w-52 p-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] shadow-xl glass-panel">
                    <div className="flex justify-between items-center text-[10px] uppercase tracking-wider text-gray-400 mb-2 font-mono">
                      <span>Confidence Limit</span>
                      <span className="text-[#00E5FF] font-bold">{confidenceThreshold}%</span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={95}
                      step={5}
                      value={confidenceThreshold}
                      onChange={(e) => setConfidenceThreshold(Number(e.target.value))}
                      className="w-full h-1 bg-white/10 rounded-lg appearance-none cursor-pointer accent-[#00E5FF]"
                    />
                    <div className="flex justify-between text-[8px] text-gray-500 font-mono mt-1">
                      <span>50% (More signals)</span>
                      <span>95% (Strongest only)</span>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Volume/Audio Control Popover */}
            <div className="relative hidden md:block">
              <button
                onClick={() => setShowVolumeDropdown(!showVolumeDropdown)}
                className="flex items-center gap-1 px-2 py-1.5 rounded bg-white/5 border border-white/10 text-xs text-gray-300 hover:text-white hover:bg-white/10"
                title="Audio Settings"
              >
                {isMuted ? (
                  <VolumeX size={13} className="text-[#ef4444]" />
                ) : (
                  <Volume2 size={13} className="text-[#10b981]" />
                )}
                <span className="hidden lg:inline font-mono text-[11px]">{isMuted ? 'Muted' : `${Math.round(volume * 100)}%`}</span>
              </button>
              {showVolumeDropdown && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowVolumeDropdown(false)} />
                  <div className="absolute top-full mt-2 left-0 z-50 w-48 p-3 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] shadow-xl glass-panel">
                    <div className="flex justify-between items-center text-[10px] uppercase tracking-wider text-gray-400 mb-2 font-mono">
                      <span>Alert Volume</span>
                      <span className="text-[#00E5FF] font-bold">{Math.round(volume * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={volume * 100}
                      onChange={(e) => updateVolume(Number(e.target.value) / 100)}
                      className="w-full h-1 bg-white/10 rounded-lg appearance-none cursor-pointer accent-[#00E5FF] mb-3"
                    />
                    <button
                      onClick={() => toggleMute()}
                      className={`w-full py-1 px-2 rounded text-[10px] font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 ${
                        isMuted 
                          ? 'bg-red-500/10 hover:bg-red-500/25 border border-red-500/30 text-[#ef4444]' 
                          : 'bg-green-500/10 hover:bg-green-500/25 border border-green-500/30 text-[#10b981]'
                      }`}
                    >
                      {isMuted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                      {isMuted ? 'Unmute Alerts' : 'Mute Alerts'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right Stats */}
          <div className="flex items-center gap-2 md:gap-4">
            {/* Mobile Sidebar Tab Triggers */}
            <div className="flex md:hidden items-center gap-0.5 mr-1">
              <button
                onClick={() => handleRightTabClick('hud')}
                className={`p-1.5 rounded transition-all ${
                  showRightSidebar && activeRightTab === 'hud' ? 'text-[#00f0ff] bg-white/10' : 'text-gray-400 hover:text-white'
                }`}
                title="SMC HUD"
              >
                <Shield size={14} />
              </button>
              <button
                onClick={() => handleRightTabClick('rejections')}
                className={`p-1.5 rounded transition-all ${
                  showRightSidebar && activeRightTab === 'rejections' ? 'text-[#ef4444] bg-white/10' : 'text-gray-400 hover:text-white'
                }`}
                title="Rejections"
              >
                <Terminal size={14} />
              </button>
              <button
                onClick={() => handleRightTabClick('ai')}
                className={`p-1.5 rounded transition-all ${
                  showRightSidebar && activeRightTab === 'ai' ? 'text-[#00f0ff] bg-white/10' : 'text-gray-400 hover:text-white'
                }`}
                title="AI Analyst"
              >
                <Sparkles size={14} />
              </button>
              <button
                onClick={() => handleRightTabClick('alerts')}
                className={`p-1.5 rounded transition-all ${
                  showRightSidebar && activeRightTab === 'alerts' ? 'text-[#00f0ff] bg-white/10' : 'text-gray-400 hover:text-white'
                }`}
                title="Price Alerts"
              >
                <Bell size={14} />
              </button>
              
              <div className="relative flex items-center">
                <button
                  onClick={() => {
                    setShowMobileSettings(!showMobileSettings);
                    setShowSymbolDropdown(false);
                    setShowConfidenceDropdown(false);
                    setShowVolumeDropdown(false);
                  }}
                  className={`p-1.5 rounded transition-all ${
                    showMobileSettings ? 'text-[#00f0ff] bg-white/10' : 'text-gray-400 hover:text-white'
                  }`}
                  title="System Settings"
                >
                  <Settings size={14} />
                </button>
                {showMobileSettings && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setShowMobileSettings(false)} />
                    <div className="absolute top-full mt-2 right-0 z-50 w-64 p-4 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] shadow-xl glass-panel flex flex-col gap-4">
                      <div className="flex justify-between items-center border-b border-white/5 pb-2 font-display text-[10px] uppercase tracking-widest text-[#00E5FF] font-bold">
                        <span>System Controls</span>
                      </div>
                      
                      {/* Theme Switch */}
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-gray-400 font-medium">Theme mode:</span>
                        <button
                          onClick={toggleTheme}
                          className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-xs border border-white/10 text-white flex items-center gap-1.5 font-bold uppercase tracking-wider"
                        >
                          {theme === 'dark' ? <Sun size={12} className="text-[#00E5FF]" /> : <Moon size={12} className="text-[#00E5FF]" />}
                          {theme === 'dark' ? 'Light' : 'Dark'}
                        </button>
                      </div>

                      {/* Volume Slider */}
                      <div className="space-y-1.5">
                        <div className="flex justify-between items-center text-[10px] uppercase tracking-wider text-gray-400 font-mono">
                          <span>Alert Volume</span>
                          <span className="text-[#00E5FF] font-bold">{Math.round(volume * 100)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={volume * 100}
                          onChange={(e) => updateVolume(Number(e.target.value) / 100)}
                          className="w-full h-1 bg-white/10 rounded-lg appearance-none cursor-pointer accent-[#00E5FF]"
                        />
                      </div>

                      {/* Mute alerts */}
                      <button
                        onClick={() => toggleMute()}
                        className={`w-full py-1.5 px-2 rounded text-[10px] font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 ${
                          isMuted 
                            ? 'bg-red-500/10 hover:bg-red-500/25 border border-red-500/30 text-[#ef4444]' 
                            : 'bg-green-500/10 hover:bg-green-500/25 border border-green-500/30 text-[#10b981]'
                        }`}
                      >
                        {isMuted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                        {isMuted ? 'Unmute Alerts' : 'Mute Alerts'}
                      </button>

                      {/* Confidence Threshold */}
                      <div className="space-y-1.5 border-t border-white/5 pt-3">
                        <div className="flex justify-between items-center text-[10px] uppercase tracking-wider text-gray-400 font-mono">
                          <span>Confidence Limit</span>
                          <span className="text-[#00E5FF] font-bold">{confidenceThreshold}%</span>
                        </div>
                        <input
                          type="range"
                          min={50}
                          max={95}
                          step={5}
                          value={confidenceThreshold}
                          onChange={(e) => setConfidenceThreshold(Number(e.target.value))}
                          className="w-full h-1 bg-white/10 rounded-lg appearance-none cursor-pointer accent-[#00E5FF]"
                        />
                      </div>

                      {/* Token Configuration */}
                      <button
                        onClick={() => {
                          setTempToken(token);
                          setShowTokenModal(true);
                          setShowMobileSettings(false);
                        }}
                        className="w-full py-2 bg-white/5 hover:bg-white/10 text-white rounded text-[10px] font-bold uppercase tracking-wider transition-all border border-white/10 flex items-center justify-center gap-1.5"
                      >
                        <Settings size={12} className="text-[#00E5FF]" /> Token Config
                      </button>

                      {/* Logout */}
                      <button
                        onClick={handleLogout}
                        className="w-full py-2 bg-red-500/10 hover:bg-red-500/25 text-[#ef4444] rounded text-[10px] font-bold uppercase tracking-wider transition-all border border-red-500/20 flex items-center justify-center gap-1.5"
                      >
                        <LogOut size={12} /> Log Out Operator
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
            {/* Live Bid/Ask (Desktop only) */}
            <div className="hidden lg:block text-right font-mono text-[10px]">
              <span className="text-[8px] uppercase tracking-wider text-gray-500 block">Bid / Ask</span>
              <span className="text-white/80">
                {bidPrice.toFixed(pricePrecision)} / {askPrice.toFixed(pricePrecision)}
              </span>
            </div>

            {/* Price Change (Desktop/Tablet) */}
            <div className="hidden md:block text-right font-mono text-[10px]">
              <span className="text-[8px] uppercase tracking-wider text-gray-500 block">Change %</span>
              <span style={{ color: isChangePositive ? '#10b981' : '#ef4444' }}>
                {isChangePositive ? '+' : ''}{changePct.toFixed(2)}%
              </span>
            </div>

            {/* Balance */}
            <div className="text-right font-mono text-[10px]">
              <span className="text-[8px] uppercase tracking-wider text-gray-500 block">Balance</span>
              <span className="font-semibold text-[#10b981]">
                {balance !== null ? `$${balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
              </span>
            </div>

            {/* Volatility State Badge (Topbar) */}
            {volatilityAnalysis && (
              <div 
                className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded bg-white/5 border border-white/10 text-[10px] font-mono cursor-help"
                title={`${volatilityAnalysis.explanation} (Confidence: ${volatilityAnalysis.confidence}%)`}
              >
                <span className="text-gray-500 uppercase">VOL:</span>
                <span className={`font-bold px-1.5 py-0.5 rounded-sm text-[9px] ${
                  volatilityAnalysis.state === 'EXPLOSIVE' ? 'bg-[#ff007f]/10 text-[#ff007f] border border-[#ff007f]/20 shadow-[0_0_6px_rgba(255,0,127,0.2)]' :
                  volatilityAnalysis.state === 'EXPANDING' ? 'bg-[#b975ff]/10 text-[#b975ff] border border-[#b975ff]/20' :
                  volatilityAnalysis.state === 'CONTRACTING' ? 'bg-[#f59e0b]/10 text-[#f59e0b] border border-[#f59e0b]/20 shadow-[0_0_6px_rgba(245,158,11,0.2)]' :
                  volatilityAnalysis.state === 'TRENDING' ? 'bg-[#00E5FF]/10 text-[#00E5FF] border border-[#00E5FF]/20' :
                  'bg-white/5 text-gray-400 border border-white/5'
                }`}>
                  {volatilityAnalysis.state}
                </span>
              </div>
            )}

            {/* Connection dots */}
            <div className="flex items-center gap-1.5 font-mono text-[10px]">
              <span
                className="inline-block w-1.5 h-1.5 rounded-full"
                style={{
                  background: isConnected ? '#10b981' : '#ef4444',
                  boxShadow: isConnected ? '0 0 8px #10b981' : '0 0 8px #ef4444',
                }}
              />
              <span className={`${isConnected ? 'text-[#10b981]' : 'text-[#ef4444]'} font-bold text-[9px] uppercase`}>
                {isConnected ? 'LIVE' : 'OFFLINE'}
              </span>
            </div>
          </div>
        </header>

      {/* ============================================================ */}
      {/*  MIDDLE WORKSPACE GRID                                       */}
      {/* ============================================================ */}
      <div className="flex-1 flex min-h-0 relative workspace-grid">
        {/* ----- MAIN: CHART & SIGNAL BAR ----- */}
        <div className="flex-1 flex flex-col min-h-0 min-w-0 border-r border-[var(--border-color)] chart-column">
          {/* Chart Area */}
          <div className="flex-1 relative min-h-0 min-w-0 overflow-hidden bg-[var(--bg-tertiary)]/40 chart-container">
            {candles.length === 0 ? (
              <div className="absolute inset-0 flex flex-col justify-between p-6 bg-[var(--bg-tertiary)] animate-pulse">
                <div className="flex justify-between items-center">
                  <div className="h-4 w-32 bg-black/5 dark:bg-white/5 rounded" />
                  <div className="h-4 w-48 bg-white/5 rounded" />
                </div>
                {/* Simulated bars */}
                <div className="flex-1 flex items-end gap-1.5 py-8 opacity-20">
                  {Array.from({ length: 24 }).map((_, i) => (
                    <div
                      key={i}
                      className="flex-1 bg-[#00E5FF] rounded"
                      style={{ height: `${Math.sin(i * 0.5) * 40 + 50}%` }}
                    />
                  ))}
                </div>
                <div className="h-4 w-full bg-white/5 rounded" />
              </div>
            ) : (
              <TradingChart
                candles={candles}
                signals={chartSignals}
                activeStrategy={activeStrategy}
                keyLevels={aiAnalysis?.keyLevels}
                priceAlerts={priceAlerts.filter(a => a.instrument === activeInstrument)}
                theme={theme}
                structureShifts={marketStructure?.shifts}
                orderBlocks={orderBlocks}
                fvgs={fvgs}
                activeInstrument={activeInstrument}
                activeTimeframe={activeTimeframe}
                onRiskLevelsChange={handleRiskLevelsChange}
              />
            )}
          </div>

          {/* Signal Bar / Market Status */}
          <div
            className="h-20 shrink-0 border-t border-[var(--border-color)] bg-[var(--bg-secondary)]/90 flex flex-col justify-center px-4"
          >
            {latestSignal ? (
              <div className="flex flex-col justify-center h-full">
                {/* Top Info Line */}
                <div className="flex flex-wrap md:flex-nowrap items-center justify-between gap-y-2 mb-1.5">
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs font-mono">
                    <div>
                      <span className="text-gray-500 text-[9px] uppercase tracking-wider block">Market Status</span>
                      <span className="text-[#10b981] font-bold text-[11px] uppercase tracking-wider animate-pulse">CONFIRMED</span>
                    </div>
                    
                    <span
                      className="inline-flex items-center gap-1 font-bold font-display"
                      style={{ color: latestSignal.type === 'BUY' ? '#00c87a' : '#ff3d5a' }}
                    >
                      {latestSignal.type === 'BUY' ? '▲ BUY' : '▼ SELL'}
                    </span>
                    
                    <span className="font-semibold text-white/90">{latestSignal.instrument}</span>
                    <span className="text-gray-500">|</span>
                    <span>ENTRY: <strong className="text-white/90">{latestSignal.entryPrice.toFixed(pricePrecision)}</strong></span>
                    <span>TP: <strong className="text-[#00ff96]">{latestSignal.takeProfit.toFixed(pricePrecision)}</strong></span>
                    <span>SL: <strong className="text-[#ff3d5a]">{latestSignal.stopLoss.toFixed(pricePrecision)}</strong></span>
                    <span className="text-gray-500">|</span>
                    <span>RR: <strong className="text-[#00E5FF]">1:{latestSignal.rrRatio.toFixed(1)}</strong></span>
                    
                    <span className="text-gray-500">|</span>
                    <div className="flex items-center gap-2 relative group">
                      <span
                        className="font-bold rounded px-2 py-0.5 text-[10px] tracking-wider cursor-help transition-all hover:bg-white/5"
                        style={{
                          backgroundColor: latestSignal.grade === 'A+' ? 'rgba(16, 185, 129, 0.2)' : 
                                           latestSignal.grade === 'A' ? 'rgba(59, 130, 246, 0.2)' : 
                                           latestSignal.grade === 'B' ? 'rgba(245, 158, 11, 0.2)' : 
                                           'rgba(156, 163, 175, 0.2)',
                          color: latestSignal.grade === 'A+' ? '#10b981' : 
                                 latestSignal.grade === 'A' ? '#3b82f6' : 
                                 latestSignal.grade === 'B' ? '#f59e0b' : 
                                 '#9ca3af',
                          border: latestSignal.grade === 'A+' ? '1px solid rgba(16, 185, 129, 0.4)' : 
                                  latestSignal.grade === 'A' ? '1px solid rgba(59, 130, 246, 0.4)' : 
                                  latestSignal.grade === 'B' ? '1px solid rgba(245, 158, 11, 0.4)' : 
                                  '1px solid rgba(156, 163, 175, 0.4)',
                          boxShadow: latestSignal.grade === 'A+' ? '0 0 12px rgba(16, 185, 129, 0.4)' : 'none',
                          textShadow: latestSignal.grade === 'A+' ? '0 0 4px #10b981' : 'none',
                        }}
                      >
                        GRADE {latestSignal.grade || 'C'} ({latestSignal.confluenceScore}/100) 🛈
                      </span>

                      {/* Drop-up details panel for Confluence IQ */}
                      <div className="absolute bottom-full left-0 mb-2 w-64 bg-black/95 border border-[#00ff96]/30 p-2.5 rounded shadow-2xl transition-all duration-200 scale-95 opacity-0 pointer-events-none group-hover:scale-100 group-hover:opacity-100 group-hover:pointer-events-auto z-50 font-mono text-[9px] text-gray-300 space-y-1.5">
                        <div className="text-[10px] font-bold text-white border-b border-white/10 pb-1.5 flex justify-between items-center">
                          <span>{portalConfig.portal_name.toUpperCase()} CONFLUENCE IQ</span>
                          <span className="text-[#00ff96] px-1 rounded bg-[#00ff96]/10 text-[9px]">
                            {latestSignal.confluenceScore}%
                          </span>
                        </div>
                        <div className="space-y-1.5 max-h-[180px] overflow-y-auto pr-0.5">
                          {latestSignal.penalties && latestSignal.penalties.map((pen: any, pIdx: number) => {
                            const isBonus = pen.deduction < 0;
                            const score = isBonus ? Math.abs(pen.deduction) : 0;
                            
                            let maxScore = 15;
                            const factorLower = pen.factor.toLowerCase();
                            if (factorLower.includes('trend')) maxScore = 15;
                            else if (factorLower.includes('bos') || factorLower.includes('structure (bos)')) maxScore = 15;
                            else if (factorLower.includes('choch') || factorLower.includes('character (choch)')) maxScore = 15;
                            else if (factorLower.includes('liquidity')) maxScore = 20;
                            else if (factorLower.includes('order block')) maxScore = 15;
                            else if (factorLower.includes('fvg') || factorLower.includes('imbalance')) maxScore = 10;
                            else if (factorLower.includes('volatility')) maxScore = 5;
                            else if (factorLower.includes('momentum')) maxScore = 5;
                            else if (factorLower.includes('rr') || factorLower.includes('ratio')) maxScore = 100;

                            const pct = (score / maxScore) * 100;
                            
                            return (
                              <div key={pIdx} className="space-y-0.5">
                                <div className="flex justify-between items-center text-[7.5px]">
                                  <span className="text-white/95 font-medium">{pen.factor.replace(' Missing', '')}</span>
                                  <span className={score > 0 ? "text-[#00c87a] font-bold" : "text-gray-500"}>
                                    {score}/{maxScore}
                                  </span>
                                </div>
                                <div className="w-full bg-white/5 h-0.5 rounded overflow-hidden">
                                  <div 
                                    className={`h-full rounded ${score === maxScore ? 'bg-[#00c87a]' : score > 0 ? 'bg-amber-500' : 'bg-red-500/10'}`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <div className="text-[7px] text-gray-500 border-t border-white/5 pt-1.5 leading-snug">
                          Hover to view live factor metrics. Setup criteria fully verified.
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Factors tags */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {mtfConfluence && (
                    <>
                      <span className="inline-flex items-center rounded bg-[#00E5FF]/10 px-2 py-0.5 text-[9px] font-mono text-[#00E5FF] border border-[#00E5FF]/20 font-bold">
                        REGIME: {mtfConfluence.marketRegime}
                      </span>
                      <span className="inline-flex items-center rounded bg-purple-500/10 px-2 py-0.5 text-[9px] font-mono text-purple-400 border border-purple-500/20 font-bold">
                        BIAS: {mtfConfluence.biasStrength}
                      </span>
                    </>
                  )}
                  {latestSignal.tradeReadiness && (
                    <span className={`inline-flex items-center rounded px-2 py-0.5 text-[9px] font-mono font-bold border ${
                      latestSignal.tradeReadiness === 'READY' ? 'bg-[#10b981]/15 text-[#10b981] border-[#10b981]/30 shadow-[0_0_8px_#10b98133]' :
                      latestSignal.tradeReadiness === 'NEAR_READY' ? 'bg-amber-500/15 text-amber-500 border-amber-500/30' :
                      'bg-gray-500/15 text-gray-400 border-gray-500/30'
                    }`}>
                      READINESS: {latestSignal.tradeReadinessScore}% ({latestSignal.tradeReadiness})
                    </span>
                  )}
                  {latestSignal.confluenceFactors.map((factor: string, idx: number) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-0.5 rounded bg-white/5 px-2 py-0.5 text-[9px] font-mono text-white/60 border border-white/5"
                    >
                      <span className="text-[#00c87a] font-bold">✓</span> {factor}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between text-xs text-gray-500 font-mono">
                <div className="flex items-center gap-6">
                  <div>
                    <span className="text-gray-500 text-[9px] uppercase tracking-wider block">Market Status</span>
                    <span className="text-amber-500 font-bold text-[11px] uppercase tracking-wider animate-pulse">WAIT</span>
                  </div>
                  
                  <div className="flex items-center gap-2">
                    <span className="relative flex h-2 w-2">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-500/40 opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-500" />
                    </span>
                    <span className="uppercase tracking-widest text-amber-500/90 font-bold">WAIT // High-confluence threshold not met. Rejection Engine active.</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ----- RIGHT: TABBED UTILITY PANEL ----- */}
        <aside 
          className={`shrink-0 flex flex-col bg-[var(--bg-secondary)] hud-sidebar transition-all duration-300 ease-in-out z-40 absolute md:relative right-0 top-0 bottom-0 h-full max-w-full md:max-w-none ${
            showRightSidebar 
              ? 'w-full md:w-[320px] md:min-w-[280px] border-l border-[var(--border-color)] opacity-100' 
              : 'w-0 min-w-0 border-l-0 opacity-0 pointer-events-none'
          }`}
        >
          {/* Header area of Right Panel with close button */}
          <div className="flex items-center justify-between p-3 border-b border-[var(--border-color)] shrink-0">
            <h3 className="text-[10px] font-bold uppercase tracking-widest text-[#00E5FF] flex items-center gap-1 font-display">
              {activeRightTab === 'hud' && (
                <>
                  <Shield size={11} className="text-[#00E5FF]" /> SMC Quantitative HUD
                </>
              )}
              {activeRightTab === 'rejections' && (
                <>
                  <Terminal size={11} className="text-[#ef4444]" /> {portalConfig.portal_name.replace(' Portal', '')} Rejections
                </>
              )}
              {activeRightTab === 'ai' && (
                <>
                  <Sparkles size={11} className="text-[#00E5FF]" /> AI Market Briefing
                </>
              )}
              {activeRightTab === 'alerts' && (
                <>
                  <Bell size={11} className="text-[#00E5FF]" /> Price Alerts
                </>
              )}
            </h3>
            <button
              onClick={() => setShowRightSidebar(false)}
              className="p-1 rounded hover:bg-white/10 text-gray-500 hover:text-white transition-colors"
              title="Close panel"
            >
              <X size={12} />
            </button>
          </div>

          {/* Scrollable panel body */}
          <div className="flex-1 overflow-y-auto custom-scrollbar min-h-0">
            {activeRightTab === 'hud' && (
              <div className="p-3 space-y-3.5">
                {/* On-Chart Risk Planner HUD */}
                <div className="bg-gradient-to-tr from-[#0a1a24] to-[#040c14] border border-[#00E5FF]/20 rounded-xl p-3 shadow-lg relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-[#00E5FF]/5 rounded-full blur-xl pointer-events-none" />
                  
                  <div className="flex justify-between items-center mb-2.5">
                    <h4 className="text-[10px] font-bold uppercase tracking-widest text-[#00E5FF] flex items-center gap-1.5 font-display">
                      <Target size={12} className="text-[#00E5FF] animate-pulse" /> On-Chart Risk Planner
                    </h4>
                    <span className={`text-[8px] font-mono font-bold px-1.5 py-0.5 rounded ${
                      activePlannerSignal ? 'bg-green-500/10 text-green-400 border border-green-500/20' : 'bg-white/5 text-gray-500'
                    }`}>
                      {activePlannerSignal ? 'ACTIVE' : 'AWAITING SETUP'}
                    </span>
                  </div>

                  {activePlannerSignal && riskMetrics ? (
                    <div className="space-y-3">
                      {/* Metric Grid */}
                      <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
                        <div className="bg-white/5 p-2 rounded border border-white/5">
                          <span className="text-gray-500 block text-[7.5px] uppercase">Plan Type</span>
                          <span className={`font-bold flex items-center gap-1 mt-0.5 ${
                            activePlannerSignal.type === 'BUY' ? 'text-[#00c87a]' : 'text-[#ff3d5a]'
                          }`}>
                            {activePlannerSignal.type === 'BUY' ? '▲ BUY' : '▼ SELL'}
                            <span className="text-[7px] text-gray-500 font-normal">({activePlannerSignal.strategy})</span>
                          </span>
                        </div>
                        <div className="bg-white/5 p-2 rounded border border-white/5">
                          <span className="text-gray-500 block text-[7.5px] uppercase">R:R Ratio</span>
                          <span className="text-white font-bold block mt-0.5">
                            1:{riskMetrics.rr.toFixed(2)}
                          </span>
                        </div>
                        <div className="bg-white/5 p-2 rounded border border-white/5">
                          <span className="text-gray-500 block text-[7.5px] uppercase">Recommended Stake</span>
                          <span className="text-[#00E5FF] font-bold block mt-0.5">
                            ${riskMetrics.recommendedStake.toFixed(2)}
                          </span>
                        </div>
                        <div className="bg-white/5 p-2 rounded border border-white/5">
                          <span className="text-gray-500 block text-[7.5px] uppercase">Risk Cap (2%)</span>
                          <span className="text-amber-500 font-bold block mt-0.5">
                            ${riskMetrics.maxRiskDollars.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      {/* Draggable Price levels info */}
                      <div className="bg-black/35 border border-white/5 rounded-lg p-2 space-y-1.5 font-mono text-[9px]">
                        <div className="flex justify-between items-center text-gray-400">
                          <span>Entry level:</span>
                          <span className="text-white font-bold">{riskMetrics.entry.toFixed(pricePrecision)}</span>
                        </div>
                        <div className="flex justify-between items-center text-gray-400">
                          <span>Target TP:</span>
                          <span className="text-[#00ff96] font-bold">{riskMetrics.tp.toFixed(pricePrecision)}</span>
                        </div>
                        <div className="flex justify-between items-center text-gray-400">
                          <span>Stop Loss:</span>
                          <span className="text-[#ff3d5a] font-bold">{riskMetrics.sl.toFixed(pricePrecision)}</span>
                        </div>
                        <div className="border-t border-white/5 pt-1 mt-1 flex justify-between items-center text-gray-500 text-[8px]">
                          <span>SL Distance:</span>
                          <span className="text-gray-300">{(riskMetrics.slDist).toFixed(pricePrecision)} points</span>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex flex-col gap-2">
                        <button
                          onClick={handleExecutePlannedTrade}
                          className="w-full py-2 bg-gradient-to-r from-[#00E5FF] to-purple-600 hover:opacity-90 text-white rounded-lg text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-all shadow-md shadow-[#00E5FF]/10 flex items-center justify-center gap-1.5"
                        >
                          <Play size={11} fill="currentColor" /> Execute planned trade
                        </button>
                        <button
                          onClick={handleRouteToMT5Bridge}
                          disabled={mt5RoutingLoading}
                          className="w-full py-1.5 border border-purple-500/30 hover:border-purple-500/50 bg-purple-500/10 text-purple-300 hover:text-white rounded-lg text-[10px] font-mono uppercase tracking-wider transition-all disabled:opacity-50 flex items-center justify-center gap-1.5"
                        >
                          {mt5RoutingLoading ? (
                            <span className="animate-spin inline-block w-2.5 h-2.5 border border-purple-300 border-t-transparent rounded-full" />
                          ) : (
                            <span>🌐 Route to MT5 Bridge</span>
                          )}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center py-4 text-gray-500 font-mono text-[9px] leading-relaxed">
                      Select an active signal from the chart or click below to enable the Manual Planner to set custom levels.
                    </div>
                  )}

                  {/* Manual Planner Toggle */}
                  <div className="mt-2.5 border-t border-white/5 pt-2 flex justify-between items-center">
                    <span className="text-[8.5px] font-mono text-gray-500">Manual Planning mode:</span>
                    <button
                      onClick={() => setManualPlannerActive(!manualPlannerActive)}
                      className={`px-2 py-1 rounded text-[8.5px] font-bold uppercase tracking-wider transition-all border ${
                        manualPlannerActive
                          ? 'bg-red-500/10 border-red-500/30 text-[#ef4444]'
                          : 'bg-[#00E5FF]/10 border-[#00E5FF]/30 text-[#00E5FF]'
                      }`}
                    >
                      {manualPlannerActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                </div>

                {/* Market Trend Bias */}
                <div className="bg-black/25 dark:bg-white/[0.02] border border-white/5 rounded-lg p-2.5">
                  <div className="flex justify-between items-center mb-1.5">
                    <span className="text-[10px] text-gray-500 uppercase font-mono">Market Bias</span>
                    <span className={`text-[10px] font-bold font-mono px-2 py-0.5 rounded-full ${
                      marketStructure?.trend === 'BULLISH' ? 'bg-[#10b981]/15 text-[#10b981] border border-[#10b981]/30 shadow-[0_0_8px_#10b98133]' :
                      marketStructure?.trend === 'BEARISH' ? 'bg-[#ef4444]/15 text-[#ef4444] border border-[#ef4444]/30 shadow-[0_0_8px_#ef444433]' :
                      'bg-gray-500/15 text-gray-400 border border-gray-500/30'
                    }`}>
                      {marketStructure?.trend || 'NEUTRAL'}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-[9px] font-mono text-gray-500">
                    <span>Last BOS: {marketStructure?.lastBOSIndex !== null && marketStructure?.lastBOSIndex !== undefined ? `Bar #${marketStructure.lastBOSIndex}` : 'None'}</span>
                    <span>Last CHoCH: {marketStructure?.lastCHoCHIndex !== null && marketStructure?.lastCHoCHIndex !== undefined ? `Bar #${marketStructure.lastCHoCHIndex}` : 'None'}</span>
                  </div>
                </div>

                {/* Confirmed Structure Shifts Feed */}
                {marketStructure?.shifts && marketStructure.shifts.length > 0 && (
                  <div className="bg-black/25 dark:bg-white/[0.02] border border-white/5 rounded-lg p-2.5 animate-fade-in">
                    <div className="flex justify-between items-center mb-1.5 border-b border-white/5 pb-1">
                      <span className="text-[10px] text-gray-500 uppercase font-mono font-bold tracking-wider">Confirmed Shifts</span>
                      <span className="text-[8px] font-mono text-[#00E5FF] bg-[#00E5FF]/10 px-1.5 py-0.5 rounded border border-[#00E5FF]/20">
                        SMC
                      </span>
                    </div>
                    <div className="space-y-1.5 max-h-[85px] overflow-y-auto scrollbar-none custom-scrollbar">
                      {marketStructure.shifts.slice(-3).reverse().map((shift, idx) => {
                        const isBullish = shift.type.startsWith('BULLISH');
                        const isChoch = shift.type.endsWith('CHOCH');
                        return (
                          <div key={idx} className="flex justify-between items-center text-[9.5px] font-mono">
                            <span className="flex items-center gap-1.5">
                              <span className={isBullish ? 'text-[#00c87a]' : 'text-[#ff3d5a]'}>
                                {isBullish ? '▲' : '▼'}
                              </span>
                              <span className="text-white/80 font-bold">{isChoch ? 'CHOCH' : 'BOS'}</span>
                            </span>
                            <span className="text-gray-400">
                              @{shift.price.toFixed(pricePrecision)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Dealing Range Position */}
                {marketStructure?.dealingRange ? (
                  <div className="bg-black/25 dark:bg-white/[0.02] border border-white/5 rounded-lg p-2.5">
                    <div className="flex justify-between text-[10px] uppercase font-mono text-gray-500 mb-1">
                      <span>SMC Dealing Range</span>
                      <span className={marketStructure.dealingRange.zone === 'DISCOUNT' ? 'text-[#10b981] font-bold text-[9px]' : marketStructure.dealingRange.zone === 'PREMIUM' ? 'text-[#ef4444] font-bold text-[9px]' : 'text-gray-400 font-bold text-[9px]'}>
                        {marketStructure.dealingRange.zone}
                      </span>
                    </div>
                    
                    {/* Visual position bar */}
                    <div className="relative h-2 w-full bg-white/10 rounded overflow-hidden my-2 flex">
                      {/* Discount Zone (Green, left 50%) */}
                      <div className="w-1/2 h-full bg-[#10b981]/20 border-r border-white/10" />
                      {/* Premium Zone (Red, right 50%) */}
                      <div className="w-1/2 h-full bg-[#ef4444]/20" />
                      
                      {/* Cursor Indicator */}
                      <div 
                        className="absolute top-0 bottom-0 w-1 bg-white shadow-[0_0_4px_white] transition-all duration-300"
                        style={{ left: `${marketStructure.dealingRange.currentPosition * 100}%` }}
                      />
                    </div>
                    
                    <div className="flex justify-between text-[8px] font-mono text-gray-500">
                      <span>DISCOUNT (BUY)</span>
                      <span>PREMIUM (SELL)</span>
                    </div>
                    <div className="flex justify-between text-[9px] font-mono text-white/70 mt-1">
                      <span>Low: {marketStructure.dealingRange.low.toFixed(pricePrecision)}</span>
                      <span>High: {marketStructure.dealingRange.high.toFixed(pricePrecision)}</span>
                    </div>
                  </div>
                ) : (
                  <div className="bg-black/25 dark:bg-white/[0.02] border border-white/5 rounded-lg p-2.5 text-center text-[10px] text-gray-500 italic">
                    Awaiting swing point validation...
                  </div>
                )}

                {/* Volatility Intelligence Card */}
                {volatilityAnalysis && (
                  <div className="bg-black/25 dark:bg-white/[0.02] border border-white/5 rounded-lg p-2.5 space-y-2.5">
                    <div className="flex justify-between items-center border-b border-white/5 pb-1.5">
                      <span className="text-[10px] text-gray-500 uppercase font-mono font-bold tracking-wider">Volatility Intelligence</span>
                      <span className="text-[8px] font-mono text-[#00E5FF] bg-[#00E5FF]/10 px-1.5 py-0.5 rounded border border-[#00E5FF]/20 font-bold">
                        ENGINE
                      </span>
                    </div>

                    {/* Active State & Confidence */}
                    <div className="flex justify-between items-center">
                      <span className={`text-[10px] font-bold font-mono px-2 py-0.5 rounded-full ${
                        volatilityAnalysis.state === 'EXPLOSIVE' ? 'bg-[#ff007f]/15 text-[#ff007f] border border-[#ff007f]/30 shadow-[0_0_8px_#ff007f33] animate-pulse' :
                        volatilityAnalysis.state === 'EXPANDING' ? 'bg-[#b975ff]/15 text-[#b975ff] border border-[#b975ff]/30 shadow-[0_0_8px_#b975ff33]' :
                        volatilityAnalysis.state === 'CONTRACTING' ? 'bg-[#f59e0b]/15 text-[#f59e0b] border border-[#f59e0b]/30 shadow-[0_0_8px_#f59e0b33]' :
                        volatilityAnalysis.state === 'TRENDING' ? 'bg-[#00E5FF]/15 text-[#00E5FF] border border-[#00E5FF]/30 shadow-[0_0_8px_#00E5FF33]' :
                        'bg-gray-500/15 text-gray-400 border border-gray-500/30'
                      }`}>
                        {volatilityAnalysis.state}
                      </span>
                      <div className="text-right font-mono text-[10px]">
                        <span className="text-gray-500 text-[8px] uppercase tracking-wider block">Confidence</span>
                        <span className="text-[#00E5FF] font-bold">{volatilityAnalysis.confidence}%</span>
                      </div>
                    </div>

                    {/* Explanation */}
                    <p className="text-[9px] text-gray-400 leading-relaxed font-mono bg-white/[0.01] p-1.5 rounded border border-white/5">
                      {volatilityAnalysis.explanation}
                    </p>

                    {/* Progress Metrics */}
                    <div className="space-y-2">
                      {/* Volatility Score */}
                      <div className="space-y-0.5">
                        <div className="flex justify-between text-[9px] font-mono text-gray-400">
                          <span>Volatility Score</span>
                          <span className="text-white font-bold">{volatilityAnalysis.volatilityScore}</span>
                        </div>
                        <div className="w-full bg-white/10 h-1.5 rounded overflow-hidden">
                          <div 
                            className="h-full rounded transition-all duration-300"
                            style={{ 
                              width: `${volatilityAnalysis.volatilityScore}%`,
                              background: 'linear-gradient(90deg, #00E5FF 0%, #0088FF 100%)'
                            }}
                          />
                        </div>
                      </div>

                      {/* Momentum Score */}
                      <div className="space-y-0.5">
                        <div className="flex justify-between text-[9px] font-mono text-gray-400">
                          <span>Momentum Score</span>
                          <span className="text-white font-bold">{volatilityAnalysis.momentumScore}</span>
                        </div>
                        <div className="w-full bg-white/10 h-1.5 rounded overflow-hidden">
                          <div 
                            className="h-full rounded transition-all duration-300"
                            style={{ 
                              width: `${volatilityAnalysis.momentumScore}%`,
                              background: 'linear-gradient(90deg, #b975ff 0%, #ff007f 100%)'
                            }}
                          />
                        </div>
                      </div>

                      {/* Impulse Strength */}
                      <div className="space-y-0.5">
                        <div className="flex justify-between text-[9px] font-mono text-gray-400">
                          <span>Impulse Strength</span>
                          <span className="text-white font-bold">{volatilityAnalysis.impulseStrength}</span>
                        </div>
                        <div className="w-full bg-white/10 h-1.5 rounded overflow-hidden">
                          <div 
                            className="h-full rounded transition-all duration-300"
                            style={{ 
                              width: `${volatilityAnalysis.impulseStrength}%`,
                              background: 'linear-gradient(90deg, #00c87a 0%, #00E5FF 100%)'
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Spike Probability Card */}
                {spikeAnalysis && (
                  <div className="bg-black/25 dark:bg-white/[0.02] border border-white/5 rounded-lg p-2.5 space-y-2.5">
                    <div className="flex justify-between items-center border-b border-white/5 pb-1.5">
                      <span className="text-[10px] text-gray-500 uppercase font-mono font-bold tracking-wider">Spike Probability</span>
                      <span className="text-[8px] font-mono text-[#ff3d5a] bg-[#ff3d5a]/10 px-1.5 py-0.5 rounded border border-[#ff3d5a]/20 font-bold animate-pulse">
                        SPIKE ENGINE
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      {/* Left: Radial Progress */}
                      <div className="relative flex-shrink-0 w-12 h-12">
                        <svg className="w-12 h-12 transform -rotate-90">
                          <circle
                            cx="24"
                            cy="24"
                            r="20"
                            className="text-white/10"
                            strokeWidth="3.5"
                            stroke="currentColor"
                            fill="transparent"
                          />
                          <circle
                            cx="24"
                            cy="24"
                            r="20"
                            className="transition-all duration-500 ease-out"
                            strokeWidth="3.5"
                            strokeDasharray={125.6}
                            strokeDashoffset={125.6 - (125.6 * spikeAnalysis.score) / 100}
                            strokeLinecap="round"
                            stroke={
                              spikeAnalysis.probability === 'VERY HIGH' ? '#ff3d5a' :
                              spikeAnalysis.probability === 'HIGH' ? '#ff9100' :
                              spikeAnalysis.probability === 'MODERATE' ? '#ffc400' :
                              '#00E5FF'
                            }
                            fill="transparent"
                          />
                        </svg>
                        <div className="absolute inset-0 flex items-center justify-center font-mono text-[9px] font-bold text-white/90">
                          {spikeAnalysis.score}%
                        </div>
                      </div>

                      {/* Right: Probability Badge & Target level */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className={`text-[10px] font-bold font-mono px-2 py-0.5 rounded-full ${
                            spikeAnalysis.probability === 'VERY HIGH' ? 'bg-[#ff3d5a]/15 text-[#ff3d5a] border border-[#ff3d5a]/30 shadow-[0_0_8px_#ff3d5a33] animate-pulse' :
                            spikeAnalysis.probability === 'HIGH' ? 'bg-[#ff9100]/15 text-[#ff9100] border border-[#ff9100]/30 shadow-[0_0_8px_#ff910033]' :
                            spikeAnalysis.probability === 'MODERATE' ? 'bg-[#ffc400]/15 text-[#ffc400] border border-[#ffc400]/30' :
                            'bg-[#00E5FF]/15 text-[#00E5FF] border border-[#00E5FF]/30'
                          }`}>
                            {spikeAnalysis.probability}
                          </span>
                        </div>
                        {spikeAnalysis.targetPrice ? (
                          <div className="text-[9px] font-mono text-gray-400 mt-1">
                            Target Price: <span className="text-white font-bold">{spikeAnalysis.targetPrice.toFixed(pricePrecision)}</span>
                          </div>
                        ) : (
                          <div className="text-[9px] font-mono text-gray-500 mt-1 italic">
                            No target price.
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Description Explanation */}
                    <p className="text-[9px] text-gray-400 leading-relaxed font-mono bg-white/[0.01] p-1.5 rounded border border-white/5">
                      {spikeAnalysis.explanation}
                    </p>

                    {/* Factors list */}
                    {spikeAnalysis.factors.length > 0 && (
                      <div className="space-y-1.5 border-t border-white/5 pt-2">
                        {spikeAnalysis.factors.map((f, idx) => (
                          <div key={idx} className="flex justify-between items-start text-[8.5px] font-mono leading-tight">
                            <span className="text-gray-400 shrink-0">{f.name}:</span>
                            <span className="text-right text-white/90 pl-2">
                              {f.score > 0 ? (
                                <span className={f.score >= f.maxScore * 0.7 ? 'text-[#00c87a] font-bold' : 'text-amber-500 font-bold'}>
                                  +{f.score} pts
                                </span>
                              ) : (
                                <span className="text-gray-500">0 pts</span>
                              )}
                              <span className="text-gray-500 block text-[7.5px] max-w-[160px] truncate" title={f.details}>
                                {f.details}
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Multi-Timeframe Confluence Card */}
                {mtfConfluence && (
                  <div className="bg-black/25 dark:bg-white/[0.02] border border-white/5 rounded-lg p-2.5 space-y-2.5 animate-fade-in">
                    <div className="flex justify-between items-center border-b border-white/5 pb-1.5">
                      <span className="text-[10px] text-gray-500 uppercase font-mono font-bold tracking-wider">Timeframe Confluence</span>
                      <span className="text-[8px] font-mono text-[#00f0ff] bg-[#00f0ff]/10 px-1.5 py-0.5 rounded border border-[#00f0ff]/20 font-bold">
                        MTF ENGINE
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      {/* Left: SVG Progress circle */}
                      <div className="relative flex-shrink-0 w-12 h-12">
                        <svg className="w-12 h-12 transform -rotate-90">
                          <circle
                            cx="24"
                            cy="24"
                            r="20"
                            className="text-white/10"
                            strokeWidth="3.5"
                            stroke="currentColor"
                            fill="transparent"
                          />
                          <circle
                            cx="24"
                            cy="24"
                            r="20"
                            className="transition-all duration-500 ease-out"
                            strokeWidth="3.5"
                            strokeDasharray={125.6}
                            strokeDashoffset={125.6 - (125.6 * mtfConfluence.alignmentScore) / 100}
                            strokeLinecap="round"
                            stroke={
                              mtfConfluence.alignmentScore >= 80 ? '#00c87a' :
                              mtfConfluence.alignmentScore >= 60 ? '#00E5FF' :
                              mtfConfluence.alignmentScore >= 40 ? '#ff9100' :
                              '#ff3d5a'
                            }
                            fill="transparent"
                          />
                        </svg>
                        <div className="absolute inset-0 flex items-center justify-center font-mono text-[9px] font-bold text-white/90">
                          {mtfConfluence.alignmentScore}%
                        </div>
                      </div>

                      {/* Right: Macro Bias Badge */}
                      <div className="flex-1 min-w-0">
                        <span className="text-gray-500 text-[8px] uppercase tracking-wider block font-mono">Macro Bias</span>
                        <span className={`text-[10px] font-bold font-mono px-2 py-0.5 rounded-full ${
                          mtfConfluence.dominantMTFBias === 'Bullish' ? 'bg-[#10b981]/15 text-[#10b981] border border-[#10b981]/30 shadow-[0_0_8px_#10b98133]' :
                          mtfConfluence.dominantMTFBias === 'Bearish' ? 'bg-[#ef4444]/15 text-[#ef4444] border border-[#ef4444]/30 shadow-[0_0_8px_#ef444433]' :
                          'bg-gray-500/15 text-gray-400 border border-gray-500/30'
                        }`}>
                          {mtfConfluence.dominantMTFBias.toUpperCase()}
                        </span>
                      </div>
                    </div>

                    {/* Summary Metrics Grid */}
                    <div className="grid grid-cols-2 gap-1.5 bg-white/[0.01] p-2 rounded border border-white/5 font-mono text-[9px]">
                      <div>
                        <span className="text-gray-500 text-[7.5px] uppercase block">Bias Strength</span>
                        <span className={`font-bold ${
                          mtfConfluence.biasStrength === 'EXTREME' ? 'text-[#ff3d5a]' :
                          mtfConfluence.biasStrength === 'STRONG' ? 'text-[#00c87a]' :
                          mtfConfluence.biasStrength === 'MODERATE' ? 'text-[#00E5FF]' :
                          'text-gray-400'
                        }`}>
                          {mtfConfluence.biasStrength}
                        </span>
                      </div>
                      <div>
                        <span className="text-gray-500 text-[7.5px] uppercase block">Market Regime</span>
                        <span className="font-bold text-white/95">{mtfConfluence.marketRegime}</span>
                      </div>
                      <div>
                        <span className="text-gray-500 text-[7.5px] uppercase block">Spread / Agreement</span>
                        <span className="text-white/90">
                          {mtfConfluence.confidenceSpread} pts ({mtfConfluence.agreementPercentage}%)
                        </span>
                      </div>
                      <div>
                        <span className="text-gray-500 text-[7.5px] uppercase block">Verdict</span>
                        <span className={`font-bold ${
                          mtfConfluence.mtfVerdict === 'Trade' ? 'text-[#00c87a]' : 'text-[#ff3d5a]'
                        }`}>
                          {mtfConfluence.mtfVerdict}
                        </span>
                      </div>
                    </div>

                    {/* Explanation */}
                    <p className="text-[9px] text-gray-400 leading-relaxed font-mono bg-white/[0.01] p-1.5 rounded border border-white/5">
                      {mtfConfluence.explanation}
                    </p>

                    {/* Timeframe List States */}
                    <div className="space-y-2.5 border-t border-white/5 pt-2">
                      {['1d', '4h', '1h', '15m', '5m'].map((tf) => {
                        const detail = mtfConfluence.timeframeStates[tf];
                        if (!detail) return null;
                        
                        const label = tf === '1d' ? 'Daily' : tf.toUpperCase();
                        
                        return (
                          <div key={tf} className="space-y-1 border-b border-white/[0.02] pb-1.5 last:border-0 last:pb-0">
                            <div className="flex justify-between items-center text-[9px] font-mono">
                              <span className="text-gray-400 font-bold">{label}</span>
                              <span className={`px-1.5 py-0.2 rounded text-[7.5px] font-bold border ${
                                detail.state === 'BULLISH' ? 'bg-[#10b981]/10 text-[#10b981] border-[#10b981]/20' :
                                detail.state === 'BEARISH' ? 'bg-[#ef4444]/10 text-[#ef4444] border-[#ef4444]/20' :
                                detail.state === 'PULLBACK' ? 'bg-[#ff9100]/10 text-[#ff9100] border-[#ff9100]/20' :
                                detail.state === 'REVERSAL' ? 'bg-[#c72cff]/10 text-[#c72cff] border-[#c72cff]/20 animate-pulse' :
                                'bg-white/5 text-gray-400 border-white/10'
                              }`}>
                                {detail.state}
                              </span>
                            </div>
                            
                            {/* Dual Score Progress Bar */}
                            <div className="flex items-center gap-1.5 text-[7px] text-gray-500 font-mono">
                              <span className="w-6 text-right text-[#00c87a]">{detail.bullishScore}</span>
                              <div className="flex-1 h-1 bg-white/5 rounded overflow-hidden flex">
                                <div 
                                  className="bg-[#00c87a] h-full transition-all duration-300"
                                  style={{ width: `${(detail.bullishScore / (detail.bullishScore + detail.bearishScore || 1)) * 100}%` }}
                                />
                                <div 
                                  className="bg-[#ff3d5a] h-full transition-all duration-300"
                                  style={{ width: `${(detail.bearishScore / (detail.bullishScore + detail.bearishScore || 1)) * 100}%` }}
                                />
                              </div>
                              <span className="w-6 text-left text-[#ff3d5a]">{detail.bearishScore}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Conflict Zones Alerts */}
                    {mtfConfluence.conflictZones.length > 0 && (
                      <div className="border-t border-white/5 pt-2 space-y-1.5">
                        <span className="text-[8px] text-gray-500 uppercase font-mono font-bold block">Active Conflicts ({mtfConfluence.conflictLevel})</span>
                        <div className="flex flex-col gap-1">
                          {mtfConfluence.conflictZones.slice(0, 3).map((zone, idx) => (
                            <div key={idx} className="flex justify-between items-center bg-white/[0.02] border border-white/5 text-[8.5px] font-mono px-1.5 py-0.5 rounded">
                              <span className="text-gray-300 truncate max-w-[140px]" title={zone.description}>
                                ⚠️ {zone.description}
                              </span>
                              <span className={`text-[7px] font-bold px-1 rounded ${
                                zone.conflictLevel === 'High' ? 'bg-[#ff3d5a]/20 text-[#ff3d5a]' :
                                zone.conflictLevel === 'Medium' ? 'bg-amber-500/20 text-amber-500' :
                                'bg-gray-500/20 text-gray-400'
                              }`}>
                                {zone.conflictLevel}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Active Institutional OB Zones */}
                {orderBlocks && orderBlocks.filter(ob => !ob.isExhausted && (ob.rank === 'INSTITUTIONAL' || ob.rank === 'STRONG')).length > 0 && (
                  <div className="bg-black/25 dark:bg-white/[0.02] border border-white/5 rounded-lg p-2.5">
                    <div className="flex justify-between items-center mb-1.5 border-b border-white/5 pb-1">
                      <span className="text-[10px] text-gray-500 uppercase font-mono font-bold tracking-wider">Active OB Zones</span>
                      <span className="text-[8px] font-mono text-[#00c87a] bg-[#00c87a]/10 px-1.5 py-0.5 rounded border border-[#00c87a]/20 font-bold">
                        SMC
                      </span>
                    </div>
                    <div className="space-y-1.5 max-h-[120px] overflow-y-auto scrollbar-none custom-scrollbar">
                      {orderBlocks
                        .filter(ob => !ob.isExhausted && (ob.rank === 'INSTITUTIONAL' || ob.rank === 'STRONG'))
                        .slice(0, 5)
                        .map((ob, idx) => {
                          const isBull = ob.type === 'BULLISH';
                          return (
                            <div key={idx} className="flex justify-between items-center text-[9px] font-mono">
                              <span className="flex items-center gap-1">
                                <span className={isBull ? 'text-[#10b981] font-bold text-[8px]' : 'text-[#ef4444] font-bold text-[8px]'}>
                                  {isBull ? '▲' : '▼'}
                                </span>
                                <span className="text-white/80 font-bold">{ob.type === 'BULLISH' ? 'BULL' : 'BEAR'}</span>
                                <span className={`text-[7px] font-bold px-1 rounded ${
                                  ob.rank === 'INSTITUTIONAL' ? 'bg-[#c72cff]/15 text-[#c72cff] border border-[#c72cff]/20' : 'bg-[#00E5FF]/15 text-[#00E5FF] border border-[#00E5FF]/20'
                                }`}>
                                  {ob.rank === 'INSTITUTIONAL' ? 'INST' : 'STRG'}
                                </span>
                              </span>
                              <span className="text-gray-400">
                                {ob.bottom.toFixed(pricePrecision)}-{ob.top.toFixed(pricePrecision)}
                              </span>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}

                {/* Active Imbalances (FVG) Feed */}
                {fvgs && fvgs.filter(f => f.status === 'OPEN' || f.status === 'PARTIAL').length > 0 && (
                  <div className="bg-black/25 dark:bg-white/[0.02] border border-white/5 rounded-lg p-2.5 mt-2">
                    <div className="flex justify-between items-center mb-1.5 border-b border-white/5 pb-1">
                      <span className="text-[10px] text-gray-500 uppercase font-mono font-bold tracking-wider">Active Imbalances (FVG)</span>
                      <span className="text-[8px] font-mono text-[#00f0ff] bg-[#00f0ff]/10 px-1.5 py-0.5 rounded border border-[#00f0ff]/20 font-bold animate-pulse">
                        IMBALANCE
                      </span>
                    </div>
                    <div className="space-y-1.5 max-h-[120px] overflow-y-auto scrollbar-none custom-scrollbar">
                      {fvgs
                        .filter(f => f.status === 'OPEN' || f.status === 'PARTIAL')
                        .sort((a, b) => b.score - a.score)
                        .slice(0, 5)
                        .map((f, idx) => {
                          const isBull = f.type === 'BULLISH';
                          return (
                            <div key={idx} className="flex justify-between items-center text-[9px] font-mono">
                              <span className="flex items-center gap-1">
                                <span className={isBull ? 'text-[#00f0ff] font-bold text-[8px]' : 'text-[#c72cff] font-bold text-[8px]'}>
                                  {isBull ? '▲' : '▼'}
                                </span>
                                <span className="text-white/80 font-bold">{f.type === 'BULLISH' ? 'BULL' : 'BEAR'}</span>
                                <span className={`text-[7px] font-bold px-1 rounded ${
                                  f.status === 'OPEN' ? 'bg-[#00c87a]/15 text-[#00c87a] border border-[#00c87a]/20' : 'bg-amber-500/15 text-amber-500 border border-amber-500/20'
                                }`}>
                                  {f.status === 'OPEN' ? 'OPEN' : 'PART'}
                                </span>
                              </span>
                              <span className="text-gray-400">
                                {f.bottom.toFixed(pricePrecision)}-{f.top.toFixed(pricePrecision)}
                              </span>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeRightTab === 'rejections' && (
              <div className="p-3 space-y-2 pb-8">
                {rejections.length === 0 ? (
                  <div className="h-48 flex flex-col items-center justify-center text-center p-4">
                    <span className="relative flex h-2 w-2 mb-2">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#10b981]/40 opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-[#10b981]" />
                    </span>
                    <p className="text-[10px] text-gray-500 font-mono uppercase tracking-wider">
                      Rejection Engine Monitoring...
                    </p>
                    <p className="text-[9px] text-gray-600 mt-1 leading-relaxed">
                      Weak setups will be auto-rejected and logged here with explainable reasons.
                    </p>
                  </div>
                ) : (
                  rejections.map((rej, index) => (
                    <div 
                      key={rej.setupId || index} 
                      className="bg-black/35 dark:bg-white/[0.01] border border-red-900/20 hover:border-red-900/40 rounded p-2.5 transition-all font-mono text-[10px] animate-fade-in"
                    >
                      <div className="flex justify-between items-center mb-1">
                        <span className={`font-bold ${rej.type === 'BUY' ? 'text-[#10b981]' : 'text-[#ef4444]'}`}>
                          {rej.type} Setup Rejected
                        </span>
                        <span className="text-[9px] bg-red-500/10 text-[#ef4444] border border-[#ef4444]/20 px-1 rounded font-bold">
                          {rej.score}/100
                        </span>
                      </div>
                      <div className="text-gray-400 text-[9px] mb-1.5 flex justify-between">
                        <span>Strategy: {rej.strategy}</span>
                        <span>Entry: {rej.entry.toFixed(pricePrecision)}</span>
                      </div>

                      {rej.dominantMTFBias && (
                        <div className="flex flex-wrap gap-1 mb-1.5 text-[7.5px] font-mono font-bold">
                          <span className="bg-[#00E5FF]/10 text-[#00E5FF] border border-[#00E5FF]/20 px-1 py-0.2 rounded">
                            Regime: {rej.marketRegime}
                          </span>
                          <span className="bg-purple-500/10 text-purple-400 border border-purple-500/20 px-1 py-0.2 rounded">
                            Bias: {rej.biasStrength}
                          </span>
                          <span className={`px-1 py-0.2 rounded border ${
                            rej.tradeReadiness === 'READY' ? 'bg-[#10b981]/15 text-[#10b981] border-[#10b981]/30' :
                            rej.tradeReadiness === 'NEAR_READY' ? 'bg-amber-500/15 text-amber-500 border-amber-500/30' :
                            'bg-gray-500/15 text-gray-400 border-gray-500/30'
                          }`}>
                            Readiness: {rej.tradeReadinessScore}% ({rej.tradeReadiness})
                          </span>
                        </div>
                      )}

                      {/* Graded Rejection Reasons */}
                      {rej.rejectionReasons && rej.rejectionReasons.length > 0 && (
                        <div className="flex flex-wrap gap-1 mb-1.5">
                          {rej.rejectionReasons.map((reason, rIdx) => (
                            <span key={rIdx} className="bg-red-500/10 text-[#ef4444] border border-[#ef4444]/25 px-1.5 py-0.5 rounded text-[8.5px] font-bold">
                              {reason}
                            </span>
                          ))}
                        </div>
                      )}
                      
                      {/* Confluence breakdown list */}
                      <div className="space-y-2 bg-black/35 border border-white/5 p-2 rounded text-[8.5px] text-gray-300 leading-tight">
                        <div className="text-[7.5px] font-bold text-gray-400 uppercase tracking-wider border-b border-white/5 pb-1 mb-1.5 flex justify-between">
                          <span>Confluence IQ Component</span>
                          <span>Score</span>
                        </div>
                        {rej.penalties.map((pen, pIdx) => {
                          const isBonus = pen.deduction < 0;
                          const score = isBonus ? Math.abs(pen.deduction) : 0;
                          
                          let maxScore = 15;
                          const factorLower = pen.factor.toLowerCase();
                          if (factorLower.includes('trend')) maxScore = 15;
                          else if (factorLower.includes('bos') || factorLower.includes('structure (bos)')) maxScore = 15;
                          else if (factorLower.includes('choch') || factorLower.includes('character (choch)')) maxScore = 15;
                          else if (factorLower.includes('liquidity')) maxScore = 20;
                          else if (factorLower.includes('order block')) maxScore = 15;
                          else if (factorLower.includes('fvg') || factorLower.includes('imbalance')) maxScore = 10;
                          else if (factorLower.includes('volatility')) maxScore = 5;
                          else if (factorLower.includes('momentum')) maxScore = 5;
                          else if (factorLower.includes('rr') || factorLower.includes('ratio')) maxScore = 100;
                          
                          const pct = (score / maxScore) * 100;
                          
                          return (
                            <div key={pIdx} className="space-y-1 pb-1 border-b border-white/[0.03] last:border-0 last:pb-0">
                              <div className="flex justify-between items-center text-[8px] font-mono">
                                <div className="flex items-center gap-1.5">
                                  <span className={score > 0 ? "text-[#00c87a] font-bold" : "text-[#ff3d5a]"}>
                                    {score > 0 ? '✓' : '✗'}
                                  </span>
                                  <span className="text-white/80 font-medium">{pen.factor.replace(' Missing', '')}</span>
                                </div>
                                <span className={score > 0 ? "text-[#00c87a] font-bold" : "text-[#ff3d5a]"}>
                                  {score}/{maxScore} pts
                                </span>
                              </div>
                              <div className="w-full bg-white/5 h-1 rounded overflow-hidden">
                                <div 
                                  className={`h-full rounded transition-all duration-300 ${
                                    score === maxScore ? 'bg-[#00c87a]' : score > 0 ? 'bg-amber-500' : 'bg-red-500/20'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <div className="text-[7.5px] text-gray-500 font-mono leading-relaxed pl-3">
                                {pen.details}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <div className="text-right text-[8px] text-gray-600 mt-1">
                        {new Date(rej.timestamp * 1000).toLocaleTimeString()}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {activeRightTab === 'ai' && (
              <div className="p-3">
                <div className="rounded-lg border p-2.5 relative overflow-hidden bg-white/[0.01] border-white/[0.05]">
                  <div className="absolute top-2 right-2 flex items-center gap-1.5">
                    <Sparkles size={11} className="text-[#00E5FF] opacity-60 animate-pulse" />
                    <span className="text-[8px] bg-[#00E5FF]/10 text-[#00E5FF] px-1 rounded font-mono uppercase">CLAUDE</span>
                  </div>
                  
                  <h3 className="text-[10px] font-bold uppercase tracking-widest text-[#00E5FF] mb-2.5 flex items-center gap-1 font-display">
                    <BookOpen size={10} /> AI Market Briefing
                  </h3>

                  {!aiAnalysis && !aiLoading && !aiError && (
                    <div className="space-y-2.5 text-[10px]">
                      <p className="text-gray-400 leading-relaxed">
                        Generate deep institutional analysis, key support/resistance levels, and optimal setups for <strong className="text-white">{activeInstLabel}</strong> ({activeTimeframe}).
                      </p>
                      <button
                        onClick={runAiAnalysis}
                        className="w-full py-1.5 px-3 rounded bg-gradient-to-r from-[#00E5FF]/20 to-[#00E5FF]/5 hover:from-[#00E5FF]/30 hover:to-[#00E5FF]/10 border border-[#00E5FF]/30 hover:border-[#00E5FF]/50 text-[#00E5FF] font-bold font-mono tracking-wider transition-all text-[10px]"
                      >
                        ⚡ ANALYZE MARKET
                      </button>
                    </div>
                  )}

                  {aiLoading && (
                    <div className="py-4 flex flex-col items-center justify-center gap-2">
                      <span className="animate-spin inline-block w-5 h-5 border-2 border-[#00E5FF] border-t-transparent rounded-full" />
                      <span className="text-[10px] text-gray-400 font-mono tracking-widest animate-pulse">SCANNING STRUCTURE...</span>
                    </div>
                  )}

                  {aiError && (
                    <div className="space-y-2 text-[10px]">
                      <div className="rounded bg-red-500/10 border border-red-500/20 p-2 text-red-400 font-mono">
                        {aiError}
                      </div>
                      <button
                        onClick={runAiAnalysis}
                        disabled={cooldownRemaining > 0}
                        className="w-full py-1.5 px-3 rounded bg-red-500/10 hover:bg-red-500/25 border border-red-500/30 text-white font-bold font-mono tracking-wider transition-all text-[10px] disabled:opacity-50"
                      >
                        {cooldownRemaining > 0 ? `RETRY IN ${cooldownRemaining}S` : 'RETRY ANALYSIS'}
                      </button>
                    </div>
                  )}

                  {aiAnalysis && !aiLoading && (
                    <div className="space-y-3.5 text-[10px]">
                      {/* Market Condition */}
                      {aiAnalysis.marketCondition && (
                        <div className="space-y-1">
                          <span className="text-gray-500 uppercase tracking-wider text-[8px] font-mono">Market Condition</span>
                          <p className="text-gray-300 leading-relaxed bg-white/5 border border-white/5 rounded p-2 text-[9.5px]">
                            {aiAnalysis.marketCondition}
                          </p>
                        </div>
                      )}

                      {/* Analysis Details Grid */}
                      <div className="space-y-2">
                        {aiAnalysis.structureAnalysis && (
                          <div className="flex flex-col gap-0.5 border-l border-[#00E5FF]/20 pl-2">
                            <span className="text-[#00E5FF] font-bold text-[8.5px] uppercase tracking-wider font-mono">Structure Analysis</span>
                            <p className="text-gray-400 text-[9px] leading-relaxed">{aiAnalysis.structureAnalysis}</p>
                          </div>
                        )}

                        {aiAnalysis.liquidityAnalysis && (
                          <div className="flex flex-col gap-0.5 border-l border-purple-500/20 pl-2">
                            <span className="text-purple-400 font-bold text-[8.5px] uppercase tracking-wider font-mono">Liquidity Analysis</span>
                            <p className="text-gray-400 text-[9px] leading-relaxed">{aiAnalysis.liquidityAnalysis}</p>
                          </div>
                        )}

                        {aiAnalysis.volatilityAnalysis && (
                          <div className="flex flex-col gap-0.5 border-l border-amber-500/20 pl-2">
                            <span className="text-amber-400 font-bold text-[8.5px] uppercase tracking-wider font-mono">Volatility Analysis</span>
                            <p className="text-gray-400 text-[9px] leading-relaxed">{aiAnalysis.volatilityAnalysis}</p>
                          </div>
                        )}

                        {aiAnalysis.confluenceAnalysis && (
                          <div className="flex flex-col gap-0.5 border-l border-emerald-500/20 pl-2">
                            <span className="text-emerald-400 font-bold text-[8.5px] uppercase tracking-wider font-mono">Confluence Analysis</span>
                            <p className="text-gray-400 text-[9px] leading-relaxed">{aiAnalysis.confluenceAnalysis}</p>
                          </div>
                        )}
                      </div>

                      {/* Risk Assessment HUD */}
                      {aiAnalysis.riskAssessment && (
                        <div className="rounded-lg border border-white/10 bg-black/40 backdrop-blur-md p-3 space-y-2.5 shadow-lg">
                          <div className="flex items-center justify-between border-b border-white/5 pb-2">
                            <span className="font-bold text-white uppercase tracking-wider text-[9px] font-mono">
                              🛡️ Risk Assessment
                            </span>
                            <span className={`text-[8.5px] font-bold font-mono px-2 py-0.5 rounded shadow-sm ${
                              aiAnalysis.riskAssessment.risk === 'Low' ? 'bg-[#00c87a]/15 text-[#00c87a]' :
                              aiAnalysis.riskAssessment.risk === 'Medium' ? 'bg-[#f59e0b]/15 text-[#f59e0b]' :
                              'bg-[#ff3d5a]/15 text-[#ff3d5a]'
                            }`}>
                              {aiAnalysis.riskAssessment.risk} Risk
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-center text-[9px]">
                            <div className="bg-white/5 p-1.5 rounded border border-white/5">
                              <span className="text-gray-500 block text-[7.5px] uppercase font-mono mb-0.5">Market</span>
                              <span className={`font-bold font-mono ${
                                aiAnalysis.riskAssessment.currentMarket === 'Bullish' ? 'text-[#00c87a]' :
                                aiAnalysis.riskAssessment.currentMarket === 'Bearish' ? 'text-[#ff3d5a]' :
                                'text-[#f59e0b]'
                              }`}>
                                {aiAnalysis.riskAssessment.currentMarket}
                              </span>
                            </div>
                            <div className="bg-white/5 p-1.5 rounded border border-white/5">
                              <span className="text-gray-500 block text-[7.5px] uppercase font-mono mb-0.5">Confluence</span>
                              <span className="font-bold text-[#00E5FF] font-mono">
                                {aiAnalysis.riskAssessment.confluence}%
                              </span>
                            </div>
                            <div className="bg-white/5 p-1.5 rounded border border-white/5">
                              <span className="text-gray-500 block text-[7.5px] uppercase font-mono mb-0.5">Grade</span>
                              <span className="font-bold text-[#00ff96] font-mono bg-[#00ff96]/10 px-1 rounded">
                                {aiAnalysis.riskAssessment.grade}
                              </span>
                            </div>
                          </div>

                          {aiAnalysis.riskAssessment.reasons && aiAnalysis.riskAssessment.reasons.length > 0 && (
                            <div className="pt-2 border-t border-white/5">
                              <div className="flex flex-col gap-1.5">
                                {aiAnalysis.riskAssessment.reasons.map((reason: string, i: number) => {
                                  const isCheck = reason.startsWith('✓') || reason.startsWith('Check') || !reason.startsWith('✗');
                                  const cleanText = reason.replace(/^[✓✗]\s*/, '');
                                  return (
                                    <div key={i} className="flex items-start gap-1.5 text-[9px] leading-relaxed">
                                      <span className={isCheck ? 'text-[#00c87a] font-bold' : 'text-[#ff3d5a] font-bold'}>
                                        {isCheck ? '✓' : '✗'}
                                      </span>
                                      <span className="text-gray-300">
                                        {cleanText}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="pt-1.5">
                        <button
                          onClick={runAiAnalysis}
                          disabled={cooldownRemaining > 0}
                          className="w-full py-1.5 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-white font-mono text-[9px] tracking-wider transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-md"
                        >
                          {cooldownRemaining > 0 ? `ANALYSIS COOLDOWN (${cooldownRemaining}S)` : '🔄 RE-RUN AI BRIEFING'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeRightTab === 'alerts' && (
              <div className="p-3 space-y-3">
                <div className="rounded-lg border p-2.5 relative overflow-hidden bg-white/[0.01] border-white/[0.05]">
                  <h3 className="text-[10px] font-bold uppercase tracking-widest text-[#00E5FF] mb-2.5 flex items-center gap-1 font-display">
                    <Bell size={10} /> Create Price Alert
                  </h3>
                  
                  <form onSubmit={handleAddPriceAlert} className="space-y-2 mb-3">
                    <div className="flex gap-1.5">
                      <div className="relative flex-1">
                        <input
                          type="number"
                          step="any"
                          value={alertPriceInput}
                          onChange={(e) => setAlertPriceInput(e.target.value)}
                          placeholder={livePrice.toFixed(pricePrecision)}
                          className="w-full bg-[#040c14] border border-[#0a1a24] rounded px-2 py-1 text-[10px] font-mono text-white placeholder-gray-600 focus:outline-none focus:border-[#00E5FF]/50"
                        />
                        <button
                          type="button"
                          onClick={() => setAlertPriceInput(livePrice.toFixed(pricePrecision))}
                          className="absolute right-1.5 top-1.5 text-[8px] bg-white/5 hover:bg-white/10 text-[#00E5FF] px-1 rounded font-mono pointer-events-auto"
                          title="Use live price"
                        >
                          LIVE
                        </button>
                      </div>
                      <select
                        value={alertDirectionInput}
                        onChange={(e) => setAlertDirectionInput(e.target.value as any)}
                        className="bg-[#040c14] border border-[#0a1a24] rounded px-1.5 py-1 text-[10px] font-mono text-white focus:outline-none focus:border-[#00E5FF]/50"
                      >
                        <option value="above">≥ Above</option>
                        <option value="below">≤ Below</option>
                      </select>
                      <button
                        type="submit"
                        className="px-2.5 py-1 rounded bg-[#00E5FF]/15 hover:bg-[#00E5FF]/25 border border-[#00E5FF]/30 text-[#00E5FF] font-bold text-[10px] transition-all"
                      >
                        +
                      </button>
                    </div>
                  </form>

                  {/* Alerts List */}
                  <div className="space-y-1.5 max-h-[180px] overflow-y-auto scrollbar-none custom-scrollbar">
                    {priceAlerts.filter((a) => a.instrument === activeInstrument).length === 0 ? (
                      <div className="text-[9px] text-gray-500 italic text-center py-1">
                        No active alerts for {activeInstLabel}
                      </div>
                    ) : (
                      priceAlerts
                        .filter((a) => a.instrument === activeInstrument)
                        .map((alert) => (
                          <div
                            key={alert.id}
                            className="flex items-center justify-between bg-white/5 border border-white/5 rounded px-2 py-1 text-[9.5px] font-mono"
                          >
                            <span className="flex items-center gap-1">
                              <span className={alert.direction === 'above' ? 'text-[#00c87a]' : 'text-[#ff3d5a]'}>
                                {alert.direction === 'above' ? '▲' : '▼'}
                              </span>
                              <span className="text-gray-400">Target:</span>
                              <strong className="text-white/90">{alert.targetPrice.toFixed(pricePrecision)}</strong>
                            </span>
                            <button
                              onClick={() => handleDeletePriceAlert(alert.id)}
                              className="text-gray-500 hover:text-[#ff3d5a] transition-colors"
                              title="Delete alert"
                            >
                              <Trash2 size={10} />
                            </button>
                          </div>
                        ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* ----- FAR RIGHT: VERTICAL RAIL TABS ----- */}
        <div className="hidden md:flex w-12 shrink-0 bg-[var(--bg-secondary)] border-l border-[var(--border-color)] flex flex-col items-center py-4 gap-4 z-30 select-none">
          <button
            onClick={() => handleRightTabClick('hud')}
            className={`p-2 rounded-lg transition-all ${
              showRightSidebar && activeRightTab === 'hud'
                ? 'text-[#00f0ff] bg-white/5 shadow-[0_0_8px_rgba(0,240,255,0.15)] border border-[#00f0ff]/20'
                : 'text-gray-500 hover:text-white hover:bg-white/5 border border-transparent'
            }`}
            title="SMC HUD Indicator"
          >
            <Shield size={18} />
          </button>
          
          <button
            onClick={() => handleRightTabClick('rejections')}
            className={`p-2 rounded-lg transition-all ${
              showRightSidebar && activeRightTab === 'rejections'
                ? 'text-[#ef4444] bg-white/5 shadow-[0_0_8px_rgba(239,68,68,0.15)] border border-[#ef4444]/20'
                : 'text-gray-500 hover:text-white hover:bg-white/5 border border-transparent'
            }`}
            title={`${portalConfig.portal_name.replace(' Portal', '')} Rejections Feed`}
          >
            <Terminal size={18} />
          </button>

          <button
            onClick={() => handleRightTabClick('ai')}
            className={`p-2 rounded-lg transition-all ${
              showRightSidebar && activeRightTab === 'ai'
                ? 'text-[#00f0ff] bg-white/5 shadow-[0_0_8px_rgba(0,240,255,0.15)] border border-[#00f0ff]/20'
                : 'text-gray-500 hover:text-white hover:bg-white/5 border border-transparent'
            }`}
            title="AI Market Briefing"
          >
            <Sparkles size={18} />
          </button>

          <button
            onClick={() => handleRightTabClick('alerts')}
            className={`p-2 rounded-lg transition-all ${
              showRightSidebar && activeRightTab === 'alerts'
                ? 'text-[#00f0ff] bg-white/5 shadow-[0_0_8px_rgba(0,240,255,0.15)] border border-[#00f0ff]/20'
                : 'text-gray-500 hover:text-white hover:bg-white/5 border border-transparent'
            }`}
            title="Price Alerts"
          >
            <Bell size={18} />
          </button>
        </div>
      </div>

      {/* ============================================================ */}
      {/*  BOTTOM PANEL (Tabs)                                         */}
      {/* ============================================================ */}
      {/* Resizable Divider Handle */}
      {showBottomPanel && (
        <div
          onMouseDown={startResizing}
          className="h-3 hover:bg-[#00f0ff]/20 cursor-row-resize transition-all w-full shrink-0 relative z-20 group flex items-center justify-center border-t border-b border-black/20"
          title="Drag to resize panel height"
        >
          <div className="w-16 h-1 rounded bg-white/10 group-hover:bg-[#00f0ff]/50 transition-colors" />
          <div className="absolute inset-x-0 top-0 h-[1.5px] bg-[#00f0ff] opacity-0 group-hover:opacity-100 transition-opacity" />
        </div>
      )}

      <footer
        className={`shrink-0 border-t border-[var(--border-color)] bg-[var(--bg-secondary)]/85 backdrop-blur-md flex flex-col min-w-0 bottom-panel ${
          isDragging ? '' : 'transition-all duration-300 ease-in-out'
        }`}
        style={{ height: showBottomPanel ? bottomPanelHeight : 36 }}
      >
        {/* Navigation Tabs */}
        <div className="flex items-center justify-between border-b border-[var(--border-color)] px-4 shrink-0 bg-[var(--bg-tertiary)]/65 overflow-hidden" style={{ height: 36 }}>
          <div className="flex items-center gap-1 overflow-x-auto scrollbar-none flex-nowrap whitespace-nowrap max-w-[calc(100vw-50px)] md:max-w-none select-none">
            <button
              onClick={() => {
                if (showBottomPanel && activeTab === 'positions') {
                  toggleBottomPanel();
                } else {
                  setActiveTab('positions');
                  if (!showBottomPanel) toggleBottomPanel();
                }
              }}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wider transition-all border-b-2 font-display shrink-0"
              style={{
                borderColor: activeTab === 'positions' ? 'var(--accent-cyan)' : 'transparent',
                color: activeTab === 'positions' ? (theme === 'light' ? 'var(--text-primary)' : '#ffffff') : (theme === 'light' ? 'var(--text-muted)' : 'rgba(255,255,255,0.4)'),
                textShadow: activeTab === 'positions' ? '0 0 8px rgba(0, 240, 255, 0.4)' : 'none',
              }}
            >
              Open Positions ({openPositions.length})
            </button>
            <button
              onClick={() => {
                if (showBottomPanel && activeTab === 'history') {
                  toggleBottomPanel();
                } else {
                  setActiveTab('history');
                  if (!showBottomPanel) toggleBottomPanel();
                }
              }}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wider transition-all border-b-2 font-display shrink-0"
              style={{
                borderColor: activeTab === 'history' ? 'var(--accent-cyan)' : 'transparent',
                color: activeTab === 'history' ? (theme === 'light' ? 'var(--text-primary)' : '#ffffff') : (theme === 'light' ? 'var(--text-muted)' : 'rgba(255,255,255,0.4)'),
                textShadow: activeTab === 'history' ? '0 0 8px rgba(0, 240, 255, 0.4)' : 'none',
              }}
            >
              Setup History ({signals.length})
            </button>
            <button
              onClick={() => {
                if (showBottomPanel && activeTab === 'stats') {
                  toggleBottomPanel();
                } else {
                  setActiveTab('stats');
                  if (!showBottomPanel) toggleBottomPanel();
                }
              }}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wider transition-all border-b-2 font-display shrink-0"
              style={{
                borderColor: activeTab === 'stats' ? 'var(--accent-cyan)' : 'transparent',
                color: activeTab === 'stats' ? (theme === 'light' ? 'var(--text-primary)' : '#ffffff') : (theme === 'light' ? 'var(--text-muted)' : 'rgba(255,255,255,0.4)'),
                textShadow: activeTab === 'stats' ? '0 0 8px rgba(0, 240, 255, 0.4)' : 'none',
              }}
            >
              Statistics
            </button>
            <button
              onClick={() => {
                if (showBottomPanel && activeTab === 'terminal') {
                  toggleBottomPanel();
                } else {
                  setActiveTab('terminal');
                  if (!showBottomPanel) toggleBottomPanel();
                }
              }}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wider transition-all border-b-2 font-display flex items-center gap-1.5 shrink-0"
              style={{
                borderColor: activeTab === 'terminal' ? 'var(--accent-cyan)' : 'transparent',
                color: activeTab === 'terminal' ? (theme === 'light' ? 'var(--text-primary)' : '#ffffff') : (theme === 'light' ? 'var(--text-muted)' : 'rgba(255,255,255,0.4)'),
                textShadow: activeTab === 'terminal' ? '0 0 8px rgba(0, 240, 255, 0.4)' : 'none',
              }}
            >
              <Terminal size={12} className={activeTab === 'terminal' ? 'text-[#00f0ff]' : 'text-gray-500'} /> CLI Terminal
            </button>
            <button
              onClick={() => {
                if (showBottomPanel && activeTab === 'backtest') {
                  toggleBottomPanel();
                } else {
                  setActiveTab('backtest');
                  if (!showBottomPanel) toggleBottomPanel();
                }
              }}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wider transition-all border-b-2 font-display flex items-center gap-1.5 shrink-0"
              style={{
                borderColor: activeTab === 'backtest' ? 'var(--accent-cyan)' : 'transparent',
                color: activeTab === 'backtest' ? (theme === 'light' ? 'var(--text-primary)' : '#ffffff') : (theme === 'light' ? 'var(--text-muted)' : 'rgba(255,255,255,0.4)'),
                textShadow: activeTab === 'backtest' ? '0 0 8px rgba(0, 240, 255, 0.4)' : 'none',
              }}
            >
              <Sparkles size={12} className={activeTab === 'backtest' ? 'text-[#00f0ff]' : 'text-gray-500'} /> Backtest Sandbox
            </button>
          </div>

          <div className="flex items-center gap-4 font-mono text-[10px] text-gray-500">
            <div className="hidden sm:flex items-center gap-2">
              <Clock size={11} /> Real-Time Updates active
            </div>
            <button
              onClick={toggleBottomPanel}
              className="p-1 rounded hover:bg-white/10 hover:text-white transition-colors"
              title={showBottomPanel ? "Collapse panel [Alt + B]" : "Expand panel [Alt + B]"}
            >
              <ChevronDown 
                size={14} 
                className={`transition-transform duration-300 ${showBottomPanel ? 'rotate-0' : 'rotate-180'}`} 
              />
            </button>
          </div>
        </div>

        {/* Tab Content */}
        {showBottomPanel && (
          <div className="flex-1 overflow-y-auto custom-scrollbar p-3 min-h-0">
          {activeTab === 'positions' && (
            <div className="h-full">
              {positionsLoading && openPositions.length === 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-white/5 text-gray-500 text-[10px] uppercase tracking-wider">
                        <th className="pb-2 hidden sm:table-cell">Contract ID</th>
                        <th className="pb-2">Instrument</th>
                        <th className="pb-2">Type</th>
                        <th className="pb-2 hidden md:table-cell">Buy Price</th>
                        <th className="pb-2 hidden md:table-cell">Current Spot</th>
                        <th className="pb-2 text-right">Stake</th>
                        <th className="pb-2 text-right">Live Profit</th>
                        <th className="pb-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from({ length: 3 }).map((_, i) => (
                        <tr key={i} className="animate-pulse opacity-50 border-b border-white/5">
                          <td className="py-2.5 hidden sm:table-cell"><div className="h-3 w-16 bg-white/5 rounded animate-pulse" /></td>
                          <td className="py-2.5"><div className="h-3 w-20 bg-white/5 rounded animate-pulse" /></td>
                          <td className="py-2.5"><div className="h-3 w-12 bg-white/5 rounded animate-pulse" /></td>
                          <td className="py-2.5 hidden md:table-cell"><div className="h-3 w-16 bg-white/5 rounded animate-pulse" /></td>
                          <td className="py-2.5 hidden md:table-cell"><div className="h-3 w-16 bg-white/5 rounded animate-pulse" /></td>
                          <td className="py-2.5 text-right"><div className="h-3 w-12 bg-white/5 rounded ml-auto animate-pulse" /></td>
                          <td className="py-2.5 text-right"><div className="h-3 w-12 bg-white/5 rounded ml-auto animate-pulse" /></td>
                          <td className="py-2.5 text-right"><div className="h-3 w-14 bg-white/5 rounded ml-auto animate-pulse" /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : openPositions.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-xs text-gray-500 font-mono py-6">
                  <Briefcase size={24} className="mb-2 opacity-30 text-[#00f0ff]" />
                  <span>No active positions. Execute trades using the execution panels.</span>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-white/5 text-gray-500 text-[10px] uppercase tracking-wider">
                        <th className="pb-2 hidden sm:table-cell">Contract ID</th>
                        <th className="pb-2">Instrument</th>
                        <th className="pb-2">Type</th>
                        <th className="pb-2 hidden md:table-cell">Buy Price</th>
                        <th className="pb-2 hidden md:table-cell">Current Spot</th>
                        <th className="pb-2 text-right">Stake</th>
                        <th className="pb-2 text-right">Live Profit</th>
                        <th className="pb-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {openPositions.map((pos) => {
                        const profit = Number(pos.profit || 0);
                        const isWin = profit >= 0;
                        return (
                          <tr key={pos.contract_id} className="border-b border-white/5 hover:bg-white/[0.02] transition-colors">
                            <td className="py-2 text-[#00E5FF] font-semibold hidden sm:table-cell">{pos.contract_id}</td>
                            <td className="py-2">{pos.symbol || activeInstLabel}</td>
                            <td className="py-2">
                              <span
                                className="font-bold"
                                style={{ color: pos.contract_type === 'CALL' ? '#10b981' : '#ef4444' }}
                              >
                                {pos.contract_type === 'CALL' ? 'BUY / RISE' : 'SELL / FALL'}
                              </span>
                            </td>
                            <td className="py-2 hidden md:table-cell">${Number(pos.buy_price).toFixed(2)}</td>
                            <td className="py-2 hidden md:table-cell">${Number(pos.current_spot || pos.buy_price).toFixed(2)}</td>
                            <td className="py-2 text-right">${Number(pos.amount).toFixed(2)}</td>
                            <td className="py-2 text-right font-bold" style={{ color: isWin ? '#10b981' : '#ef4444' }}>
                              {isWin ? '+' : ''}${profit.toFixed(2)}
                            </td>
                            <td className="py-2 text-right">
                              <button
                                onClick={() => handleClosePosition(pos.contract_id)}
                                className="px-2 py-0.5 bg-red-500/10 hover:bg-red-500/20 text-[#ef4444] border border-[#ef4444]/30 rounded text-[10px] uppercase font-bold tracking-wider transition-all"
                              >
                                Close
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'history' && (
            <div className="h-full">
              {signals.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-xs text-gray-500 font-mono py-6">
                  <Activity size={24} className="mb-2 opacity-30 text-[#00f0ff]" />
                  <span>No signal history found.</span>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-white/5 text-gray-500 text-[10px] uppercase tracking-wider">
                        <th className="pb-2">Time</th>
                        <th className="pb-2 hidden sm:table-cell">Strategy</th>
                        <th className="pb-2">Instrument</th>
                        <th className="pb-2">Type</th>
                        <th className="pb-2 hidden md:table-cell">Entry</th>
                        <th className="pb-2 hidden md:table-cell">TP</th>
                        <th className="pb-2 hidden md:table-cell">SL</th>
                        <th className="pb-2">Confluence</th>
                        <th className="pb-2 text-right">Tier</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overlaySignals.map((sig, idx) => (
                        <tr key={sig.id || idx} className="border-b border-white/5 hover:bg-white/[0.02] transition-colors">
                          <td className="py-2 text-white/50">{new Date(sig.createdAt).toLocaleTimeString()}</td>
                          <td className="py-2 hidden sm:table-cell">{sig.strategyName}</td>
                          <td className="py-2 text-white/95">{sig.instrument}</td>
                          <td className="py-2">
                            <span
                              className="font-bold"
                              style={{ color: sig.type === 'BUY' ? '#10b981' : '#ef4444' }}
                            >
                              {sig.type}
                            </span>
                          </td>
                          <td className="py-2 hidden md:table-cell">{sig.entryPrice.toFixed(sig.instrument.includes('frx') ? 5 : 2)}</td>
                          <td className="py-2 text-[#10b981] hidden md:table-cell">{sig.takeProfit.toFixed(sig.instrument.includes('frx') ? 5 : 2)}</td>
                          <td className="py-2 text-[#ef4444] hidden md:table-cell">{sig.stopLoss.toFixed(sig.instrument.includes('frx') ? 5 : 2)}</td>
                          <td className="py-2">{sig.confluenceScore}%</td>
                          <td className="py-2 text-right font-bold">
                            <span
                              style={{ color: sig.tier === 'ELITE' ? '#ef4444' : '#f59e0b' }}
                            >
                              {sig.tier}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'stats' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4 h-full p-2">
              <div className="border border-[var(--border-color)] bg-black/5 dark:bg-white/[0.01] rounded-lg p-3 flex flex-col justify-between">
                <span className="text-[10px] text-gray-500 uppercase tracking-widest font-bold flex items-center gap-1">
                  <Percent size={12} className="text-[#00E5FF]" /> Win Rate
                </span>
                <span className="font-display text-2xl font-bold text-[#10b981] tracking-wide block mt-2">
                  {stats.winRate}
                </span>
                <span className="text-[9px] text-gray-500 mt-2 block leading-snug">Average over last 100 scans</span>
              </div>

              <div className="border border-[var(--border-color)] bg-black/5 dark:bg-white/[0.01] rounded-lg p-3 flex flex-col justify-between">
                <span className="text-[10px] text-gray-500 uppercase tracking-widest font-bold flex items-center gap-1">
                  <DollarSign size={12} className="text-[#00E5FF]" /> Profit Factor
                </span>
                <span className="font-display text-2xl font-bold text-[var(--text-primary)] tracking-wide block mt-2">
                  {stats.profitFactor}
                </span>
                <span className="text-[9px] text-gray-500 mt-2 block leading-snug">Gross wins divided by losses</span>
              </div>

              <div className="border border-[var(--border-color)] bg-black/5 dark:bg-white/[0.01] rounded-lg p-3 flex flex-col justify-between">
                <span className="text-[10px] text-gray-500 uppercase tracking-widest font-bold flex items-center gap-1">
                  <Award size={12} className="text-[#00E5FF]" /> Best Strategy
                </span>
                <span className="font-display text-base font-bold text-[#00E5FF] tracking-wide block mt-2">
                  ICT Order Blocks
                </span>
                <span className="text-[9px] text-gray-500 mt-2 block leading-snug">Highest accuracy score indicator</span>
              </div>

              <div className="border border-[var(--border-color)] bg-black/5 dark:bg-white/[0.01] rounded-lg p-3 flex flex-col justify-between">
                <span className="text-[10px] text-gray-500 uppercase tracking-widest font-bold flex items-center gap-1">
                  <TrendingUp size={12} className="text-[#00E5FF]" /> Current Streak
                </span>
                <span className="font-display text-2xl font-bold text-[#10b981] tracking-wide block mt-2">
                  {stats.streak}
                </span>
                <span className="text-[9px] text-gray-500 mt-2 block leading-snug">Consecutive profitable triggers</span>
              </div>

              <div className="border border-[var(--border-color)] bg-black/5 dark:bg-white/[0.01] rounded-lg p-3 flex flex-col justify-between">
                <span className="text-[10px] text-gray-500 uppercase tracking-widest font-bold flex items-center gap-1">
                  <Activity size={12} className="text-[#00E5FF]" /> Stats Summary
                </span>
                <div className="mt-2 text-xs font-mono">
                  <div className="flex justify-between text-[10px] mb-0.5">
                    <span className="text-gray-500">Pips:</span>
                    <span className="text-[#10b981] font-bold">{stats.totalPips}</span>
                  </div>
                  <div className="flex justify-between text-[10px]">
                    <span className="text-gray-500">Total Scans:</span>
                    <span className="text-[var(--text-secondary)]">{stats.totalTrades}</span>
                  </div>
                </div>
                <span className="text-[9px] text-gray-500 mt-2 block leading-snug">Refreshed live from terminal</span>
              </div>
            </div>
          )}

          {activeTab === 'terminal' && (
            <div className="h-full">
              <CliTerminal 
                onExecuteTrade={handleTerminalTrade} 
                onRunAiAnalysis={runAiAnalysis} 
              />
            </div>
            )}

          {activeTab === 'backtest' && (
            <div className="h-full flex flex-col md:flex-row gap-4 p-4 overflow-y-auto custom-scrollbar font-mono text-[11px]">
              {/* Backtest Control Form */}
              <div className="w-full md:w-64 shrink-0 flex flex-col gap-3.5 bg-black/40 border border-[var(--border-color)] p-4 rounded-lg">
                <span className="text-[10px] text-gray-400 font-bold uppercase tracking-widest block border-b border-white/10 pb-2">
                  Backtest Settings
                </span>
                
                <div className="flex flex-col gap-1.5">
                  <span className="text-gray-500 uppercase text-[9px]">Instrument</span>
                  <select
                    value={backtestInstrument}
                    onChange={(e) => setBacktestInstrument(e.target.value)}
                    className="bg-black/60 border border-white/10 rounded px-2 py-1.5 text-white font-mono text-[11px] outline-none focus:border-[#00f0ff] focus:ring-1 focus:ring-[#00f0ff]/20"
                  >
                    {DERIV_INSTRUMENTS.map((inst) => (
                      <option key={inst.symbol} value={inst.symbol}>{inst.label}</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-gray-500 uppercase text-[9px]">Timeframe</span>
                  <select
                    value={backtestTimeframe}
                    onChange={(e) => setBacktestTimeframe(e.target.value)}
                    className="bg-black/60 border border-white/10 rounded px-2 py-1.5 text-white font-mono text-[11px] outline-none focus:border-[#00f0ff] focus:ring-1 focus:ring-[#00f0ff]/20"
                  >
                    {TIMEFRAMES.map((tf) => (
                      <option key={tf} value={tf}>{tf}</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-gray-500 uppercase text-[9px]">Strategy</span>
                  <select
                    value={backtestStrategy}
                    onChange={(e) => setBacktestStrategy(e.target.value)}
                    className="bg-black/60 border border-white/10 rounded px-2 py-1.5 text-white font-mono text-[11px] outline-none focus:border-[#00f0ff] focus:ring-1 focus:ring-[#00f0ff]/20"
                  >
                    <option value="ALL">ALL STRATEGIES</option>
                    <option value="EMA">ICT Order Blocks</option>
                    <option value="RSI">Supply & Demand</option>
                    <option value="BOLLINGER">VWAP Reversion</option>
                    <option value="S/R">Break of Structure</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between uppercase text-[9px]">
                    <span className="text-gray-500">Confidence Threshold</span>
                    <span className="text-[#00E5FF] font-bold">{backtestConfidence}%</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={95}
                    step={5}
                    value={backtestConfidence}
                    onChange={(e) => setBacktestConfidence(Number(e.target.value))}
                    className="w-full h-1 bg-white/10 rounded accent-[#00E5FF] cursor-pointer"
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-gray-500 uppercase text-[9px]">Candles Lookback</span>
                  <select
                    value={backtestCandles}
                    onChange={(e) => setBacktestCandles(Number(e.target.value))}
                    className="bg-black/60 border border-white/10 rounded px-2 py-1.5 text-white font-mono text-[11px] outline-none focus:border-[#00f0ff] focus:ring-1 focus:ring-[#00f0ff]/20"
                  >
                    <option value={500}>500 Candles (Fast)</option>
                    <option value={1000}>1000 Candles</option>
                    <option value={2000}>2000 Candles (Recommended)</option>
                    <option value={5000}>5000 Candles (Deep Scan)</option>
                  </select>
                </div>

                <button
                  onClick={runHistoricalBacktest}
                  disabled={backtestLoading}
                  className={`w-full py-2.5 mt-2 rounded font-display font-bold uppercase tracking-wider transition-all flex items-center justify-center gap-2 border ${
                    backtestLoading
                      ? 'bg-white/5 border-white/10 text-gray-500 cursor-not-allowed'
                      : 'bg-[#00f0ff]/15 hover:bg-[#00f0ff]/25 border-[#00f0ff]/30 text-[#00f0ff] active:scale-[0.98]'
                  }`}
                >
                  {backtestLoading ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-t-transparent border-[#00f0ff] rounded-full animate-spin" />
                      Simulating...
                    </>
                  ) : (
                    <>
                      <Play size={12} /> Run Backtest
                    </>
                  )}
                </button>
              </div>

              {/* Backtest Results Area */}
              <div className="flex-1 min-w-0 flex flex-col gap-4">
                {!backtestResults && !backtestLoading && (
                  <div className="flex-1 border border-dashed border-[var(--border-color)] bg-black/10 rounded-lg flex flex-col items-center justify-center p-8 text-center text-gray-500 min-h-[300px]">
                    <Sparkles size={36} className="text-[#00E5FF]/20 mb-3 animate-pulse" />
                    <span className="font-display font-bold text-xs uppercase tracking-widest text-white/60 mb-1">
                      Algorithmic Sandbox Ready
                    </span>
                    <span className="text-[10px] max-w-sm leading-relaxed">
                      Select your historical backtesting parameters and run a chronological trade execution simulation using Thorix's multi-stage rejections and Confluence IQ models.
                    </span>
                  </div>
                )}

                {backtestLoading && (
                  <div className="flex-1 border border-[var(--border-color)] bg-black/10 rounded-lg flex flex-col items-center justify-center p-8 text-center text-gray-500 min-h-[300px]">
                    <div className="w-8 h-8 border-3 border-t-transparent border-[#00f0ff] rounded-full animate-spin mb-4" />
                    <span className="font-display font-bold text-xs uppercase tracking-widest text-[#00f0ff] mb-1 animate-pulse">
                      Running Quantitative Simulator
                    </span>
                    <span className="text-[10px]">
                      Fetching historical ticks, evaluating structures, scanning blocks, and auditing drawdown risk rules...
                    </span>
                  </div>
                )}

                {backtestResults && (
                  <>
                    {/* Performance Summary Metrics Grid */}
                    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
                      <div className="bg-black/35 border border-[var(--border-color)] rounded-lg p-3.5 flex flex-col justify-between">
                        <span className="text-gray-500 uppercase text-[9px]">Net Profit</span>
                        <span className={`text-xl font-bold font-display tracking-wide block mt-1.5 ${
                          backtestResults.stats.netProfit >= 0 ? 'text-[#10b981]' : 'text-[#ef4444]'
                        }`}>
                          {backtestResults.stats.netProfit >= 0 ? '+' : ''}${backtestResults.stats.netProfit.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </span>
                        <span className="text-[8px] text-gray-500 mt-2 block">2% balance compounding risk</span>
                      </div>
                      
                      <div className="bg-black/35 border border-[var(--border-color)] rounded-lg p-3.5 flex flex-col justify-between">
                        <span className="text-gray-500 uppercase text-[9px]">Win Rate</span>
                        <span className="text-xl font-bold font-display text-[#10b981] tracking-wide block mt-1.5">
                          {backtestResults.stats.winRate}%
                        </span>
                        <span className="text-[8px] text-gray-500 mt-2 block">
                          {backtestResults.stats.wins} wins / {backtestResults.stats.losses} losses
                        </span>
                      </div>

                      <div className="bg-black/35 border border-[var(--border-color)] rounded-lg p-3.5 flex flex-col justify-between">
                        <span className="text-gray-500 uppercase text-[9px]">Profit Factor</span>
                        <span className="text-xl font-bold font-display text-white/95 tracking-wide block mt-1.5">
                          {backtestResults.stats.profitFactor}
                        </span>
                        <span className="text-[8px] text-gray-500 mt-2 block">Gross profit vs loss ratio</span>
                      </div>

                      <div className="bg-black/35 border border-[var(--border-color)] rounded-lg p-3.5 flex flex-col justify-between">
                        <span className="text-gray-500 uppercase text-[9px]">Max Drawdown</span>
                        <span className="text-xl font-bold font-display text-[#f59e0b] tracking-wide block mt-1.5">
                          {backtestResults.stats.maxDrawdownPct}%
                        </span>
                        <span className="text-[8px] text-gray-500 mt-2 block">Peak-to-trough capital decline</span>
                      </div>

                      <div className="bg-black/35 border border-[var(--border-color)] rounded-lg p-3.5 flex flex-col justify-between col-span-2 lg:col-span-1">
                        <span className="text-gray-500 uppercase text-[9px]">Rounds Executed</span>
                        <span className="text-xl font-bold font-display text-[#00E5FF] tracking-wide block mt-1.5">
                          {backtestResults.stats.totalTrades}
                        </span>
                        <span className="text-[8px] text-gray-500 mt-2 block">
                          Scanned {backtestResults.candlesCount} candle rounds {backtestResults.isMock ? '(Simulated Feed)' : '(Live Feed)'}
                        </span>
                      </div>
                    </div>

                    {/* Neon Equity Curve Graph Container */}
                    <div className="bg-black/35 border border-[var(--border-color)] rounded-lg p-4 flex flex-col gap-2.5">
                      <span className="text-gray-400 uppercase text-[9px] font-bold tracking-widest block border-b border-white/5 pb-2">
                        Equity Growth Curve
                      </span>
                      <div className="w-full h-44 relative">
                        {/* Dynamic SVG Drawing for Equity Line */}
                        {(() => {
                          const curve = backtestResults.equityCurve || [];
                          if (curve.length === 0) return null;
                          const balances = curve.map((d: any) => d.balance);
                          const minBal = Math.min(...balances, 10000) * 0.95;
                          const maxBal = Math.max(...balances, 10000) * 1.05;
                          const balRange = maxBal - minBal || 1;

                          const width = 800;
                          const height = 160;
                          const points = curve.map((d: any, idx: number) => {
                            const x = (idx / (curve.length - 1 || 1)) * width;
                            const y = height - ((d.balance - minBal) / balRange) * height;
                            return `${x},${y}`;
                          });

                          const pathData = points.length > 0 ? `M ${points.join(' L ')}` : '';
                          const fillPathData = points.length > 0 
                            ? `${pathData} L ${width},${height} L 0,${height} Z` 
                            : '';

                          return (
                            <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full overflow-visible" preserveAspectRatio="none">
                              <defs>
                                <linearGradient id="equityGradient" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="#00E5FF" stopOpacity="0.25" />
                                  <stop offset="100%" stopColor="#00E5FF" stopOpacity="0.0" />
                                </linearGradient>
                                <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
                                  <feGaussianBlur stdDeviation="3" result="blur" />
                                  <feComposite in="SourceGraphic" in2="blur" operator="over" />
                                </filter>
                              </defs>
                              
                              {/* Horizontal Gridlines */}
                              {[0.25, 0.5, 0.75].map((pct, gIdx) => (
                                <line
                                  key={gIdx}
                                  x1="0"
                                  y1={height * pct}
                                  x2={width}
                                  y2={height * pct}
                                  stroke="rgba(255,255,255,0.04)"
                                  strokeWidth="1"
                                  strokeDasharray="4 4"
                                />
                              ))}

                              {/* Base Balance indicator */}
                              <line
                                x1="0"
                                y1={height - ((10000 - minBal) / balRange) * height}
                                x2={width}
                                y2={height - ((10000 - minBal) / balRange) * height}
                                stroke="rgba(255,255,255,0.15)"
                                strokeWidth="1.5"
                                strokeDasharray="3 3"
                              />

                              {/* Gradient Area Fill */}
                              {fillPathData && (
                                <path d={fillPathData} fill="url(#equityGradient)" />
                              )}

                              {/* Color Line Path with Neon Glow filter */}
                              {pathData && (
                                <path
                                  d={pathData}
                                  fill="none"
                                  stroke="#00E5FF"
                                  strokeWidth="2.5"
                                  filter="url(#glow)"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              )}
                            </svg>
                          );
                        })()}
                      </div>
                      <div className="flex justify-between text-[8px] text-gray-500 font-mono mt-1 border-t border-white/5 pt-1.5">
                        <span>Start balance: $10,000.00</span>
                        <span>Latest balance: ${backtestResults.stats.endingBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                      </div>
                    </div>

                    {/* Trade Simulation Ledger */}
                    <div className="bg-black/35 border border-[var(--border-color)] rounded-lg p-4 flex flex-col gap-2 flex-1 min-h-[220px]">
                      <span className="text-gray-400 uppercase text-[9px] font-bold tracking-widest block border-b border-white/5 pb-2">
                        Execution Ledger ({backtestResults.trades.length} Positions)
                      </span>
                      <div className="flex-1 overflow-y-auto custom-scrollbar max-h-[280px] select-none pr-0.5">
                        {backtestResults.trades.length === 0 ? (
                          <div className="text-center text-gray-500 italic py-8 text-[10px]">
                            No trades executed under current parameters. Try lowering the confidence threshold.
                          </div>
                        ) : (
                          <table className="w-full text-left font-mono text-[10px]">
                            <thead>
                              <tr className="text-gray-500 border-b border-white/5 uppercase tracking-wider text-[8px]">
                                <th className="py-2">Setup ID</th>
                                <th className="py-2">Type</th>
                                <th className="py-2">Strategy</th>
                                <th className="py-2">Entry Price</th>
                                <th className="py-2">Exit Price</th>
                                <th className="py-2">R:R</th>
                                <th className="py-2">Score</th>
                                <th className="py-2 text-right">Result PnL</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-white/[0.03]">
                              {backtestResults.trades.map((t: any) => (
                                <tr key={t.id} className="hover:bg-white/[0.02] transition-colors">
                                  <td className="py-1.5 text-gray-400 font-bold">{t.id}</td>
                                  <td className="py-1.5">
                                    <span className={`font-bold ${t.type === 'BUY' ? 'text-[#10b981]' : 'text-[#ef4444]'}`}>
                                      {t.type}
                                    </span>
                                  </td>
                                  <td className="py-1.5 text-white/80">{t.strategy}</td>
                                  <td className="py-1.5">{t.entryPrice.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                                  <td className="py-1.5">{t.exitPrice ? t.exitPrice.toLocaleString('en-US', { minimumFractionDigits: 2 }) : '—'}</td>
                                  <td className="py-1.5 text-[#00E5FF]">1:{t.rrRatio.toFixed(1)}</td>
                                  <td className="py-1.5 text-gray-300">{t.confluenceScore}%</td>
                                  <td className={`py-1.5 text-right font-bold ${
                                    t.status === 'WIN' ? 'text-[#10b981]' :
                                    t.status === 'LOSS' ? 'text-[#ef4444]' : 'text-gray-400'
                                  }`}>
                                    {t.status === 'WIN' ? '+' : ''}
                                    {t.status === 'OPEN' ? '$0.00' : `$${t.profit.toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
          </div>
        )}
      </footer>
      </div>

      {/* ============================================================ */}
      {/*  TRADE EXECUTION MODAL                                       */}
      {/* ============================================================ */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fade-in">
          <div
            className={`w-full max-w-md p-6 rounded-xl border relative overflow-hidden shadow-2xl ${
              theme === 'light' ? 'border-[var(--border-color)]' : 'border-[rgba(0,229,255,0.25)]'
            }`}
            style={{
              background: theme === 'light' ? 'var(--bg-secondary)' : 'rgba(10, 26, 36, 0.98)',
              boxShadow: theme === 'light' ? '0 8px 32px rgba(0, 0, 0, 0.1)' : '0 0 50px rgba(0, 229, 255, 0.15)',
            }}
          >
            {/* Background scanner lines */}
            <div className="absolute inset-0 pointer-events-none bg-scanlines opacity-5" />

            <div className="flex items-center justify-between mb-4 border-b border-[var(--border-color)] pb-3">
              <div className="flex items-center gap-2">
                <Sliders size={18} className="text-[#00E5FF]" />
                <h3 className="font-[Rajdhani,sans-serif] text-lg font-bold text-[var(--text-primary)] uppercase tracking-wider">
                  Execute Order Ticket
                </h3>
              </div>
              <button
                onClick={() => setShowConfirmModal(false)}
                className="text-gray-500 hover:text-[var(--text-primary)] transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {executionResult ? (
              <div className="space-y-4 py-3">
                <div className="rounded-lg bg-green-500/10 border border-green-500/30 p-3 text-center">
                  <CheckCircle size={32} className="text-[#00c87a] mx-auto mb-2 animate-bounce" />
                  <h4 className="font-bold text-white text-sm mb-1 uppercase tracking-wider">Contract Placed Successfully!</h4>
                  <p className="text-xs text-gray-400 font-mono">Upstream purchase confirmed on Deriv Server.</p>
                </div>

                <div className="space-y-1.5 text-xs font-mono bg-black/40 p-3 rounded border border-white/5">
                  <div className="flex justify-between">
                    <span className="text-gray-500">Contract ID:</span>
                    <span className="text-[#00E5FF] font-bold">{executionResult.contractId}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Transaction ID:</span>
                    <span className="text-white/80">{executionResult.transactionId}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Instrument:</span>
                    <span className="text-white">{executionResult.instrument}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Type / Direction:</span>
                    <span
                      className="font-bold"
                      style={{ color: executionResult.direction === 'BUY' ? '#00c87a' : '#ff3d5a' }}
                    >
                      {executionResult.direction === 'BUY' ? 'CALL / RISE' : 'PUT / FALL'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Stake Amount:</span>
                    <span className="text-white">${executionResult.amount} USD</span>
                  </div>
                </div>

                <div className="pt-4 flex justify-end">
                  <button
                    onClick={() => setShowConfirmModal(false)}
                    className="px-6 py-2 bg-[#00E5FF] hover:bg-[#00E5FF]/85 text-[#040c14] rounded text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-all"
                  >
                    Dismiss Ticket
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4 text-xs font-mono">
                  <div className="bg-white/2 p-2.5 rounded border border-white/5">
                    <span className="text-gray-500 block text-[9px] uppercase tracking-wider mb-0.5">Asset</span>
                    <span className="text-white font-bold">{activeInstLabel}</span>
                  </div>
                  <div className="bg-white/2 p-2.5 rounded border border-white/5">
                    <span className="text-gray-500 block text-[9px] uppercase tracking-wider mb-0.5">Direction</span>
                    <span
                      className="font-bold uppercase"
                      style={{ color: modalDirection === 'BUY' ? '#00c87a' : '#ff3d5a' }}
                    >
                      {modalDirection === 'BUY' ? 'CALL / RISE' : 'PUT / FALL'}
                    </span>
                  </div>
                </div>

                {/* Amount input */}
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-[#00E5FF]/60 mb-1.5 font-mono">
                    Stake Amount (USD)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 font-mono text-sm">$</span>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={modalStake}
                      onChange={(e) => setModalStake(Math.max(1, parseFloat(e.target.value) || 1))}
                      className="w-full bg-white/2 border border-white/10 rounded px-8 py-2 text-sm text-white font-mono outline-none focus:border-[#00E5FF] transition-all"
                    />
                  </div>
                </div>

                {/* Duration select */}
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-[#00E5FF]/60 mb-1.5 font-mono">
                    Contract Duration
                  </label>
                  <select
                    value={modalDuration}
                    onChange={(e) => setModalDuration(e.target.value)}
                    className="w-full bg-[#040c14] border border-white/10 rounded px-3 py-2 text-sm text-white font-mono outline-none focus:border-[#00E5FF] transition-all"
                  >
                    <option value="1t">1 Tick</option>
                    <option value="5t">5 Ticks</option>
                    <option value="1m">1 Minute</option>
                    <option value="5m">5 Minutes</option>
                    <option value="15m">15 Minutes</option>
                    <option value="1h">1 Hour</option>
                  </select>
                </div>

                {/* Potential profit preview */}
                <div
                  className="rounded-lg border p-3"
                  style={{
                    background: 'rgba(0, 200, 122, 0.04)',
                    borderColor: 'rgba(0, 200, 122, 0.1)',
                  }}
                >
                  <div className="flex justify-between items-center text-xs font-mono">
                    <span className="text-gray-500">Estimated Return:</span>
                    <span className="text-[#00c87a] font-bold">+95.0%</span>
                  </div>
                  <div className="flex justify-between items-center text-xs font-mono mt-1 border-t border-[#0a1a24] pt-1.5">
                    <span className="text-gray-500 font-bold">Potential Profit:</span>
                    <span className="text-[#00c87a] font-bold text-sm">+${(modalStake * 0.95).toFixed(2)} USD</span>
                  </div>
                </div>

                {/* Confirm Buttons */}
                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowConfirmModal(false)}
                    className="px-4 py-2 text-xs font-[Rajdhani,sans-serif] font-bold text-white/60 hover:text-white uppercase tracking-wider transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmTrade}
                    className="px-6 py-2 bg-[#00c87a] hover:bg-[#00c87a]/85 text-white rounded text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-all"
                    style={{ boxShadow: '0 0 15px rgba(0, 200, 122, 0.25)' }}
                  >
                    Confirm Trade
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/*  TOKEN SETTINGS MODAL                                        */}
      {/* ============================================================ */}
      <BrokerModal isOpen={showTokenModal} onClose={() => setShowTokenModal(false)} />

      {/* ============================================================ */}
      {/*  IN-APP TOAST NOTIFICATIONS                                  */}
      {/* ============================================================ */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
        {toasts.map((toast) => {
          const isBuy = toast.direction === 'BUY';
          const glowColor = isBuy ? 'rgba(16, 185, 129, 0.3)' : 'rgba(239, 68, 68, 0.3)';
          const borderColor = isBuy ? 'rgba(16, 185, 129, 0.4)' : 'rgba(239, 68, 68, 0.4)';
          const tagColor = isBuy ? 'text-[#10b981] bg-[#10b981]/10' : 'text-[#ef4444] bg-[#ef4444]/10';

          return (
            <div
              key={toast.id}
              onClick={() => {
                if (toast.type === 'signal') {
                  setActiveInstrument(toast.instrument);
                  const stratShort = STRATEGIES_LIST.find(s => s.name === toast.strategy || s.shortcode === toast.strategy || s.id === toast.strategy)?.shortcode || 'ALL';
                  setActiveStrategy(stratShort);
                } else if (toast.type === 'price_alert' || toast.type === 'trade_success') {
                  setActiveInstrument(toast.instrument);
                }
                setToasts((prev) => prev.filter((t) => t.id !== toast.id));
              }}
              className="pointer-events-auto cursor-pointer rounded-lg border p-3 bg-[#090918]/95 text-white shadow-lg flex flex-col gap-1.5 animate-slide-in transition-all duration-300 hover:scale-[1.02] backdrop-blur-md"
              style={{
                borderColor: toast.type === 'price_alert' ? 'rgba(245, 158, 11, 0.4)' : toast.type === 'trade_success' ? 'rgba(0, 240, 255, 0.4)' : borderColor,
                boxShadow: `0 0 15px ${toast.type === 'price_alert' ? 'rgba(245, 158, 11, 0.2)' : toast.type === 'trade_success' ? 'rgba(0, 240, 255, 0.2)' : glowColor}`,
              }}
            >
              {toast.type === 'price_alert' ? (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-amber-500 flex items-center gap-1 font-display uppercase tracking-wider">
                      🔔 PRICE ALERT TRIGGERED
                    </span>
                    <span className="text-[8px] text-gray-500 font-mono">JUST NOW</span>
                  </div>
                  <p className="text-[10px] text-gray-300 leading-normal">
                    <strong className="text-white">{toast.instrument}</strong> crossed{' '}
                    <span className={toast.direction === 'above' ? 'text-[#10b981]' : 'text-[#ef4444]'}>
                      {toast.direction === 'above' ? 'ABOVE' : 'BELOW'}
                    </span>{' '}
                    target price <strong className="text-white">{toast.price.toFixed(pricePrecision)}</strong>
                  </p>
                  <div className="text-[9px] text-gray-500 font-mono mt-0.5">
                    Triggered at: {toast.currentPrice.toFixed(pricePrecision)}
                  </div>
                </div>
              ) : toast.type === 'trade_success' ? (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-[#00f0ff] flex items-center gap-1 font-display uppercase tracking-wider">
                      ⚡ ORDER PLACED
                    </span>
                    <span className="text-[8px] text-gray-500 font-mono">JUST NOW</span>
                  </div>
                  <p className="text-[10px] text-gray-300 leading-normal">
                    Successfully opened <strong className="text-white">{toast.direction}</strong> position on <strong className="text-white">{toast.instrument}</strong> for <strong className="text-white">${toast.amount}</strong>.
                  </p>
                  <div className="text-[9px] text-gray-500 font-mono mt-0.5">
                    Contract ID: {toast.contractId}
                  </div>
                </div>
              ) : toast.type === 'mt5_success' ? (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-purple-400 flex items-center gap-1 font-display uppercase tracking-wider">
                      🌐 MT5 BRIDGE ORDER
                    </span>
                    <span className="text-[8px] text-gray-500 font-mono">JUST NOW</span>
                  </div>
                  <p className="text-[10px] text-gray-300 leading-normal">
                    {toast.message}
                  </p>
                  <div className="text-[9px] text-gray-500 font-mono mt-0.5">
                    Ticket: {toast.ticket} | Vol: {toast.volume} | SL: {toast.sl} | TP: {toast.tp}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-[#00E5FF] font-display uppercase tracking-wider">
                      🚀 NEW SIGNAL DETECTED
                    </span>
                    <span className={`text-[9px] font-mono font-bold rounded px-1.5 py-0.25 ${tagColor}`}>
                      {toast.direction}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[9.5px] font-mono mt-0.5">
                    <div>
                      <span className="text-gray-500">Asset:</span> <strong className="text-white">{toast.instrument}</strong>
                    </div>
                    <div>
                      <span className="text-gray-500">Entry:</span> <strong className="text-white">{toast.entry}</strong>
                    </div>
                    <div className="col-span-2">
                      <span className="text-gray-500">Strategy:</span> <span className="text-white/80">{toast.strategy}</span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-white/5 pt-1.5 mt-1">
                    <span className="text-[8.5px] text-gray-500 uppercase tracking-wider font-mono">
                      Tier: <strong className="text-white/90">{toast.tier}</strong>
                    </span>
                    <span className="text-[8.5px] text-gray-400 font-mono font-bold">
                      Score: {toast.score}/100
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* ============================================================ */}
      {/*  KEYBOARD SHORTCUTS REFERENCE MODAL                          */}
      {/* ============================================================ */}
      {showShortcutsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fade-in">
          <div
            className="w-full max-w-md p-6 rounded-xl border border-[rgba(0,229,255,0.25)] shadow-2xl relative"
            style={{
              background: 'rgba(10, 26, 36, 0.98)',
              boxShadow: '0 0 50px rgba(0, 229, 255, 0.15)',
            }}
          >
            <div className="flex items-center justify-between mb-4 border-b border-[#0a1a24] pb-3">
              <div className="flex items-center gap-2">
                <HelpCircle size={18} className="text-[#00E5FF]" />
                <h3 className="font-[Rajdhani,sans-serif] text-lg font-bold text-white uppercase tracking-wider">
                  Keyboard Shortcuts Reference
                </h3>
              </div>
              <button
                onClick={() => setShowShortcutsModal(false)}
                className="text-gray-500 hover:text-white transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3.5 text-xs font-mono text-gray-300">
              <div className="flex justify-between items-center py-1.5 border-b border-[#0a1a24]">
                <span>Close Latest Contract</span>
                <kbd className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-white font-bold text-[10px]">C</kbd>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-[#0a1a24]">
                <span>Select Strategy (1-4)</span>
                <div className="flex gap-1">
                  <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-white font-bold text-[10px]">1</kbd>
                  <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-white font-bold text-[10px]">2</kbd>
                  <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-white font-bold text-[10px]">3</kbd>
                  <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-white font-bold text-[10px]">4</kbd>
                </div>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-[#0a1a24]">
                <span>Toggle Mute Audio</span>
                <kbd className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-white font-bold text-[10px]">M</kbd>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-[#0a1a24]">
                <span>Trigger AI Briefing scan</span>
                <kbd className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-white font-bold text-[10px]">R</kbd>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-[#0a1a24]">
                <span>Toggle Right HUD Sidebar</span>
                <kbd className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-white font-bold text-[10px]">Alt + R</kbd>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-[#0a1a24]">
                <span>Toggle Bottom Logs Panel</span>
                <kbd className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-white font-bold text-[10px]">Alt + B</kbd>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-[#0a1a24]">
                <span>Chart Zoom In / Out</span>
                <div className="flex gap-1">
                  <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-white font-bold text-[10px]">+</kbd>
                  <kbd className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-white font-bold text-[10px]">-</kbd>
                </div>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-[#0a1a24]">
                <span>Fit Chart Content</span>
                <kbd className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-white font-bold text-[10px]">F</kbd>
              </div>
              <div className="flex justify-between items-center py-1.5">
                <span>Toggle Shortcuts Legend</span>
                <kbd className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-white font-bold text-[10px]">?</kbd>
              </div>
            </div>

            <div className="pt-4 flex justify-end">
              <button
                onClick={() => setShowShortcutsModal(false)}
                className="px-5 py-1.5 bg-[#00E5FF]/20 border border-[#00E5FF]/40 text-[#00E5FF] hover:text-white rounded text-xs font-[Rajdhani,sans-serif] font-bold uppercase tracking-wider transition-all"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/*  "CONNECTING TO MARKETS..." INITIAL LOAD OVERLAY             */}
      {/* ============================================================ */}
      {isConnectingOverlay && (
        <div className="fixed inset-0 z-[100] bg-[var(--bg-primary)] flex flex-col items-center justify-center font-mono text-[#00E5FF]">
          <div className="absolute inset-0 bg-scanlines opacity-20 pointer-events-none" />
          <div className="w-64 h-64 border border-[#00E5FF]/30 rounded-full flex items-center justify-center relative overflow-hidden mb-6">
            <div className="absolute inset-0 bg-gradient-to-tr from-[#00E5FF]/20 to-transparent rounded-full animate-spin" style={{ animationDuration: '3s' }} />
            <div className="w-4 h-4 rounded-full bg-[#00E5FF] animate-ping" />
          </div>
          <h2 className="text-sm font-bold tracking-[0.25em] mb-2 uppercase animate-pulse">
            CONNECTING TO MARKETS...
          </h2>
          <p className="text-[10px] text-gray-500 tracking-wider">
            INITIALIZING FEED SOCKET & HANDSHAKE
          </p>
        </div>
      )}

      {/* ============================================================ */}
      {/*  Inline CSS & Animations                                      */}
      {/* ============================================================ */}
      <style jsx global>{`
        @keyframes slide-in {
          0% {
            transform: translateX(40px);
            opacity: 0;
          }
          100% {
            transform: translateX(0);
            opacity: 1;
          }
        }

        @keyframes pulse-scale {
          0%, 100% {
            transform: scale(1);
            opacity: 1;
          }
          50% {
            transform: scale(1.15);
            opacity: 0.7;
          }
        }

        @keyframes fade-in {
          from {
            opacity: 0;
          }
          to {
            opacity: 1;
          }
        }

        .animate-slide-in {
          animation: slide-in 0.5s ease-out;
        }

        .animate-pulse-arrow {
          animation: pulse-scale 1.5s infinite ease-in-out;
        }

        .animate-fade-in {
          animation: fade-in 0.2s ease-out;
        }

        .bg-scanlines {
          background: linear-gradient(
            rgba(18, 16, 16, 0) 50%,
            rgba(0, 0, 0, 0.25) 50%
          );
          background-size: 100% 4px;
        }

        /* Custom scrollbars */
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
          height: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: rgba(4, 12, 20, 0.5);
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(0, 229, 255, 0.15);
          border-radius: 3px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: rgba(0, 229, 255, 0.3);
        }

        @media (max-width: 767px) {
          .workspace-grid {
            flex-direction: column !important;
            height: 100% !important;
            overflow: hidden !important;
          }
          .chart-column {
            width: 100% !important;
            flex: 1 1 auto !important;
            min-height: 0 !important;
          }
          .chart-container {
            height: 100% !important;
            min-height: 0 !important;
            flex: 1 1 auto !important;
          }
          .bottom-panel {
            width: 100% !important;
            flex: none !important;
          }
          .hud-sidebar {
            position: absolute !important;
            right: 0 !important;
            top: 0 !important;
            bottom: 0 !important;
            height: 100% !important;
            z-index: 40 !important;
            box-shadow: -10px 0 30px rgba(0, 0, 0, 0.5) !important;
          }
        }
      `}</style>
    </div>
  );
}
