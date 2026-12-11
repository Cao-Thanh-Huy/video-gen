import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { COLORS, STROKE } from "../design/tokens";

/** Diagonal warm sunbeams drifting smoothly across indoor walls */
export const LightBeams: React.FC<{ color?: string; opacity?: number }> = ({
  color = "#FFF4D6",
  opacity = 0.14,
}) => {
  const frame = useCurrentFrame();
  const drift = Math.sin(frame * 0.03) * 18;
  return (
    <g opacity={opacity} style={{ pointerEvents: "none" }}>
      <polygon points={`${260 + drift},0 ${470 + drift},0 ${210 + drift},1080 ${0 + drift},1080`} fill={color} />
      <polygon points={`${580 + drift},0 ${720 + drift},0 ${460 + drift},1080 ${320 + drift},1080`} fill={color} />
      <polygon points={`${1240 + drift},0 ${1460 + drift},0 ${1200 + drift},1080 ${980 + drift},1080`} fill={color} />
    </g>
  );
};

/** Radiating golden anime/comic speed lines for the punchline burst! */
export const SpeedLines: React.FC<{
  cx?: number;
  cy?: number;
  color?: string;
  opacity?: number;
}> = ({ cx = 960, cy = 540, color = "#FDE047", opacity = 0.72 }) => {
  const frame = useCurrentFrame();
  const rays = 28;
  return (
    <g opacity={opacity}>
      {Array.from({ length: rays }).map((_, i) => {
        const angle = (i / rays) * Math.PI * 2 + (frame % 3) * 0.015;
        const innerR = 300 + ((i * 53 + frame * 11) % 140);
        const outerR = 1300;
        const spread = 0.022 + (i % 3) * 0.008;
        const x1 = cx + Math.cos(angle - spread) * outerR;
        const y1 = cy + Math.sin(angle - spread) * outerR;
        const x2 = cx + Math.cos(angle + spread) * outerR;
        const y2 = cy + Math.sin(angle + spread) * outerR;
        const xi = cx + Math.cos(angle) * innerR;
        const yi = cy + Math.sin(angle) * innerR;
        return <polygon key={i} points={`${xi},${yi} ${x1},${y1} ${x2},${y2}`} fill={color} opacity={0.35 + (i % 3) * 0.16} />;
      })}
    </g>
  );
};

/** Floating rising Z z z sleep particles */
export const ZzzBubbles: React.FC<{ x: number; y: number }> = ({ x, y }) => {
  const frame = useCurrentFrame();
  const items = [0, 1, 2];
  return (
    <g>
      {items.map((i) => {
        const p = ((frame + i * 24) % 72) / 72;
        const dx = Math.sin(p * Math.PI * 2) * 16 + i * 18;
        const dy = -p * 135;
        const op = interpolate(p, [0, 0.15, 0.8, 1], [0, 0.9, 0.85, 0]);
        const size = 24 + p * 22;
        return (
          <text
            key={i}
            x={x + dx}
            y={y + dy}
            fill="#64748B"
            fontFamily='"BeVietnamPro", sans-serif'
            fontWeight={700}
            fontSize={size}
            opacity={op}
          >
            Z
          </text>
        );
      })}
    </g>
  );
};

/** Animated typing speech bubble (• • •) used in 3-way split screen */
export const TypingBubble: React.FC<{ x: number; y: number; phaseOffset?: number }> = ({
  x,
  y,
  phaseOffset = 0,
}) => {
  const frame = useCurrentFrame();
  return (
    <g transform={`translate(${x}, ${y})`}>
      <rect
        x={-96}
        y={-42}
        width={192}
        height={76}
        rx={24}
        fill={COLORS.white}
        stroke={COLORS.ink}
        strokeWidth={STROKE.heavy}
      />
      <polygon
        points="-14,32 0,52 14,32"
        fill={COLORS.white}
        stroke={COLORS.ink}
        strokeWidth={STROKE.heavy}
        strokeLinejoin="round"
      />
      {/* Cover top seam of tail */}
      <rect x={-16} y={24} width={32} height={12} fill={COLORS.white} />
      {[0, 1, 2].map((d) => {
        const bounce = Math.sin((frame + phaseOffset) * 0.25 - d * 1.1) * 9;
        return (
          <circle
            key={d}
            cx={-42 + d * 42}
            cy={-4 + Math.min(0, bounce)}
            r={11}
            fill={COLORS.bullGreen}
            stroke={COLORS.ink}
            strokeWidth={2.5}
          />
        );
      })}
    </g>
  );
};

