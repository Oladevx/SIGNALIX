'use client';

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useCallback,
  memo,
} from 'react';
import {
  createChart,
  ColorType,
  CrosshairMode,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type SeriesMarker,
  type Time,
  type CandlestickData,
} from 'lightweight-charts';
import { ZoomIn, ZoomOut, Maximize } from 'lucide-react';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface Signal {
  type: 'BUY' | 'SELL';
  entry: number;
  tp: number;
  sl: number;
  time: number;
  strategy: string;
}

interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface TradingChartProps {
  candles: Candle[];
  signals: Signal[];
  activeStrategy: string;
  onCrosshairMove?: (param: any) => void;
  keyLevels?: { price: number; type: 'support' | 'resistance' | 'pivot'; strength: number }[];
  priceAlerts?: { id: string; targetPrice: number; direction: 'above' | 'below' }[];
  theme?: 'dark' | 'light';
  structureShifts?: {
    time: number;
    type: 'BULLISH_BOS' | 'BEARISH_BOS' | 'BULLISH_CHOCH' | 'BEARISH_CHOCH';
    price: number;
  }[];
  activeInstrument?: string;
  activeTimeframe?: string;
  orderBlocks?: any[];
  fvgs?: any[];
  onRiskLevelsChange?: (entry: number, tp: number, sl: number) => void;
}

export interface TradingChartRef {
  updateCandle: (candle: Candle) => void;
}

/* ------------------------------------------------------------------ */
/*  Strategy colour map                                                */
/* ------------------------------------------------------------------ */

const STRATEGY_COLORS: Record<string, string> = {
  'EMA Crossover': '#00E5FF',
  'RSI Oversold/Overbought': '#f59e0b',
  'Bollinger Bands': '#a855f7',
  'Support/Resistance': '#ec4899',
  'EMA': '#00E5FF',
  'RSI': '#f59e0b',
  'BOLL': '#a855f7',
  'S/R': '#ec4899',
};

const DEFAULT_STRATEGY_COLOR = '#00E5FF';

const getTimeframeSeconds = (tf: string): number => {
  const norm = tf.toLowerCase();
  if (norm.endsWith('m')) return parseInt(norm) * 60;
  if (norm.endsWith('h')) return parseInt(norm) * 3600;
  if (norm.endsWith('d')) return parseInt(norm) * 86400;
  return 60;
};

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

