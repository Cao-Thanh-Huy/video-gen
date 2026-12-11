import React from "react";
import { useCurrentFrame } from "remotion";
import { COLORS, STROKE } from "../design/tokens";

export type CharacterType =
  | "mascot"
  | "fomoGirl"
  | "officeGuy"
  | "bedroomGirl"
  | "diningGuy"
  | "headphoneGuy";

export type CharacterMood =
  | "calm"
  | "deadpan"
  | "curious"
  | "happy"
  | "sad"
  | "shock"
  | "sleepy"
  | "excited";

export interface HandPos {
  x: number;
  y: number;
  hidden?: boolean;
}

export interface CharacterProps {
  type: CharacterType;
  mood?: CharacterMood;
  x?: number;
  y?: number;
  scale?: number;
  tilt?: number;
  facing?: "left" | "right";
  speaking?: boolean;
  showGlasses?: boolean;
  showSweat?: boolean;
  showTears?: boolean;
  faceGlow?: string;
  leftHand?: HandPos;
  rightHand?: HandPos;
  seed?: number;
  /** Hide lower torso (useful when sitting behind bed duvet) */
  hideLowerBody?: boolean;
}

const getHandFill = (type: CharacterType): string => {
  if (type === "mascot") return COLORS.mascotHand;
  if (type === "diningGuy" || type === "headphoneGuy") return COLORS.skinWarm;
  return COLORS.skinFair;
};

