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

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

const TradingChart = memo(
  forwardRef<TradingChartRef, TradingChartProps>(
    ({ candles, signals, activeStrategy, onCrosshairMove, keyLevels, priceAlerts }, ref) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);

    // Keep track of dynamically created price lines and zone series
    const priceLinesRef = useRef<any[]>([]);
    const zoneSeriesRef = useRef<any[]>([]);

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

      const chart = createChart(containerRef.current, {
        layout: {
          background: { type: ColorType.Solid, color: '#040c14' },
          textColor: '#8892a0',
        },
        grid: {
          vertLines: { color: '#0a1a24' },
          horzLines: { color: '#0a1a24' },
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
          borderColor: '#0a1a24',
        },
        timeScale: {
          borderColor: '#0a1a24',
          timeVisible: true,
          secondsVisible: false,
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

      /* ---- cleanup ---- */
      return () => {
        observer.disconnect();
        if (onCrosshairMove) {
          chart.unsubscribeCrosshairMove(onCrosshairMove);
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

    /* ---- data & signal updates ---- */
    useEffect(() => {
      const chart = chartRef.current;
      const series = seriesRef.current;
      if (!chart || !series) return;

      /* --- set candle data --- */
      const mapped: CandlestickData<Time>[] = candles.map((c) => ({
        time: c.time as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }));
      series.setData(mapped);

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

      const filtered = getFilteredSignals(signals);

      /* --- price lines and zones for each signal --- */
      for (const sig of filtered) {
        const strategyColor =
          STRATEGY_COLORS[sig.strategy] ?? DEFAULT_STRATEGY_COLOR;

        // Entry line
        const entryLine = series.createPriceLine({
          price: sig.entry,
          color: strategyColor,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `${sig.strategy} Entry`,
        });
        priceLinesRef.current.push(entryLine);

        // Take-profit line
        const tpLine = series.createPriceLine({
          price: sig.tp,
          color: '#00ff96',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'TP',
        });
        priceLinesRef.current.push(tpLine);

        // Stop-loss line
        const slLine = series.createPriceLine({
          price: sig.sl,
          color: '#ff3d5a',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'SL',
        });
        priceLinesRef.current.push(slLine);

        // TP & SL Zones (entry to TP, entry to SL)
        // Find candles starting from the signal time to draw the zone
        const zoneCandles = candles.filter((c) => c.time >= sig.time);
        if (zoneCandles.length > 0) {
          const isBuy = sig.type === 'BUY';

          // TP Zone (light green)
          // If BUY: TP is above entry. If SELL: TP is below entry.
          const tpZoneSeries = chart.addBaselineSeries({
            baseValue: { type: 'price', price: sig.entry },
            topFillColor1: isBuy ? 'rgba(0, 255, 150, 0.08)' : 'transparent',
            topFillColor2: isBuy ? 'rgba(0, 255, 150, 0.02)' : 'transparent',
            topLineColor: 'transparent',
            bottomFillColor1: isBuy ? 'transparent' : 'rgba(0, 255, 150, 0.08)',
            bottomFillColor2: isBuy ? 'transparent' : 'rgba(0, 255, 150, 0.02)',
            bottomLineColor: 'transparent',
            lineVisible: false,
            priceLineVisible: false,
            crosshairMarkerVisible: false,
          });

          const tpData = zoneCandles.map((c) => ({
            time: c.time as Time,
            value: sig.tp,
          }));
          tpZoneSeries.setData(tpData);
          zoneSeriesRef.current.push(tpZoneSeries);

          // SL Zone (light red)
          // If BUY: SL is below entry. If SELL: SL is above entry.
          const slZoneSeries = chart.addBaselineSeries({
            baseValue: { type: 'price', price: sig.entry },
            topFillColor1: isBuy ? 'transparent' : 'rgba(255, 61, 90, 0.08)',
            topFillColor2: isBuy ? 'transparent' : 'rgba(255, 61, 90, 0.02)',
            topLineColor: 'transparent',
            bottomFillColor1: isBuy ? 'rgba(255, 61, 90, 0.08)' : 'transparent',
            bottomFillColor2: isBuy ? 'rgba(255, 61, 90, 0.02)' : 'transparent',
            bottomLineColor: 'transparent',
            lineVisible: false,
            priceLineVisible: false,
            crosshairMarkerVisible: false,
          });

          const slData = zoneCandles.map((c) => ({
            time: c.time as Time,
            value: sig.sl,
          }));
          slZoneSeries.setData(slData);
          zoneSeriesRef.current.push(slZoneSeries);
        }
      }

      /* --- markers --- */
      const markers: SeriesMarker<Time>[] = filtered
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

      // Markers must be sorted by time ascending
      markers.sort((a, b) => (a.time as number) - (b.time as number));

      series.setMarkers(markers);

      /* --- fit content --- */
      chartRef.current?.timeScale().fitContent();
    }, [candles, signals, activeStrategy, getFilteredSignals, keyLevels, priceAlerts]);

    return (
      <div
        ref={containerRef}
        className="w-full h-full"
        style={{ minHeight: 400 }}
      />
    );
  },
  )
);

TradingChart.displayName = 'TradingChart';

export default TradingChart;
