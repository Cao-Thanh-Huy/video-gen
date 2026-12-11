import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { COLORS } from "../design/tokens";

export interface CandleDef {
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  appearFrame?: number;
  /** Optional dynamic sweep override: candle spikes to peakHigh at peakFrame, then retracts to close */
  sweep?: {
    peakHigh: number;
    peakFrame: number;
    retractEndFrame: number;
  };
}

export interface ZoneBandDef {
  priceTop: number;
  priceBottom: number;
  label: string;
  color: string;
  textColor: string;
  dashed?: boolean;
}

export interface LongBoxDef {
  startIndex: number;
  endIndex: number;
  entry: number;
  sl: number;
  tp: number;
  appearFrame: number;
}

interface TradingChartProps {
  x: number;
  y: number;
  width: number;
  height: number;
  symbol?: string;
  timeframe?: string;
  priceMin: number;
  priceMax: number;
  candles: CandleDef[];
  zones?: ZoneBandDef[];
  longBox?: LongBoxDef;
  livePriceLabel?: string;
  livePriceColor?: string;
  highlightCrossIndex?: { index: number; price: number; label: string; appearFrame: number };
}

export const TradingChartCanvas: React.FC<TradingChartProps> = ({
  x,
  y,
  width,
  height,
  symbol = "XAUUSD",
  timeframe = "M15",
  priceMin,
  priceMax,
  candles,
  zones = [],
  longBox,
  livePriceLabel,
  livePriceColor = COLORS.bullGreen,
  highlightCrossIndex,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const padLeft = 26;
  const padRight = 104;
  const padTop = 64;
  const padBottom = 64;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const priceToY = (p: number) =>
    padTop + ((priceMax - p) / (priceMax - priceMin)) * plotH;

  const slotW = plotW / Math.max(candles.length, 1);
  const bodyW = Math.min(34, Math.max(14, slotW * 0.54));

  const gridRows = 5;
  const priceTicks = Array.from({ length: gridRows + 1 }).map((_, i) =>
    priceMin + ((priceMax - priceMin) * i) / gridRows
  );

  return (
    <g transform={`translate(${x}, ${y})`}>
      {/* Institutional TradingView-style Dark Frame */}
      <rect
        x={0}
        y={0}
        width={width}
        height={height}
        rx={20}
        fill="#0B1324"
        stroke="#24344D"
        strokeWidth={4}
      />

      {/* Top Symbol Header Strip */}
      <rect x={2} y={2} width={width - 4} height={54} rx={18} fill="#111C33" />
      <rect x={2} y={36} width={width - 4} height={20} fill="#111C33" />
      <line x1={0} y1={56} x2={width} y2={56} stroke="#1F2E47" strokeWidth={2.5} />

      <circle cx={28} cy={29} r={7} fill={COLORS.gold} />
      <text
        x={46}
        y={36}
        fill={COLORS.white}
        fontFamily='"BeVietnamPro", sans-serif'
        fontWeight={700}
        fontSize={22}
      >
        {symbol} · {timeframe}
      </text>

      {livePriceLabel && (
        <g transform={`translate(${width - 210}, 11)`}>
          <rect x={0} y={0} width={186} height={34} rx={10} fill={livePriceColor} />
          <text
            x={93}
            y={23}
            textAnchor="middle"
            fill={COLORS.white}
            fontFamily='"BeVietnamPro", sans-serif'
            fontWeight={700}
            fontSize={18}
          >
            {livePriceLabel}
          </text>
        </g>
      )}

      {/* Price Grid Lines & Right Y-Axis */}
      {priceTicks.map((pt, i) => {
        const py = priceToY(pt);
        return (
          <g key={i}>
            <line
              x1={padLeft}
              y1={py}
              x2={width - padRight}
              y2={py}
              stroke="rgba(148, 163, 184, 0.14)"
              strokeWidth={1.8}
            />
            <text
              x={width - padRight + 14}
              y={py + 6}
              fill="#94A3B8"
              fontFamily='"BeVietnamPro", sans-serif'
              fontWeight={600}
              fontSize={17}
            >
              {pt.toFixed(0)}
            </text>
          </g>
        );
      })}

      {/* Horizontal Support / Resistance / Liquidity Zones */}
      {zones.map((z, i) => {
        const yTop = priceToY(z.priceTop);
        const yBot = priceToY(z.priceBottom);
        return (
          <g key={i}>
            <rect
              x={padLeft}
              y={yTop}
              width={plotW}
              height={Math.max(8, yBot - yTop)}
              fill={z.color}
              opacity={0.18}
            />
            <line
              x1={padLeft}
              y1={yTop}
              x2={width - padRight}
              y2={yTop}
              stroke={z.color}
              strokeWidth={2.6}
              strokeDasharray={z.dashed ? "10 8" : undefined}
              opacity={0.85}
            />
            <line
              x1={padLeft}
              y1={yBot}
              x2={width - padRight}
              y2={yBot}
              stroke={z.color}
              strokeWidth={2.2}
              strokeDasharray={z.dashed ? "10 8" : undefined}
              opacity={0.65}
            />
            <rect
              x={padLeft + 12}
              y={yTop + 4}
              width={z.label.length * 11.5 + 24}
              height={28}
              rx={7}
              fill="rgba(11, 19, 36, 0.85)"
              stroke={z.color}
              strokeWidth={1.8}
            />
            <text
              x={padLeft + 24}
              y={yTop + 23}
              fill={z.textColor}
              fontFamily='"BeVietnamPro", sans-serif'
              fontWeight={700}
              fontSize={16}
            >
              {z.label}
            </text>
          </g>
        );
      })}

      {/* TradingView Long Position Risk-to-Reward Box (SL -1R / TP +3R) */}
      {longBox && frame >= longBox.appearFrame && (() => {
        const s = spring({
          frame: frame - longBox.appearFrame,
          fps,
          config: { damping: 14, stiffness: 170 },
        });
        const bx = padLeft + longBox.startIndex * slotW;
        const bw = (longBox.endIndex - longBox.startIndex + 1) * slotW * s;
        const yTp = priceToY(longBox.tp);
        const yEntry = priceToY(longBox.entry);
        const ySl = priceToY(longBox.sl);

        return (
          <g>
            {/* Green TP Zone (+3R) */}
            <rect x={bx} y={yTp} width={bw} height={yEntry - yTp} fill={COLORS.bullGreen} opacity={0.22} />
            <line x1={bx} y1={yTp} x2={bx + bw} y2={yTp} stroke={COLORS.bullGreenBright} strokeWidth={3} />
            {/* Red SL Zone (-1R) */}
            <rect x={bx} y={yEntry} width={bw} height={ySl - yEntry} fill={COLORS.bearRed} opacity={0.26} />
            <line x1={bx} y1={ySl} x2={bx + bw} y2={ySl} stroke={COLORS.bearRed} strokeWidth={3} />
            {/* Entry Line */}
            <line x1={bx} y1={yEntry} x2={bx + bw} y2={yEntry} stroke={COLORS.white} strokeWidth={2.5} strokeDasharray="7 5" />

            {s > 0.65 && (
              <>
                <rect x={bx + 14} y={yTp + 10} width={196} height={34} rx={9} fill={COLORS.bullGreenDark} stroke={COLORS.bullGreenBright} strokeWidth={2} />
                <text x={bx + 112} y={yTp + 33} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={18}>
                  TP +3R · R:R 1:3
                </text>
                <rect x={bx + 14} y={ySl - 42} width={154} height={32} rx={9} fill={COLORS.bearRedDark} stroke={COLORS.bearRed} strokeWidth={2} />
                <text x={bx + 91} y={ySl - 20} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={17}>
                  🔒 SL -1%
                </text>
              </>
            )}
          </g>
        );
      })()}

      {/* Volume Bars & OHLC Candlesticks */}
      {candles.map((c, idx) => {
        const startF = c.appearFrame ?? 0;
        if (frame < startF) return null;

        const prog = spring({
          frame: frame - startF,
          fps,
          config: { damping: 16, stiffness: 160 },
        });

        let curOpen = c.open;
        let curClose = interpolate(prog, [0, 1], [c.open, c.close]);
        let curHigh = interpolate(prog, [0, 1], [c.open, c.high]);
        let curLow = interpolate(prog, [0, 1], [c.open, c.low]);

        if (c.sweep) {
          const { peakHigh, peakFrame, retractEndFrame } = c.sweep;
          if (frame <= peakFrame) {
            const pUp = interpolate(frame, [startF, peakFrame], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            });
            curHigh = interpolate(pUp, [0, 1], [c.open, peakHigh]);
            curClose = interpolate(pUp, [0, 1], [c.open, peakHigh - 0.8]);
            curLow = c.low;
          } else {
            const pDown = interpolate(frame, [peakFrame, retractEndFrame], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            });
            curHigh = peakHigh;
            curClose = interpolate(pDown, [0, 1], [peakHigh - 0.8, c.close]);
            curLow = interpolate(pDown, [0, 1], [c.open, c.low]);
          }
        }

        const isBull = curClose >= curOpen;
        const fill = isBull ? COLORS.bullGreenBright : COLORS.bearRed;
        const cx = padLeft + idx * slotW + slotW * 0.5;
        const yHigh = priceToY(curHigh);
        const yLow = priceToY(curLow);
        const yTop = priceToY(Math.max(curOpen, curClose));
        const yBot = priceToY(Math.min(curOpen, curClose));
        const bodyH = Math.max(5, yBot - yTop);

        const volH = ((c.volume ?? 0.45) * 48) * prog;

        return (
          <g key={idx}>
            {/* Volume Bar */}
            <rect
              x={cx - bodyW * 0.42}
              y={height - 14 - volH}
              width={bodyW * 0.84}
              height={volH}
              rx={2}
              fill={fill}
              opacity={0.28}
            />
            {/* Candle Wick */}
            <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={fill} strokeWidth={4} strokeLinecap="round" />
            {/* Candle Body */}
            <rect
              x={cx - bodyW / 2}
              y={yTop}
              width={bodyW}
              height={bodyH}
              rx={4}
              fill={fill}
              stroke="#09101E"
              strokeWidth={2}
            />
          </g>
        );
      })}

      {/* Optional Fakeout Cross Marker */}
      {highlightCrossIndex && frame >= highlightCrossIndex.appearFrame && (() => {
        const cx = padLeft + highlightCrossIndex.index * slotW + slotW * 0.5;
        const cy = priceToY(highlightCrossIndex.price);
        const s = spring({
          frame: frame - highlightCrossIndex.appearFrame,
          fps,
          config: { damping: 12, stiffness: 200 },
        });
        const pillW = Math.max(170, highlightCrossIndex.label.length * 10.8 + 36);
        return (
          <g transform={`translate(${cx}, ${cy}) scale(${s})`}>
            <circle cx={0} cy={0} r={24} fill="rgba(239, 68, 68, 0.25)" stroke={COLORS.bearRed} strokeWidth={3.5} />
            <line x1={-11} y1={-11} x2={11} y2={11} stroke={COLORS.bearRed} strokeWidth={5} strokeLinecap="round" />
            <line x1={11} y1={-11} x2={-11} y2={11} stroke={COLORS.bearRed} strokeWidth={5} strokeLinecap="round" />
            <rect x={32} y={-19} width={pillW} height={38} rx={9} fill={COLORS.bearRedDark} stroke={COLORS.ink} strokeWidth={2.5} />
            <text x={32 + pillW / 2} y={6} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={16.5}>
              {highlightCrossIndex.label}
            </text>
          </g>
        );
      })()}
    </g>
  );
};