export const Character: React.FC<CharacterProps> = ({
  type,
  mood = "calm",
  x = 0,
  y = 0,
  scale = 1,
  tilt = 0,
  facing = "right",
  speaking = false,
  showGlasses = false,
  showSweat = false,
  showTears = false,
  faceGlow,
  leftHand,
  rightHand,
  seed = 0,
  hideLowerBody = false,
}) => {
  const frame = useCurrentFrame();

  // Gentle organic breathing & periodic blinking
  const breath = Math.sin((frame + seed * 17) * 0.085) * 2.8;
  const idleSway = Math.sin((frame + seed * 11) * 0.05) * 1.1;
  const blinkCycle = (frame + seed * 29) % 105;
  const isBlinking =
    blinkCycle >= 100 &&
    mood !== "happy" &&
    mood !== "sleepy" &&
    mood !== "shock" &&
    mood !== "excited";

  // Smooth lip-sync oscillation when speaking
  const talkOpen = speaking
    ? Math.abs(Math.sin((frame + seed * 7) * 0.55)) > 0.35
    : false;

  const flipX = facing === "left" ? -1 : 1;
  const handFill = getHandFill(type);
  const headY = (type === "mascot" ? -124 : -104) + breath * 0.65;

  const renderBody = () => {
    switch (type) {
      case "mascot":
        return (
          <g>
            {/* Torso capsule */}
            <path
              d="M -60 -36 L 60 -36 L 68 84 Q 68 102 48 102 L -48 102 Q -68 102 -68 84 Z"
              fill={COLORS.mascotShirt}
              stroke={COLORS.ink}
              strokeWidth={STROKE.heavy}
              strokeLinejoin="round"
            />
            {/* Right-side cel shading */}
            <path
              d="M 28 -34 L 58 -34 L 65 84 Q 65 98 48 98 L 32 98 Z"
              fill="rgba(0,0,0,0.06)"
            />
            {/* Dark pants lower third */}
            {!hideLowerBody && (
              <path
                d="M -65 56 L 65 56 L 68 84 Q 68 102 48 102 L -48 102 Q -68 102 -68 84 Z"
                fill={COLORS.mascotPants}
                stroke={COLORS.ink}
                strokeWidth={STROKE.heavy}
                strokeLinejoin="round"
              />
            )}
            {/* Belt buckle */}
            {!hideLowerBody && (
              <rect
                x={-11}
                y={50}
                width={22}
                height={14}
                rx={3}
                fill="#A3ABB6"
                stroke={COLORS.ink}
                strokeWidth={3}
              />
            )}
            {/* Collar */}
            <path
              d="M -22 -36 L 0 -16 L 22 -36"
              fill="none"
              stroke={COLORS.ink}
              strokeWidth={3.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Emerald Tie */}
            <path
              d="M -8 -24 L 8 -24 L 5 -12 L 10 38 L 0 50 L -10 38 L -5 -12 Z"
              fill={COLORS.mascotTie}
              stroke={COLORS.ink}
              strokeWidth={3.5}
              strokeLinejoin="round"
            />
          </g>
        );

      case "fomoGirl":
        return (
          <g>
            {/* Skirt + Sweater Vest */}
            <path
              d="M -58 -34 L 58 -34 L 66 84 Q 66 102 46 102 L -46 102 Q -66 102 -66 84 Z"
              fill={COLORS.girlVest}
              stroke={COLORS.ink}
              strokeWidth={STROKE.heavy}
              strokeLinejoin="round"
            />
            {/* Argyle diamonds */}
            <g fill={COLORS.girlVestDiamond} opacity={0.78}>
              <polygon points="-28,6 -12,-10 4,6 -12,22" />
              <polygon points="12,6 28,-10 44,6 28,22" />
              <polygon points="-28,38 -12,22 4,38 -12,54" />
              <polygon points="12,38 28,22 44,38 28,54" />
            </g>
            {/* White shirt V-neck */}
            <polygon
              points="-22,-34 0,-2 22,-34"
              fill={COLORS.white}
              stroke={COLORS.ink}
              strokeWidth={3.5}
              strokeLinejoin="round"
            />
            {/* Dark skirt */}
            {!hideLowerBody && (
              <path
                d="M -63 58 L 63 58 L 66 84 Q 66 102 46 102 L -46 102 Q -66 102 -66 84 Z"
                fill="#52443E"
                stroke={COLORS.ink}
                strokeWidth={STROKE.heavy}
                strokeLinejoin="round"
              />
            )}
          </g>
        );

      case "officeGuy":
        return (
          <g>
            <path
              d="M -60 -34 L 60 -34 L 66 86 Q 66 102 48 102 L -48 102 Q -66 102 -66 86 Z"
              fill={COLORS.officeShirt}
              stroke={COLORS.ink}
              strokeWidth={STROKE.heavy}
              strokeLinejoin="round"
            />
            <path
              d="M 28 -32 L 58 -32 L 63 84 Q 63 98 48 98 L 30 98 Z"
              fill="rgba(0,0,0,0.08)"
            />
            {/* Shirt collar */}
            <path
              d="M -22 -34 L 0 -10 L 22 -34"
              fill={COLORS.white}
              stroke={COLORS.ink}
              strokeWidth={3.5}
              strokeLinejoin="round"
            />
            {/* Red ID lanyard */}
            <path
              d="M -18 -30 L 0 26 L 18 -30"
              fill="none"
              stroke="#C94A3E"
              strokeWidth={5}
              strokeLinecap="round"
            />
            <rect
              x={-11}
              y={24}
              width={22}
              height={16}
              rx={3}
              fill={COLORS.white}
              stroke={COLORS.ink}
              strokeWidth={3}
            />
          </g>
        );

      case "bedroomGirl":
        return (
          <g>
            <path
              d="M -58 -34 L 58 -34 L 66 86 Q 66 102 48 102 L -48 102 Q -66 102 -66 86 Z"
              fill={COLORS.pajamaBlue}
              stroke={COLORS.ink}
              strokeWidth={STROKE.heavy}
              strokeLinejoin="round"
            />
            {/* Vertical pajama stripes */}
            <g stroke="rgba(255,255,255,0.45)" strokeWidth={6}>
              <line x1={-32} y1={-30} x2={-36} y2={98} />
              <line x1={0} y1={-30} x2={0} y2={98} />
              <line x1={32} y1={-30} x2={36} y2={98} />
            </g>
            {/* Re-stroke outer body cleanly */}
            <path
              d="M -58 -34 L 58 -34 L 66 86 Q 66 102 48 102 L -48 102 Q -66 102 -66 86 Z"
              fill="none"
              stroke={COLORS.ink}
              strokeWidth={STROKE.heavy}
              strokeLinejoin="round"
            />
            {/* Collar */}
            <path
              d="M -20 -34 Q 0 -18 20 -34"
              fill="none"
              stroke={COLORS.ink}
              strokeWidth={3.5}
            />
          </g>
        );

      case "diningGuy":
        return (
          <g>
            <path
              d="M -60 -34 L 60 -34 L 66 86 Q 66 102 48 102 L -48 102 Q -66 102 -66 86 Z"
              fill={COLORS.diningShirt}
              stroke={COLORS.ink}
              strokeWidth={STROKE.heavy}
              strokeLinejoin="round"
            />
            <path
              d="M 28 -32 L 58 -32 L 63 84 Q 63 98 48 98 L 30 98 Z"
              fill="rgba(0,0,0,0.09)"
            />
            {/* Polo placket */}
            <path
              d="M -18 -34 L 0 -12 L 18 -34"
              fill="#D9E5D2"
              stroke={COLORS.ink}
              strokeWidth={3.5}
              strokeLinejoin="round"
            />
            <line
              x1={0}
              y1={-12}
              x2={0}
              y2={24}
              stroke={COLORS.ink}
              strokeWidth={3.5}
              strokeLinecap="round"
            />
          </g>
        );

      case "headphoneGuy":
        return (
          <g>
            <path
              d="M -62 -34 L 62 -34 L 68 88 Q 68 104 48 104 L -48 104 Q -68 104 -68 88 Z"
              fill={COLORS.hoodieGreen}
              stroke={COLORS.ink}
              strokeWidth={STROKE.heavy}
              strokeLinejoin="round"
            />
            {/* Hoodie kangaroo pocket */}
            <path
              d="M -36 32 L 36 32 L 44 68 L -44 68 Z"
              fill="#38543F"
              stroke={COLORS.ink}
              strokeWidth={3.5}
              strokeLinejoin="round"
            />
            {/* Hoodie drawstrings */}
            <line x1={-12} y1={-32} x2={-14} y2={6} stroke="#E2E8F0" strokeWidth={4} strokeLinecap="round" />
            <line x1={12} y1={-32} x2={14} y2={6} stroke="#E2E8F0" strokeWidth={4} strokeLinecap="round" />
          </g>
        );
    }
  };

  const renderHeadBase = () => {
    if (type === "mascot") {
      // Iconic Candle-Avocado trading mascot head: sleek rounded green pear/candle contour + stem wick
      return (
        <g>
          {/* Cute top wick/stem */}
          <path
            d="M 0 -96 Q 6 -116 20 -114"
            fill="none"
            stroke={COLORS.ink}
            strokeWidth={7}
            strokeLinecap="round"
          />
          <path
            d="M 0 -96 Q 6 -116 20 -114"
            fill="none"
            stroke={COLORS.mascotStem}
            strokeWidth={3.5}
            strokeLinecap="round"
          />
          {/* Tiny golden candle spark when excited */}
          {(mood === "excited" || mood === "happy") && (
            <circle cx={23} cy={-115} r={5.5} fill={COLORS.goldBright} stroke={COLORS.ink} strokeWidth={2.5} />
          )}
          {/* Main avocado-candle shape */}
          <path
            d="M 0 -98 C 44 -98 78 -44 82 18 C 85 68 54 94 0 94 C -54 94 -85 68 -82 18 C -78 -44 -44 -98 0 -98 Z"
            fill={COLORS.mascotSkin}
            stroke={COLORS.ink}
            strokeWidth={STROKE.heavy}
          />
          {/* Inner soft highlight */}
          <path
            d="M -14 -74 C 20 -74 52 -32 54 18 C 56 54 32 72 -8 72 C -42 72 -58 50 -56 16 C -54 -28 -36 -74 -14 -74 Z"
            fill={COLORS.mascotSkinLight}
            opacity={0.52}
          />
          {/* Right rim shading */}
          <path
            d="M 52 -52 C 74 -18 82 20 74 54 C 66 78 44 90 18 92 C 42 84 60 66 64 34 C 68 2 62 -30 52 -52 Z"
            fill={COLORS.mascotSkinShade}
            opacity={0.55}
          />
        </g>
      );
    }

    const skinColor =
      type === "diningGuy" || type === "headphoneGuy" ? COLORS.skinWarm : COLORS.skinFair;

    return (
      <g>
        {/* Back hair layer for girls */}
        {type === "bedroomGirl" && (
          <path
            d="M -78 -10 C -84 -78 -48 -98 0 -98 C 48 -98 84 -78 78 -10 L 84 72 Q 84 88 64 88 L -64 88 Q -84 88 -84 72 Z"
            fill={COLORS.hairBlack}
            stroke={COLORS.ink}
            strokeWidth={STROKE.heavy}
          />
        )}
        {type === "fomoGirl" && (
          <path
            d="M -76 -16 C -80 -80 -44 -96 0 -96 C 44 -96 80 -80 76 -16 L 80 58 Q 76 74 58 72 L -58 72 Q -76 74 -80 58 Z"
            fill={COLORS.hairDark}
            stroke={COLORS.ink}
            strokeWidth={STROKE.heavy}
          />
        )}

        {/* Chibi rounded face */}
        <rect
          x={-72}
          y={-76}
          width={144}
          height={146}
          rx={66}
          fill={skinColor}
          stroke={COLORS.ink}
          strokeWidth={STROKE.heavy}
        />

        {/* Subtle phone glow reflection on face (for dark scenes!) */}
        {faceGlow && (
          <ellipse
            cx={12}
            cy={14}
            rx={54}
            ry={44}
            fill={faceGlow}
            opacity={0.13}
          />
        )}

        {/* Front hair bangs */}
        {type === "fomoGirl" && (
          <g>
            <path
              d="M -74 -12 C -74 -72 -42 -92 0 -92 C 42 -92 74 -72 74 -12 C 58 -30 44 -36 30 -24 C 18 -38 2 -38 -10 -24 C -24 -38 -42 -36 -54 -22 Z"
              fill={COLORS.hairDark}
              stroke={COLORS.ink}
              strokeWidth={STROKE.heavy}
              strokeLinejoin="round"
            />
            {/* Two cute hairclips */}
            <rect x={-52} y={-44} width={22} height={6} rx={3} fill="#E5E7EB" stroke={COLORS.ink} strokeWidth={2.2} transform="rotate(-14 -41 -41)" />
            <rect x={-48} y={-32} width={20} height={6} rx={3} fill="#FDE68A" stroke={COLORS.ink} strokeWidth={2.2} transform="rotate(-14 -38 -29)" />
          </g>
        )}

        {type === "officeGuy" && (
          <path
            d="M -73 -18 C -75 -76 -42 -96 2 -96 C 46 -96 75 -72 73 -18 C 52 -36 34 -42 12 -32 L 2 -48 L -14 -30 C -36 -38 -56 -32 -73 -18 Z"
            fill={COLORS.hairBlack}
            stroke={COLORS.ink}
            strokeWidth={STROKE.heavy}
            strokeLinejoin="round"
          />
        )}

        {type === "bedroomGirl" && (
          <g>
            {/* Parted bangs */}
            <path
              d="M -74 -12 C -74 -72 -40 -92 0 -92 C 40 -92 74 -72 74 -12 C 52 -34 26 -42 0 -54 C -26 -42 -52 -34 -74 -12 Z"
              fill={COLORS.hairBlack}
              stroke={COLORS.ink}
              strokeWidth={STROKE.heavy}
              strokeLinejoin="round"
            />
            {/* Cute pink hair bow */}
            <g transform="translate(0, -88)">
              <ellipse cx={-20} cy={0} rx={22} ry={13} fill="#EB8FA4" stroke={COLORS.ink} strokeWidth={3.5} transform="rotate(-12 -20 0)" />
              <ellipse cx={20} cy={0} rx={22} ry={13} fill="#EB8FA4" stroke={COLORS.ink} strokeWidth={3.5} transform="rotate(12 20 0)" />
              <circle cx={0} cy={2} r={8} fill="#DF6F89" stroke={COLORS.ink} strokeWidth={3.5} />
            </g>
          </g>
        )}

        {type === "diningGuy" && (
          <path
            d="M -72 -24 C -72 -76 -38 -94 0 -94 C 38 -94 72 -76 72 -24 C 52 -42 26 -46 4 -36 L -4 -52 L -20 -36 C -42 -44 -58 -36 -72 -24 Z"
            fill="#4B3426"
            stroke={COLORS.ink}
            strokeWidth={STROKE.heavy}
            strokeLinejoin="round"
          />
        )}

        {type === "headphoneGuy" && (
          <g>
            {/* Headphone headband */}
            <path
              d="M -82 -14 C -86 -108 86 -108 82 -14"
              fill="none"
              stroke={COLORS.ink}
              strokeWidth={18}
              strokeLinecap="round"
            />
            <path
              d="M -82 -14 C -86 -108 86 -108 82 -14"
              fill="none"
              stroke="#343B48"
              strokeWidth={10}
              strokeLinecap="round"
            />
            {/* Shaggy dark hair */}
            <path
              d="M -73 -14 C -74 -72 -42 -92 0 -92 C 42 -92 74 -72 73 -14 C 54 -36 38 -26 24 -42 L 8 -26 L -8 -44 L -26 -26 L -44 -40 Z"
              fill={COLORS.hairBlack}
              stroke={COLORS.ink}
              strokeWidth={STROKE.heavy}
              strokeLinejoin="round"
            />
            {/* Ear cups */}
            <rect x={-92} y={-24} width={28} height={54} rx={12} fill="#2B313D" stroke={COLORS.ink} strokeWidth={4.5} />
            <rect x={64} y={-24} width={28} height={54} rx={12} fill="#2B313D" stroke={COLORS.ink} strokeWidth={4.5} />
            <rect x={-86} y={-12} width={8} height={30} rx={4} fill={COLORS.gold} />
            <rect x={78} y={-12} width={8} height={30} rx={4} fill={COLORS.gold} />
          </g>
        )}
      </g>
    );
  };

  const renderFaceExpression = () => {
    const eyeY = type === "mascot" ? 8 : 6;
    const eyeGap = 24;
    const mouthY = type === "mascot" ? 38 : 36;

    const renderEyes = () => {
      if (isBlinking || mood === "sleepy") {
        return (
          <g stroke={COLORS.ink} strokeWidth={4} strokeLinecap="round" fill="none">
            <line x1={-eyeGap - 10} y1={eyeY} x2={-eyeGap + 10} y2={eyeY} />
            <line x1={eyeGap - 10} y1={eyeY} x2={eyeGap + 10} y2={eyeY} />
          </g>
        );
      }

      if (mood === "happy" || mood === "excited") {
        return (
          <g stroke={COLORS.ink} strokeWidth={4.2} strokeLinecap="round" fill="none">
            <path d={`M ${-eyeGap - 11} ${eyeY + 3} Q ${-eyeGap} ${eyeY - 12} ${-eyeGap + 11} ${eyeY + 3}`} />
            <path d={`M ${eyeGap - 11} ${eyeY + 3} Q ${eyeGap} ${eyeY - 12} ${eyeGap + 11} ${eyeY + 3}`} />
          </g>
        );
      }

      if (mood === "sad") {
        return (
          <g>
            {/* Glossy sad eyes */}
            <ellipse cx={-eyeGap} cy={eyeY + 2} rx={9} ry={10} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
            <ellipse cx={eyeGap} cy={eyeY + 2} rx={9} ry={10} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
            <circle cx={-eyeGap} cy={eyeY + 4} r={4.2} fill={COLORS.ink} />
            <circle cx={eyeGap} cy={eyeY + 4} r={4.2} fill={COLORS.ink} />
            {/* Worried eyebrows */}
            <line x1={-eyeGap - 12} y1={eyeY - 10} x2={-eyeGap + 8} y2={eyeY - 16} stroke={COLORS.ink} strokeWidth={3.5} strokeLinecap="round" />
            <line x1={eyeGap - 8} y1={eyeY - 16} x2={eyeGap + 12} y2={eyeY - 10} stroke={COLORS.ink} strokeWidth={3.5} strokeLinecap="round" />
          </g>
        );
      }

      if (mood === "shock" || mood === "curious") {
        const r = mood === "shock" ? 11.5 : 10.5;
        return (
          <g>
            <ellipse cx={-eyeGap} cy={eyeY} rx={r} ry={r + 2.5} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
            <ellipse cx={eyeGap} cy={eyeY} rx={r} ry={r + 2.5} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
            <circle cx={-eyeGap + (mood === "curious" ? 2 : 0)} cy={eyeY} r={4.2} fill={COLORS.ink} />
            <circle cx={eyeGap + (mood === "curious" ? 2 : 0)} cy={eyeY} r={4.2} fill={COLORS.ink} />
            {mood === "shock" && (
              <>
                <circle cx={-eyeGap - 3} cy={eyeY - 4} r={2.2} fill={COLORS.white} />
                <circle cx={eyeGap - 3} cy={eyeY - 4} r={2.2} fill={COLORS.white} />
              </>
            )}
          </g>
        );
      }

      // calm / deadpan (signature chill half-lidded eyes!)
      return (
        <g>
          <ellipse cx={-eyeGap} cy={eyeY + 1} rx={9.5} ry={9.5} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
          <ellipse cx={eyeGap} cy={eyeY + 1} rx={9.5} ry={9.5} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3.5} />
          <circle cx={-eyeGap + 1.5} cy={eyeY + 3} r={3.8} fill={COLORS.ink} />
          <circle cx={eyeGap + 1.5} cy={eyeY + 3} r={3.8} fill={COLORS.ink} />
          {/* Half eyelids */}
          <path
            d={`M ${-eyeGap - 11} ${eyeY - 2} L ${-eyeGap + 11} ${eyeY - 2}`}
            stroke={COLORS.ink}
            strokeWidth={3.8}
            strokeLinecap="round"
          />
          <path
            d={`M ${eyeGap - 11} ${eyeY - 2} L ${eyeGap + 11} ${eyeY - 2}`}
            stroke={COLORS.ink}
            strokeWidth={3.8}
            strokeLinecap="round"
          />
        </g>
      );
    };

    const renderMouth = () => {
      if (mood === "shock") {
        return (
          <ellipse
            cx={0}
            cy={mouthY + 2}
            rx={talkOpen ? 11 : 8.5}
            ry={talkOpen ? 15 : 12}
            fill="#C94B4B"
            stroke={COLORS.ink}
            strokeWidth={3.5}
          />
        );
      }
      if (mood === "sad") {
        return (
          <path
            d={`M -10 ${mouthY + 6} Q 0 ${mouthY - 4} 10 ${mouthY + 6}`}
            fill="none"
            stroke={COLORS.ink}
            strokeWidth={3.5}
            strokeLinecap="round"
          />
        );
      }
      if (mood === "happy" || mood === "excited") {
        if (talkOpen || mood === "excited") {
          return (
            <path
              d={`M -13 ${mouthY - 2} Q 0 ${mouthY + 16} 13 ${mouthY - 2} Z`}
              fill="#D95353"
              stroke={COLORS.ink}
              strokeWidth={3.5}
              strokeLinejoin="round"
            />
          );
        }
        return (
          <path
            d={`M -11 ${mouthY - 1} Q 0 ${mouthY + 10} 11 ${mouthY - 1}`}
            fill="none"
            stroke={COLORS.ink}
            strokeWidth={3.6}
            strokeLinecap="round"
          />
        );
      }
      if (talkOpen) {
        return (
          <ellipse
            cx={0}
            cy={mouthY + 2}
            rx={9}
            ry={6.5}
            fill="#C94B4B"
            stroke={COLORS.ink}
            strokeWidth={3.2}
          />
        );
      }
      return (
        <line
          x1={-9}
          y1={mouthY + 1}
          x2={9}
          y2={mouthY + 1}
          stroke={COLORS.ink}
          strokeWidth={3.6}
          strokeLinecap="round"
        />
      );
    };

    return (
      <g>
        {/* Soft pink cheeks */}
        <ellipse cx={-38} cy={eyeY + 18} rx={11} ry={6.5} fill="#F48A8A" opacity={mood === "happy" || mood === "excited" || mood === "shock" ? 0.55 : 0.32} />
        <ellipse cx={38} cy={eyeY + 18} rx={11} ry={6.5} fill="#F48A8A" opacity={mood === "happy" || mood === "excited" || mood === "shock" ? 0.55 : 0.32} />

        {renderEyes()}
        {renderMouth()}

        {/* Glasses for OfficeGuy or Mascot punchline */}
        {(type === "officeGuy" || showGlasses) && (
          <g stroke={COLORS.ink} strokeWidth={3.6} fill="rgba(255,255,255,0.22)">
            {type === "officeGuy" ? (
              <>
                <rect x={-eyeGap - 18} y={eyeY - 13} width={34} height={26} rx={5} />
                <rect x={eyeGap - 16} y={eyeY - 13} width={34} height={26} rx={5} />
                <line x1={-6} y1={eyeY} x2={6} y2={eyeY} />
              </>
            ) : (
              <>
                <circle cx={-eyeGap} cy={eyeY + 1} r={18} />
                <circle cx={eyeGap} cy={eyeY + 1} r={18} />
                <line x1={-6} y1={eyeY + 1} x2={6} y2={eyeY + 1} />
              </>
            )}
          </g>
        )}

        {/* Tears */}
        {(showTears || mood === "sad") && (
          <g>
            <path
              d={`M ${-eyeGap - 2} ${eyeY + 14} C ${-eyeGap - 8} ${eyeY + 26} ${-eyeGap + 4} ${eyeY + 26} ${-eyeGap - 2} ${eyeY + 14} Z`}
              fill="#93C5FD"
              stroke={COLORS.ink}
              strokeWidth={2}
              transform={`translate(0, ${(frame % 18) * 0.6})`}
            />
          </g>
        )}

        {/* Nervous sweat drop */}
        {showSweat && (
          <path
            d="M 48 -24 C 40 -10 56 -10 48 -24 Z"
            fill="#7DD3FC"
            stroke={COLORS.ink}
            strokeWidth={2.5}
            transform={`translate(0, ${Math.sin(frame * 0.25) * 3})`}
          />
        )}
      </g>
    );
  };

  // Default hand positions when not explicitly overridden
  const lHand: HandPos = leftHand ?? { x: -76, y: 18 + breath * 0.4 };
  const rHand: HandPos = rightHand ?? { x: 76, y: 18 + breath * 0.4 };

  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      <g transform={`rotate(${tilt + idleSway}, 0, 70) scale(${flipX}, 1)`}>
        {renderBody()}
        <g transform={`translate(0, ${headY})`}>
          {renderHeadBase()}
          {renderFaceExpression()}
        </g>
        {/* Signature Floating Circular Hands! */}
        {!lHand.hidden && (
          <circle
            cx={lHand.x}
            cy={lHand.y}
            r={18}
            fill={handFill}
            stroke={COLORS.ink}
            strokeWidth={STROKE.heavy}
          />
        )}
        {!rHand.hidden && (
          <circle
            cx={rHand.x}
            cy={rHand.y}
            r={18}
            fill={handFill}
            stroke={COLORS.ink}
            strokeWidth={STROKE.heavy}
          />
        )}
      </g>
    </g>
  );
};

