import React from "react";
import { useCurrentFrame } from "remotion";
import { COLORS, STROKE } from "../design/tokens";

export type BullMood = "confident" | "greedy" | "shock" | "sad" | "disciplined";
export type BearMood = "smirk" | "angry" | "calm" | "shock" | "respect";

export interface HandCoord {
  x: number;
  y: number;
  hidden?: boolean;
}

export interface BullProps {
  mood?: BullMood;
  x?: number;
  y?: number;
  scale?: number;
  tilt?: number;
  facing?: "left" | "right";
  speaking?: boolean;
  showGlasses?: boolean;
  showSweat?: boolean;
  leftHand?: HandCoord;
  rightHand?: HandCoord;
  seed?: number;
}

export interface BearProps {
  mood?: BearMood;
  x?: number;
  y?: number;
  scale?: number;
  tilt?: number;
  facing?: "left" | "right";
  speaking?: boolean;
  leftHand?: HandCoord;
  rightHand?: HandCoord;
  seed?: number;
}

/**
 * BÒ XANH (BULL — Phe Mua):
 * Emerald rounded head, curved golden horns, Wall Street nose ring, dark navy suit + emerald tie + ▲ pin, floating hands.
 */
export const BullCharacter: React.FC<BullProps> = ({
  mood = "confident",
  x = 0,
  y = 0,
  scale = 1,
  tilt = 0,
  facing = "right",
  speaking = false,
  showGlasses = false,
  showSweat = false,
  leftHand,
  rightHand,
  seed = 1,
}) => {
  const frame = useCurrentFrame();
  const breath = Math.sin((frame + seed * 13) * 0.09) * 2.8;
  const idleSway = Math.sin((frame + seed * 7) * 0.05) * 1.0;
  const blink = (frame + seed * 31) % 108 >= 103 && mood !== "shock" && mood !== "greedy";
  const talkOpen = speaking && Math.abs(Math.sin(frame * 0.56)) > 0.35;
  const flipX = facing === "left" ? -1 : 1;

  const headY = -104 + breath * 0.65;
  const lHand = leftHand ?? { x: -84, y: 18 + breath * 0.4 };
  const rHand = rightHand ?? { x: 84, y: 18 + breath * 0.4 };

  const renderEyes = () => {
    const ey = -10;
    const gap = 28;
    if (blink) {
      return (
        <g stroke={COLORS.ink} strokeWidth={4.2} strokeLinecap="round">
          <line x1={-gap - 11} y1={ey} x2={-gap + 11} y2={ey} />
          <line x1={gap - 11} y1={ey} x2={gap + 11} y2={ey} />
        </g>
      );
    }
    if (mood === "greedy") {
      return (
        <g>
          <circle cx={-gap} cy={ey} r={16} fill="#FEF08A" stroke={COLORS.ink} strokeWidth={3.5} />
          <circle cx={gap} cy={ey} r={16} fill="#FEF08A" stroke={COLORS.ink} strokeWidth={3.5} />
          <text x={-gap} y={ey + 8} textAnchor="middle" fill="#15803D" fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={23}>
            $
          </text>
          <text x={gap} y={ey + 8} textAnchor="middle" fill="#15803D" fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={23}>
            $
          </text>
          <path d={`M ${-gap - 16} ${ey - 20} L ${-gap + 10} ${ey - 25}`} stroke={COLORS.ink} strokeWidth={4} strokeLinecap="round" />
          <path d={`M ${gap - 10} ${ey - 25} L ${gap + 16} ${ey - 20}`} stroke={COLORS.ink} strokeWidth={4} strokeLinecap="round" />
        </g>
      );
    }
    if (mood === "shock") {
      return (
        <g>
          <ellipse cx={-gap} cy={ey} rx={13} ry={15} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
          <ellipse cx={gap} cy={ey} rx={13} ry={15} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
          <circle cx={-gap} cy={ey} r={4.2} fill={COLORS.ink} />
          <circle cx={gap} cy={ey} r={4.2} fill={COLORS.ink} />
          <path d={`M ${-gap - 14} ${ey - 20} Q ${-gap} ${ey - 28} ${-gap + 12} ${ey - 18}`} fill="none" stroke={COLORS.ink} strokeWidth={3.8} strokeLinecap="round" />
          <path d={`M ${gap - 12} ${ey - 18} Q ${gap} ${ey - 28} ${gap + 14} ${ey - 20}`} fill="none" stroke={COLORS.ink} strokeWidth={3.8} strokeLinecap="round" />
        </g>
      );
    }
    if (mood === "sad") {
      return (
        <g>
          <ellipse cx={-gap} cy={ey + 2} rx={11} ry={11.5} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
          <ellipse cx={gap} cy={ey + 2} rx={11} ry={11.5} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
          <circle cx={-gap} cy={ey + 4} r={4.5} fill={COLORS.ink} />
          <circle cx={gap} cy={ey + 4} r={4.5} fill={COLORS.ink} />
          {/* Tear drop */}
          <path d={`M ${-gap - 4} ${ey + 16} C ${-gap - 10} ${ey + 28} ${-gap + 2} ${ey + 28} ${-gap - 4} ${ey + 16} Z`} fill="#7DD3FC" stroke={COLORS.ink} strokeWidth={2} />
          <line x1={-gap - 14} y1={ey - 12} x2={-gap + 10} y2={ey - 20} stroke={COLORS.ink} strokeWidth={4} strokeLinecap="round" />
          <line x1={gap - 10} y1={ey - 20} x2={gap + 14} y2={ey - 12} stroke={COLORS.ink} strokeWidth={4} strokeLinecap="round" />
        </g>
      );
    }
    // confident / disciplined
    return (
      <g>
        <ellipse cx={-gap} cy={ey} rx={11.5} ry={12} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
        <ellipse cx={gap} cy={ey} rx={11.5} ry={12} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
        <circle cx={-gap + 2} cy={ey + 1} r={4.8} fill={COLORS.ink} />
        <circle cx={gap + 2} cy={ey + 1} r={4.8} fill={COLORS.ink} />
        <circle cx={-gap + 4} cy={ey - 2} r={2} fill={COLORS.white} />
        <circle cx={gap + 4} cy={ey - 2} r={2} fill={COLORS.white} />
        {/* Sharp confident brows */}
        <line x1={-gap - 14} y1={ey - 18} x2={-gap + 12} y2={ey - 13} stroke={COLORS.ink} strokeWidth={4.5} strokeLinecap="round" />
        <line x1={gap - 12} y1={ey - 13} x2={gap + 14} y2={ey - 18} stroke={COLORS.ink} strokeWidth={4.5} strokeLinecap="round" />
      </g>
    );
  };

  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      <g transform={`rotate(${tilt + idleSway}, 0, 72) scale(${flipX}, 1)`}>
        {/* Wall Street Navy Suit Torso */}
        <path
          d="M -64 -34 L 64 -34 L 72 88 Q 72 106 50 106 L -50 106 Q -72 106 -72 88 Z"
          fill="#1E293B"
          stroke={COLORS.ink}
          strokeWidth={STROKE.heavy}
          strokeLinejoin="round"
        />
        {/* Suit cel shadow */}
        <path d="M 30 -32 L 62 -32 L 69 88 Q 69 102 50 102 L 32 102 Z" fill="rgba(0,0,0,0.22)" />
        {/* White V-shirt */}
        <polygon points="-24,-34 0,24 24,-34" fill="#F8FAFC" stroke={COLORS.ink} strokeWidth={3.5} strokeLinejoin="round" />
        {/* Emerald Bull Tie */}
        <path
          d="M -9 -24 L 9 -24 L 6 -10 L 12 48 L 0 64 L -12 48 L -6 -10 Z"
          fill={COLORS.bullGreen}
          stroke={COLORS.ink}
          strokeWidth={3.5}
          strokeLinejoin="round"
        />
        {/* Golden ▲ Bull Lapel Pin */}
        <polygon points="34,4 44,-14 54,4" fill={COLORS.goldBright} stroke={COLORS.ink} strokeWidth={2.5} strokeLinejoin="round" />

        {/* HEAD GROUP */}
        <g transform={`translate(0, ${headY})`}>
          {/* Bull Ears */}
          <path d="M -68 -24 C -106 -36 -112 -6 -76 2 Z" fill="#16A34A" stroke={COLORS.ink} strokeWidth={4.5} strokeLinejoin="round" />
          <path d="M 68 -24 C 106 -36 112 -6 76 2 Z" fill="#16A34A" stroke={COLORS.ink} strokeWidth={4.5} strokeLinejoin="round" />

          {/* Curved Golden Wall Street Horns! */}
          <path
            d="M -46 -56 C -84 -74 -92 -116 -64 -128 C -66 -102 -50 -86 -26 -74 Z"
            fill={COLORS.gold}
            stroke={COLORS.ink}
            strokeWidth={4.5}
            strokeLinejoin="round"
          />
          <path
            d="M 46 -56 C 84 -74 92 -116 64 -128 C 66 -102 50 -86 26 -74 Z"
            fill={COLORS.gold}
            stroke={COLORS.ink}
            strokeWidth={4.5}
            strokeLinejoin="round"
          />

          {/* Main Bull Head */}
          <rect
            x={-78}
            y={-76}
            width={156}
            height={146}
            rx={62}
            fill="#16A34A"
            stroke={COLORS.ink}
            strokeWidth={STROKE.heavy}
          />
          {/* Sunlit highlight & right shadow */}
          <ellipse cx={-20} cy={-44} rx={44} ry={22} fill="#4ADE80" opacity={0.42} />
          <path
            d="M 42 -68 C 72 -52 78 -16 78 16 C 78 52 54 68 24 68 C 46 56 58 34 58 4 C 58 -26 52 -52 42 -68 Z"
            fill="#15803D"
            opacity={0.55}
          />
          {/* Re-stroke head outline cleanly */}
          <rect
            x={-78}
            y={-76}
            width={156}
            height={146}
            rx={62}
            fill="none"
            stroke={COLORS.ink}
            strokeWidth={STROKE.heavy}
          />

          {/* Cream Bull Snout / Muzzle */}
          <ellipse cx={0} cy={38} rx={52} ry={34} fill="#FEF3C7" stroke={COLORS.ink} strokeWidth={4.2} />
          {/* Nostrils */}
          <ellipse cx={-19} cy={28} rx={6.5} ry={4.8} fill="#78350F" transform="rotate(-14 -19 28)" />
          <ellipse cx={19} cy={28} rx={6.5} ry={4.8} fill="#78350F" transform="rotate(14 19 28)" />
          {/* Iconic Golden Nose Ring */}
          <circle cx={0} cy={46} r={11} fill="none" stroke={COLORS.ink} strokeWidth={7} />
          <circle cx={0} cy={46} r={11} fill="none" stroke={COLORS.goldBright} strokeWidth={3.5} />

          {/* Mouth beneath snout */}
          {mood === "shock" || talkOpen ? (
            <ellipse cx={0} cy={58} rx={11} ry={9} fill="#B91C1C" stroke={COLORS.ink} strokeWidth={3} />
          ) : mood === "sad" ? (
            <path d="M -14 60 Q 0 50 14 60" fill="none" stroke={COLORS.ink} strokeWidth={3.5} strokeLinecap="round" />
          ) : (
            <path d="M -16 54 Q 0 65 16 54" fill="none" stroke={COLORS.ink} strokeWidth={3.6} strokeLinecap="round" />
          )}

          {renderEyes()}

          {/* Sleek Pro Trading Glasses for Disciplined Bull! */}
          {(showGlasses || mood === "disciplined") && (
            <g stroke="#E2E8F0" strokeWidth={4} fill="rgba(56, 189, 248, 0.22)">
              <rect x={-48} y={-24} width={40} height={27} rx={6} />
              <rect x={8} y={-24} width={40} height={27} rx={6} />
              <line x1={-8} y1={-11} x2={8} y2={-11} />
            </g>
          )}

          {/* Sweat drop when stressed */}
          {showSweat && (
            <path
              d="M 56 -34 C 46 -18 66 -18 56 -34 Z"
              fill="#7DD3FC"
              stroke={COLORS.ink}
              strokeWidth={2.5}
              transform={`translate(0, ${Math.sin(frame * 0.3) * 3})`}
            />
          )}
        </g>

        {/* Floating Circular Hands */}
        {!lHand.hidden && (
          <circle cx={lHand.x} cy={lHand.y} r={20} fill="#86EFAC" stroke={COLORS.ink} strokeWidth={STROKE.heavy} />
        )}
        {!rHand.hidden && (
          <circle cx={rHand.x} cy={rHand.y} r={20} fill="#86EFAC" stroke={COLORS.ink} strokeWidth={STROKE.heavy} />
        )}
      </g>
    </g>
  );
};

