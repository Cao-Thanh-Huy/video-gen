import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { COLORS, STROKE } from "../design/tokens";

export const IcedDrink: React.FC<{
  x: number;
  y: number;
  variant?: "coffee" | "limeTea";
  scale?: number;
}> = ({ x, y, variant = "coffee", scale = 1 }) => {
  const liquidTop = variant === "coffee" ? "#F3E5D0" : "#D9F99D";
  const liquidBottom = variant === "coffee" ? "#B07846" : "#84CC16";
  const straw = variant === "coffee" ? "#DC4C46" : "#22C55E";
  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      <line x1={10} y1={-42} x2={2} y2={6} stroke={straw} strokeWidth={6} strokeLinecap="round" />
      <path
        d="M -24 0 L 24 0 L 20 82 Q 20 88 12 88 L -12 88 Q -20 88 -20 82 Z"
        fill={liquidTop}
        stroke={COLORS.ink}
        strokeWidth={STROKE.normal}
        strokeLinejoin="round"
      />
      <path
        d="M -21 36 L 21 36 L 19 82 Q 19 86 12 86 L -12 86 Q -19 86 -19 82 Z"
        fill={liquidBottom}
      />
      {/* Ice cubes */}
      <rect x={-12} y={12} width={11} height={11} rx={2} fill="rgba(255,255,255,0.75)" transform="rotate(12 -6 17)" />
      <rect x={3} y={18} width={10} height={10} rx={2} fill="rgba(255,255,255,0.7)" transform="rotate(-10 8 23)" />
      <path
        d="M -24 0 L 24 0 L 20 82 Q 20 88 12 88 L -12 88 Q -20 88 -20 82 Z"
        fill="none"
        stroke={COLORS.ink}
        strokeWidth={STROKE.normal}
      />
    </g>
  );
};

export const TissueBox: React.FC<{ x: number; y: number; scale?: number }> = ({
  x,
  y,
  scale = 1,
}) => (
  <g transform={`translate(${x}, ${y}) scale(${scale})`}>
    {/* Popping tissue */}
    <path
      d="M -18 0 C -28 -26 -6 -40 4 -24 C 14 -38 32 -22 18 0 Z"
      fill={COLORS.white}
      stroke={COLORS.ink}
      strokeWidth={3.5}
      strokeLinejoin="round"
    />
    {/* Blue box */}
    <rect
      x={-54}
      y={0}
      width={108}
      height={54}
      rx={8}
      fill="#76ACC2"
      stroke={COLORS.ink}
      strokeWidth={STROKE.normal}
    />
    <ellipse cx={0} cy={12} rx={24} ry={5} fill="#4D7E94" />
  </g>
);

export const SunflowerPlate: React.FC<{ x: number; y: number; scale?: number }> = ({
  x,
  y,
  scale = 1,
}) => (
  <g transform={`translate(${x}, ${y}) scale(${scale})`}>
    <ellipse cx={0} cy={12} rx={78} ry={16} fill="#F3EDE4" stroke={COLORS.ink} strokeWidth={4} />
    <ellipse cx={0} cy={6} rx={58} ry={12} fill="#E4DCD0" />
    {/* Pile of striped sunflower seeds */}
    {[
      [-34, 4, -18],
      [-18, -2, 24],
      [0, -5, -8],
      [18, -2, 16],
      [34, 4, -22],
      [-10, 5, 10],
      [12, 6, -14],
    ].map(([sx, sy, rot], i) => (
      <ellipse
        key={i}
        cx={sx}
        cy={sy}
        rx={9}
        ry={4.2}
        fill="#3A3A3A"
        stroke="#E5E7EB"
        strokeWidth={1.6}
        transform={`rotate(${rot} ${sx} ${sy})`}
      />
    ))}
  </g>
);