/** Circular avatar badge used in the Navy Radar Network scene */
export const CharacterAvatar: React.FC<{
  type: CharacterType;
  mood: CharacterMood;
  x: number;
  y: number;
  radius?: number;
  active: boolean;
  offlineLabel?: string;
  onlineLabel?: string;
  clipId: string;
}> = ({
  type,
  mood,
  x,
  y,
  radius = 86,
  active,
  offlineLabel = "90 NGÀY",
  onlineLabel = "ONLINE!",
  clipId,
}) => {
  return (
    <g transform={`translate(${x}, ${y})`}>
      {/* Outer active glow ring */}
      {active && (
        <circle
          cx={0}
          cy={0}
          r={radius + 14}
          fill="none"
          stroke={COLORS.bullGreenBright}
          strokeWidth={4}
          opacity={0.45}
        />
      )}

      <defs>
        <clipPath id={clipId}>
          <circle cx={0} cy={0} r={radius - 3} />
        </clipPath>
      </defs>

      {/* Circle backdrop */}
      <circle
        cx={0}
        cy={0}
        r={radius}
        fill={active ? "#1F3552" : "#1C2536"}
        stroke={active ? COLORS.bullGreenBright : "#64748B"}
        strokeWidth={5}
      />

      {/* Clipped mini character */}
      <g clipPath={`url(#${clipId})`} opacity={active ? 1 : 0.42}>
        <Character
          type={type}
          mood={active ? mood : "sleepy"}
          x={0}
          y={34}
          scale={0.62}
          leftHand={{ x: 0, y: 0, hidden: true }}
          rightHand={{ x: 0, y: 0, hidden: true }}
        />
      </g>

      {/* Dimmed red/gray X slash when offline */}
      {!active && (
        <g stroke="#94A3B8" strokeWidth={5} strokeLinecap="round" opacity={0.85}>
          <line x1={-radius * 0.65} y1={-radius * 0.65} x2={radius * 0.65} y2={radius * 0.65} />
          <line x1={radius * 0.65} y1={-radius * 0.65} x2={-radius * 0.65} y2={radius * 0.65} />
        </g>
      )}

      {/* Status Pill Badge below avatar */}
      <g transform={`translate(0, ${radius + 22})`}>
        <rect
          x={active ? -74 : -78}
          y={-20}
          width={active ? 148 : 156}
          height={40}
          rx={20}
          fill={active ? COLORS.bullGreen : "#334155"}
          stroke={COLORS.ink}
          strokeWidth={3.5}
        />
        {active && <circle cx={-48} cy={0} r={6} fill="#DCFCE7" />}
        <text
          x={active ? 8 : 0}
          y={7}
          textAnchor="middle"
          fill={active ? COLORS.white : "#CBD5E1"}
          fontFamily='"BeVietnamPro", sans-serif'
          fontWeight={700}
          fontSize={20}
        >
          {active ? onlineLabel : offlineLabel}
        </text>
      </g>
    </g>
  );
};
