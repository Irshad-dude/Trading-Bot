import type {
  ISeriesPrimitive,
  SeriesAttachedParameter,
  IPrimitivePaneView,
  IPrimitivePaneRenderer,
  Time,
  SeriesType,
  PrimitivePaneViewZOrder,
} from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';

export interface SmcOverlayConfig {
  showDrawings: boolean;
  isLiveCandidate: boolean;
  isLong: boolean;

  // Stage 1: Swing Points (anchored directly to candle wicks, no infinite rays)
  swingHigh?: { time: Time; price: number; label: string } | null;
  swingLow?: { time: Time; price: number; label: string } | null;

  // Stage 2: Inducement (IDM)
  hasIdm: boolean;
  idmPrice: number;
  idmStartTime?: Time;
  idmEndTime?: Time;

  // Stage 3: Confirmed Break of Structure (BOS)
  hasBos: boolean;
  bosPrice: number;
  bosStartTime?: Time;
  bosEndTime?: Time;

  // Reversal CHoCH
  hasChoch: boolean;
  chochPrice: number;
  chochStartTime?: Time;
  chochEndTime?: Time;

  // Stage 4: Fair Value Gap (FVG)
  hasFvg: boolean;
  fvgTop: number;
  fvgBottom: number;
  fvgStartTime?: Time;
  fvgEndTime?: Time;

  // Stage 5 & 6: Touching Point, Entry, SL (Rule #8), TP (Rule #9)
  hasPlannedLevels: boolean;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  entryTime?: Time;
  c1Time?: Time;
  exitTime?: Time;
  isLiveActive: boolean;
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bg: string,
  border: string,
  textColor = '#ffffff'
) {
  ctx.save();
  ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const metrics = ctx.measureText(text);
  const padX = 7;
  const w = Math.ceil(metrics.width) + padX * 2;
  const h = 18;
  const rx = x - w / 2;
  const ry = y - h / 2;

  ctx.beginPath();
  ctx.roundRect(rx, ry, w, h, 4);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = border;
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

function drawAnchorDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  fill: string,
  radius = 4
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.restore();
}

class SmcPaneRenderer implements IPrimitivePaneRenderer {
  private _config: SmcOverlayConfig;
  private _attached: SeriesAttachedParameter<Time, SeriesType> | null;

  constructor(
    config: SmcOverlayConfig,
    attached: SeriesAttachedParameter<Time, SeriesType> | null
  ) {
    this._config = config;
    this._attached = attached;
  }

