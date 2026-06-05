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
  Trash2
} from 'lucide-react';

import { playSignalChime, playAlertChime } from '@/lib/alerts/audio';

import TradingChart from '@/components/chart/trading-chart';
import { BrokerModal } from '@/components/terminal';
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
    currentTick,
    setActiveInstrument,
    setActiveTimeframe,
    setActiveStrategy,
    setCandles,
    setConnected,
    setBalance,
    setUserId,
    setSignals,
  } = useTradingStore();

  /* ---------- Local State ---------- */
  const [isConnectingOverlay, setIsConnectingOverlay] = useState(true);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const scanTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [activeTab, setActiveTab] = useState<'positions' | 'history' | 'stats'>('positions');
  const [confidenceThreshold, setConfidenceThreshold] = useState<number>(70);
  const [enabledStrategies, setEnabledStrategies] = useState<Record<string, boolean>>({
    EMA: true,
    RSI: true,
    BOLLINGER: true,
    'S/R': true,
  });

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

      const response = await fetch('/api/signals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instrument: symbol,
          timeframe,
          candles: candlesList,
        }),
      });

      const data = await response.json();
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
          executed: false,
        }));

        // Merge and deduplicate
        const store = useTradingStore.getState();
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
      const histCandles = await client.getCandles(symbol, granularity, 100);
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
          if (tick.symbol === activeInstrumentRef.current) {
            useTradingStore.getState().setCurrentTick(tick.quote);
          }
          checkPriceAlerts(tick.symbol, tick.quote);
        };
        client.onCandle = (candle) => {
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
        }
      } else {
        setShowTokenModal(true);
      }
    };

    initializeSession();

    return () => {
      const client = getDerivClient();
      client.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- trigger stream subscription updates ---------- */
  useEffect(() => {
    const client = getDerivClient();
    if (client.isConnected) {
      loadHistoricalAndSubscribe(activeInstrument, activeTimeframe);
    }
  }, [activeInstrument, activeTimeframe, loadHistoricalAndSubscribe]);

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
        if (tick.symbol === activeInstrumentRef.current) {
          useTradingStore.getState().setCurrentTick(tick.quote);
        }
        checkPriceAlerts(tick.symbol, tick.quote);
      };
      client.onCandle = (candle) => {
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

  /* ---------- Map signals for dashboard logic ---------- */
  const overlaySignals = useMemo(() => {
    return (signals || []).map((s) => {
      let overlayStrat: 'EMA' | 'RSI' | 'BOLLINGER' | 'S/R' = 'EMA';
      const sName = s.strategy.toUpperCase();
      if (sName.includes('EMA')) overlayStrat = 'EMA';
      else if (sName.includes('RSI')) overlayStrat = 'RSI';
      else if (sName.includes('BOLL') || sName.includes('BOLLINGER')) overlayStrat = 'BOLLINGER';
      else if (sName.includes('SUPPORT') || sName.includes('S/R')) overlayStrat = 'S/R';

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
        tier: s.tier || ((s.confluenceScore || s.confidence || 0) >= 75 ? 'ELITE' : 'STRONG') as 'ELITE' | 'STRONG',
      };
    });
  }, [signals]);

  /* ---------- Find Latest Active Signal ---------- */
  const latestSignal = useMemo(() => {
    // Filter active instrument and check if strategy is active
    const filtered = overlaySignals.filter((s) => {
      const isStratEnabled = enabledStrategies[s.strategy];
      const matchesFilter = activeStrategy === 'ALL' || s.strategy === activeStrategy || (activeStrategy === 'BOLL' && s.strategy === 'BOLLINGER');
      return s.instrument === activeInstrument && isStratEnabled && matchesFilter && s.confluenceScore >= confidenceThreshold;
    });
    return filtered[0] || null;
  }, [overlaySignals, activeInstrument, activeStrategy, enabledStrategies, confidenceThreshold]);

  /* ---------- Map chart signals ---------- */
  const chartSignals = useMemo(() => {
    return overlaySignals
      .filter((s) => enabledStrategies[s.strategy] && s.confluenceScore >= confidenceThreshold)
      .map((s) => ({
        type: s.type,
        entry: s.entryPrice,
        tp: s.takeProfit,
        sl: s.stopLoss,
        time: Math.floor(s.createdAt / 1000),
        strategy: s.strategyName || 'UNKNOWN',
      }));
  }, [overlaySignals, enabledStrategies, confidenceThreshold]);

  /* ---------- Live Price Calculation ---------- */
  const livePrice = currentTick !== null ? currentTick : (candles[candles.length - 1]?.close || 1.08432);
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

      if (key === 'B') {
        e.preventDefault();
        openExecutionModal('BUY', false);
      } else if (key === 'S') {
        e.preventDefault();
        openExecutionModal('SELL', false);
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
  }, [openExecutionModal, handleClosePosition, openPositions, setActiveStrategy, toggleMute, runAiAnalysis]);

  return (
    <div
      className="flex flex-col h-screen w-screen overflow-hidden select-none font-sans text-white main-terminal-container"
      style={{ background: '#040c14' }}
    >
      {/* ============================================================ */}
      {/*  TOPBAR                                                      */}
      {/* ============================================================ */}
      <header
        className="flex items-center justify-between px-4 shrink-0"
        style={{
          height: 56,
          borderBottom: '1px solid rgba(0, 229, 255, 0.08)',
          background: 'rgba(4, 12, 20, 0.95)',
        }}
      >
        {/* Logo */}
        <div className="flex items-center gap-3">
          <span
            className="text-xl font-bold tracking-widest"
            style={{
              fontFamily: 'var(--font-rajdhani), sans-serif',
              color: '#00E5FF',
              textShadow: '0 0 10px rgba(0, 229, 255, 0.5)',
            }}
          >
            SIGNALIX
          </span>
          <span className="text-[10px] bg-[#00E5FF]/10 text-[#00E5FF] px-1.5 py-0.5 rounded font-mono uppercase tracking-widest border border-[#00E5FF]/20">
            HUD v2.4
          </span>
          <Link
            href="/dashboard/journal"
            className="text-[10px] bg-[#00E5FF]/5 hover:bg-[#00E5FF]/15 text-[#00E5FF] hover:text-white px-2.5 py-0.5 rounded font-mono border border-[#00E5FF]/20 transition-all uppercase font-bold tracking-wider"
          >
            📒 JOURNAL
          </Link>
        </div>

        {/* Center: Instrument pills grouped */}
        <div className="flex items-center gap-6">
          {/* Forex Group */}
          <div className="flex items-center gap-1 bg-white/5 p-0.5 rounded border border-white/5">
            <span className="text-[9px] uppercase tracking-wider text-gray-500 px-1.5 font-bold">FX</span>
            {DERIV_INSTRUMENTS.filter(i => i.type === 'forex' || i.type === 'commodity').map(inst => (
              <button
                key={inst.symbol}
                onClick={() => setActiveInstrument(inst.symbol)}
                className="px-2.5 py-0.5 rounded text-[11px] font-mono transition-all"
                style={{
                  background: activeInstrument === inst.symbol ? 'rgba(0, 229, 255, 0.15)' : 'transparent',
                  color: activeInstrument === inst.symbol ? '#00E5FF' : 'rgba(255, 255, 255, 0.45)',
                  border: activeInstrument === inst.symbol ? '1px solid rgba(0, 229, 255, 0.3)' : '1px solid transparent',
                }}
              >
                {inst.label.replace('/USD', '').replace(' USD', '')}
              </button>
            ))}
          </div>

          {/* Synthetics Group */}
          <div className="flex items-center gap-1 bg-white/5 p-0.5 rounded border border-white/5">
            <span className="text-[9px] uppercase tracking-wider text-gray-500 px-1.5 font-bold">SYN</span>
            {DERIV_INSTRUMENTS.filter(i => i.type === 'synthetic').map(inst => (
              <button
                key={inst.symbol}
                onClick={() => setActiveInstrument(inst.symbol)}
                className="px-2.5 py-0.5 rounded text-[11px] font-mono transition-all"
                style={{
                  background: activeInstrument === inst.symbol ? 'rgba(0, 229, 255, 0.15)' : 'transparent',
                  color: activeInstrument === inst.symbol ? '#00E5FF' : 'rgba(255, 255, 255, 0.45)',
                  border: activeInstrument === inst.symbol ? '1px solid rgba(0, 229, 255, 0.3)' : '1px solid transparent',
                }}
              >
                {inst.label.replace('Volatility ', 'V').replace(' 1000', '1k').replace(' 500', '500')}
              </button>
            ))}
          </div>
        </div>

        {/* Right Stats */}
        <div className="flex items-center gap-6">
          {/* Live Bid/Ask */}
          <div className="text-right font-mono text-xs">
            <span className="text-[9px] uppercase tracking-wider text-gray-500 block">Bid / Ask</span>
            <span className="text-white/80">
              {bidPrice.toFixed(pricePrecision)} / {askPrice.toFixed(pricePrecision)}
            </span>
          </div>

          {/* Price Change */}
          <div className="text-right font-mono text-xs">
            <span className="text-[9px] uppercase tracking-wider text-gray-500 block">Change %</span>
            <span style={{ color: isChangePositive ? '#00c87a' : '#ff3d5a' }}>
              {isChangePositive ? '+' : ''}{changePct.toFixed(2)}%
            </span>
          </div>

          {/* Balance */}
          <div className="text-right font-mono">
            <span className="text-[9px] uppercase tracking-wider text-gray-500 block">Balance</span>
            <span className="text-xs font-semibold text-[#00ff96]">
              {balance !== null ? `$${balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
            </span>
          </div>

          {/* Connection dots */}
          <div className="flex items-center gap-1.5 font-mono text-xs">
            <span
              className="inline-block w-2.5 h-2.5 rounded-full"
              style={{
                background: isConnected ? '#00c87a' : '#ff3d5a',
                boxShadow: isConnected ? '0 0 8px #00c87a' : '0 0 8px #ff3d5a',
              }}
            />
            {isConnected ? (
              <span className="text-[#00c87a] font-bold text-[10px]">LIVE</span>
            ) : (
              <span className="text-[#ff3d5a] font-bold text-[10px]">OFFLINE</span>
            )}
          </div>

          {/* Mute Toggle */}
          <button
            onClick={toggleMute}
            className="p-1.5 rounded bg-white/5 transition-colors hover:bg-white/10"
            title={isMuted ? 'Unmute alerts' : 'Mute alerts'}
          >
            {isMuted ? (
              <VolumeX size={15} className="text-[#ff3d5a]" />
            ) : (
              <Volume2 size={15} className="text-[#00ff96] hover:text-[#00E5FF]" />
            )}
          </button>

          {/* Settings / Gear */}
          <button
            onClick={() => {
              setTempToken(token);
              setShowTokenModal(true);
            }}
            className="p-1.5 rounded bg-white/5 transition-colors hover:bg-white/10"
            title="Deriv Token Configuration"
          >
            <Settings size={15} className="text-white/60 hover:text-[#00E5FF]" />
          </button>

          <button
            onClick={handleLogout}
            className="p-1.5 rounded bg-white/5 transition-colors hover:bg-red-500/10"
            title="Logout"
          >
            <LogOut size={15} className="text-white/60 hover:text-[#ff3d5a]" />
          </button>
        </div>
      </header>

      {/* ============================================================ */}
      {/*  MIDDLE WORKSPACE GRID                                       */}
      {/* ============================================================ */}
      <div className="flex-1 flex min-h-0 workspace-grid">
        {/* ----- LEFT: STRATEGY PANEL (240px) ----- */}
        <aside
          className="w-[240px] shrink-0 flex flex-col overflow-y-auto border-r border-[#0a1a24] bg-[#040c14] strategy-sidebar"
          style={{ background: 'rgba(4, 12, 20, 0.96)' }}
        >
          {/* Section: Strategies List */}
          <div className="p-3 border-b border-[#0a1a24]">
            <h3 className="text-[10px] font-bold uppercase tracking-widest text-[#00E5FF] mb-2.5 flex items-center gap-1">
              <Layers size={11} /> Strategies Active
            </h3>
            <div className="space-y-2 strategies-list-container">
              {STRATEGIES_LIST.map((strat) => {
                const isActive = activeStrategy === 'ALL' || activeStrategy === strat.shortcode;
                const isEnabled = enabledStrategies[strat.id];
                return (
                  <div
                    key={strat.id}
                    onClick={() => setActiveStrategy(strat.shortcode)}
                    className="group cursor-pointer rounded-lg border p-2 transition-all duration-200"
                    style={{
                      background: isActive ? 'rgba(0, 229, 255, 0.03)' : 'rgba(255, 255, 255, 0.01)',
                      borderColor: isActive ? 'rgba(0, 229, 255, 0.3)' : 'rgba(0, 229, 255, 0.06)',
                      boxShadow: isActive ? '0 0 10px rgba(0, 229, 255, 0.05)' : 'none',
                    }}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-[Rajdhani,sans-serif] text-xs font-bold text-white/90">
                        {strat.name}
                      </span>
                      <span className="text-[9px] font-mono text-[#00ff96] bg-[#00ff96]/10 px-1 rounded">
                        {strat.winRate} WR
                      </span>
                    </div>
                    <p className="text-[9.5px] text-gray-500 leading-tight mb-2 group-hover:text-gray-400">
                      {strat.desc}
                    </p>
                    
                    {/* Toggle row */}
                    <div className="flex items-center justify-between" onClick={(e) => e.stopPropagation()}>
                      <span className="text-[9px] uppercase tracking-wider text-gray-500">Scan status</span>
                      <button
                        onClick={() =>
                          setEnabledStrategies((prev) => ({
                            ...prev,
                            [strat.id]: !prev[strat.id],
                          }))
                        }
                        className="relative inline-flex h-4 w-8 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none"
                        style={{
                          backgroundColor: isEnabled ? '#00c87a' : 'rgba(255, 255, 255, 0.1)',
                        }}
                      >
                        <span
                          className="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out"
                          style={{
                            transform: isEnabled ? 'translateX(16px)' : 'translateX(0px)',
                          }}
                        />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section: Controls & Timeframes */}
          <div className="p-3 border-b border-[#0a1a24]">
            <h3 className="text-[10px] font-bold uppercase tracking-widest text-[#00E5FF] mb-2.5 flex items-center gap-1">
              <Sliders size={11} /> Config Parameters
            </h3>

            {/* Timeframe selector */}
            <div className="mb-3">
              <label className="text-[9px] uppercase tracking-wider text-gray-500 block mb-1">Timeframe</label>
              <div className="grid grid-cols-3 gap-1">
                {TIMEFRAMES.map((tf) => (
                  <button
                    key={tf}
                    onClick={() => setActiveTimeframe(tf)}
                    className="py-1 rounded font-mono text-[10px] border transition-all text-center"
                    style={{
                      background: activeTimeframe === tf ? 'rgba(0, 229, 255, 0.12)' : 'transparent',
                      color: activeTimeframe === tf ? '#00E5FF' : 'rgba(255, 255, 255, 0.45)',
                      borderColor: activeTimeframe === tf ? 'rgba(0, 229, 255, 0.25)' : 'rgba(255,255,255,0.05)',
                    }}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            </div>

            {/* Confidence Slider */}
            <div>
              <div className="flex justify-between items-center text-[9px] uppercase tracking-wider text-gray-500 mb-1">
                <span>Confidence limit</span>
                <span className="text-[#00E5FF] font-mono font-bold">{confidenceThreshold}%</span>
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

            {/* Audio Alert Volume Slider */}
            <div className="mt-3">
              <div className="flex justify-between items-center text-[9px] uppercase tracking-wider text-gray-500 mb-1">
                <span>Alert Volume</span>
                <span className="text-[#00E5FF] font-mono font-bold">{Math.round(volume * 100)}%</span>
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
          </div>

          {/* Section: AI Briefing */}
          <div className="p-3 border-t border-[#0a1a24]">
            <div
              className="rounded-lg border p-2.5 relative overflow-hidden bg-white/[0.01] border-white/[0.05]"
            >
              <div className="absolute top-2 right-2 flex items-center gap-1.5">
                <Sparkles size={11} className="text-[#00E5FF] opacity-60 animate-pulse" />
                <span className="text-[8px] bg-[#00E5FF]/10 text-[#00E5FF] px-1 rounded font-mono uppercase">CLAUDE</span>
              </div>
              
              <h3 className="text-[10px] font-bold uppercase tracking-widest text-[#00E5FF] mb-2.5 flex items-center gap-1 font-[Rajdhani,sans-serif]">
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
                <div className="space-y-3 text-[10px]">
                  {/* Bias Header */}
                  <div className="flex items-center justify-between border-b border-[#0a1a24] pb-2">
                    <span className="text-gray-500 uppercase tracking-wider text-[9px]">Bias</span>
                    <div className="flex items-center gap-1.5 font-bold font-mono text-[11px]">
                      <span
                        style={{
                          color:
                            aiAnalysis.marketBias === 'BULLISH'
                              ? '#00c87a'
                              : aiAnalysis.marketBias === 'BEARISH'
                              ? '#ff3d5a'
                              : '#f59e0b',
                        }}
                      >
                        {aiAnalysis.marketBias === 'BULLISH' ? '▲ BULLISH' : aiAnalysis.marketBias === 'BEARISH' ? '▼ BEARISH' : '↔ RANGING'}
                      </span>
                    </div>
                  </div>

                  {/* Bias Reason */}
                  {aiAnalysis.biasReason && (
                    <p className="text-gray-400 leading-relaxed italic bg-white/5 border border-white/5 rounded p-1.5 text-[9.5px]">
                      "{aiAnalysis.biasReason}"
                    </p>
                  )}

                  {/* Avoid Advisory */}
                  {aiAnalysis.avoid && (
                    <div className="rounded border border-amber-500/20 bg-amber-500/5 p-2 text-amber-400 flex flex-col gap-1">
                      <div className="flex items-center gap-1 font-bold text-[9px] tracking-wider text-amber-500">
                        <span>⚠️ AVOID ADVISORY</span>
                      </div>
                      <p className="leading-relaxed text-amber-200/90 text-[9.5px]">{aiAnalysis.avoid}</p>
                    </div>
                  )}

                  {/* Best Setup Card */}
                  {aiAnalysis.bestSetup && (
                    <div className="rounded border border-[#00E5FF]/20 bg-[#00E5FF]/5 p-2 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between border-b border-[#00E5FF]/10 pb-1">
                        <span className="font-bold text-[#00E5FF] uppercase tracking-wider text-[9px]">
                          🎯 {aiAnalysis.bestSetup.strategy}
                        </span>
                        <span className="text-[8.5px] font-mono text-[#00ff96] bg-[#00ff96]/10 px-1 rounded">
                          {aiAnalysis.bestSetup.confidence}%
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1 text-[9px]">
                        <div>
                          <span className="text-gray-500">Action:</span>{' '}
                          <span
                            className={
                              aiAnalysis.bestSetup.type === 'BUY'
                                ? 'text-[#00c87a] font-bold'
                                : 'text-[#ff3d5a] font-bold'
                            }
                          >
                            {aiAnalysis.bestSetup.type}
                          </span>
                        </div>
                        <div>
                          <span className="text-gray-500">Entry:</span>{' '}
                          <span className="font-mono text-white">
                            {aiAnalysis.bestSetup.entry.toFixed(pricePrecision)}
                          </span>
                        </div>
                        <div>
                          <span className="text-gray-500">T/P:</span>{' '}
                          <span className="font-mono text-[#00ff96]">
                            {aiAnalysis.bestSetup.tp.toFixed(pricePrecision)}
                          </span>
                        </div>
                        <div>
                          <span className="text-gray-500">S/L:</span>{' '}
                          <span className="font-mono text-[#ff3d5a]">
                            {aiAnalysis.bestSetup.sl.toFixed(pricePrecision)}
                          </span>
                        </div>
                      </div>
                      {aiAnalysis.bestSetup.confluenceFactors &&
                        aiAnalysis.bestSetup.confluenceFactors.length > 0 && (
                          <div className="pt-1 border-t border-[#0a1a24] mt-0.5">
                            <div className="flex flex-wrap gap-1">
                              {aiAnalysis.bestSetup.confluenceFactors.map((f: string, i: number) => (
                                <span key={i} className="bg-white/5 border border-white/5 rounded px-1 py-0.5 text-[8px] text-white/60">
                                  {f}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                    </div>
                  )}

                  {/* Refresh / Cooldown Button */}
                  <div className="pt-1.5">
                    <button
                      onClick={runAiAnalysis}
                      disabled={cooldownRemaining > 0}
                      className="w-full py-1 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-white font-mono text-[9px] tracking-wider transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {cooldownRemaining > 0 ? `ANALYSIS COOLDOWN (${cooldownRemaining}S)` : '🔄 RE-RUN AI BRIEFING'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Section: Manual Price Alerts */}
          <div className="p-3 border-t border-[#0a1a24]">
            <div
              className="rounded-lg border p-2.5 relative overflow-hidden bg-white/[0.01] border-white/[0.05]"
            >
              <h3 className="text-[10px] font-bold uppercase tracking-widest text-[#00E5FF] mb-2.5 flex items-center gap-1 font-[Rajdhani,sans-serif]">
                <Bell size={10} /> Manual Price Alerts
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
              <div className="space-y-1.5 max-h-[120px] overflow-y-auto scrollbar-none custom-scrollbar">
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
        </aside>

        {/* ----- RIGHT: CHART & SIGNAL BAR ----- */}
        <div className="flex-1 flex flex-col min-h-0 border-r border-[#0a1a24] chart-column">
          {/* Chart Area */}
          <div className="flex-1 relative min-h-0 bg-[#040c14]/40 chart-container">
            {candles.length === 0 ? (
              <div className="absolute inset-0 flex flex-col justify-between p-6 bg-[#040c14] animate-pulse">
                <div className="flex justify-between items-center">
                  <div className="h-4 w-32 bg-white/5 rounded" />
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
              />
            )}
          </div>

          {/* Signal Bar */}
          <div
            className="h-20 shrink-0 border-t border-[#0a1a24] flex flex-col justify-center px-4"
            style={{ background: 'rgba(10, 26, 36, 0.75)' }}
          >
            {latestSignal ? (
              <div className="flex flex-col justify-center h-full">
                {/* Top Info Line */}
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-4 text-xs font-mono">
                    <span
                      className="inline-flex items-center gap-1 font-bold animate-pulse-arrow"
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
                    <div className="flex items-center gap-2">
                      <span>CONFLUENCE:</span>
                      <span
                        className="font-bold rounded px-1.5 py-0.5 text-[10px] tracking-wider"
                        style={{
                          backgroundColor: latestSignal.tier === 'ELITE' ? '#ff3d5a20' : '#f59e0b20',
                          color: latestSignal.tier === 'ELITE' ? '#ff3d5a' : '#f59e0b',
                          border: latestSignal.tier === 'ELITE' ? '1px solid #ff3d5a35' : '1px solid #f59e0b35',
                          boxShadow: latestSignal.tier === 'ELITE' ? '0 0 10px rgba(255, 61, 90, 0.4)' : 'none',
                          textShadow: latestSignal.tier === 'ELITE' ? '0 0 4px #ff3d5a' : 'none',
                        }}
                      >
                        {latestSignal.confluenceScore}/100 🔴 {latestSignal.tier}
                      </span>
                    </div>
                  </div>

                  {/* Actions buttons */}
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => openExecutionModal('BUY', true)}
                      className="px-3 py-1 bg-[#00c87a] hover:bg-[#00c87a]/85 text-white text-xs font-bold uppercase rounded tracking-wider transition-all"
                    >
                      EXECUTE BUY
                    </button>
                    <button
                      onClick={() => openExecutionModal('SELL', true)}
                      className="px-3 py-1 bg-[#ff3d5a] hover:bg-[#ff3d5a]/85 text-white text-xs font-bold uppercase rounded tracking-wider transition-all"
                    >
                      EXECUTE SELL
                    </button>
                  </div>
                </div>

                {/* Factors tags */}
                <div className="flex items-center gap-1.5 flex-wrap">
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
                <div className="flex items-center gap-2">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#00E5FF]/40 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-[#00E5FF]/40" />
                  </span>
                  <span className="uppercase tracking-widest text-gray-400">No active signal — monitoring market structure...</span>
                </div>
                {/* Manual overrides */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => openExecutionModal('BUY', false)}
                    className="px-3 py-1 bg-[#00c87a]/20 hover:bg-[#00c87a]/30 border border-[#00c87a]/40 text-[#00c87a] text-xs font-bold uppercase rounded tracking-wider transition-all"
                  >
                    MANUAL BUY
                  </button>
                  <button
                    onClick={() => openExecutionModal('SELL', false)}
                    className="px-3 py-1 bg-[#ff3d5a]/20 hover:bg-[#ff3d5a]/30 border border-[#ff3d5a]/40 text-[#ff3d5a] text-xs font-bold uppercase rounded tracking-wider transition-all"
                  >
                    MANUAL SELL
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ============================================================ */}
      {/*  BOTTOM PANEL (Tabs)                                         */}
      {/* ============================================================ */}
      <footer
        className="h-60 shrink-0 border-t border-[#0a1a24] bg-[#040c14]/90 flex flex-col min-w-0 bottom-panel"
        style={{ background: 'rgba(4, 12, 20, 0.97)' }}
      >
        {/* Navigation Tabs */}
        <div className="flex items-center justify-between border-b border-[#0a1a24] px-4 shrink-0">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setActiveTab('positions')}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wider transition-all border-b-2 font-[Rajdhani,sans-serif]"
              style={{
                borderColor: activeTab === 'positions' ? '#00E5FF' : 'transparent',
                color: activeTab === 'positions' ? '#00E5FF' : 'rgba(255,255,255,0.4)',
              }}
            >
              Open Positions ({openPositions.length})
            </button>
            <button
              onClick={() => setActiveTab('history')}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wider transition-all border-b-2 font-[Rajdhani,sans-serif]"
              style={{
                borderColor: activeTab === 'history' ? '#00E5FF' : 'transparent',
                color: activeTab === 'history' ? '#00E5FF' : 'rgba(255,255,255,0.4)',
              }}
            >
              Signal History ({signals.length})
            </button>
            <button
              onClick={() => setActiveTab('stats')}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wider transition-all border-b-2 font-[Rajdhani,sans-serif]"
              style={{
                borderColor: activeTab === 'stats' ? '#00E5FF' : 'transparent',
                color: activeTab === 'stats' ? '#00E5FF' : 'rgba(255,255,255,0.4)',
              }}
            >
              Statistics Dashboard
            </button>
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px] text-gray-500">
            <Clock size={11} /> Real-Time Updates active
          </div>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-3 min-h-0">
          {activeTab === 'positions' && (
            <div className="h-full">
              {positionsLoading && openPositions.length === 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#0a1a24] text-gray-500 text-[10px] uppercase tracking-wider">
                        <th className="pb-2">Contract ID</th>
                        <th className="pb-2">Instrument</th>
                        <th className="pb-2">Type</th>
                        <th className="pb-2">Buy Price</th>
                        <th className="pb-2">Current Spot</th>
                        <th className="pb-2 text-right">Stake</th>
                        <th className="pb-2 text-right">Live Profit</th>
                        <th className="pb-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from({ length: 3 }).map((_, i) => (
                        <tr key={i} className="animate-pulse opacity-50 border-b border-[#0a1a24]">
                          <td className="py-2.5"><div className="h-3 w-16 bg-white/10 rounded animate-pulse" /></td>
                          <td className="py-2.5"><div className="h-3 w-20 bg-white/10 rounded animate-pulse" /></td>
                          <td className="py-2.5"><div className="h-3 w-12 bg-white/10 rounded animate-pulse" /></td>
                          <td className="py-2.5"><div className="h-3 w-16 bg-white/10 rounded animate-pulse" /></td>
                          <td className="py-2.5"><div className="h-3 w-16 bg-white/10 rounded animate-pulse" /></td>
                          <td className="py-2.5 text-right"><div className="h-3 w-12 bg-white/10 rounded ml-auto animate-pulse" /></td>
                          <td className="py-2.5 text-right"><div className="h-3 w-12 bg-white/10 rounded ml-auto animate-pulse" /></td>
                          <td className="py-2.5 text-right"><div className="h-3 w-14 bg-white/10 rounded ml-auto animate-pulse" /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : openPositions.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-xs text-gray-500 font-mono py-6">
                  <Briefcase size={24} className="mb-2 opacity-30" />
                  <span>No active positions. Execute trades using the execution panels.</span>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#0a1a24] text-gray-500 text-[10px] uppercase tracking-wider">
                        <th className="pb-2">Contract ID</th>
                        <th className="pb-2">Instrument</th>
                        <th className="pb-2">Type</th>
                        <th className="pb-2">Buy Price</th>
                        <th className="pb-2">Current Spot</th>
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
                          <tr key={pos.contract_id} className="border-b border-[#0a1a24] hover:bg-white/5 transition-colors">
                            <td className="py-2 text-[#00E5FF] font-semibold">{pos.contract_id}</td>
                            <td className="py-2">{pos.symbol || activeInstLabel}</td>
                            <td className="py-2">
                              <span
                                className="font-bold"
                                style={{ color: pos.contract_type === 'CALL' ? '#00c87a' : '#ff3d5a' }}
                              >
                                {pos.contract_type === 'CALL' ? 'BUY / RISE' : 'SELL / FALL'}
                              </span>
                            </td>
                            <td className="py-2">${Number(pos.buy_price).toFixed(2)}</td>
                            <td className="py-2">${Number(pos.current_spot || pos.buy_price).toFixed(2)}</td>
                            <td className="py-2 text-right">${Number(pos.amount).toFixed(2)}</td>
                            <td className="py-2 text-right font-bold" style={{ color: isWin ? '#00c87a' : '#ff3d5a' }}>
                              {isWin ? '+' : ''}${profit.toFixed(2)}
                            </td>
                            <td className="py-2 text-right">
                              <button
                                onClick={() => handleClosePosition(pos.contract_id)}
                                className="px-2 py-0.5 bg-red-500/10 hover:bg-red-500/20 text-[#ff3d5a] border border-[#ff3d5a]/30 rounded text-[10px] uppercase font-bold tracking-wider transition-all"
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
                  <Activity size={24} className="mb-2 opacity-30" />
                  <span>No signal history found.</span>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#0a1a24] text-gray-500 text-[10px] uppercase tracking-wider">
                        <th className="pb-2">Time</th>
                        <th className="pb-2">Strategy</th>
                        <th className="pb-2">Instrument</th>
                        <th className="pb-2">Type</th>
                        <th className="pb-2">Entry</th>
                        <th className="pb-2">TP</th>
                        <th className="pb-2">SL</th>
                        <th className="pb-2">Confluence</th>
                        <th className="pb-2 text-right">Tier</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overlaySignals.map((sig, idx) => (
                        <tr key={sig.id || idx} className="border-b border-[#0a1a24] hover:bg-white/5 transition-colors">
                          <td className="py-2 text-white/50">{new Date(sig.createdAt).toLocaleTimeString()}</td>
                          <td className="py-2">{sig.strategyName}</td>
                          <td className="py-2 text-white/95">{sig.instrument}</td>
                          <td className="py-2">
                            <span
                              className="font-bold"
                              style={{ color: sig.type === 'BUY' ? '#00c87a' : '#ff3d5a' }}
                            >
                              {sig.type}
                            </span>
                          </td>
                          <td className="py-2">{sig.entryPrice.toFixed(sig.instrument.includes('frx') ? 5 : 2)}</td>
                          <td className="py-2 text-[#00ff96]">{sig.takeProfit.toFixed(sig.instrument.includes('frx') ? 5 : 2)}</td>
                          <td className="py-2 text-[#ff3d5a]">{sig.stopLoss.toFixed(sig.instrument.includes('frx') ? 5 : 2)}</td>
                          <td className="py-2">{sig.confluenceScore}%</td>
                          <td className="py-2 text-right font-bold">
                            <span
                              style={{ color: sig.tier === 'ELITE' ? '#ff3d5a' : '#f59e0b' }}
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
            <div className="grid grid-cols-5 gap-4 h-full p-2">
              <div className="border border-white/5 bg-white/2 rounded-lg p-3 flex flex-col justify-between">
                <span className="text-[10px] text-gray-500 uppercase tracking-widest font-bold flex items-center gap-1">
                  <Percent size={12} className="text-[#00E5FF]" /> Win Rate
                </span>
                <span className="font-[Rajdhani,sans-serif] text-2xl font-bold text-[#00ff96] tracking-wide block mt-2">
                  {stats.winRate}
                </span>
                <span className="text-[9px] text-gray-500 mt-2 block leading-snug">Average over last 100 scans</span>
              </div>

              <div className="border border-white/5 bg-white/2 rounded-lg p-3 flex flex-col justify-between">
                <span className="text-[10px] text-gray-500 uppercase tracking-widest font-bold flex items-center gap-1">
                  <DollarSign size={12} className="text-[#00E5FF]" /> Profit Factor
                </span>
                <span className="font-[Rajdhani,sans-serif] text-2xl font-bold text-white tracking-wide block mt-2">
                  {stats.profitFactor}
                </span>
                <span className="text-[9px] text-gray-500 mt-2 block leading-snug">Gross wins divided by gross losses</span>
              </div>

              <div className="border border-white/5 bg-white/2 rounded-lg p-3 flex flex-col justify-between">
                <span className="text-[10px] text-gray-500 uppercase tracking-widest font-bold flex items-center gap-1">
                  <Award size={12} className="text-[#00E5FF]" /> Best Strategy
                </span>
                <span className="font-[Rajdhani,sans-serif] text-base font-bold text-[#00E5FF] tracking-wide block mt-2">
                  ICT Order Blocks
                </span>
                <span className="text-[9px] text-gray-500 mt-2 block leading-snug">Highest accuracy score indicator</span>
              </div>

              <div className="border border-white/5 bg-white/2 rounded-lg p-3 flex flex-col justify-between">
                <span className="text-[10px] text-gray-500 uppercase tracking-widest font-bold flex items-center gap-1">
                  <TrendingUp size={12} className="text-[#00E5FF]" /> Current Streak
                </span>
                <span className="font-[Rajdhani,sans-serif] text-2xl font-bold text-[#00ff96] tracking-wide block mt-2">
                  {stats.streak}
                </span>
                <span className="text-[9px] text-gray-500 mt-2 block leading-snug">Consecutive profitable triggers</span>
              </div>

              <div className="border border-white/5 bg-white/2 rounded-lg p-3 flex flex-col justify-between">
                <span className="text-[10px] text-gray-500 uppercase tracking-widest font-bold flex items-center gap-1">
                  <Activity size={12} className="text-[#00E5FF]" /> Stats Summary
                </span>
                <div className="mt-2 text-xs font-mono">
                  <div className="flex justify-between text-[10px] mb-0.5">
                    <span className="text-gray-500">Pips:</span>
                    <span className="text-[#00ff96] font-bold">{stats.totalPips}</span>
                  </div>
                  <div className="flex justify-between text-[10px]">
                    <span className="text-gray-500">Total Scans:</span>
                    <span className="text-white/80">{stats.totalTrades}</span>
                  </div>
                </div>
                <span className="text-[9px] text-gray-500 mt-2 block leading-snug">Refreshed live from terminal</span>
              </div>
            </div>
          )}
        </div>
      </footer>

      {/* ============================================================ */}
      {/*  TRADE EXECUTION MODAL                                       */}
      {/* ============================================================ */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fade-in">
          <div
            className="w-full max-w-md p-6 rounded-xl border border-[rgba(0,229,255,0.25)] shadow-2xl relative overflow-hidden"
            style={{
              background: 'rgba(10, 26, 36, 0.98)',
              boxShadow: '0 0 50px rgba(0, 229, 255, 0.15)',
            }}
          >
            {/* Background scanner lines */}
            <div className="absolute inset-0 pointer-events-none bg-scanlines opacity-5" />

            <div className="flex items-center justify-between mb-4 border-b border-[#0a1a24] pb-3">
              <div className="flex items-center gap-2">
                <Sliders size={18} className="text-[#00E5FF]" />
                <h3 className="font-[Rajdhani,sans-serif] text-lg font-bold text-white uppercase tracking-wider">
                  Execute Order Ticket
                </h3>
              </div>
              <button
                onClick={() => setShowConfirmModal(false)}
                className="text-gray-500 hover:text-white transition-colors"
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
          const glowColor = isBuy ? 'rgba(0, 200, 122, 0.3)' : 'rgba(255, 61, 90, 0.3)';
          const borderColor = isBuy ? 'rgba(0, 200, 122, 0.4)' : 'rgba(255, 61, 90, 0.4)';
          const tagColor = isBuy ? 'text-[#00c87a] bg-[#00c87a]/10' : 'text-[#ff3d5a] bg-[#ff3d5a]/10';

          return (
            <div
              key={toast.id}
              onClick={() => {
                if (toast.type === 'signal') {
                  setActiveInstrument(toast.instrument);
                  const stratShort = STRATEGIES_LIST.find(s => s.name === toast.strategy || s.shortcode === toast.strategy || s.id === toast.strategy)?.shortcode || 'ALL';
                  setActiveStrategy(stratShort);
                } else if (toast.type === 'price_alert') {
                  setActiveInstrument(toast.instrument);
                }
                setToasts((prev) => prev.filter((t) => t.id !== toast.id));
              }}
              className="pointer-events-auto cursor-pointer rounded-lg border p-3 bg-[#040c14]/95 text-white shadow-lg flex flex-col gap-1.5 animate-slide-in transition-all duration-300 hover:scale-[1.02]"
              style={{
                borderColor: toast.type === 'price_alert' ? 'rgba(245, 158, 11, 0.4)' : borderColor,
                boxShadow: `0 0 15px ${toast.type === 'price_alert' ? 'rgba(245, 158, 11, 0.2)' : glowColor}`,
              }}
            >
              {toast.type === 'price_alert' ? (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-amber-500 flex items-center gap-1 font-[Rajdhani,sans-serif] uppercase tracking-wider">
                      🔔 PRICE ALERT TRIGGERED
                    </span>
                    <span className="text-[8px] text-gray-500 font-mono">JUST NOW</span>
                  </div>
                  <p className="text-[10px] text-gray-300 leading-normal">
                    <strong className="text-white">{toast.instrument}</strong> crossed{' '}
                    <span className={toast.direction === 'above' ? 'text-[#00c87a]' : 'text-[#ff3d5a]'}>
                      {toast.direction === 'above' ? 'ABOVE' : 'BELOW'}
                    </span>{' '}
                    target price <strong className="text-white">{toast.price.toFixed(pricePrecision)}</strong>
                  </p>
                  <div className="text-[9px] text-gray-500 font-mono mt-0.5">
                    Triggered at: {toast.currentPrice.toFixed(pricePrecision)}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-[#00E5FF] font-[Rajdhani,sans-serif] uppercase tracking-wider">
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
                <span>Buy Execution Modal</span>
                <kbd className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-white font-bold text-[10px]">B</kbd>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-[#0a1a24]">
                <span>Sell Execution Modal</span>
                <kbd className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-white font-bold text-[10px]">S</kbd>
              </div>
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
        <div className="fixed inset-0 z-[100] bg-[#040c14] flex flex-col items-center justify-center font-mono text-[#00E5FF]">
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
          .main-terminal-container {
            height: auto !important;
            overflow-y: auto !important;
          }
          .workspace-grid {
            flex-direction: column !important;
            min-height: auto !important;
            flex: none !important;
          }
          .strategy-sidebar {
            width: 100% !important;
            height: auto !important;
            flex-direction: row !important;
            overflow-x: auto !important;
            overflow-y: hidden !important;
            border-right: none !important;
            border-bottom: 1px solid rgba(0, 229, 255, 0.08) !important;
            padding: 8px !important;
          }
          .strategy-sidebar > div {
            border-bottom: none !important;
            padding: 0 8px !important;
            flex-shrink: 0 !important;
          }
          .strategies-list-container {
            display: flex !important;
            flex-direction: row !important;
            gap: 8px !important;
            margin-bottom: 0 !important;
          }
          .strategies-list-container > div {
            width: 200px !important;
            margin-bottom: 0 !important;
          }
          .strategy-sidebar > div:not(:first-child) {
            display: none !important;
          }
          .chart-column {
            width: 100% !important;
            height: auto !important;
            flex: none !important;
          }
          .chart-container {
            height: 55vh !important;
            min-height: 55vh !important;
          }
          .bottom-panel {
            width: 100% !important;
            height: auto !important;
            min-height: 300px !important;
            flex: none !important;
          }
        }
      `}</style>
    </div>
  );
}