/** Real-time animated Equity Curve comparison (FOMO -48% vs Disciplined 1% +24.5%) */
export const AnimatedEquityCurve: React.FC<{
  x: number;
  y: number;
  width: number;
  height: number;
}> = ({ x, y, width, height }) => {
  const frame = useCurrentFrame();
  const drawProg = interpolate(frame, [10, 125], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const padL = 95;
  const padR = 230;
  const padT = 82;
  const padB = 68;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  // Percentage scale: -55% .. +32%
  const minPct = -55;
  const maxPct = 32;
  const pctToY = (pct: number) =>
    padT + ((maxPct - pct) / (maxPct - minPct)) * plotH;

  // 16 trades
  const bullDisciplined = [0, 3, 2, 5, 4, 3, 6, 9, 8, 11, 10, 13, 16, 15, 19, 21.5, 24.5];
  const fomoAccount = [0, 5, 9, 4, -8, -4, -19, -14, -28, -22, -36, -32, -44, -40, -49, -46, -48];

  const toPoints = (arr: number[]) =>
    arr.map((v, i) => ({
      px: padL + (i / (arr.length - 1)) * plotW,
      py: pctToY(v),
      v,
    }));

  const discPts = toPoints(bullDisciplined);
  const fomoPts = toPoints(fomoAccount);

  const visibleCount = Math.max(2, Math.floor(drawProg * discPts.length));
  const subFrac = drawProg * (discPts.length - 1) - Math.floor(drawProg * (discPts.length - 1));

  const buildPartialPath = (pts: { px: number; py: number }[]) => {
    const idxMax = Math.min(pts.length - 1, Math.floor(drawProg * (pts.length - 1)));
    let d = `M ${pts[0].px} ${pts[0].py}`;
    for (let i = 1; i <= idxMax; i++) {
      d += ` L ${pts[i].px} ${pts[i].py}`;
    }
    if (idxMax < pts.length - 1) {
      const nx = interpolate(subFrac, [0, 1], [pts[idxMax].px, pts[idxMax + 1].px]);
      const ny = interpolate(subFrac, [0, 1], [pts[idxMax].py, pts[idxMax + 1].py]);
      d += ` L ${nx} ${ny}`;
      return { d, tipX: nx, tipY: ny };
    }
    return { d, tipX: pts[pts.length - 1].px, tipY: pts[pts.length - 1].py };
  };

  const discPath = buildPartialPath(discPts);
  const fomoPath = buildPartialPath(fomoPts);

  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect x={0} y={0} width={width} height={height} rx={24} fill="#0B1324" stroke="#24344D" strokeWidth={4} />
      <text x={44} y={50} fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={28}>
        SO SÁNH ĐƯỜNG CONG VỐN (EQUITY CURVE · 16 LỆNH)
      </text>

      {/* Horizontal Y-axis grid */}
      {[25, 10, 0, -15, -30, -45].map((pct) => {
        const py = pctToY(pct);
        return (
          <g key={pct}>
            <line
              x1={padL}
              y1={py}
              x2={width - padR}
              y2={py}
              stroke={pct === 0 ? "rgba(255,255,255,0.4)" : "rgba(148,163,184,0.14)"}
              strokeWidth={pct === 0 ? 2.6 : 1.8}
              strokeDasharray={pct === 0 ? "8 6" : undefined}
            />
            <text
              x={padL - 16}
              y={py + 6}
              textAnchor="end"
              fill={pct === 0 ? COLORS.white : "#94A3B8"}
              fontFamily='"BeVietnamPro", sans-serif'
              fontWeight={600}
              fontSize={18}
            >
              {pct > 0 ? `+${pct}%` : `${pct}%`}
            </text>
          </g>
        );
      })}

      {/* Red FOMO Curve */}
      <path d={fomoPath.d} fill="none" stroke={COLORS.bearRed} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={fomoPath.tipX} cy={fomoPath.tipY} r={10} fill={COLORS.bearRed} stroke={COLORS.white} strokeWidth={3} />

      {/* Emerald Disciplined Curve */}
      <path d={discPath.d} fill="none" stroke={COLORS.bullGreenBright} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={discPath.tipX} cy={discPath.tipY} r={11} fill={COLORS.bullGreenBright} stroke={COLORS.white} strokeWidth={3.5} />

      {/* Live End Labels */}
      {visibleCount >= 4 && (
        <>
          <g transform={`translate(${width - padR + 18}, ${discPath.tipY - 26})`}>
            <rect x={0} y={0} width={196} height={64} rx={14} fill="#064E3B" stroke={COLORS.bullGreenBright} strokeWidth={3} />
            <text x={98} y={27} textAnchor="middle" fill={COLORS.bullGreenBright} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={21}>
              KỶ LUẬT 1%
            </text>
            <text x={98} y={52} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={20}>
              +24.5% · DD 3.2%
            </text>
          </g>

          <g transform={`translate(${width - padR + 18}, ${fomoPath.tipY - 26})`}>
            <rect x={0} y={0} width={196} height={64} rx={14} fill="#450A0A" stroke={COLORS.bearRed} strokeWidth={3} />
            <text x={98} y={27} textAnchor="middle" fill="#FCA5A5" fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={21}>
              FOMO KHÔNG SL
            </text>
            <text x={98} y={52} textAnchor="middle" fill={COLORS.white} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={20}>
              -48.0% CHÁY TK
            </text>
          </g>
        </>
      )}

      {/* X-axis label */}
      <text x={padL + plotW / 2} y={height - 20} textAnchor="middle" fill="#94A3B8" fontFamily='"BeVietnamPro", sans-serif' fontWeight={600} fontSize={18}>
        CHUỖI LỆNH GIAO DỊCH (TỪ LỆNH 1 ĐẾN LỆNH 16)
      </text>
    </g>
  );
};
