import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { COLORS, STROKE } from "../design/tokens";
import { CameraRig } from "../components/CameraRig";
import { Character } from "../components/Character";
import { ForegroundProp, Vignette } from "../components/Effects";
import {
  HourglassProp,
  IcedDrink,
  SmartphoneProp,
  SunflowerPlate,
  TissueBox,
} from "../components/TradingProps";
import {
  CafeMenuWallBg,
  CafeWindowBg,
  StudioDefs,
  TopDownTableBg,
} from "../backgrounds/Backgrounds";

const CafeTableBar: React.FC<{ x?: number; y?: number; width?: number }> = ({
  x = 460,
  y = 782,
  width = 1000,
}) => (
  <g>
    <rect x={x} y={y} width={width} height={36} rx={10} fill={COLORS.cafeTable} stroke={COLORS.ink} strokeWidth={5} />
    <rect x={x + 10} y={y + 24} width={width - 20} height={10} rx={4} fill={COLORS.cafeTableEdge} opacity={0.6} />
  </g>
);

/** Shot 1 (0–181f): Wide Cafe Window — Girl crying over blown account, Mascot pushes tissue box */
export const Scene01CafeWide: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Mascot slides tissue box toward girl starting at frame 84 ("Tôi an ủi nó rằng...")
  const slideProg = spring({
    frame: Math.max(0, frame - 84),
    fps,
    config: { damping: 16, stiffness: 110 },
  });
  const tissueX = interpolate(slideProg, [0, 1], [1055, 865]);
  const mascotLeftHandX = interpolate(slideProg, [0, 1], [-88, -195]);
  const mascotSpeaking = frame >= 8 && frame <= 174;

  return (
    <CameraRig zoomFrom={1} zoomTo={1.045} panYFrom={0} panYTo={-10}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <StudioDefs />
        <CafeWindowBg />

        {/* Characters behind cafe table */}
        <Character
          type="fomoGirl"
          mood="sad"
          x={650}
          y={755}
          scale={1.15}
          showSweat
          showTears
          leftHand={{ x: -82, y: 12 }}
          rightHand={{ x: 88, y: -12 }}
          seed={1}
        />
        {/* Girl's glowing red loss phone */}
        <SmartphoneProp x={748} y={718} scale={0.6} rotate={-10} mode="redLoss" glow />

        <Character
          type="mascot"
          mood="calm"
          x={1185}
          y={750}
          scale={1.18}
          tilt={interpolate(slideProg, [0, 1], [0, -6])}
          speaking={mascotSpeaking}
          leftHand={{ x: mascotLeftHandX, y: 8 }}
          rightHand={{ x: 84, y: 20 }}
          seed={2}
        />

        {/* Table bar + tabletop props */}
        <CafeTableBar x={450} y={778} width={1020} />
        <IcedDrink x={842} y={692} variant="coffee" scale={0.96} />
        <TissueBox x={tissueX} y={726} scale={1.0} />
        <IcedDrink x={1318} y={692} variant="coffee" scale={0.96} />

        {/* Subtle speed lines while sliding tissue box */}
        {frame > 86 && frame < 116 && (
          <g stroke="#E5D5C3" strokeWidth={4} strokeLinecap="round" opacity={0.7}>
            <line x1={tissueX + 75} y1={748} x2={tissueX + 125} y2={748} />
            <line x1={tissueX + 82} y1={762} x2={tissueX + 118} y2={762} />
          </g>
        )}

        <ForegroundProp variant="cafeLeft" />
        <Vignette strength={0.18} />
      </svg>
    </CameraRig>
  );
};