const TradingChart = memo(
  forwardRef<TradingChartRef, TradingChartProps>(
    (
      {
        candles,
        signals,
        activeStrategy,
        onCrosshairMove,
        keyLevels,
        priceAlerts,
        theme,
        structureShifts,
        orderBlocks,
        fvgs,
        activeInstrument,
        activeTimeframe,
        onRiskLevelsChange,
      },
      ref,
    ) => {
      const containerRef = useRef<HTMLDivElement | null>(null);
      const chartRef = useRef<IChartApi | null>(null);
      const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);

      // Refs for draggable price lines
      const entryLineRef = useRef<any>(null);
      const tpLineRef = useRef<any>(null);
      const slLineRef = useRef<any>(null);
      const latestPricesRef = useRef<{ entry: number; tp: number; sl: number; id?: string }>({ entry: 0, tp: 0, sl: 0 });
      const draggedLineRef = useRef<'entry' | 'tp' | 'sl' | null>(null);

    // Keep track of dynamically created price lines and zone series
    const priceLinesRef = useRef<any[]>([]);
    const zoneSeriesRef = useRef<any[]>([]);

    // Track last instrument and timeframe to only fit content when they change
    const lastInstrumentRef = useRef<string | null>(null);
    const lastTimeframeRef = useRef<string | null>(null);

    // Track length and time of last candle to handle incremental updates smoothly
    const prevLengthRef = useRef<number>(0);
    const prevFirstTimeRef = useRef<number>(0);
    const prevLastTimeRef = useRef<number>(0);

    // Track latest candles list in a mutable ref to access inside timescale events
    const candlesRef = useRef(candles);
    useEffect(() => {
      candlesRef.current = candles;
    }, [candles]);

    /* ---- expose updateCandle via imperative handle ---- */
    useImperativeHandle(ref, () => ({
      updateCandle(candle: Candle) {
        if (seriesRef.current) {
          seriesRef.current.update({
            time: candle.time as Time,
            open: candle.open,
            high: candle.high,
            low: candle.low,
            close: candle.close,
          });
        }
      },
    }));

    /* ---- helper: filtered signals ---- */
    const getFilteredSignals = useCallback(
      (sigs: Signal[]) => {
        if (activeStrategy === 'ALL') return sigs;

        const norm = activeStrategy.toUpperCase();
        return sigs.filter((s) => {
          const stratNorm = s.strategy.toUpperCase();
          if (norm === 'EMA' && stratNorm.includes('EMA')) return true;
          if (norm === 'RSI' && stratNorm.includes('RSI')) return true;
          if (norm === 'BOLL' && stratNorm.includes('BOLL')) return true;
          if (norm === 'S/R' && (stratNorm.includes('SUPPORT') || stratNorm.includes('S/R'))) return true;
          return stratNorm === norm;
        });
      },
      [activeStrategy],
    );

    /* ---- chart creation & cleanup ---- */
    useEffect(() => {
      if (!containerRef.current) return;

      const isLight = theme === 'light';
      const chart = createChart(containerRef.current, {
        layout: {
          background: { type: ColorType.Solid, color: isLight ? '#ffffff' : '#040c14' },
          textColor: isLight ? '#475569' : '#8892a0',
        },
        grid: {
          vertLines: { color: isLight ? '#e2e8f0' : '#0a1a24' },
          horzLines: { color: isLight ? '#e2e8f0' : '#0a1a24' },
        },
        crosshair: {
          mode: CrosshairMode.Normal,
          vertLine: {
            color: '#00E5FF',
            style: LineStyle.Dotted,
            labelBackgroundColor: '#00E5FF',
          },
          horzLine: {
            color: '#00E5FF',
            style: LineStyle.Dotted,
            labelBackgroundColor: '#00E5FF',
          },
        },
        rightPriceScale: {
          borderColor: isLight ? '#e2e8f0' : '#0a1a24',
        },
        timeScale: {
          borderColor: isLight ? '#e2e8f0' : '#0a1a24',
          timeVisible: true,
          secondsVisible: false,
          rightOffset: 15,
          barSpacing: 6,
          minBarSpacing: 0.5,
          fixLeftEdge: false,
          fixRightEdge: false,
        },
        width: containerRef.current.clientWidth,
        height: containerRef.current.clientHeight,
      });

      const series = chart.addCandlestickSeries({
        upColor: '#00c87a',
        downColor: '#ff3d5a',
        wickUpColor: '#00c87a',
        wickDownColor: '#ff3d5a',
        borderVisible: false,
      });

      chartRef.current = chart;
      seriesRef.current = series;

      /* ---- crosshair callback ---- */
      if (onCrosshairMove) {
        chart.subscribeCrosshairMove(onCrosshairMove);
      }

      /* ---- responsive resize ---- */
      const observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          chart.resize(width, height);
        }
      });
      observer.observe(containerRef.current);

      /* ---- timescale scrolling constraints ---- */
      const timeScale = chart.timeScale();
      const handleVisibleLogicalRangeChange = (range: any) => {
        if (!range) return;
        const len = candlesRef.current.length;
        if (len === 0) return;

        let { from, to } = range;
        let changed = false;

        // Keep at least 10 candles visible on screen to prevent disappearing completely
        const minVisibleBars = 10;

        if (from > len - minVisibleBars) {
          const diff = from - (len - minVisibleBars);
          from -= diff;
          to -= diff;
          changed = true;
        }

        if (to < minVisibleBars) {
          const diff = minVisibleBars - to;
          from += diff;
          to += diff;
          changed = true;
        }

        if (changed) {
          timeScale.setVisibleLogicalRange({ from, to });
        }
      };
      timeScale.subscribeVisibleLogicalRangeChange(handleVisibleLogicalRangeChange);

      /* ---- double click to reset autoscale and zoom ---- */
      const handleDoubleClick = () => {
        chart.priceScale('right').applyOptions({
          autoScale: true,
        });
        const len = candlesRef.current.length;
        if (len > 0) {
          chart.timeScale().setVisibleLogicalRange({
            from: len - 150,
            to: len + 15,
          });
        }
      };
      const container = containerRef.current;
      if (container) {
        container.addEventListener('dblclick', handleDoubleClick);
      }

      /* ---- cleanup ---- */
      return () => {
        observer.disconnect();
        if (onCrosshairMove) {
          chart.unsubscribeCrosshairMove(onCrosshairMove);
        }
        timeScale.unsubscribeVisibleLogicalRangeChange(handleVisibleLogicalRangeChange);
        if (container) {
          container.removeEventListener('dblclick', handleDoubleClick);
        }

        // Clean up zone series
        zoneSeriesRef.current.forEach((s) => {
          try {
            chart.removeSeries(s);
          } catch (e) {}
        });
        zoneSeriesRef.current = [];
        priceLinesRef.current = [];

        chart.remove();
        chartRef.current = null;
        seriesRef.current = null;
      };
      // onCrosshairMove intentionally excluded to avoid chart re-creation
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /* ---- draggable price lines mouse interactions ---- */
    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const handleContainerMouseMove = (e: MouseEvent) => {
        if (draggedLineRef.current) return;

        const rect = container.getBoundingClientRect();
        const mouseY = e.clientY - rect.top;

        const series = seriesRef.current;
        if (!series || !latestPricesRef.current.entry) {
          container.style.cursor = 'default';
          return;
        }

        const entryY = series.priceToCoordinate(latestPricesRef.current.entry);
        const tpY = series.priceToCoordinate(latestPricesRef.current.tp);
        const slY = series.priceToCoordinate(latestPricesRef.current.sl);

        let hoverLine: 'entry' | 'tp' | 'sl' | null = null;
        const tolerance = 8;

        if (entryY !== null && Math.abs(mouseY - entryY) <= tolerance) {
          hoverLine = 'entry';
        } else if (tpY !== null && Math.abs(mouseY - tpY) <= tolerance) {
          hoverLine = 'tp';
        } else if (slY !== null && Math.abs(mouseY - slY) <= tolerance) {
          hoverLine = 'sl';
        }

        if (hoverLine) {
          container.style.cursor = 'ns-resize';
        } else {
          container.style.cursor = 'default';
        }
      };

      const handleContainerMouseDown = (e: MouseEvent) => {
        const rect = container.getBoundingClientRect();
        const mouseY = e.clientY - rect.top;

        const series = seriesRef.current;
        if (!series || !latestPricesRef.current.entry) return;

        const entryY = series.priceToCoordinate(latestPricesRef.current.entry);
        const tpY = series.priceToCoordinate(latestPricesRef.current.tp);
        const slY = series.priceToCoordinate(latestPricesRef.current.sl);

        let hoverLine: 'entry' | 'tp' | 'sl' | null = null;
        const tolerance = 8;

        if (entryY !== null && Math.abs(mouseY - entryY) <= tolerance) {
          hoverLine = 'entry';
        } else if (tpY !== null && Math.abs(mouseY - tpY) <= tolerance) {
          hoverLine = 'tp';
        } else if (slY !== null && Math.abs(mouseY - slY) <= tolerance) {
          hoverLine = 'sl';
        }

        if (hoverLine) {
          e.preventDefault();
          draggedLineRef.current = hoverLine;

          // Disable chart navigation
          chartRef.current?.applyOptions({
            handleScroll: false,
            handleScale: false,
          });

          const handleWindowMouseMove = (winEvent: MouseEvent) => {
            if (!draggedLineRef.current) return;
            const containerRect = container.getBoundingClientRect();
            const winMouseY = winEvent.clientY - containerRect.top;
            const price = series.coordinateToPrice(winMouseY);
            if (price !== null && price > 0) {
              const currentPrices = { ...latestPricesRef.current };
              if (draggedLineRef.current === 'entry') {
                currentPrices.entry = price;
                entryLineRef.current?.applyOptions({ price });
              } else if (draggedLineRef.current === 'tp') {
                currentPrices.tp = price;
                tpLineRef.current?.applyOptions({ price });
              } else if (draggedLineRef.current === 'sl') {
                currentPrices.sl = price;
                slLineRef.current?.applyOptions({ price });
              }
              latestPricesRef.current = currentPrices;

              // Fire the callback to update the parent HUD immediately
              if (onRiskLevelsChange) {
                onRiskLevelsChange(currentPrices.entry, currentPrices.tp, currentPrices.sl);
              }
            }
          };

          const handleWindowMouseUp = () => {
            draggedLineRef.current = null;
            // Re-enable chart navigation
            chartRef.current?.applyOptions({
              handleScroll: true,
              handleScale: true,
            });
            window.removeEventListener('mousemove', handleWindowMouseMove);
            window.removeEventListener('mouseup', handleWindowMouseUp);
          };

          window.addEventListener('mousemove', handleWindowMouseMove);
          window.addEventListener('mouseup', handleWindowMouseUp);
        }
      };

      container.addEventListener('mousemove', handleContainerMouseMove);
      container.addEventListener('mousedown', handleContainerMouseDown);

      return () => {
        container.removeEventListener('mousemove', handleContainerMouseMove);
        container.removeEventListener('mousedown', handleContainerMouseDown);
      };
    }, [onRiskLevelsChange]);

    /* ---- theme mode updates ---- */
    useEffect(() => {
      const chart = chartRef.current;
      if (!chart) return;

      const isLight = theme === 'light';
      chart.applyOptions({
        layout: {
          background: { type: ColorType.Solid, color: isLight ? '#ffffff' : '#040c14' },
          textColor: isLight ? '#475569' : '#8892a0',
        },
        grid: {
          vertLines: { color: isLight ? '#e2e8f0' : '#0a1a24' },
          horzLines: { color: isLight ? '#e2e8f0' : '#0a1a24' },
        },
        rightPriceScale: {
          borderColor: isLight ? '#e2e8f0' : '#0a1a24',
        },
        timeScale: {
          borderColor: isLight ? '#e2e8f0' : '#0a1a24',
        },
      });
    }, [theme]);

    /* ---- Effect 1: Handle candle data updates ---- */
    useEffect(() => {
      const chart = chartRef.current;
      const series = seriesRef.current;
      if (!chart || !series) return;

      /* --- set candle data --- */
      const currentLength = candles.length;
      const currentFirstTime = currentLength > 0 ? candles[0].time : 0;
      const currentLastTime = currentLength > 0 ? candles[currentLength - 1].time : 0;

      const isNewInstrumentOrTimeframe =
        activeInstrument !== lastInstrumentRef.current ||
        activeTimeframe !== lastTimeframeRef.current;

      const tfSeconds = getTimeframeSeconds(activeTimeframe || '1m');

      const isReset =
        isNewInstrumentOrTimeframe ||
        currentLength === 0 ||
        prevLengthRef.current === 0 ||
        currentFirstTime !== prevFirstTimeRef.current ||
        Math.abs(currentLength - prevLengthRef.current) > 2;

      const shouldResetViewport =
        isNewInstrumentOrTimeframe ||
        prevLengthRef.current === 0;

      if (isReset) {
        const mapped: CandlestickData<Time>[] = candles.map((c) => ({
          time: c.time as Time,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }));
        series.setData(mapped);
      } else {
        const lastCandle = candles[currentLength - 1];
        series.update({
          time: lastCandle.time as Time,
          open: lastCandle.open,
          high: lastCandle.high,
          low: lastCandle.low,
          close: lastCandle.close,
        });
      }

      if (shouldResetViewport) {
        const len = candles.length;
        if (len > 0) {
          chartRef.current?.timeScale().setVisibleLogicalRange({
            from: len - 150,
            to: len + 15,
          });
        }
      }

      if (isReset) {
        lastInstrumentRef.current = activeInstrument ?? null;
        lastTimeframeRef.current = activeTimeframe ?? null;
      }

      prevLengthRef.current = currentLength;
      prevFirstTimeRef.current = currentFirstTime;
      prevLastTimeRef.current = currentLastTime;
    }, [candles, activeInstrument, activeTimeframe]);

    /* ---- Effect 2: Draw indicators, zones, and signals ---- */
    useEffect(() => {
      const chart = chartRef.current;
      const series = seriesRef.current;
      if (!chart || !series) return;

      /* --- clear existing price lines --- */
      priceLinesRef.current.forEach((line) => {
        try {
          series.removePriceLine(line);
        } catch (e) {}
      });
      priceLinesRef.current = [];

      /* --- clear existing zone series --- */
      zoneSeriesRef.current.forEach((zSeries) => {
        try {
          chart.removeSeries(zSeries);
        } catch (e) {}
      });
      zoneSeriesRef.current = [];

      /* --- draw AI key levels --- */
      if (keyLevels && keyLevels.length > 0) {
        keyLevels.forEach((level) => {
          const color = level.type === 'support' ? '#00c87a' : level.type === 'resistance' ? '#ff3d5a' : '#f59e0b';
          const line = series.createPriceLine({
            price: level.price,
            color,
            lineWidth: level.strength as any,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: `AI ${level.type.toUpperCase()} (Str ${level.strength})`,
          });
          priceLinesRef.current.push(line);
        });
      }

      /* --- draw manual price alerts --- */
      if (priceAlerts && priceAlerts.length > 0) {
        priceAlerts.forEach((alert) => {
          const line = series.createPriceLine({
            price: alert.targetPrice,
            color: '#f59e0b',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: `ALERT (${alert.direction.toUpperCase()})`,
          });
          priceLinesRef.current.push(line);
        });
      }

      /* --- draw Institutional Order Blocks zones --- */
      if (orderBlocks && orderBlocks.length > 0) {
        orderBlocks.forEach((ob) => {
          if (ob.isExhausted) return;

          const isBull = ob.type === 'BULLISH';
          const fillOpacity = ob.isMitigated ? 0.025 : 0.07;
          
          const obZoneSeries = chart.addBaselineSeries({
            baseValue: { type: 'price', price: isBull ? ob.bottom : ob.top },
            topFillColor1: isBull ? `rgba(0, 200, 122, ${fillOpacity})` : 'transparent',
            topFillColor2: isBull ? `rgba(0, 200, 122, 0.01)` : 'transparent',
            topLineColor: isBull ? `rgba(0, 200, 122, ${fillOpacity * 3})` : 'transparent',
            bottomFillColor1: isBull ? 'transparent' : `rgba(255, 61, 90, ${fillOpacity})`,
            bottomFillColor2: isBull ? 'transparent' : `rgba(255, 61, 90, 0.01)`,
            bottomLineColor: isBull ? 'transparent' : `rgba(255, 61, 90, ${fillOpacity * 3})`,
            lineVisible: true,
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            priceLineVisible: false,
            crosshairMarkerVisible: false,
            autoscaleInfoProvider: () => null,
          });

          const zoneCandles = candles.filter((c) => c.time >= ob.time);
          if (zoneCandles.length > 0) {
            const obData = zoneCandles.map((c) => ({
              time: c.time as Time,
              value: isBull ? ob.top : ob.bottom,
            }));
            obZoneSeries.setData(obData);
            zoneSeriesRef.current.push(obZoneSeries);
          }
        });
      }

      /* --- draw Fair Value Gap (FVG) zones --- */
      if (fvgs && fvgs.length > 0) {
        fvgs.forEach((fvg) => {
          if (fvg.status === 'FILLED') return;

          const isBull = fvg.type === 'BULLISH';
          const fillOpacity = fvg.status === 'PARTIAL' ? 0.03 : 0.06;
          
          const fvgZoneSeries = chart.addBaselineSeries({
            baseValue: { type: 'price', price: isBull ? fvg.bottom : fvg.top },
            topFillColor1: isBull ? `rgba(0, 240, 255, ${fillOpacity})` : 'transparent',
            topFillColor2: isBull ? `rgba(0, 240, 255, 0.01)` : 'transparent',
            topLineColor: isBull ? `rgba(0, 240, 255, ${fillOpacity * 3})` : 'transparent',
            bottomFillColor1: isBull ? 'transparent' : `rgba(199, 44, 255, ${fillOpacity})`,
            bottomFillColor2: isBull ? 'transparent' : `rgba(199, 44, 255, 0.01)`,
            bottomLineColor: isBull ? 'transparent' : `rgba(199, 44, 255, ${fillOpacity * 3})`,
            lineVisible: true,
            lineWidth: 1,
            lineStyle: LineStyle.Solid,
            priceLineVisible: false,
            crosshairMarkerVisible: false,
            autoscaleInfoProvider: () => null,
          });

          const zoneCandles = candles.filter((c) => c.time >= fvg.time);
          if (zoneCandles.length > 0) {
            const fvgData = zoneCandles.map((c) => ({
              time: c.time as Time,
              value: isBull ? fvg.remainingTop : fvg.remainingBottom,
            }));
            fvgZoneSeries.setData(fvgData);
            zoneSeriesRef.current.push(fvgZoneSeries);
          }
        });
      }

      const filtered = getFilteredSignals(signals);

      /* --- price lines and zones for the latest signal only --- */
      const latestSig = filtered.length > 0 ? [...filtered].sort((a, b) => a.time - b.time)[filtered.length - 1] : null;

      if (latestSig) {
        latestPricesRef.current = {
          entry: latestSig.entry,
          tp: latestSig.tp,
          sl: latestSig.sl,
          id: (latestSig as any).id || `${latestSig.time}-${latestSig.entry}`
        };

        const strategyColor =
          STRATEGY_COLORS[latestSig.strategy] ?? DEFAULT_STRATEGY_COLOR;

        // Entry line
        const entryLine = series.createPriceLine({
          price: latestSig.entry,
          color: strategyColor,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `${latestSig.strategy} Entry`,
        });
        priceLinesRef.current.push(entryLine);
        entryLineRef.current = entryLine;

        // Take-profit line
        const tpLine = series.createPriceLine({
          price: latestSig.tp,
          color: '#00ff96',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'TP',
        });
        priceLinesRef.current.push(tpLine);
        tpLineRef.current = tpLine;

        // Stop-loss line
        const slLine = series.createPriceLine({
          price: latestSig.sl,
          color: '#ff3d5a',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'SL',
        });
        priceLinesRef.current.push(slLine);
        slLineRef.current = slLine;

        // TP & SL Zones (entry to TP, entry to SL)
        const zoneCandles = candles.filter((c) => c.time >= latestSig.time);
        if (zoneCandles.length > 0) {
          const isBuy = latestSig.type === 'BUY';

          // TP Zone (light green)
          const tpZoneSeries = chart.addBaselineSeries({
            baseValue: { type: 'price', price: latestSig.entry },
            topFillColor1: isBuy ? 'rgba(0, 255, 150, 0.08)' : 'transparent',
            topFillColor2: isBuy ? 'rgba(0, 255, 150, 0.02)' : 'transparent',
            topLineColor: 'transparent',
            bottomFillColor1: isBuy ? 'transparent' : 'rgba(0, 255, 150, 0.08)',
            bottomFillColor2: isBuy ? 'transparent' : 'rgba(0, 255, 150, 0.02)',
            bottomLineColor: 'transparent',
            lineVisible: false,
            priceLineVisible: false,
            crosshairMarkerVisible: false,
            autoscaleInfoProvider: () => null,
          });

          const tpData = zoneCandles.map((c) => ({
            time: c.time as Time,
            value: latestSig.tp,
          }));
          tpZoneSeries.setData(tpData);
          zoneSeriesRef.current.push(tpZoneSeries);

          // SL Zone (light red)
          const slZoneSeries = chart.addBaselineSeries({
            baseValue: { type: 'price', price: latestSig.entry },
            topFillColor1: isBuy ? 'transparent' : 'rgba(255, 61, 90, 0.08)',
            topFillColor2: isBuy ? 'transparent' : 'rgba(255, 61, 90, 0.02)',
            topLineColor: 'transparent',
            bottomFillColor1: isBuy ? 'rgba(255, 61, 90, 0.08)' : 'transparent',
            bottomFillColor2: isBuy ? 'rgba(255, 61, 90, 0.02)' : 'transparent',
            bottomLineColor: 'transparent',
            lineVisible: false,
            priceLineVisible: false,
            crosshairMarkerVisible: false,
            autoscaleInfoProvider: () => null,
          });

          const slData = zoneCandles.map((c) => ({
            time: c.time as Time,
            value: latestSig.sl,
          }));
          slZoneSeries.setData(slData);
          zoneSeriesRef.current.push(slZoneSeries);
        }
      } else {
        latestPricesRef.current = { entry: 0, tp: 0, sl: 0 };
        entryLineRef.current = null;
        tpLineRef.current = null;
        slLineRef.current = null;
      }

      /* --- markers --- */
      const signalMarkers: SeriesMarker<Time>[] = filtered
        .map((sig) => {
          const candle = candles.find((c) => c.time === sig.time);
          if (!candle) return null;

          if (sig.type === 'BUY') {
            return {
              time: sig.time as Time,
              position: 'belowBar' as const,
              color: '#00c87a',
              shape: 'arrowUp' as const,
              text: `BUY ${sig.strategy}`,
            };
          }

          return {
            time: sig.time as Time,
            position: 'aboveBar' as const,
            color: '#ff3d5a',
            shape: 'arrowDown' as const,
            text: `SELL ${sig.strategy}`,
          };
        })
        .filter(Boolean) as SeriesMarker<Time>[];

      const shiftMarkers: SeriesMarker<Time>[] = (structureShifts || [])
        .map((shift) => {
          const candle = candles.find((c) => c.time === shift.time);
          if (!candle) return null;

          let color = '#00e5ff';
          let shape: any = 'square';
          let position: any = 'aboveBar';
          let text = 'BOS';

          if (shift.type === 'BULLISH_BOS') {
            color = '#00f0ff';
            shape = 'arrowUp';
            position = 'belowBar';
            text = 'BOS';
          } else if (shift.type === 'BEARISH_BOS') {
            color = '#ff3d5a';
            shape = 'arrowDown';
            position = 'aboveBar';
            text = 'BOS';
          } else if (shift.type === 'BULLISH_CHOCH') {
            color = '#c72cff';
            shape = 'arrowUp';
            position = 'belowBar';
            text = 'CHOCH';
          } else if (shift.type === 'BEARISH_CHOCH') {
            color = '#8a2be2';
            shape = 'arrowDown';
            position = 'aboveBar';
            text = 'CHOCH';
          }

          return {
            time: shift.time as Time,
            position,
            color,
            shape,
            text,
          };
        })
        .filter(Boolean) as SeriesMarker<Time>[];

      const markers = [...signalMarkers, ...shiftMarkers];
      markers.sort((a, b) => (a.time as number) - (b.time as number));

      series.setMarkers(markers);
    }, [
      signals,
      activeStrategy,
      keyLevels,
      priceAlerts,
      structureShifts,
      orderBlocks,
      fvgs,
      candles.length,
      candles.length > 0 ? candles[candles.length - 1].time : 0,
      activeInstrument,
      activeTimeframe,
      getFilteredSignals,
    ]);

    /* ---- keydown zoom/fit listeners ---- */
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

        const chart = chartRef.current;
        if (!chart) return;

        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          const range = chart.timeScale().getVisibleLogicalRange();
          if (range) {
            const width = range.to - range.from;
            const center = range.from + width / 2;
            const newWidth = width * 0.7;
            chart.timeScale().setVisibleLogicalRange({
              from: center - newWidth / 2,
              to: center + newWidth / 2,
            });
          }
        } else if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          const range = chart.timeScale().getVisibleLogicalRange();
          if (range) {
            const width = range.to - range.from;
            const center = range.from + width / 2;
            const newWidth = width * 1.3;
            chart.timeScale().setVisibleLogicalRange({
              from: center - newWidth / 2,
              to: center + newWidth / 2,
            });
          }
        } else if (e.key.toLowerCase() === 'f') {
          e.preventDefault();
          chart.timeScale().fitContent();
        }
      };

      window.addEventListener('keydown', handleKeyDown);
      return () => {
        window.removeEventListener('keydown', handleKeyDown);
      };
    }, []);

    return (
      <div className="relative w-full h-full min-h-[200px]" style={{ minHeight: 200 }}>
        {candles.length === 0 && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/45 backdrop-blur-sm select-none rounded-lg">
            <div className="w-8 h-8 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin mb-3" />
            <p className="text-xs font-mono text-cyan-400/80 tracking-widest">// SECURING MARKET STREAM...</p>
          </div>
        )}
        <div
          ref={containerRef}
          className="w-full h-full"
        />
        
        {/* Floating controls for Zoom In, Zoom Out, and Fit */}
        <div className="absolute bottom-4 left-4 z-10 flex items-center gap-0.5 bg-black/60 backdrop-blur-md border border-white/10 p-1 rounded-lg shadow-xl select-none text-white/70">
          <button 
            onClick={() => {
              const chart = chartRef.current;
              if (!chart) return;
              const range = chart.timeScale().getVisibleLogicalRange();
              if (range) {
                const width = range.to - range.from;
                const center = range.from + width / 2;
                const newWidth = width * 0.7;
                chart.timeScale().setVisibleLogicalRange({
                  from: center - newWidth / 2,
                  to: center + newWidth / 2
                });
              }
            }}
            className="hover:text-white hover:bg-white/15 p-1.5 rounded transition-colors"
            title="Zoom In (Key: +)"
          >
            <ZoomIn size={14} />
          </button>
          <button 
            onClick={() => {
              const chart = chartRef.current;
              if (!chart) return;
              const range = chart.timeScale().getVisibleLogicalRange();
              if (range) {
                const width = range.to - range.from;
                const center = range.from + width / 2;
                const newWidth = width * 1.3;
                chart.timeScale().setVisibleLogicalRange({
                  from: center - newWidth / 2,
                  to: center + newWidth / 2
                });
              }
            }}
            className="hover:text-white hover:bg-white/15 p-1.5 rounded transition-colors"
            title="Zoom Out (Key: -)"
          >
            <ZoomOut size={14} />
          </button>
          <div className="h-4 w-[1px] bg-white/10 mx-1" />
          <button 
            onClick={() => chartRef.current?.timeScale().fitContent()}
            className="hover:text-white hover:bg-white/15 p-1.5 rounded transition-colors"
            title="Fit Content (Key: F)"
          >
            <Maximize size={14} />
          </button>
        </div>
      </div>
    );
  },
  )
);

TradingChart.displayName = 'TradingChart';

export default TradingChart;