export const HourglassProp: React.FC<{
  x: number;
  y: number;
  label?: string;
  subBadge?: string;
  scale?: number;
}> = ({ x, y, label = "GỒNG 4 TIẾNG", subBadge = "KHÔNG SL!", scale = 1 }) => {
  const frame = useCurrentFrame();
  const sandLevel = interpolate(frame % 60, [0, 59], [0, 1]);
  const blinkRed = Math.sin(frame * 0.35) > 0;

  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      {/* Label pill above */}
      <g transform="translate(0, -124)">
        <rect x={-130} y={-28} width={260} height={50} rx={12} fill={COLORS.ink} />
        <text
          x={0}
          y={7}
          textAnchor="middle"
          fill={COLORS.goldBright}
          fontFamily='"BeVietnamPro", sans-serif'
          fontWeight={700}
          fontSize={30}
        >
          {label}
        </text>
      </g>

      {/* Glass bulbs */}
      <path
        d="M -36 -66 L 36 -66 C 36 -22 8 -6 0 0 C -8 -6 -36 -22 -36 -66 Z"
        fill="#E0F2FE"
        stroke={COLORS.ink}
        strokeWidth={4}
      />
      <path
        d="M -36 66 L 36 66 C 36 22 8 6 0 0 C -8 6 -36 22 -36 66 Z"
        fill="#E0F2FE"
        stroke={COLORS.ink}
        strokeWidth={4}
      />
      {/* Top sand shrinking */}
      <path
        d={`M ${-26 * (1 - sandLevel * 0.5)} ${-48 + sandLevel * 24} L ${26 * (1 - sandLevel * 0.5)} ${-48 + sandLevel * 24} L 0 -4 Z`}
        fill="#F59E0B"
      />
      {/* Falling stream */}
      <line x1={0} y1={-4} x2={0} y2={58} stroke="#F59E0B" strokeWidth={4} strokeDasharray="6 4" strokeDashoffset={-frame * 2} />
      {/* Bottom sand growing */}
      <path
        d={`M -30 62 L 30 62 L 0 ${54 - sandLevel * 32} Z`}
        fill="#F59E0B"
      />
      {/* Wooden caps */}
      <rect x={-48} y={-80} width={96} height={16} rx={6} fill="#9C6644" stroke={COLORS.ink} strokeWidth={4} />
      <rect x={-48} y={64} width={96} height={16} rx={6} fill="#9C6644" stroke={COLORS.ink} strokeWidth={4} />

      {/* Sub warning badge */}
      {subBadge && (
        <g transform="translate(0, 112)">
          <rect
            x={-88}
            y={-20}
            width={176}
            height={38}
            rx={19}
            fill={blinkRed ? COLORS.bearRed : "#991B1B"}
            stroke={COLORS.ink}
            strokeWidth={3.5}
          />
          <text
            x={0}
            y={7}
            textAnchor="middle"
            fill={COLORS.white}
            fontFamily='"BeVietnamPro", sans-serif'
            fontWeight={700}
            fontSize={20}
          >
            {subBadge}
          </text>
        </g>
      )}
    </g>
  );
};

export const SmartphoneProp: React.FC<{
  x: number;
  y: number;
  scale?: number;
  rotate?: number;
  mode?: "redLoss" | "greenGlow" | "botTP" | "goldBreakout";
  glow?: boolean;
}> = ({ x, y, scale = 1, rotate = 0, mode = "greenGlow", glow = false }) => {
  const screenBg =
    mode === "redLoss"
      ? "#FEE2E2"
      : mode === "botTP"
      ? "#ECFDF5"
      : mode === "goldBreakout"
      ? "#0F172A"
      : "#D1FAE5";

  return (
    <g transform={`translate(${x}, ${y}) rotate(${rotate}) scale(${scale})`}>
      {glow && (
        <ellipse
          cx={0}
          cy={0}
          rx={72}
          ry={102}
          fill={mode === "redLoss" ? COLORS.bearRed : COLORS.bullGreenBright}
          opacity={0.28}
        />
      )}
      <rect x={-44} y={-76} width={88} height={152} rx={16} fill="#262C36" stroke={COLORS.ink} strokeWidth={5} />
      <rect x={-35} y={-62} width={70} height={122} rx={8} fill={screenBg} stroke={COLORS.ink} strokeWidth={2.5} />
      {/* Speaker notch */}
      <line x1={-12} y1={-68} x2={12} y2={-68} stroke="#64748B" strokeWidth={4} strokeLinecap="round" />

      {mode === "redLoss" && (
        <g>
          <polyline points="-26,-20 -10,-28 6,-6 24,26" fill="none" stroke={COLORS.bearRed} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
          <text x={0} y={48} textAnchor="middle" fill={COLORS.bearRedDark} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={18}>
            -98%
          </text>
        </g>
      )}

      {mode === "botTP" && (
        <g>
          <text x={0} y={-24} textAnchor="middle" fill={COLORS.bullGreenDark} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={13.5}>
            BOT MT5
          </text>
          <text x={0} y={6} textAnchor="middle" fill={COLORS.bullGreen} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={16.5}>
            TP +3R!
          </text>
          <polyline points="-22,40 -7,30 6,34 22,18" fill="none" stroke={COLORS.bullGreen} strokeWidth={4.5} strokeLinecap="round" />
        </g>
      )}

      {mode === "goldBreakout" && (
        <g>
          {/* Mini rising candles */}
          <rect x={-24} y={14} width={9} height={24} rx={2} fill={COLORS.bearRed} />
          <rect x={-10} y={0} width={9} height={30} rx={2} fill={COLORS.bullGreenBright} />
          <rect x={4} y={-22} width={9} height={36} rx={2} fill={COLORS.bullGreenBright} />
          <rect x={18} y={-48} width={9} height={46} rx={2} fill={COLORS.gold} />
        </g>
      )}

      {mode === "greenGlow" && (
        <g>
          <rect x={-24} y={-42} width={48} height={14} rx={6} fill="#6EE7B7" />
          <rect x={-24} y={-20} width={36} height={14} rx={6} fill="#A7F3D0" />
          <rect x={-12} y={4} width={36} height={14} rx={6} fill="#34D399" />
        </g>
      )}
    </g>
  );
};