  draw(target: CanvasRenderingTarget2D): void {
    const cfg = this._config;
    const attached = this._attached;
    if (!cfg.showDrawings || !attached) return;

    const { chart, series } = attached;
    const timeScale = chart.timeScale();

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const toX = (t?: Time): number | null => {
        if (t === undefined) return null;
        const coord = timeScale.timeToCoordinate(t);
        return coord === null ? null : Number(coord);
      };
      const toY = (p: number): number | null => {
        if (!Number.isFinite(p) || p <= 0) return null;
        const coord = series.priceToCoordinate(p);
        return coord === null ? null : Number(coord);
      };

      const isVisibleX = (x: number, pad = 90) => x >= -pad && x <= mediaSize.width + pad;

      // 1. Risk / Reward Zones (Entry -> TP & Entry -> SL)
      if (cfg.hasPlannedLevels) {
        const x1 = toX(cfg.entryTime);
        const x2 = toX(cfg.exitTime);
        const yEntry = toY(cfg.entryPrice);
        const yTp = toY(cfg.takeProfit);
        const ySl = toY(cfg.stopLoss);

        if (x1 !== null && x2 !== null && yEntry !== null && yTp !== null && ySl !== null) {
          const left = Math.min(x1, x2);
          const width = Math.max(16, Math.abs(x2 - x1));

          // Reward Zone (Green)
          const tpTop = Math.min(yEntry, yTp);
          const tpH = Math.max(2, Math.abs(yEntry - yTp));
          ctx.save();
          ctx.fillStyle = 'rgba(16, 185, 129, 0.12)';
          ctx.strokeStyle = 'rgba(16, 185, 129, 0.65)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.fillRect(left, tpTop, width, tpH);
          ctx.strokeRect(left, tpTop, width, tpH);
          ctx.restore();

          // Risk Zone (Red)
          const slTop = Math.min(yEntry, ySl);
          const slH = Math.max(2, Math.abs(yEntry - ySl));
          ctx.save();
          ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
          ctx.strokeStyle = 'rgba(239, 68, 68, 0.65)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.fillRect(left, slTop, width, slH);
          ctx.strokeRect(left, slTop, width, slH);
          ctx.restore();
        }
      }

      let fvgLabelY: number | null = null;

      // 2. Fair Value Gap (FVG) Imbalance Zone Box (Stage 4)
      if (cfg.hasFvg) {
        const fx1 = toX(cfg.fvgStartTime);
        const fx2 = toX(cfg.fvgEndTime);
        const fyTop = toY(cfg.fvgTop);
        const fyBot = toY(cfg.fvgBottom);

        if (fx1 !== null && fx2 !== null && fyTop !== null && fyBot !== null) {
          const left = Math.min(fx1, fx2) - 6;
          const width = Math.max(28, Math.abs(fx2 - fx1) + 12);
          const rawTop = Math.min(fyTop, fyBot);
          const rawH = Math.abs(fyBot - fyTop);
          const boxH = Math.max(14, rawH);
          const boxTop = rawH < 14 ? (rawTop + rawH / 2) - 7 : rawTop;
          const labelX = left + width / 2;
          fvgLabelY = boxTop - 11;

          ctx.save();
          ctx.fillStyle = 'rgba(217, 119, 6, 0.16)';
          ctx.strokeStyle = '#d97706';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 2]);
          ctx.fillRect(left, boxTop, width, boxH);
          ctx.strokeRect(left, boxTop, width, boxH);
          ctx.restore();

          if (isVisibleX(labelX)) {
            drawPill(
              ctx,
              labelX,
              fvgLabelY,
              `FVG $${cfg.fvgBottom.toFixed(1)}–$${cfg.fvgTop.toFixed(1)}`,
              'rgba(217, 119, 6, 0.94)',
              '#fde68a'
            );
          }
        }
      }

      // 3. BOS Horizontal Structure Segment (Stage 3 - Confirmed Breakouts Only)
      if (cfg.hasBos && cfg.bosPrice > 0) {
        const bx1 = toX(cfg.bosStartTime);
        const bx2 = toX(cfg.bosEndTime);
        const by = toY(cfg.bosPrice);

        if (bx1 !== null && bx2 !== null && by !== null) {
          ctx.save();
          ctx.beginPath();
          ctx.setLineDash([5, 3]);
          ctx.strokeStyle = '#0284c7';
          ctx.lineWidth = 1.8;
          ctx.moveTo(bx1, by);
          ctx.lineTo(bx2, by);
          ctx.stroke();
          ctx.restore();

          drawAnchorDot(ctx, bx1, by, '#0284c7', 3.5);
          drawAnchorDot(ctx, bx2, by, '#0284c7', 3.5);
          const bosMidX = (bx1 + bx2) / 2;
          let bosLabelY = by + (cfg.isLong ? -14 : 14);
          if (fvgLabelY !== null && Math.abs(bosLabelY - fvgLabelY) < 20) {
            bosLabelY = fvgLabelY - 22;
          }
          if (isVisibleX(bosMidX)) {
            drawPill(
              ctx,
              bosMidX,
              bosLabelY,
              `BOS $${cfg.bosPrice.toFixed(1)}`,
              '#0284c7',
              '#bae6fd'
            );
          }
        }
      }

      // 4. IDM Horizontal Inducement Segment (Stage 2)
      if (cfg.hasIdm && cfg.idmPrice > 0) {
        const ix1 = toX(cfg.idmStartTime);
        const ix2 = toX(cfg.idmEndTime);
        const iy = toY(cfg.idmPrice);

        if (ix1 !== null && ix2 !== null && iy !== null) {
          ctx.save();
          ctx.beginPath();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = '#9333ea';
          ctx.lineWidth = 1.8;
          ctx.moveTo(ix1, iy);
          ctx.lineTo(ix2, iy);
          ctx.stroke();
          ctx.restore();

          drawAnchorDot(ctx, ix1, iy, '#9333ea', 3);
          drawAnchorDot(ctx, ix2, iy, '#9333ea', 3.5);
          const idmMidX = (ix1 + ix2) / 2;
          if (isVisibleX(idmMidX)) {
            drawPill(
              ctx,
              idmMidX,
              iy + (cfg.isLong ? 14 : -14),
              `IDM $${cfg.idmPrice.toFixed(1)}`,
              '#9333ea',
              '#e9d5ff'
            );
          }
        }
      }

      // 5. CHoCH Reversal Segment (if applicable)
      if (cfg.hasChoch && cfg.chochPrice > 0) {
        const cx1 = toX(cfg.chochStartTime);
        const cx2 = toX(cfg.chochEndTime);
        const cy = toY(cfg.chochPrice);

        if (cx1 !== null && cx2 !== null && cy !== null) {
          ctx.save();
          ctx.beginPath();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = '#ea580c';
          ctx.lineWidth = 1.8;
          ctx.moveTo(cx1, cy);
          ctx.lineTo(cx2, cy);
          ctx.stroke();
          ctx.restore();

          drawAnchorDot(ctx, cx1, cy, '#ea580c', 3.5);
          const chochMidX = (cx1 + cx2) / 2;
          if (isVisibleX(chochMidX)) {
            drawPill(
              ctx,
              chochMidX,
              cy + (cfg.isLong ? 14 : -14),
              `CHoCH $${cfg.chochPrice.toFixed(1)}`,
              '#ea580c',
              '#ffedd5'
            );
          }
        }
      }

      // 6. Touching Point & SL C1 Anchor (Stage 5 & 6)
      if (cfg.hasPlannedLevels) {
        const ex = toX(cfg.entryTime);
        const ey = toY(cfg.entryPrice);
        const c1x = toX(cfg.c1Time);
        const sy = toY(cfg.stopLoss);

        if (ex !== null && ey !== null) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(ex, ey, 7, 0, Math.PI * 2);
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();

          drawAnchorDot(ctx, ex, ey, '#f59e0b', 3.5);
          if (isVisibleX(ex) && cfg.isLiveCandidate) {
            drawPill(
              ctx,
              ex,
              ey + (cfg.isLong ? 18 : -18),
              `Touch $${cfg.entryPrice.toFixed(1)}`,
              '#78350f',
              '#fde68a',
              '#fef3c7'
            );
          }
        }

        if (c1x !== null && sy !== null) {
          drawAnchorDot(ctx, c1x, sy, '#ef4444', 4);
        }
      }

      // 7. Confirmed Swing Points Anchored Directly on Candle Wicks (No Rays in the Air!)
      if (cfg.isLiveCandidate && !cfg.hasBos) {
        if (cfg.swingHigh) {
          const sx = toX(cfg.swingHigh.time);
          const sy = toY(cfg.swingHigh.price);
          if (sx !== null && sy !== null) {
            ctx.save();
            ctx.beginPath();
            ctx.strokeStyle = '#0284c7';
            ctx.lineWidth = 1.5;
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx, sy - 9);
            ctx.stroke();
            ctx.restore();

            drawAnchorDot(ctx, sx, sy, '#0284c7', 4);
            if (isVisibleX(sx)) {
              drawPill(
                ctx,
                sx,
                sy - 18,
                `${cfg.swingHigh.label} $${cfg.swingHigh.price.toFixed(1)}`,
                '#0284c7',
                '#bae6fd'
              );
            }
          }
        }

        if (cfg.swingLow) {
          const sx = toX(cfg.swingLow.time);
          const sy = toY(cfg.swingLow.price);
          if (sx !== null && sy !== null) {
            ctx.save();
            ctx.beginPath();
            ctx.strokeStyle = '#be123c';
            ctx.lineWidth = 1.5;
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx, sy + 9);
            ctx.stroke();
            ctx.restore();

            drawAnchorDot(ctx, sx, sy, '#be123c', 4);
            if (isVisibleX(sx)) {
              drawPill(
                ctx,
                sx,
                sy + 18,
                `${cfg.swingLow.label} $${cfg.swingLow.price.toFixed(1)}`,
                '#be123c',
                '#fecdd3'
              );
            }
          }
        }
      }
    });
  }
}

class SmcPaneView implements IPrimitivePaneView {
  private _primitive: SmcOverlayPrimitive;

  constructor(primitive: SmcOverlayPrimitive) {
    this._primitive = primitive;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'top';
  }

  renderer(): IPrimitivePaneRenderer | null {
    return new SmcPaneRenderer(this._primitive.config, this._primitive.attachedParam);
  }
}

export class SmcOverlayPrimitive implements ISeriesPrimitive<Time> {
  public config: SmcOverlayConfig;
  public attachedParam: SeriesAttachedParameter<Time, SeriesType> | null = null;
  private _paneViews: SmcPaneView[];

  constructor(config: SmcOverlayConfig) {
    this.config = config;
    this._paneViews = [new SmcPaneView(this)];
  }

  attached(param: SeriesAttachedParameter<Time, SeriesType>): void {
    this.attachedParam = param;
  }

  detached(): void {
    this.attachedParam = null;
  }

  updateConfig(config: SmcOverlayConfig): void {
    this.config = config;
    this.attachedParam?.requestUpdate();
  }

  updateAllViews(): void {
    // Recomputed dynamically during draw() via live timeScale & priceToCoordinate
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this._paneViews;
  }
}