/** Shot 2 (0–147f): Reverse Angle facing MENU · CÀ PHÊ TRADER; dramatic zoom + tilt at frame 60! */
export const Scene02CafeMenu: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // At frame 60 ("Xong tôi hỏi: thế rốt cuộc tại sao lại cháy?") -> Zoom & Dutch tilt!
  const isQuestion = frame >= 60;
  const qSpring = spring({
    frame: Math.max(0, frame - 60),
    fps,
    config: { damping: 14, stiffness: 150 },
  });

  const tissueX = interpolate(qSpring, [0, 1], [855, 1085]);
  const mascotTilt = interpolate(qSpring, [0, 1], [0, -10]);
  const wipeOsc = !isQuestion ? Math.sin(frame * 0.32) * 8 : 0;

  return (
    <CameraRig
      startFrame={58}
      endFrame={76}
      zoomFrom={1.0}
      zoomTo={1.13}
      tiltFrom={0}
      tiltTo={-2.2}
      panYFrom={0}
      panYTo={-22}
    >
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <StudioDefs />
        <CafeMenuWallBg />

        {/* Girl on left: wipes tears then shocked ":o" when asked why she blew up */}
        <Character
          type="fomoGirl"
          mood={isQuestion ? "shock" : "sad"}
          x={630}
          y={758}
          scale={1.18}
          showSweat={!isQuestion}
          showTears={!isQuestion}
          leftHand={{ x: -82, y: 18 }}
          rightHand={isQuestion ? { x: 84, y: 18 } : { x: 46, y: -72 + wipeOsc }}
          seed={3}
        />

        {/* White tissue in girl's hand during first half */}
        {!isQuestion && (
          <path
            d={`M ${682} ${674 + wipeOsc} Q ${706} ${656 + wipeOsc} ${716} ${682 + wipeOsc} Q ${698} ${698 + wipeOsc} ${682} ${674 + wipeOsc} Z`}
            fill={COLORS.white}
            stroke={COLORS.ink}
            strokeWidth={3.5}
          />
        )}

        {/* Mascot on right: zen sleepy advice -> suddenly wide-eyed nosy leaning in! */}
        <Character
          type="mascot"
          mood={isQuestion ? "curious" : "sleepy"}
          x={1240}
          y={752}
          scale={1.2}
          tilt={mascotTilt}
          speaking={frame <= 140}
          leftHand={isQuestion ? { x: -120, y: 14 } : { x: -128, y: -8 }}
          rightHand={{ x: 86, y: 16 }}
          seed={4}
        />

        {/* Table + props */}
        <CafeTableBar x={460} y={782} width={1000} />
        {!isQuestion && <IcedDrink x={1020} y={696} variant="coffee" scale={1.0} />}
        <TissueBox x={tissueX} y={728} scale={1.02} />

        {/* Comic motion streaks when Mascot pulls the tissue box back */}
        {frame >= 62 && frame <= 92 && (
          <g stroke={COLORS.bearRed} strokeWidth={4.5} strokeLinecap="round" opacity={0.75}>
            <line x1={820} y1={752} x2={930} y2={752} />
            <line x1={840} y1={768} x2={915} y2={768} />
          </g>
        )}

        <ForegroundProp variant="cafeRight" />
        <Vignette strength={0.18} />
      </svg>
    </CameraRig>
  );
};

/** Shot 3 (0–169f): Over-the-shoulder shot from Girl's back toward Mascot + Hourglass "GỒNG 4 TIẾNG" */
export const Scene03CafeOverShoulder: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const hourglassPop = spring({
    frame: Math.max(0, frame - 74),
    fps,
    config: { damping: 12, stiffness: 170 },
  });

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.06} panXFrom={0} panXTo={-18}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <StudioDefs />
        <CafeWindowBg />

        {/* Mascot leaning excitedly listening */}
        <Character
          type="mascot"
          mood="happy"
          x={1085}
          y={735}
          scale={1.34}
          tilt={-7}
          speaking={frame <= 162}
          leftHand={{ x: -102, y: 12 }}
          rightHand={{ x: 96, y: 16 }}
          seed={5}
        />

        {/* Table top angled slightly for depth */}
        <CafeTableBar x={520} y={760} width={1040} />

        {/* Hourglass pops onto table at frame 74 ("Nhưng mà gồng tận bốn tiếng, không thèm đặt cắt lỗ.") */}
        {frame >= 74 && (
          <g transform={`translate(880, 682) scale(${hourglassPop})`}>
            <HourglassProp x={0} y={0} label="GỒNG 4 TIẾNG" subBadge="KHÔNG SL!" scale={1.02} />
          </g>
        )}

        {/* Over-the-shoulder blurred/darkened foreground silhouette of Fomo Girl on bottom left */}
        <g transform="translate(215, 765) scale(1.65)">
          <path
            d="M -95 -36 L 95 -36 L 112 220 L -112 220 Z"
            fill={COLORS.girlVest}
            stroke={COLORS.ink}
            strokeWidth={5}
          />
          {/* Back of head + hair */}
          <path
            d="M -90 -140 C -92 -232 92 -232 90 -140 L 96 -26 Q 92 -4 68 -8 L -68 -8 Q -92 -4 -96 -26 Z"
            fill={COLORS.hairDark}
            stroke={COLORS.ink}
            strokeWidth={5}
          />
        </g>

        <Vignette strength={0.22} />
      </svg>
    </CameraRig>
  );
};