/** Bold animated red X cross-out mark */
export const RedCrossMark: React.FC<{
  x: number;
  y: number;
  size?: number;
  startFrame: number;
}> = ({ x, y, size = 66, startFrame }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  if (frame < startFrame) return null;

  const s = spring({
    frame: frame - startFrame,
    fps,
    config: { damping: 12, stiffness: 220 },
  });

  return (
    <g transform={`translate(${x}, ${y}) scale(${s})`}>
      <line x1={-size} y1={-size} x2={size} y2={size} stroke={COLORS.ink} strokeWidth={20} strokeLinecap="round" />
      <line x1={size} y1={-size} x2={-size} y2={size} stroke={COLORS.ink} strokeWidth={20} strokeLinecap="round" />
      <line x1={-size} y1={-size} x2={size} y2={size} stroke={COLORS.bearRed} strokeWidth={12} strokeLinecap="round" />
      <line x1={size} y1={-size} x2={-size} y2={size} stroke={COLORS.bearRed} strokeWidth={12} strokeLinecap="round" />
    </g>
  );
};

/** 2.5D Foreground framing props anchored at bottom corners for studio depth */
export const ForegroundProp: React.FC<{
  variant: "cafeLeft" | "cafeRight" | "teapotLeft" | "teapotRight" | "officeMonitorRight" | "tabletLeft";
}> = ({ variant }) => {
  switch (variant) {
    case "cafeLeft":
      return (
        <g transform="translate(0, 740)">
          {/* Foreground dark table corner */}
          <polygon points="0,240 460,240 530,340 0,340" fill="#462C1A" stroke={COLORS.ink} strokeWidth={5} />
          {/* Standing tabletop menu */}
          <g transform="translate(36, 108) rotate(-4)">
            <rect x={0} y={0} width={128} height={154} rx={8} fill="#34302E" stroke={COLORS.ink} strokeWidth={5} />
            <line x1={22} y1={34} x2={104} y2={34} stroke="#E5DDD5" strokeWidth={6} strokeLinecap="round" />
            <line x1={22} y1={62} x2={92} y2={62} stroke="#A89F96" strokeWidth={5} strokeLinecap="round" />
            <line x1={22} y1={88} x2={98} y2={88} stroke="#A89F96" strokeWidth={5} strokeLinecap="round" />
            <line x1={22} y1={114} x2={78} y2={114} stroke="#A89F96" strokeWidth={5} strokeLinecap="round" />
          </g>
          {/* Tall foreground iced coffee */}
          <g transform="translate(244, 64)">
            <line x1={48} y1={-40} x2={34} y2={48} stroke="#D9534F" strokeWidth={9} strokeLinecap="round" />
            <polygon points="8,44 78,44 68,200 18,200" fill="#B58052" stroke={COLORS.ink} strokeWidth={5} strokeLinejoin="round" />
            <rect x={2} y={36} width={82} height={16} rx={6} fill="#EDE3D7" stroke={COLORS.ink} strokeWidth={4} />
          </g>
        </g>
      );

    case "cafeRight":
      return (
        <g transform="translate(1480, 760)">
          <polygon points="60,220 440,220 440,320 0,320" fill="#462C1A" stroke={COLORS.ink} strokeWidth={5} />
          <g transform="translate(240, 86) rotate(5)">
            <rect x={0} y={0} width={132} height={158} rx={8} fill="#34302E" stroke={COLORS.ink} strokeWidth={5} />
            <line x1={24} y1={36} x2={106} y2={36} stroke="#E5DDD5" strokeWidth={6} strokeLinecap="round" />
            <line x1={24} y1={66} x2={94} y2={66} stroke="#A89F96" strokeWidth={5} strokeLinecap="round" />
          </g>
        </g>
      );

    case "teapotLeft":
      return (
        <g transform="translate(10, 870)">
          <rect x={-10} y={120} width={330} height={100} fill="#4D3321" stroke={COLORS.ink} strokeWidth={5} />
          <g transform="translate(120, 44)">
            <path d="M 46 32 Q 94 22 96 -14" fill="none" stroke="#E5E1D8" strokeWidth={14} strokeLinecap="round" />
            <path d="M 46 32 Q 94 22 96 -14" fill="none" stroke={COLORS.ink} strokeWidth={4} strokeLinecap="round" />
            <ellipse cx={0} cy={46} rx={62} ry={48} fill="#E5E1D8" stroke={COLORS.ink} strokeWidth={5} />
            <ellipse cx={0} cy={4} rx={30} ry={10} fill="#D4CFC4" stroke={COLORS.ink} strokeWidth={4} />
            <circle cx={0} cy={-8} r={9} fill="#E5E1D8" stroke={COLORS.ink} strokeWidth={4} />
          </g>
        </g>
      );

    case "teapotRight":
      return (
        <g transform="translate(1600, 870)">
          <rect x={0} y={120} width={330} height={100} fill="#5C422B" stroke={COLORS.ink} strokeWidth={5} />
          <g transform="translate(180, 44) scale(-1, 1)">
            <path d="M 46 32 Q 94 22 96 -14" fill="none" stroke="#E5E1D8" strokeWidth={14} strokeLinecap="round" />
            <ellipse cx={0} cy={46} rx={62} ry={48} fill="#E5E1D8" stroke={COLORS.ink} strokeWidth={5} />
            <ellipse cx={0} cy={4} rx={30} ry={10} fill="#D4CFC4" stroke={COLORS.ink} strokeWidth={4} />
            <circle cx={0} cy={-8} r={9} fill="#E5E1D8" stroke={COLORS.ink} strokeWidth={4} />
          </g>
        </g>
      );

    case "officeMonitorRight":
      return (
        <g transform="translate(1670, 680)">
          <rect x={30} y={24} width={280} height={410} rx={16} fill="#3B424E" stroke={COLORS.ink} strokeWidth={6} />
          <rect x={54} y={48} width={236} height={362} rx={8} fill="#545E6F" stroke={COLORS.ink} strokeWidth={4} />
          {/* Iconic yellow sticky note on monitor corner */}
          <g transform="translate(-14, 16) rotate(-7)">
            <rect x={0} y={0} width={92} height={96} rx={4} fill={COLORS.stickyYellow} stroke={COLORS.ink} strokeWidth={4.5} />
            <line x1={16} y1={32} x2={72} y2={32} stroke="#B7941D" strokeWidth={4} strokeLinecap="round" />
            <line x1={16} y1={54} x2={60} y2={54} stroke="#B7941D" strokeWidth={4} strokeLinecap="round" />
          </g>
        </g>
      );

    case "tabletLeft":
      return (
        <g transform="translate(-30, 650)">
          <rect x={0} y={20} width={290} height={420} rx={20} fill="#2B3648" stroke={COLORS.ink} strokeWidth={6} />
          <rect x={22} y={44} width={246} height={372} rx={10} fill="#3B485E" stroke={COLORS.ink} strokeWidth={4} />
          <g transform="translate(216, 48) rotate(8)">
            <rect x={0} y={0} width={88} height={92} rx={4} fill={COLORS.stickyYellow} stroke={COLORS.ink} strokeWidth={4.5} />
          </g>
        </g>
      );
  }
};

/** Subtle cinema radial vignette */
export const Vignette: React.FC<{ strength?: number }> = ({ strength = 0.22 }) => (
  <rect
    x={0}
    y={0}
    width={1920}
    height={1080}
    fill="url(#studioVignette)"
    opacity={strength}
    style={{ pointerEvents: "none" }}
  />
);
