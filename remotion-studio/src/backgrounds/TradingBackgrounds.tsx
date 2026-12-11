import React from "react";
import { useCurrentFrame } from "remotion";
import { COLORS } from "../design/tokens";

export const TradingStudioDefs: React.FC = () => (
  <defs>
    <linearGradient id="tradingBgGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stopColor="#0E172A" />
      <stop offset="100%" stopColor="#070C17" />
    </linearGradient>
    <radialGradient id="bullAura" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stopColor="#22C55E" stopOpacity="0.38" />
      <stop offset="100%" stopColor="#22C55E" stopOpacity="0" />
    </radialGradient>
    <radialGradient id="bearAura" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stopColor="#EF4444" stopOpacity="0.38" />
      <stop offset="100%" stopColor="#EF4444" stopOpacity="0" />
    </radialGradient>
    <radialGradient id="goldAura" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stopColor="#FBBF24" stopOpacity="0.32" />
      <stop offset="100%" stopColor="#FBBF24" stopOpacity="0" />
    </radialGradient>
    <radialGradient id="studioVignette" cx="50%" cy="50%" r="74%">
      <stop offset="56%" stopColor="#000000" stopOpacity="0" />
      <stop offset="100%" stopColor="#000000" stopOpacity="0.82" />
    </radialGradient>
  </defs>
);

/** Scrolling institutional LED market ticker strip across top edge */
export const TradingTickerBar: React.FC = () => {
  const frame = useCurrentFrame();
  const shift = -((frame * 2.2) % 1400);
  const tickerText =
    "XAUUSD 2684.50 ▲ +1.28%    •    EURUSD 1.0842 ▼ -0.15%    •    BTCUSD 94,280 ▲ +2.14%    •    RISK MAX: 1.0%    •    R:R TARGET: 1:3    •    BOT MT5: ACTIVE    •    ";

  return (
    <g>
      <rect x={0} y={0} width={1920} height={54} fill="#09101E" />
      <line x1={0} y1={54} x2={1920} y2={54} stroke="#1E293B" strokeWidth={3} />
      <text
        x={shift}
        y={35}
        fill="#CBD5E1"
        fontFamily='"BeVietnamPro", sans-serif'
        fontWeight={700}
        fontSize={20}
        letterSpacing={1}
      >
        {tickerText + tickerText}
      </text>
      {/* Left Brand Tag (safe inset for camera zoom) */}
      <rect x={0} y={0} width={330} height={54} fill="#111C33" />
      <rect x={328} y={0} width={4} height={54} fill={COLORS.gold} />
      <circle cx={72} cy={27} r={7} fill={COLORS.bullGreenBright} />
      <text x={92} y={35} fill={COLORS.goldBright} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={20}>
        BULL vs BEAR LAB
      </text>
    </g>
  );
};

/** Dark Institutional Trading Floor Backdrop with night skyline + subtle grid */
export const TradingFloorBg: React.FC<{ alertRed?: boolean }> = ({ alertRed = false }) => {
  return (
    <g>
      <rect x={0} y={0} width={1920} height={1080} fill="url(#tradingBgGrad)" />
      {/* Financial District Night Skyscrapers */}
      <g fill="#121E36" opacity={0.85}>
        <rect x={80} y={240} width={140} height={600} />
        <rect x={250} y={160} width={170} height={680} />
        <rect x={460} y={290} width={150} height={550} />
        <rect x={1310} y={220} width={160} height={620} />
        <rect x={1510} y={140} width={180} height={700} />
        <rect x={1720} y={260} width={130} height={580} />
      </g>
      {/* Crisp subtle trading grid */}
      <g stroke="rgba(148, 163, 184, 0.07)" strokeWidth={2}>
        {Array.from({ length: 24 }).map((_, i) => (
          <line key={`v${i}`} x1={i * 80} y1={54} x2={i * 80} y2={1080} />
        ))}
        {Array.from({ length: 13 }).map((_, i) => (
          <line key={`h${i}`} x1={0} y1={54 + i * 80} x2={1920} y2={54 + i * 80} />
        ))}
      </g>
      {/* Subtle desk surface horizon */}
      <rect x={0} y={840} width={1920} height={240} fill="#0A1222" stroke="#1E293B" strokeWidth={3} />
      {alertRed && (
        <rect x={0} y={54} width={1920} height={1026} fill={COLORS.bearRed} opacity={0.11} />
      )}
      <TradingTickerBar />
    </g>
  );
};

/** Diagonal Split Battlefield: Bull Green Left vs Bear Red Right */
export const SplitArenaBg: React.FC = () => (
  <g>
    <rect x={0} y={0} width={1920} height={1080} fill="#09101E" />
    {/* Emerald Left Battlefield */}
    <polygon points="0,54 1030,54 890,1080 0,1080" fill="#0B241A" />
    {/* Crimson Right Battlefield */}
    <polygon points="1030,54 1920,54 1920,1080 890,1080" fill="#2A0E14" />
    {/* Center glowing lightning divider */}
    <line x1={1030} y1={54} x2={890} y2={1080} stroke={COLORS.goldBright} strokeWidth={8} />
    <line x1={1030} y1={54} x2={890} y2={1080} stroke={COLORS.gold} strokeWidth={20} opacity={0.22} />

    {/* Subtle radial auras behind Bull and Bear */}
    <circle cx={470} cy={580} r={340} fill="url(#bullAura)" />
    <circle cx={1450} cy={580} r={340} fill="url(#bearAura)" />
    <TradingTickerBar />
  </g>
);

/** Quantitative Risk Control Stage with rotating HUD rings */
export const RiskHudBg: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <g>
      <rect x={0} y={0} width={1920} height={1080} fill="url(#tradingBgGrad)" />
      <g stroke="rgba(148, 163, 184, 0.06)" strokeWidth={2}>
        {Array.from({ length: 24 }).map((_, i) => (
          <line key={`v${i}`} x1={i * 80} y1={54} x2={i * 80} y2={1080} />
        ))}
        {Array.from({ length: 13 }).map((_, i) => (
          <line key={`h${i}`} x1={0} y1={54 + i * 80} x2={1920} y2={54 + i * 80} />
        ))}
      </g>
      <g transform={`translate(960, 560) rotate(${frame * 0.35})`}>
        <circle cx={0} cy={0} r={380} fill="none" stroke={COLORS.gold} strokeWidth={3} strokeDasharray="24 18" opacity={0.24} />
      </g>
      <g transform={`translate(960, 560) rotate(${-frame * 0.55})`}>
        <circle cx={0} cy={0} r={290} fill="none" stroke={COLORS.bullGreenBright} strokeWidth={2.5} strokeDasharray="10 14" opacity={0.22} />
      </g>
      <TradingTickerBar />
    </g>
  );
};