export const NotebookProp: React.FC<{
  x: number;
  y: number;
  title?: string;
  subtitle?: string;
  scale?: number;
  rotate?: number;
}> = ({
  x,
  y,
  title = "QUẢN TRỊ",
  subtitle = "VỐN 1%",
  scale = 1,
  rotate = 6,
}) => {
  const frame = useCurrentFrame();
  const penBob = Math.sin(frame * 0.28) * 6;
  return (
    <g transform={`translate(${x}, ${y}) rotate(${rotate}) scale(${scale})`}>
      <rect x={-94} y={-114} width={188} height={228} rx={12} fill="#FEF3C7" stroke={COLORS.ink} strokeWidth={5} />
      {/* Top spiral binding */}
      {[-62, -32, 0, 32, 62].map((bx, i) => (
        <rect key={i} x={bx - 6} y={-126} width={12} height={24} rx={5} fill="#64748B" stroke={COLORS.ink} strokeWidth={3} />
      ))}
      {/* Notebook lines */}
      {[-36, -6, 24, 54, 84].map((ly, i) => (
        <line key={i} x1={-72} y1={ly} x2={72} y2={ly} stroke="#D9C79E" strokeWidth={3.5} strokeLinecap="round" />
      ))}
      <text x={0} y={-46} textAnchor="middle" fill="#1E3A8A" fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={27}>
        {title}
      </text>
      <text x={0} y={-12} textAnchor="middle" fill={COLORS.bullGreenDark} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={32}>
        {subtitle}
      </text>
      {/* Checkmarks */}
      <text x={-72} y={22} fill={COLORS.bullGreenDark} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={19}>
        ✓ SL cố định
      </text>
      <text x={-72} y={52} fill={COLORS.bullGreenDark} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={19}>
        ✓ Bot MT5
      </text>
      {/* Blue pen writing */}
      <g transform={`translate(${84 + penBob * 0.4}, ${56 + penBob}) rotate(28)`}>
        <rect x={-10} y={-76} width={20} height={116} rx={6} fill="#2563EB" stroke={COLORS.ink} strokeWidth={4} />
        <polygon points="-10,40 10,40 0,64" fill="#FDE68A" stroke={COLORS.ink} strokeWidth={4} strokeLinejoin="round" />
        <polygon points="-4,54 4,54 0,64" fill={COLORS.ink} />
      </g>
    </g>
  );
};

export const RiceBowl: React.FC<{ x: number; y: number; scale?: number }> = ({
  x,
  y,
  scale = 1,
}) => {
  const frame = useCurrentFrame();
  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      {/* Rising steam wisps */}
      {[-28, 8, 42].map((sx, i) => {
        const shift = ((frame + i * 16) % 48) / 48;
        const op = interpolate(shift, [0, 0.25, 0.85, 1], [0, 0.6, 0.45, 0]);
        return (
          <path
            key={i}
            d={`M ${sx} ${-56 - shift * 48} Q ${sx - 12} ${-76 - shift * 48} ${sx + 4} ${-96 - shift * 48}`}
            fill="none"
            stroke={COLORS.white}
            strokeWidth={5}
            strokeLinecap="round"
            opacity={op}
          />
        );
      })}
      {/* White mound of rice */}
      <path
        d="M -68 -8 C -64 -58 64 -58 68 -8 Z"
        fill="#FFFDF9"
        stroke={COLORS.ink}
        strokeWidth={4.5}
      />
      {/* Blue ceramic Vietnamese bowl */}
      <path
        d="M -78 -8 L 78 -8 C 74 52 44 74 0 74 C -44 74 -74 52 -78 -8 Z"
        fill={COLORS.riceBowlBlue}
        stroke={COLORS.ink}
        strokeWidth={5}
      />
      <rect x={-32} y={70} width={64} height={12} rx={4} fill="#2E5278" stroke={COLORS.ink} strokeWidth={4} />
      {/* Decorative bowl band */}
      <path d="M -66 16 Q 0 26 66 16" fill="none" stroke="#93C5FD" strokeWidth={4} opacity={0.7} />
      {/* Chopsticks resting across */}
      <line x1={-66} y1={-22} x2={106} y2={-6} stroke="#8B5A2B" strokeWidth={9} strokeLinecap="round" />
      <line x1={-66} y1={-22} x2={106} y2={-6} stroke={COLORS.ink} strokeWidth={2.5} strokeLinecap="round" />
      <line x1={-62} y1={-36} x2={104} y2={-18} stroke="#A47148" strokeWidth={9} strokeLinecap="round" />
      <line x1={-62} y1={-36} x2={104} y2={-18} stroke={COLORS.ink} strokeWidth={2.5} strokeLinecap="round" />
    </g>
  );
};