/**
 * GẤU ĐỎ (BEAR — Phe Bán):
 * Deep crimson rounded head, round bear ears, warm muzzle + dark triangular nose, charcoal vest + red tie + ▼ pin, floating paws.
 */
export const BearCharacter: React.FC<BearProps> = ({
  mood = "smirk",
  x = 0,
  y = 0,
  scale = 1,
  tilt = 0,
  facing = "left",
  speaking = false,
  leftHand,
  rightHand,
  seed = 2,
}) => {
  const frame = useCurrentFrame();
  const breath = Math.sin((frame + seed * 19) * 0.085) * 2.8;
  const idleSway = Math.sin((frame + seed * 11) * 0.048) * 1.0;
  const blink = (frame + seed * 37) % 116 >= 111 && mood !== "shock" && mood !== "angry";
  const talkOpen = speaking && Math.abs(Math.sin(frame * 0.54)) > 0.35;
  const flipX = facing === "left" ? -1 : 1;

  const headY = -104 + breath * 0.65;
  const lHand = leftHand ?? { x: -84, y: 18 + breath * 0.4 };
  const rHand = rightHand ?? { x: 84, y: 18 + breath * 0.4 };

  const renderEyes = () => {
    const ey = -10;
    const gap = 28;
    if (blink) {
      return (
        <g stroke={COLORS.ink} strokeWidth={4.2} strokeLinecap="round">
          <line x1={-gap - 11} y1={ey} x2={-gap + 11} y2={ey} />
          <line x1={gap - 11} y1={ey} x2={gap + 11} y2={ey} />
        </g>
      );
    }
    if (mood === "angry") {
      return (
        <g>
          <ellipse cx={-gap} cy={ey + 1} rx={12} ry={11} fill="#FEF08A" stroke={COLORS.ink} strokeWidth={3.5} />
          <ellipse cx={gap} cy={ey + 1} rx={12} ry={11} fill="#FEF08A" stroke={COLORS.ink} strokeWidth={3.5} />
          <circle cx={-gap + 2} cy={ey + 2} r={4.5} fill={COLORS.ink} />
          <circle cx={gap + 2} cy={ey + 2} r={4.5} fill={COLORS.ink} />
          {/* Fierce V-shaped brows */}
          <line x1={-gap - 15} y1={ey - 20} x2={-gap + 14} y2={ey - 6} stroke={COLORS.ink} strokeWidth={5.5} strokeLinecap="round" />
          <line x1={gap - 14} y1={ey - 6} x2={gap + 15} y2={ey - 20} stroke={COLORS.ink} strokeWidth={5.5} strokeLinecap="round" />
        </g>
      );
    }
    if (mood === "shock") {
      return (
        <g>
          <ellipse cx={-gap} cy={ey} rx={13} ry={15} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
          <ellipse cx={gap} cy={ey} rx={13} ry={15} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
          <circle cx={-gap} cy={ey} r={4} fill={COLORS.ink} />
          <circle cx={gap} cy={ey} r={4} fill={COLORS.ink} />
          <path d={`M ${-gap - 12} ${ey - 22} L ${-gap + 12} ${ey - 22}`} stroke={COLORS.ink} strokeWidth={4} strokeLinecap="round" />
          <path d={`M ${gap - 12} ${ey - 22} L ${gap + 12} ${ey - 22}`} stroke={COLORS.ink} strokeWidth={4} strokeLinecap="round" />
        </g>
      );
    }
    if (mood === "respect") {
      return (
        <g stroke={COLORS.ink} strokeWidth={4.2} strokeLinecap="round" fill="none">
          <path d={`M ${-gap - 11} ${ey + 3} Q ${-gap} ${ey - 10} ${-gap + 11} ${ey + 3}`} />
          <path d={`M ${gap - 11} ${ey + 3} Q ${gap} ${ey - 10} ${gap + 11} ${ey + 3}`} />
        </g>
      );
    }
    // smirk / calm (sly institutional bear)
    return (
      <g>
        <ellipse cx={-gap} cy={ey + 1} rx={11.5} ry={11} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
        <ellipse cx={gap} cy={ey + 1} rx={11.5} ry={11} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
        <circle cx={-gap + 3} cy={ey + 2} r={4.6} fill={COLORS.ink} />
        <circle cx={gap + 3} cy={ey + 2} r={4.6} fill={COLORS.ink} />
        {/* Half-lidded sly eyelid + angled brows */}
        <line x1={-gap - 13} y1={ey - 4} x2={-gap + 13} y2={ey - 2} stroke={COLORS.ink} strokeWidth={4} strokeLinecap="round" />
        <line x1={gap - 13} y1={ey - 2} x2={gap + 13} y2={ey - 4} stroke={COLORS.ink} strokeWidth={4} strokeLinecap="round" />
        <line x1={-gap - 14} y1={ey - 16} x2={-gap + 12} y2={ey - 11} stroke={COLORS.ink} strokeWidth={4.8} strokeLinecap="round" />
        <line x1={gap - 12} y1={ey - 14} x2={gap + 14} y2={ey - 20} stroke={COLORS.ink} strokeWidth={4.8} strokeLinecap="round" />
      </g>
    );
  };

  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      <g transform={`rotate(${tilt + idleSway}, 0, 72) scale(${flipX}, 1)`}>
        {/* Charcoal Institutional Bear Suit */}
        <path
          d="M -66 -34 L 66 -34 L 74 88 Q 74 106 52 106 L -52 106 Q -74 106 -74 88 Z"
          fill="#18181B"
          stroke={COLORS.ink}
          strokeWidth={STROKE.heavy}
          strokeLinejoin="round"
        />
        <path d="M 30 -32 L 64 -32 L 71 88 Q 71 102 52 102 L 32 102 Z" fill="rgba(255,255,255,0.04)" />
        {/* Light shirt V-neck */}
        <polygon points="-24,-34 0,24 24,-34" fill="#F1F5F9" stroke={COLORS.ink} strokeWidth={3.5} strokeLinejoin="round" />
        {/* Crimson Bear Tie */}
        <path
          d="M -9 -24 L 9 -24 L 6 -10 L 12 48 L 0 64 L -12 48 L -6 -10 Z"
          fill={COLORS.bearRed}
          stroke={COLORS.ink}
          strokeWidth={3.5}
          strokeLinejoin="round"
        />
        {/* Silver ▼ Bear Lapel Pin */}
        <polygon points="34,-12 54,-12 44,6" fill="#FCA5A5" stroke={COLORS.ink} strokeWidth={2.5} strokeLinejoin="round" />

        {/* HEAD GROUP */}
        <g transform={`translate(0, ${headY})`}>
          {/* Iconic Round Bear Ears */}
          <circle cx={-60} cy={-66} r={28} fill="#B91C1C" stroke={COLORS.ink} strokeWidth={4.8} />
          <circle cx={-60} cy={-66} r={14} fill="#FDE68A" />
          <circle cx={60} cy={-66} r={28} fill="#B91C1C" stroke={COLORS.ink} strokeWidth={4.8} />
          <circle cx={60} cy={-66} r={14} fill="#FDE68A" />

          {/* Main Broad Crimson Bear Head */}
          <rect
            x={-80}
            y={-76}
            width={160}
            height={146}
            rx={64}
            fill="#DC2626"
            stroke={COLORS.ink}
            strokeWidth={STROKE.heavy}
          />
          {/* Subtle top highlight & deep red right shadow */}
          <ellipse cx={-20} cy={-44} rx={44} ry={22} fill="#F87171" opacity={0.35} />
          <path
            d="M 44 -68 C 74 -52 80 -16 80 16 C 80 52 56 68 26 68 C 48 56 60 34 60 4 C 60 -26 54 -52 44 -68 Z"
            fill="#991B1B"
            opacity={0.55}
          />
          <rect
            x={-80}
            y={-76}
            width={160}
            height={146}
            rx={64}
            fill="none"
            stroke={COLORS.ink}
            strokeWidth={STROKE.heavy}
          />

          {/* Warm Cream Bear Muzzle */}
          <ellipse cx={0} cy={36} rx={48} ry={34} fill="#FDE68A" stroke={COLORS.ink} strokeWidth={4.2} />
          {/* Dark Bear Nose */}
          <path
            d="M -15 20 Q 0 14 15 20 Q 10 34 0 36 Q -10 34 -15 20 Z"
            fill="#1E1B18"
          />

          {/* Bear Mouth */}
          {mood === "angry" || talkOpen ? (
            <path
              d="M -18 46 Q 0 64 18 46 Z"
              fill="#7F1D1D"
              stroke={COLORS.ink}
              strokeWidth={3.2}
              strokeLinejoin="round"
            />
          ) : mood === "shock" ? (
            <ellipse cx={0} cy={52} rx={10} ry={11} fill="#7F1D1D" stroke={COLORS.ink} strokeWidth={3.2} />
          ) : mood === "smirk" ? (
            <path d="M -14 52 Q 4 56 20 44" fill="none" stroke={COLORS.ink} strokeWidth={3.8} strokeLinecap="round" />
          ) : (
            <path d="M -14 50 Q 0 58 14 50" fill="none" stroke={COLORS.ink} strokeWidth={3.6} strokeLinecap="round" />
          )}

          {renderEyes()}
        </g>

        {/* Floating Circular Bear Paws */}
        {!lHand.hidden && (
          <circle cx={lHand.x} cy={lHand.y} r={20} fill="#FCA5A5" stroke={COLORS.ink} strokeWidth={STROKE.heavy} />
        )}
        {!rHand.hidden && (
          <circle cx={rHand.x} cy={rHand.y} r={20} fill="#FCA5A5" stroke={COLORS.ink} strokeWidth={STROKE.heavy} />
        )}
      </g>
    </g>
  );
};
