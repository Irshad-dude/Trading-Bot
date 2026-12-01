'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  createChart,
  CandlestickSeries,
  createSeriesMarkers,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type IPriceLine,
  type CandlestickData,
  type UTCTimestamp,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ActivityIcon,
  ClockIcon,
  TargetIcon,
  SparklesIcon,
  BrainCircuitIcon,
  ShieldCheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  TrendingUpIcon,
  TrendingDownIcon,
  CrosshairIcon,
} from './Icons';
import { SmcOverlayPrimitive, type SmcOverlayConfig } from './SmcChartPrimitives';

export interface BacktestTradeItem {
  trade_num: number;
  symbol: string;
  direction: string;
  entry_time: string;
  entry_price: number;
  exit_time: string;
  exit_price: number;
  stop_loss: number;
  take_profit: number;
  risk_distance: number;
  rr_ratio: string;
  result: string;
  pnl_percent: number;
  pnl_dollar: number;
  running_balance: number;
  setup_reason: string;
  trade_type?: string;
  bos_level?: number;
  idm_level?: number;
  choch_price?: number;
  fvg_top?: number;
  fvg_bottom?: number;
  timeframe?: string;
  macro_timeframe?: string;
  '4h_trend'?: string;
  four_h_trend?: string;
  sl_anchor?: string;
  entry_time_ist?: string;
  exit_time_ist?: string;
  session_name?: string;
  duration_hours?: number;
  pattern_type?: string;
  why_outcome?: string;
  lesson_learned?: string;
  adaptation_rule?: string;
  angle?: number;
}

export interface TradeCandleData {
  entry_idx?: number;
  exit_idx?: number;
  local_entry_idx?: number;
  local_exit_idx?: number;
  local_sh_idx?: number;
  local_idm_idx?: number;
  local_sweep_idx?: number;
  local_bos_idx?: number;
  local_choch_idx?: number;
  local_choch_break_idx?: number;
  local_c1_idx?: number;
  local_c2_idx?: number;
  local_c3_idx?: number;
  sh_price?: number;
  idm_price?: number;
  sweep_price?: number;
  bos_price?: number;
  bos_level?: number;
  idm_level?: number;
  choch_price?: number;
  trade_type?: string;
  fvg_top?: number;
  fvg_bottom?: number;
  entry_price?: number;
  planned_entry?: number;
  stop_loss?: number;
  take_profit?: number;
  exit_price?: number;
  direction?: string;
  result?: string;
  angle?: number;
  macro_trend?: string;
  timeframe?: string;
  macro_timeframe?: string;
  candles: [string, number, number, number, number][]; // [time, open, high, low, close]
  is_active_trade?: boolean;
  open_trade?: any;
  current_price?: number;
  setup_stage?: string;
  stage_status?: string;
  fvg_touched?: boolean;
  recent_swing_high?: { index: number; price: number; timestamp?: string } | null;
  recent_swing_low?: { index: number; price: number; timestamp?: string } | null;
}

interface TradeChartVisualizerProps {
  trade: BacktestTradeItem;
  candleData?: TradeCandleData | null;
  onPrevTrade?: () => void;
  onNextTrade?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  onClose?: () => void;
  onViewInGraph?: (tradeNum: number) => void;
}

function toUnixTime(ts: string, fallbackSec: number): UTCTimestamp {
  const parsed = Date.parse(ts);
  if (Number.isFinite(parsed)) {
    return Math.floor(parsed / 1000) as UTCTimestamp;
  }
  return fallbackSec as UTCTimestamp;
}