/** Shot 4 (0–133f): Wide Cafe — Mascot raises hand & orders 4 iced drinks + sunflower seeds popping in! */
export const Scene04CafeDrinks: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const popAt = (start: number) =>
    frame < start
      ? 0
      : spring({ frame: frame - start, fps, config: { damping: 11, stiffness: 200 } });

  const d1 = popAt(14);
  const d2 = popAt(24);
  const plate = popAt(34);
  const d3 = popAt(44);
  const d4 = popAt(54);

  const waveY = frame < 36 ? -150 + Math.sin(frame * 0.45) * 14 : -18;

  return (
    <CameraRig zoomFrom={1.03} zoomTo={1.0} panYFrom={-8} panYTo={0}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <StudioDefs />
        <CafeWindowBg />

        <Character
          type="fomoGirl"
          mood="shock"
          x={590}
          y={758}
          scale={1.16}
          leftHand={{ x: -80, y: 18 }}
          rightHand={{ x: 82, y: 18 }}
          seed={6}
        />

        <Character
          type="mascot"
          mood="happy"
          x={1300}
          y={752}
          scale={1.2}
          tilt={-7}
          speaking={frame <= 125}
          leftHand={{ x: -135, y: waveY }}
          rightHand={{ x: 88, y: 18 }}
          seed={7}
        />

        <CafeTableBar x={410} y={782} width={1100} />

        {/* Popping drinks & sunflower seed plate! */}
        <g transform={`translate(715, 694) scale(${d1})`}>
          <IcedDrink x={0} y={0} variant="coffee" scale={1.02} />
        </g>
        <g transform={`translate(815, 694) scale(${d2})`}>
          <IcedDrink x={0} y={0} variant="coffee" scale={1.02} />
        </g>
        <g transform={`translate(955, 766) scale(${plate})`}>
          <SunflowerPlate x={0} y={0} scale={1.12} />
        </g>
        <g transform={`translate(1095, 694) scale(${d3})`}>
          <IcedDrink x={0} y={0} variant="limeTea" scale={1.02} />
        </g>
        <g transform={`translate(1195, 694) scale(${d4})`}>
          <IcedDrink x={0} y={0} variant="coffee" scale={1.02} />
        </g>

        <ForegroundProp variant="cafeRight" />
        <Vignette strength={0.18} />
      </svg>
    </CameraRig>
  );
};

/** Shot 5 (0–122f): Top-Down Table Shot — Visual metaphor of risk/order card sliding across table! */
export const Scene05TopDownSlide: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Slide happens cleanly between frame 34 and 74
  const slide = spring({
    frame: Math.max(0, frame - 34),
    fps,
    config: { damping: 14, stiffness: 90 },
  });

  const envX = interpolate(slide, [0, 1], [790, 1280]);
  const envY = interpolate(slide, [0, 1], [370, 565]);
  const envRot = interpolate(slide, [0, 1], [-18, 9]);

  // Mascot's green floating hand swoops in to catch it on right!
  const catchHandX = interpolate(slide, [0.45, 1], [1640, 1390], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const catchHandY = interpolate(slide, [0.45, 1], [720, 610], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const showStreaks = slide > 0.08 && slide < 0.92;

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.06}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <StudioDefs />
        <TopDownTableBg />

        {/* Left coaster & Girl's releasing hand */}
        <g transform="translate(525, 310)">
          <circle cx={0} cy={0} r={92} fill="#D9CBAF" stroke={COLORS.ink} strokeWidth={5} />
          <circle cx={0} cy={0} r={74} fill="none" stroke="#B2A184" strokeWidth={4} strokeDasharray="10 8" />
          {/* Girl's pink floating hand */}
          <circle
            cx={64 - slide * 28}
            cy={115}
            r={44}
            fill={COLORS.skinFair}
            stroke={COLORS.ink}
            strokeWidth={5}
          />
        </g>

        {/* Speed streaks behind sliding order envelope */}
        {showStreaks && (
          <g stroke="#FEF3C7" strokeWidth={7} strokeLinecap="round" opacity={0.85}>
            <line x1={envX - 280} y1={envY - 40} x2={envX - 150} y2={envY - 12} />
            <line x1={envX - 310} y1={envY + 8} x2={envX - 165} y2={envY + 34} />
            <line x1={envX - 260} y1={envY + 56} x2={envX - 140} y2={envY + 76} />
          </g>
        )}

        {/* Sliding Order Envelope ("LỆNH VÀNG" with cracked red candle seal!) */}
        <g transform={`translate(${envX}, ${envY}) rotate(${envRot})`}>
          {/* Soft drop shadow */}
          <rect x={-144} y={-82} width={300} height={192} rx={16} fill="rgba(0,0,0,0.22)" />
          <rect x={-150} y={-96} width={300} height={192} rx={16} fill="#FFF3D6" stroke={COLORS.ink} strokeWidth={6} />
          {/* Envelope flap lines */}
          <polyline
            points="-146,-90 0,24 146,-90"
            fill="#F6E2B3"
            stroke={COLORS.ink}
            strokeWidth={5}
            strokeLinejoin="round"
          />
          {/* Red alert wax seal with lightning/crack */}
          <circle cx={0} cy={18} r={34} fill={COLORS.bearRed} stroke={COLORS.ink} strokeWidth={4.5} />
          <polyline
            points="-6,-6 4,14 -4,20 8,40"
            fill="none"
            stroke={COLORS.goldBright}
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <text
            x={0}
            y={-42}
            textAnchor="middle"
            fill="#7C2D12"
            fontFamily='"BeVietnamPro", sans-serif'
            fontWeight={700}
            fontSize={22}
          >
            LỆNH FOMO
          </text>
        </g>

        {/* Mascot's green hand snatching the card! */}
        <circle
          cx={catchHandX}
          cy={catchHandY}
          r={48}
          fill={COLORS.mascotHand}
          stroke={COLORS.ink}
          strokeWidth={5.5}
        />

        <Vignette strength={0.22} />
      </svg>
    </CameraRig>
  );
};