export default function TradeChartVisualizer({
  trade,
  candleData,
  onPrevTrade,
  onNextTrade,
  hasPrev = true,
  hasNext = true,
  onClose,
  onViewInGraph,
}: TradeChartVisualizerProps) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartApiRef = useRef<IChartApi | null>(null);
  const seriesApiRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const markersPluginRef = useRef<ReturnType<typeof createSeriesMarkers<Time>> | null>(null);
  const smcPrimitiveRef = useRef<SmcOverlayPrimitive | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);

  const [showDrawings, setShowDrawings] = useState(true);
  const [hoveredOhlc, setHoveredOhlc] = useState<{
    timeLabel: string;
    open: number;
    high: number;
    low: number;
    close: number;
  } | null>(null);

  const isLiveCandidate = trade.result === 'LIVE_CANDIDATE';
  const isLiveActive = trade.result === 'ACTIVE_OPEN';
  const isWin = trade.result === 'WIN';
  const isLong = trade.direction === 'LONG' || trade.direction === 'BUY';

  // Normalize candles into ascending Lightweight Charts bars + timestamp lookup
  const { bars, rawCandles } = useMemo(() => {
    const raw = candleData?.candles && candleData.candles.length > 0 ? candleData.candles : [];
    const seen = new Set<number>();
    const outBars: CandlestickData<UTCTimestamp>[] = [];
    const outRaw: [string, number, number, number, number][] = [];

    let lastSec = 0;
    for (let i = 0; i < raw.length; i++) {
      const [ts, o, h, l, c] = raw[i];
      let sec = toUnixTime(ts, lastSec + 300);
      if (sec <= lastSec) {
        sec = (lastSec + 1) as UTCTimestamp;
      }
      if (seen.has(sec)) continue;
      seen.add(sec);
      lastSec = sec;
      outBars.push({ time: sec, open: o, high: h, low: l, close: c });
      outRaw.push(raw[i]);
    }
    return { bars: outBars, rawCandles: outRaw };
  }, [candleData]);

  const candleCount = bars.length;

  // Effective price levels
  const effectiveEntryPrice =
    trade.entry_price && trade.entry_price > 0
      ? trade.entry_price
      : candleData?.entry_price && candleData.entry_price > 0
      ? candleData.entry_price
      : 0;
  const effectiveStopLoss =
    trade.stop_loss && trade.stop_loss > 0
      ? trade.stop_loss
      : candleData?.stop_loss && candleData.stop_loss > 0
      ? candleData.stop_loss
      : 0;
  const effectiveTakeProfit =
    trade.take_profit && trade.take_profit > 0
      ? trade.take_profit
      : candleData?.take_profit && candleData.take_profit > 0
      ? candleData.take_profit
      : 0;

  // Resolve real candle indices
  const realEntryIdx = useMemo(() => {
    if (candleCount === 0 || effectiveEntryPrice <= 0) {
      return isLiveCandidate ? Math.max(0, candleCount - 1) : Math.max(0, candleCount - 8);
    }
    if (
      candleData?.local_entry_idx != null &&
      candleData.local_entry_idx >= 0 &&
      candleData.local_entry_idx < candleCount
    ) {
      return candleData.local_entry_idx;
    }
    let bestIdx = -1;
    let minDiff = Infinity;
    for (let i = candleCount - 1; i >= 0; i--) {
      const bar = bars[i];
      if (effectiveEntryPrice >= bar.low && effectiveEntryPrice <= bar.high) {
        return i;
      }
      const diff = Math.min(
        Math.abs(bar.high - effectiveEntryPrice),
        Math.abs(bar.low - effectiveEntryPrice)
      );
      if (diff < minDiff) {
        minDiff = diff;
        bestIdx = i;
      }
    }
    return bestIdx !== -1 ? bestIdx : Math.max(0, candleCount - 1);
  }, [bars, candleCount, effectiveEntryPrice, candleData?.local_entry_idx, isLiveCandidate]);

  const realC1Idx = useMemo(() => {
    if (
      candleData?.local_c1_idx != null &&
      candleData.local_c1_idx >= 0 &&
      candleData.local_c1_idx < candleCount
    ) {
      return candleData.local_c1_idx;
    }
    return Math.max(0, realEntryIdx - 3);
  }, [candleData?.local_c1_idx, realEntryIdx, candleCount]);

  const realExitIdx = useMemo(() => {
    if (trade.result === 'ACTIVE_OPEN' || isLiveActive) {
      return Math.max(0, candleCount - 1);
    }
    if (
      candleData?.local_exit_idx != null &&
      candleData.local_exit_idx >= 0 &&
      candleData.local_exit_idx < candleCount
    ) {
      return candleData.local_exit_idx;
    }
    return Math.min(candleCount - 1, realEntryIdx + 6);
  }, [trade.result, isLiveActive, candleData?.local_exit_idx, candleCount, realEntryIdx]);

  // ── Step-by-Step SMC Strategy Gating (Rule #10: Progressive Milestone & Anti-Air Rules) ──
  const confirmedBosPrice =
    trade.bos_level && trade.bos_level > 0
      ? trade.bos_level
      : candleData?.bos_level && candleData.bos_level > 0
      ? candleData.bos_level
      : candleData?.bos_price && candleData.bos_price > 0
      ? candleData.bos_price
      : 0;
  const hasBos = Boolean(confirmedBosPrice > 0);

  const idmPrice =
    trade.idm_level && trade.idm_level > 0
      ? trade.idm_level
      : candleData?.idm_price && candleData.idm_price > 0
      ? candleData.idm_price
      : candleData?.idm_level && candleData.idm_level > 0
      ? candleData.idm_level
      : 0;
  const hasIdm = Boolean(idmPrice > 0);

  const chochPrice = candleData?.choch_price ?? trade.choch_price ?? 0;
  const hasChoch = chochPrice > 0;
  const isReversal =
    trade.trade_type === 'REVERSAL_CHOCH' || candleData?.trade_type === 'REVERSAL_CHOCH';

  const fvgTopVal =
    trade.fvg_top && trade.fvg_top > 0
      ? trade.fvg_top
      : candleData?.fvg_top && candleData.fvg_top > 0
      ? candleData.fvg_top
      : undefined;
  const fvgBottomVal =
    trade.fvg_bottom && trade.fvg_bottom > 0
      ? trade.fvg_bottom
      : candleData?.fvg_bottom && candleData.fvg_bottom > 0
      ? candleData.fvg_bottom
      : undefined;
  const hasFvg = Boolean(
    hasBos &&
      fvgTopVal !== undefined &&
      fvgBottomVal !== undefined &&
      fvgTopVal > 0 &&
      fvgBottomVal > 0
  );

  const fvgTopPrice =
    hasFvg && fvgTopVal !== undefined && fvgBottomVal !== undefined
      ? Math.max(fvgTopVal, fvgBottomVal)
      : 0;
  const fvgBottomPrice =
    hasFvg && fvgTopVal !== undefined && fvgBottomVal !== undefined
      ? Math.min(fvgTopVal, fvgBottomVal)
      : 0;

  const isTouchConfirmed = Boolean(
    trade.result === 'ACTIVE_OPEN' ||
      trade.result === 'WIN' ||
      trade.result === 'LOSS' ||
      candleData?.is_active_trade ||
      candleData?.fvg_touched === true ||
      candleData?.setup_stage === 'FVG_TOUCH' ||
      candleData?.setup_stage === 'ENTRY_CONFIRMATION' ||
      candleData?.setup_stage === 'ACTIVE_TRADE'
  );

  const hasPlannedLevels = Boolean(
    hasFvg &&
      isTouchConfirmed &&
      effectiveEntryPrice > 0 &&
      effectiveStopLoss > 0 &&
      effectiveTakeProfit > 0
  );

  // Build SmcOverlayConfig for Lightweight Charts Canvas Primitive
  const smcOverlayConfig = useMemo<SmcOverlayConfig>(() => {
    const safeTime = (idx: number | null | undefined, fallbackIdx: number): Time | undefined => {
      if (candleCount === 0) return undefined;
      const clamped = Math.max(0, Math.min(candleCount - 1, idx ?? fallbackIdx));
      return bars[clamped]?.time;
    };

    const swingHigh =
      candleData?.recent_swing_high &&
      candleData.recent_swing_high.index >= 0 &&
      candleData.recent_swing_high.index < candleCount
        ? {
            time: bars[candleData.recent_swing_high.index].time,
            price: candleData.recent_swing_high.price,
            label: isLong ? 'HH' : 'LH',
          }
        : null;

    const swingLow =
      candleData?.recent_swing_low &&
      candleData.recent_swing_low.index >= 0 &&
      candleData.recent_swing_low.index < candleCount
        ? {
            time: bars[candleData.recent_swing_low.index].time,
            price: candleData.recent_swing_low.price,
            label: isLong ? 'HL' : 'LL',
          }
        : null;

    return {
      showDrawings,
      isLiveCandidate,
      isLong,
      swingHigh,
      swingLow,
      hasIdm,
      idmPrice,
      idmStartTime: safeTime(
        candleData?.local_idm_idx,
        isLiveCandidate ? Math.max(0, candleCount - 12) : Math.max(0, realC1Idx - 2)
      ),
      idmEndTime: safeTime(candleData?.local_sweep_idx, candleCount - 1),
      hasBos,
      bosPrice: confirmedBosPrice,
      bosStartTime: safeTime(
        candleData?.local_sh_idx,
        isLiveCandidate ? Math.max(0, candleCount - 15) : realC1Idx
      ),
      bosEndTime: safeTime(candleData?.local_bos_idx, candleCount - 1),
      hasChoch,
      chochPrice,
      chochStartTime: safeTime(candleData?.local_choch_idx, Math.max(0, realC1Idx - 4)),
      chochEndTime: safeTime(candleData?.local_choch_break_idx, candleCount - 1),
      hasFvg,
      fvgTop: fvgTopPrice,
      fvgBottom: fvgBottomPrice,
      fvgStartTime: safeTime(realC1Idx, Math.max(0, candleCount - 4)),
      fvgEndTime: safeTime(realEntryIdx, candleCount - 1),
      hasPlannedLevels,
      entryPrice: effectiveEntryPrice,
      stopLoss: effectiveStopLoss,
      takeProfit: effectiveTakeProfit,
      entryTime: safeTime(realEntryIdx, candleCount - 1),
      c1Time: safeTime(realC1Idx, Math.max(0, candleCount - 4)),
      exitTime: safeTime(realExitIdx, candleCount - 1),
      isLiveActive,
    };
  }, [
    bars,
    candleCount,
    candleData,
    showDrawings,
    isLiveCandidate,
    isLong,
    hasIdm,
    idmPrice,
    hasBos,
    confirmedBosPrice,
    hasChoch,
    chochPrice,
    hasFvg,
    fvgTopPrice,
    fvgBottomPrice,
    hasPlannedLevels,
    effectiveEntryPrice,
    effectiveStopLoss,
    effectiveTakeProfit,
    realC1Idx,
    realEntryIdx,
    realExitIdx,
    isLiveActive,
  ]);

  // ── 1. Initialize TradingView Lightweight Chart instance ──
  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth || 960,
      height: 460,
      layout: {
        background: { color: '#ffffff' },
        textColor: '#475569',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        fontSize: 11,
        attributionLogo: true,
      },
      grid: {
        vertLines: { color: '#f1f5f9' },
        horzLines: { color: '#f1f5f9' },
      },
      crosshair: {
        mode: 0,
        vertLine: {
          color: '#94a3b8',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#0f172a',
        },
        horzLine: {
          color: '#94a3b8',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#0f172a',
        },
      },
      rightPriceScale: {
        borderColor: '#e2e8f0',
        scaleMargins: {
          top: 0.14,
          bottom: 0.14,
        },
      },
      timeScale: {
        borderColor: '#e2e8f0',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 8,
        barSpacing: 9,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981',
      downColor: '#ef4444',
      borderUpColor: '#059669',
      borderDownColor: '#dc2626',
      wickUpColor: '#059669',
      wickDownColor: '#dc2626',
    });

    const markersPlugin = createSeriesMarkers(candleSeries, []);
    const smcPrimitive = new SmcOverlayPrimitive(smcOverlayConfig);
    candleSeries.attachPrimitive(smcPrimitive);

    chartApiRef.current = chart;
    seriesApiRef.current = candleSeries;
    markersPluginRef.current = markersPlugin;
    smcPrimitiveRef.current = smcPrimitive;

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData) {
        setHoveredOhlc(null);
        return;
      }
      const data = param.seriesData.get(candleSeries) as CandlestickData<UTCTimestamp> | undefined;
      if (!data) {
        setHoveredOhlc(null);
        return;
      }
      const d = new Date(Number(param.time) * 1000);
      setHoveredOhlc({
        timeLabel: d.toISOString().slice(5, 16).replace('T', ' ') + ' UTC',
        open: data.open,
        high: data.high,
        low: data.low,
        close: data.close,
      });
    });

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          chart.applyOptions({ width: entry.contentRect.width });
        }
      }
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      chart.remove();
      chartApiRef.current = null;
      seriesApiRef.current = null;
      markersPluginRef.current = null;
      smcPrimitiveRef.current = null;
      priceLinesRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── 2. Update Candlestick Data, Markers, Price Lines & SMC Primitives ──
  useEffect(() => {
    const chart = chartApiRef.current;
    const series = seriesApiRef.current;
    const markersPlugin = markersPluginRef.current;
    const smcPrimitive = smcPrimitiveRef.current;
    if (!chart || !series || !markersPlugin || !smcPrimitive) return;

    series.setData(bars);

    // Update SMC Canvas Primitive
    smcPrimitive.updateConfig(smcOverlayConfig);

    // Clear previous price lines
    for (const pl of priceLinesRef.current) {
      series.removePriceLine(pl);
    }
    priceLinesRef.current = [];

    if (showDrawings) {
      const addLine = (
        price: number,
        title: string,
        color: string,
        lineStyle: LineStyle = LineStyle.Dashed
      ) => {
        if (!Number.isFinite(price) || price <= 0) return;
        const pl = series.createPriceLine({
          price,
          color,
          lineWidth: 1,
          lineStyle,
          axisLabelVisible: true,
          title,
          lineVisible: false, // Segment drawn cleanly by SmcOverlayPrimitive without shooting across entire chart
        });
        priceLinesRef.current.push(pl);
      };

      if (hasBos && confirmedBosPrice > 0) {
        addLine(confirmedBosPrice, 'BOS', '#0369a1');
      }
      if (hasIdm && idmPrice > 0) {
        addLine(idmPrice, 'IDM', '#7e22ce');
      }
      if (hasChoch && chochPrice > 0) {
        addLine(chochPrice, 'CHoCH', '#ea580c');
      }
      if (hasFvg) {
        addLine(fvgTopPrice, 'FVG TOP', '#d97706');
        addLine(fvgBottomPrice, 'FVG BOT', '#d97706');
      }
      if (hasPlannedLevels) {
        addLine(effectiveTakeProfit, 'TP (1:2)', '#15803d');
        addLine(effectiveEntryPrice, isLiveCandidate ? 'PLANNED' : 'ENTRY', '#16a34a');
        addLine(effectiveStopLoss, 'SL (C1)', '#be123c');
      }
      if (isLiveCandidate && !hasBos) {
        if (candleData?.recent_swing_high) {
          addLine(candleData.recent_swing_high.price, isLong ? 'HH' : 'LH', '#0284c7');
        }
        if (candleData?.recent_swing_low) {
          addLine(candleData.recent_swing_low.price, isLong ? 'HL' : 'LL', '#be123c');
        }
      }
    }

    // Series markers for executed / active trades (Entry & Exit)
    const markers: SeriesMarker<Time>[] = [];
    if (showDrawings && candleCount > 0 && hasPlannedLevels && !isLiveCandidate) {
      const entryBar = bars[Math.min(candleCount - 1, Math.max(0, realEntryIdx))];
      if (entryBar) {
        markers.push({
          time: entryBar.time,
          position: isLong ? 'belowBar' : 'aboveBar',
          color: '#16a34a',
          shape: isLong ? 'arrowUp' : 'arrowDown',
          text: `ENTRY $${effectiveEntryPrice.toFixed(1)}`,
        });
      }
      if (!isLiveActive && realExitIdx !== realEntryIdx) {
        const exitBar = bars[Math.min(candleCount - 1, Math.max(0, realExitIdx))];
        if (exitBar) {
          markers.push({
            time: exitBar.time,
            position: isLong ? 'aboveBar' : 'belowBar',
            color: isWin ? '#10b981' : '#ef4444',
            shape: 'circle',
            text: isWin ? 'TP HIT' : 'SL HIT',
          });
        }
      }
    }
    markersPlugin.setMarkers(markers);

    if (candleCount > 0) {
      const fromIdx = Math.max(0, candleCount - 65);
      chart.timeScale().setVisibleLogicalRange({
        from: fromIdx,
        to: candleCount + 5,
      });
    }
  }, [
    bars,
    candleCount,
    smcOverlayConfig,
    showDrawings,
    hasBos,
    confirmedBosPrice,
    hasIdm,
    idmPrice,
    hasChoch,
    chochPrice,
    hasFvg,
    fvgTopPrice,
    fvgBottomPrice,
    hasPlannedLevels,
    effectiveEntryPrice,
    effectiveStopLoss,
    effectiveTakeProfit,
    isLiveCandidate,
    isLiveActive,
    isLong,
    isWin,
    realEntryIdx,
    realExitIdx,
    candleData?.recent_swing_high,
    candleData?.recent_swing_low,
  ]);

  const handleScrollEarlier = () => {
    const chart = chartApiRef.current;
    if (!chart) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    chart.timeScale().setVisibleLogicalRange({
      from: range.from - 20,
      to: range.to - 20,
    });
  };

  const handleScrollLater = () => {
    const chart = chartApiRef.current;
    if (!chart) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    chart.timeScale().setVisibleLogicalRange({
      from: range.from + 20,
      to: range.to + 20,
    });
  };

  const handleCenterSetup = () => {
    const chart = chartApiRef.current;
    if (!chart || candleCount === 0) return;
    chart.timeScale().setVisibleLogicalRange({
      from: Math.max(0, candleCount - 65),
      to: candleCount + 5,
    });
  };

  const handleZoomIn = () => {
    const chart = chartApiRef.current;
    if (!chart) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    const span = range.to - range.from;
    const center = (range.from + range.to) / 2;
    const nextSpan = Math.max(12, span * 0.75);
    chart.timeScale().setVisibleLogicalRange({
      from: center - nextSpan / 2,
      to: center + nextSpan / 2,
    });
  };

  const handleZoomOut = () => {
    const chart = chartApiRef.current;
    if (!chart) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    const span = range.to - range.from;
    const center = (range.from + range.to) / 2;
    const nextSpan = Math.min(Math.max(candleCount + 20, 120), span * 1.33);
    chart.timeScale().setVisibleLogicalRange({
      from: center - nextSpan / 2,
      to: center + nextSpan / 2,
    });
  };

  const isGold = trade.symbol === 'XAUUSD' || trade.symbol?.includes('XAU');
  const isBtc =
    trade.symbol === 'BTCUSD' || trade.symbol === 'BTCUSDT' || trade.symbol?.includes('BTC');
  const isEth =
    trade.symbol === 'ETHUSD' || trade.symbol === 'ETHUSDT' || trade.symbol?.includes('ETH');

  const lastRaw = rawCandles[rawCandles.length - 1];
  const displayOhlc = hoveredOhlc ?? (lastRaw
    ? {
        timeLabel: lastRaw[0].slice(5, 16).replace('T', ' ') + ' UTC',
        open: lastRaw[1],
        high: lastRaw[2],
        low: lastRaw[3],
        close: lastRaw[4],
      }
    : null);

  return (
    <Card className="bg-white border-slate-200 rounded-2xl overflow-hidden shadow-sm flex flex-col p-0 gap-0">
      {/* ── Top Header Bar ── */}
      <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="font-bold font-mono text-slate-900 text-sm tracking-tight">
              {isLiveCandidate
                ? `Candidate: ${trade.symbol}`
                : isLiveActive
                ? `Active Position: ${trade.symbol}`
                : `Trade #${trade.trade_num}`}
            </span>
            <Badge
              variant="outline"
              className="font-mono font-semibold bg-white border-slate-200 text-slate-700"
            >
              {isGold ? 'Gold (XAU/USD)' : isBtc ? 'Bitcoin (BTC)' : isEth ? 'Ethereum (ETH)' : trade.symbol}
            </Badge>
            <Badge
              variant="outline"
              className="font-mono font-bold bg-indigo-50 border-indigo-200 text-indigo-700 flex items-center gap-1"
            >
              <ClockIcon className="w-3 h-3 text-indigo-600" />
              {candleData?.timeframe || '5M'} Chart
            </Badge>
          </div>

          <Badge
            variant="outline"
            className={`text-[10px] font-bold uppercase tracking-wider font-mono flex items-center gap-1 ${
              isLong
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            {isLong ? (
              <TrendingUpIcon className="w-3 h-3 text-emerald-600" />
            ) : (
              <TrendingDownIcon className="w-3 h-3 text-rose-600" />
            )}
            {trade.direction}
          </Badge>

          {isLiveCandidate ? (
            hasBos ? (
              <Badge
                variant="outline"
                className="text-[10px] font-bold uppercase tracking-wider font-mono bg-amber-50 text-amber-800 border-amber-300 flex items-center gap-1.5"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                WAITING FOR ENTRY ({candleData?.setup_stage?.replace(/_/g, ' ') || 'FVG RETRACE'})
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="text-[10px] font-bold uppercase tracking-wider font-mono bg-sky-50 text-sky-800 border-sky-300 flex items-center gap-1.5"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" />
                SCANNING {candleData?.timeframe || '5M'} RANGE · WAITING FOR BREAKOUT
              </Badge>
            )
          ) : isLiveActive ? (
            <Badge
              variant="outline"
              className="text-[10px] font-bold uppercase tracking-wider font-mono bg-sky-50 text-sky-700 border-sky-200 flex items-center gap-1.5"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" />
              ACTIVE POSITION
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className={`text-[10px] font-bold uppercase tracking-wider font-mono ${
                isWin
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              {trade.result} ({trade.pnl_dollar >= 0 ? `+$${trade.pnl_dollar}` : `-$${Math.abs(trade.pnl_dollar)}`})
            </Badge>
          )}

          {isLiveCandidate && (
            <Badge
              variant="outline"
              className="text-[10px] font-bold uppercase tracking-wider font-mono bg-slate-100 text-slate-600 border-slate-200"
            >
              NO POSITION OPEN
            </Badge>
          )}

          {isLiveActive && (
            <Badge
              variant="outline"
              className={`text-[10px] font-bold font-mono ${
                trade.pnl_dollar >= 0
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              Unrealized P&L: {trade.pnl_dollar >= 0 ? `+$${trade.pnl_dollar.toFixed(2)}` : `-$${Math.abs(trade.pnl_dollar).toFixed(2)}`}
            </Badge>
          )}

          <Badge
            variant="outline"
            className={`text-[10px] font-bold uppercase tracking-wider font-mono ${
              isReversal
                ? 'bg-amber-50 text-amber-800 border-amber-300'
                : 'bg-sky-50 text-sky-700 border-sky-200'
            }`}
          >
            {isReversal ? 'Reversal (CHoCH Break)' : 'Continuation (BOS Break)'}
          </Badge>

          <Badge
            variant="outline"
            className={`text-[10px] font-bold uppercase tracking-wider font-mono ${
              (trade['4h_trend'] || trade.four_h_trend || 'BULLISH') === 'BULLISH'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            {candleData?.macro_timeframe || trade.macro_timeframe || '30M'} Trend:{' '}
            {trade['4h_trend'] || trade.four_h_trend || 'BULLISH'}
          </Badge>

          {trade.angle !== undefined && (
            <Badge
              variant="outline"
              className="text-[10px] font-bold uppercase tracking-wider font-mono bg-violet-50 text-violet-700 border-violet-200"
            >
              Angle: {trade.angle.toFixed(2)}° (Impulse)
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={showDrawings ? 'default' : 'outline'}
            onClick={() => setShowDrawings((d) => !d)}
            className={`h-7 px-3.5 rounded-lg text-xs font-mono font-bold whitespace-nowrap shrink-0 cursor-pointer ${
              showDrawings
                ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                : 'bg-white text-slate-600 border-slate-200'
            }`}
          >
            <span className={`w-2 h-2 rounded-full mr-1.5 ${showDrawings ? 'bg-emerald-300' : 'bg-slate-300'}`} />
            {showDrawings ? 'Drawings: On' : 'Drawings: Off'}
          </Button>

          {onViewInGraph && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onViewInGraph(trade.trade_num)}
              className="h-7 px-3 rounded-lg text-xs font-mono font-semibold text-indigo-700 bg-indigo-50 border-indigo-200 hover:bg-indigo-100 cursor-pointer"
            >
              <ActivityIcon className="w-3.5 h-3.5 mr-1 text-indigo-600" />
              View in Graph
            </Button>
          )}

          <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 shadow-2xs">
            <button
              onClick={onPrevTrade}
              disabled={!hasPrev}
              className="px-2 py-1 text-xs font-mono text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded disabled:opacity-30 disabled:pointer-events-none flex items-center gap-1 transition-colors cursor-pointer"
            >
              <ChevronLeftIcon className="w-3.5 h-3.5" />
              Prev
            </button>
            <div className="w-px h-3.5 bg-slate-200 mx-0.5" />
            <button
              onClick={onNextTrade}
              disabled={!hasNext}
              className="px-2 py-1 text-xs font-mono text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded disabled:opacity-30 disabled:pointer-events-none flex items-center gap-1 transition-colors cursor-pointer"
            >
              Next
              <ChevronRightIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          {onClose && (
            <Button
              size="sm"
              variant="ghost"
              onClick={onClose}
              className="h-7 w-7 p-0 text-slate-400 hover:text-slate-700 cursor-pointer"
              title="Close Chart"
            >
              ✕
            </Button>
          )}
        </div>
      </div>

      {/* ── Strategy Reason Banner & Live OHLC Readout ── */}
      <div className="px-5 py-2.5 bg-white border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-600">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-semibold text-slate-900">SMC Setup:</span>
          <span>{trade.setup_reason}</span>
          {hasFvg && (
            <Badge
              variant="outline"
              className="bg-amber-50 text-amber-800 border-amber-200 text-[10px] font-bold"
            >
              FVG Gap: ${fvgBottomPrice.toFixed(2)} – ${fvgTopPrice.toFixed(2)} (5M Touch)
            </Badge>
          )}
          <Badge
            variant="outline"
            className="bg-indigo-50 text-indigo-700 border-indigo-200 text-[10px] font-bold"
          >
            SL: {trade.sl_anchor || 'C1 Candle Extreme (Rule #8)'}
          </Badge>
        </div>

        <div className="flex items-center gap-3 text-[11px] tabular-nums">
          {displayOhlc ? (
            <span className="flex items-center gap-2 bg-slate-50 px-2.5 py-1 rounded-md border border-slate-200">
              <CrosshairIcon className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-slate-500">{displayOhlc.timeLabel}</span>
              <span>
                O:<b className="text-slate-800 ml-0.5">{displayOhlc.open.toFixed(2)}</b>
              </span>
              <span>
                H:<b className="text-emerald-600 ml-0.5">{displayOhlc.high.toFixed(2)}</b>
              </span>
              <span>
                L:<b className="text-rose-600 ml-0.5">{displayOhlc.low.toFixed(2)}</b>
              </span>
              <span>
                C:<b className="text-slate-900 ml-0.5">{displayOhlc.close.toFixed(2)}</b>
              </span>
            </span>
          ) : (
            <span className="text-slate-400 flex items-center gap-1">
              <CrosshairIcon className="w-3.5 h-3.5" />
              Hover crosshair over any candle to inspect OHLC
            </span>
          )}
        </div>
      </div>

      {/* ── Step-by-Step Trade Flow Bar ── */}
      <div className="px-5 py-2 bg-slate-900 text-slate-200 border-b border-slate-800 flex flex-wrap items-center gap-2 text-[10.5px] font-mono">
        {isLiveCandidate && !hasBos ? (
          <>
            <span className="font-bold text-sky-400 uppercase tracking-wider mr-1">
              {candleData?.timeframe || '5M'} Structure Scanner:
            </span>
            <span className="px-2 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-700 font-semibold">
              Range High (HH):{' '}
              {candleData?.recent_swing_high ? `$${candleData.recent_swing_high.price.toLocaleString()}` : 'Scanning...'}
            </span>
            <span className="px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-700 font-semibold">
              Range Low (LL):{' '}
              {candleData?.recent_swing_low ? `$${candleData.recent_swing_low.price.toLocaleString()}` : 'Scanning...'}
            </span>
            <span className="px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700 font-bold">
              Waiting for {candleData?.timeframe || '5M'} candle body close beyond swing levels
            </span>
          </>
        ) : (
          <>
            <span className="font-bold text-slate-400 uppercase tracking-wider mr-1">Trade Flow:</span>
            <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700 font-semibold">
              ① {isLong ? 'Higher High (HH)' : 'Lower Low (LL)'}
            </span>
            <span className="text-slate-500">→</span>
            <span className="px-2 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-700 font-bold">
              ② IDM Sweep {hasIdm ? `($${idmPrice.toLocaleString()})` : ''}
            </span>
            <span className="text-slate-500">→</span>
            <span className="px-2 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-700 font-bold">
              ③ BOS Break {hasBos && confirmedBosPrice > 0 ? `($${confirmedBosPrice.toLocaleString()})` : ''}
            </span>
            <span className="text-slate-500">→</span>
            <span className="px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700 font-bold">
              ④ 3-Candle FVG Gap Box
            </span>
            <span className="text-slate-500">→</span>
            <span className="px-2 py-0.5 rounded bg-emerald-900 text-emerald-200 border border-emerald-500 font-extrabold">
              ⑤ Retrace Entry ({isLong ? 'Buy' : 'Sell'} @ ${effectiveEntryPrice.toLocaleString()})
            </span>
            <span className="text-slate-500">→</span>
            <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-600 font-semibold">
              ⑥ Rule #8 C1 SL & 1:2 TP
            </span>
          </>
        )}
      </div>

      {/* ── Drawn Structure Elements Legend ── */}
      <div className="px-5 py-2 bg-slate-100/70 border-b border-slate-200/80 flex flex-wrap items-center justify-between text-xs font-mono gap-2">
        {showDrawings ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mr-1">
              Drawn on Chart:
            </span>
            {isLiveCandidate && !hasBos ? (
              <>
                {candleData?.recent_swing_high && (
                  <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-900 border border-sky-300 font-bold text-[10px] flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-600" />
                    {isLong ? 'HH' : 'LH'} (${candleData.recent_swing_high.price.toFixed(1)})
                  </span>
                )}
                {candleData?.recent_swing_low && (
                  <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-900 border border-rose-300 font-bold text-[10px] flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                    {isLong ? 'HL' : 'LL'} (${candleData.recent_swing_low.price.toFixed(1)})
                  </span>
                )}
                {hasIdm && (
                  <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-900 border border-purple-300 font-bold text-[10px] flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-purple-600" />
                    IDM (${idmPrice.toFixed(1)})
                  </span>
                )}
                <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 border border-slate-300 font-semibold text-[10px]">
                  No BOS in current range · Waiting for breakout
                </span>
              </>
            ) : (
              <>
                {hasChoch && (
                  <span className="px-2 py-0.5 rounded bg-orange-100 text-orange-900 border border-orange-300 font-bold text-[10px] flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-orange-600" />
                    CHoCH (${chochPrice.toFixed(1)})
                  </span>
                )}
                {hasIdm && (
                  <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-900 border border-purple-300 font-bold text-[10px] flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-purple-600" />
                    IDM (${idmPrice.toFixed(1)})
                  </span>
                )}
                {hasBos && confirmedBosPrice > 0 && (
                  <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-900 border border-sky-300 font-bold text-[10px] flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-600" />
                    BOS (${confirmedBosPrice.toFixed(1)})
                  </span>
                )}
                {hasFvg && (
                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[10px] flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
                    FVG (${fvgBottomPrice.toFixed(1)} – ${fvgTopPrice.toFixed(1)})
                  </span>
                )}
                {hasPlannedLevels && (
                  <>
                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold text-[10px] flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                      Entry (${effectiveEntryPrice.toLocaleString()})
                    </span>
                    <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-900 border border-rose-300 font-bold text-[10px] flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                      SL (${effectiveStopLoss.toLocaleString()})
                    </span>
                    <span className="px-2 py-0.5 rounded bg-green-100 text-green-900 border border-green-300 font-bold text-[10px] flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-green-600" />
                      TP (${effectiveTakeProfit.toLocaleString()})
                    </span>
                  </>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2 text-slate-400">
            <span>SMC Drawings Hidden — Showing Pure Price Action Candlesticks</span>
          </div>
        )}
        <span className="text-[11px] font-bold text-indigo-700">
          TradingView Lightweight Charts · 60fps Canvas
        </span>
      </div>

      {/* ── TradingView Lightweight Charts Canvas Container ── */}
      <div className="w-full bg-white relative">
        {candleCount === 0 && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/85 text-xs font-mono text-slate-400">
            Waiting for {candleData?.timeframe || '5M'} closed candles...
          </div>
        )}
        <div ref={chartContainerRef} className="w-full h-[460px]" />
      </div>

      {/* ── Chart Navigation & Zoom Toolbar ── */}
      <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mr-1">
            Chart Slide:
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={handleScrollEarlier}
            className="h-7 px-2.5 text-xs font-mono font-bold cursor-pointer"
          >
            ◀ Earlier
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleCenterSetup}
            className="h-7 px-2.5 text-xs font-mono font-bold border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 cursor-pointer"
          >
            ↺ Center Setup
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleScrollLater}
            className="h-7 px-2.5 text-xs font-mono font-bold cursor-pointer"
          >
            Later ▶
          </Button>
        </div>

        <div className="text-[11px] text-slate-400 hidden md:block">
          Drag chart to pan · Scroll wheel to zoom
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mr-1">
            Zoom:
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={handleZoomOut}
            className="h-7 w-7 p-0 font-bold cursor-pointer"
            title="Zoom Out"
          >
            −
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleZoomIn}
            className="h-7 w-7 p-0 font-bold cursor-pointer"
            title="Zoom In"
          >
            +
          </Button>
        </div>
      </div>

      {/* ── Bottom Summary Row ── */}
      <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 grid grid-cols-2 md:grid-cols-5 gap-4 text-xs font-mono tabular-nums">
        {isLiveCandidate && !hasBos ? (
          <>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-semibold">
                Confirmed Swing High ({isLong ? 'HH' : 'LH'})
              </span>
              <span className="text-sky-700 font-bold block text-sm">
                {candleData?.recent_swing_high
                  ? `$${candleData.recent_swing_high.price.toLocaleString()}`
                  : 'Scanning'}
              </span>
              <span className="text-slate-400 text-[10px] block">
                {candleData?.recent_swing_high?.timestamp
                  ? candleData.recent_swing_high.timestamp.slice(11, 16) + ' UTC'
                  : '5M Closed Bar'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-semibold">
                Confirmed Swing Low ({isLong ? 'HL' : 'LL'})
              </span>
              <span className="text-rose-700 font-bold block text-sm">
                {candleData?.recent_swing_low
                  ? `$${candleData.recent_swing_low.price.toLocaleString()}`
                  : 'Scanning'}
              </span>
              <span className="text-slate-400 text-[10px] block">
                {candleData?.recent_swing_low?.timestamp
                  ? candleData.recent_swing_low.timestamp.slice(11, 16) + ' UTC'
                  : '5M Closed Bar'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-semibold">
                Live Price (Last Closed)
              </span>
              <span className="text-slate-900 font-bold block text-sm">
                $
                {candleData?.current_price
                  ? candleData.current_price.toLocaleString()
                  : rawCandles[rawCandles.length - 1]?.[4]?.toLocaleString() ?? '—'}
              </span>
              <span className="text-slate-400 text-[10px] block">
                Spread: ${(trade as any)?.spread ? (trade as any).spread.toFixed(2) : '0.01'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-semibold">
                Structure Condition
              </span>
              <span className="text-amber-800 font-bold block text-sm">In Range (No BOS)</span>
              <span className="text-slate-400 text-[10px] block">Waiting Candle Body Close</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-semibold">
                Strategy State
              </span>
              <span className="font-bold text-sm block text-sky-700">
                SCANNING {candleData?.timeframe || '5M'}
              </span>
              <span className="text-slate-500 text-[10px] block">
                TradingView SMC Synced
              </span>
            </div>
          </>
        ) : (
          <>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-semibold">
                {isLiveCandidate ? 'Planned Entry (FVG Boundary)' : 'Entry (IST Kolkata)'}
              </span>
              <span className="text-slate-700">
                {trade.entry_time_ist || trade.entry_time.slice(0, 16)}
              </span>
              <span className="text-sky-700 font-bold block">
                ${effectiveEntryPrice.toLocaleString()}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-semibold">
                {isLiveCandidate ? 'Planned Take Profit (1:2 RR)' : 'Exit (IST Kolkata)'}
              </span>
              <span className="text-slate-700">
                {trade.exit_time_ist || trade.exit_time.slice(0, 16)}
              </span>
              <span className={isWin ? 'text-emerald-600 font-bold block' : 'text-slate-700 font-bold block'}>
                ${effectiveTakeProfit.toLocaleString()}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-semibold">
                {isLiveCandidate ? 'Planned Stop Loss' : 'Stop Loss (1R)'}
              </span>
              <span className="text-rose-600 font-medium">
                ${effectiveStopLoss.toLocaleString()}
              </span>
              <span className="text-slate-400 text-[10px] block">
                Risk: ${trade.risk_distance ? trade.risk_distance.toFixed(1) : '—'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-semibold">
                Take Profit (2R)
              </span>
              <span className="text-emerald-600 font-medium">
                ${effectiveTakeProfit.toLocaleString()}
              </span>
              <span className="text-slate-400 text-[10px] block">R:R {trade.rr_ratio}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-semibold">
                {isLiveCandidate ? 'Setup Status' : 'Result & Duration'}
              </span>
              <span
                className={`font-bold text-sm block ${
                  isLiveCandidate
                    ? 'text-amber-700'
                    : isWin
                    ? 'text-emerald-600'
                    : 'text-rose-600'
                }`}
              >
                {isLiveCandidate ? candleData?.stage_status || 'WAITING RETRACEMENT' : trade.result}
                {!isLiveCandidate &&
                  ` (${trade.pnl_percent >= 0 ? `+${trade.pnl_percent}%` : `${trade.pnl_percent}%`})`}
              </span>
              <span className="text-slate-500 text-[10px] block">
                {isLiveCandidate
                  ? 'No position open · Live monitoring'
                  : (trade.duration_hours ? `${trade.duration_hours}h duration · ` : '') +
                    `Bal: $${trade.running_balance.toLocaleString()}`}
              </span>
            </div>
          </>
        )}
      </div>

      {/* ── AI Quantitative Post-Mortem & Machine Learning Section ── */}
      <div className="p-6 bg-white border-t border-slate-100 flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BrainCircuitIcon className="w-4 h-4 text-slate-800" />
            <span className="text-xs font-bold uppercase tracking-[0.16em] text-slate-900">
              AI Quantitative Trade Post-Mortem
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="text-[10px] font-mono">
              Session: {trade.session_name || 'Active Session'}
            </Badge>
            <Badge
              variant="outline"
              className="text-[10px] font-mono bg-sky-50 text-sky-800 border-sky-200"
            >
              {trade.pattern_type || 'SMC Mitigation'}
            </Badge>
            <Badge
              variant="outline"
              className="text-[10px] font-mono bg-amber-50 text-amber-800 border-amber-200 font-bold"
            >
              IST (UTC+5:30)
            </Badge>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          <div
            className={`p-4 rounded-xl border flex flex-col gap-2 ${
              isWin
                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                : 'bg-rose-50/70 border-rose-200 text-rose-950'
            }`}
          >
            <span
              className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                isWin ? 'text-emerald-800' : 'text-rose-800'
              }`}
            >
              {isWin ? (
                <TargetIcon className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <ShieldCheckIcon className="w-3.5 h-3.5 text-rose-600" />
              )}
              {isWin ? 'Why this Trade Succeeded' : 'Why this Trade Failed (Root-Cause)'}
            </span>
            <p className="text-xs leading-relaxed text-slate-700 font-sans">
              {trade.why_outcome ||
                (isWin
                  ? 'Clean institutional displacement tapped FVG and order flow expanded smoothly to 1:2 Take Profit.'
                  : 'Market experienced liquidity sweep past structural low, triggering invalidation before reversal.')}
            </p>
          </div>

          <div className="p-4 rounded-xl border bg-blue-50/70 border-blue-200 flex flex-col gap-2 text-blue-950">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800 flex items-center gap-1.5">
              <SparklesIcon className="w-3.5 h-3.5 text-blue-600" />
              AI Institutional Lesson
            </span>
            <p className="text-xs leading-relaxed text-slate-700 font-sans">
              {trade.lesson_learned ||
                'Structure body closes confirm true institutional commitment over wick sweeps.'}
            </p>
          </div>

          <div className="p-4 rounded-xl border bg-amber-50/70 border-amber-200 flex flex-col gap-2 text-amber-950">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
              <BrainCircuitIcon className="w-3.5 h-3.5 text-amber-600" />
              Active Rule Ingested
            </span>
            <p className="text-xs leading-relaxed text-slate-700 font-sans">
              {trade.adaptation_rule ||
                'Rule #AUTO: Require volume confirmation before triggering subsequent mitigations.'}
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
}
