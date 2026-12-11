import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { COLORS, STROKE } from "../design/tokens";
import { CameraRig } from "../components/CameraRig";
import { Character } from "../components/Character";
import {
  ForegroundProp,
  SpeedLines,
  TypingBubble,
  Vignette,
  ZzzBubbles,
} from "../components/Effects";
import {
  NotebookProp,
  RiceBowl,
  SmartphoneProp,
} from "../components/TradingProps";
import {
  BedroomNightBg,
  DiningRoomBg,
  OfficeBg,
  StudioDefs,
} from "../backgrounds/Backgrounds";

/** Shot 9 (0–47f): Fast Montage 1 — Office Guy freezes at computer desk holding glowing phone */
export const Scene09MontageOffice: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const jolt = spring({ frame, fps, config: { damping: 10, stiffness: 220 } });

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.06} shakeAt={2} shakeDuration={8} shakeIntensity={6}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <StudioDefs />
        <OfficeBg />

        {/* Office Guy behind desk */}
        <Character
          type="officeGuy"
          mood="shock"
          x={765}
          y={720 - jolt * 10}
          scale={1.3}
          tilt={-4}
          faceGlow="#6EE7B7"
          leftHand={{ x: 120, y: 20 }}
          rightHand={{ x: 245, y: -102 }}
          seed={12}
        />

        {/* Office Desk */}
        <g transform="translate(560, 745)">
          <rect x={0} y={0} width={760} height={38} rx={8} fill={COLORS.officeDesk} stroke={COLORS.ink} strokeWidth={5} />
          <rect x={44} y={38} width={44} height={240} fill={COLORS.officeDeskShadow} stroke={COLORS.ink} strokeWidth={4.5} />
          <rect x={672} y={38} width={44} height={240} fill={COLORS.officeDeskShadow} stroke={COLORS.ink} strokeWidth={4.5} />
          {/* Keyboard */}
          <rect x={210} y={-22} width={180} height={22} rx={6} fill="#CBD5E1" stroke={COLORS.ink} strokeWidth={4} />
          {/* Desktop monitor (side/back view) */}
          <rect x={430} y={-188} width={196} height={142} rx={12} fill="#334155" stroke={COLORS.ink} strokeWidth={5} />
          <rect x={448} y={-170} width={160} height={106} rx={6} fill="#E2E8F0" />
          <rect x={512} y={-46} width={32} height={46} fill="#475569" stroke={COLORS.ink} strokeWidth={4} />
        </g>

        {/* Glowing Phone raised by Office Guy */}
        <SmartphoneProp x={1152} y={562} scale={0.96} rotate={12} mode="goldBreakout" glow />

        <ForegroundProp variant="officeMonitorRight" />
        <Vignette strength={0.18} />
      </svg>
    </CameraRig>
  );
};

/** Shot 10 (0–51f): Fast Montage 2 — Bedroom Girl pops awake in dark room illuminated by phone! */
export const Scene10MontageBedroom: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const sitUp = spring({ frame, fps, config: { damping: 11, stiffness: 200 } });

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.06}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <StudioDefs />
        <BedroomNightBg />

        {/* Back bed headboard & pillow */}
        <g transform="translate(220, 620)">
          <rect x={0} y={50} width={960} height={260} rx={14} fill={COLORS.nightBedWood} stroke={COLORS.ink} strokeWidth={5} />
          <ellipse cx={210} cy={135} rx={145} ry={52} fill={COLORS.nightPillow} stroke={COLORS.ink} strokeWidth={4.5} />
        </g>

        {/* Ambient blue phone light pool on her face */}
        <ellipse cx={865} cy={580} rx={270} ry={220} fill="url(#phoneGlowGrad)" opacity={0.85} />

        {/* Bedroom Girl shooting upright from sleep */}
        <Character
          type="bedroomGirl"
          mood="shock"
          x={745}
          y={750 + (1 - sitUp) * 75}
          scale={1.34}
          tilt={interpolate(sitUp, [0, 1], [-12, 2])}
          faceGlow="#7DD3FC"
          leftHand={{ x: 115, y: -36 }}
          rightHand={{ x: 185, y: -32 }}
          hideLowerBody
          seed={13}
        />

        {/* Phone held directly in front of her face */}
        <SmartphoneProp x={1000} y={640} scale={0.98} rotate={-10} mode="goldBreakout" glow />

        {/* Front bed duvet covering lower half cleanly */}
        <path
          d="M 180 795 L 1185 795 L 1220 970 L 145 970 Z"
          fill={COLORS.nightDuvet}
          stroke={COLORS.ink}
          strokeWidth={5.5}
          strokeLinejoin="round"
        />
        <rect x={165} y={770} width={1040} height={42} rx={10} fill="#5C6F8C" stroke={COLORS.ink} strokeWidth={4.5} />

        <Vignette strength={0.32} />
      </svg>
    </CameraRig>
  );
};

/** Shot 11 (0–78f): Fast Montage 3 — Vietnamese Dining Room, Rice Bowl steaming, guy stops chewing! */
export const Scene11MontageDining: React.FC = () => {
  const frame = useCurrentFrame();

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.055}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <StudioDefs />
        <DiningRoomBg />

        {/* Dining Guy behind low wooden table */}
        <Character
          type="diningGuy"
          mood="shock"
          x={775}
          y={748}
          scale={1.3}
          tilt={-4}
          speaking={frame >= 32 && frame <= 72}
          faceGlow="#6EE7B7"
          leftHand={{ x: -85, y: 12 }}
          rightHand={{ x: 108, y: -62 }}
          seed={14}
        />

        {/* Phone near face */}
        <SmartphoneProp x={912} y={608} scale={0.95} rotate={-8} mode="goldBreakout" glow />

        {/* Wooden Dining Table */}
        <rect x={375} y={795} width={1040} height={38} rx={10} fill="#A37247" stroke={COLORS.ink} strokeWidth={5} />

        {/* Steaming Blue Vietnamese Rice Bowl + Chopsticks */}
        <RiceBowl x={1155} y={718} scale={1.15} />

        <ForegroundProp variant="teapotRight" />
        <Vignette strength={0.18} />
      </svg>
    </CameraRig>
  );
};

/** Shot 12 (0–88f): 3-Column Split Screen — All 3 traders furiously typing ("• • •")! */
export const Scene12SplitScreen: React.FC = () => {
  const frame = useCurrentFrame();
  const tapOsc = Math.sin(frame * 0.7) * 5;

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.035}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <StudioDefs />

        {/* Column 1 (Left 0..640): Office */}
        <g>
          <rect x={0} y={0} width={640} height={1080} fill={COLORS.officeWall} />
          <rect x={45} y={90} width={550} height={520} fill={COLORS.officeSky} stroke={COLORS.ink} strokeWidth={4} />
          <rect x={0} y={740} width={640} height={340} fill={COLORS.officeFloor} />
          {/* Left corkboard peek */}
          <rect x={-20} y={180} width={110} height={180} rx={6} fill="#C69C6D" stroke={COLORS.ink} strokeWidth={4} />

          <TypingBubble x={320} y={295} phaseOffset={0} />
          <Character
            type="officeGuy"
            mood="happy"
            x={320}
            y={750}
            scale={1.36}
            faceGlow="#6EE7B7"
            leftHand={{ x: -58, y: -4 + tapOsc }}
            rightHand={{ x: 58, y: -4 - tapOsc }}
            seed={21}
          />
          <SmartphoneProp x={320} y={735} scale={1.08} mode="greenGlow" glow />
        </g>

        {/* Column 2 (Center 640..1280): Dark Bedroom */}
        <g>
          <rect x={640} y={0} width={640} height={1080} fill={COLORS.nightWall} />
          <rect x={640} y={715} width={640} height={365} fill={COLORS.nightDuvet} stroke={COLORS.ink} strokeWidth={4} />
          <ellipse cx={1160} cy={695} rx={115} ry={44} fill={COLORS.nightPillow} stroke={COLORS.ink} strokeWidth={4} />

          <TypingBubble x={960} y={295} phaseOffset={10} />
          <Character
            type="bedroomGirl"
            mood="happy"
            x={960}
            y={750}
            scale={1.36}
            faceGlow="#7DD3FC"
            leftHand={{ x: -58, y: -4 - tapOsc }}
            rightHand={{ x: 58, y: -4 + tapOsc }}
            seed={22}
          />
          <SmartphoneProp x={960} y={735} scale={1.08} mode="greenGlow" glow />
        </g>

        {/* Column 3 (Right 1280..1920): Warm Dining Room */}
        <g>
          <rect x={1280} y={0} width={640} height={1080} fill={COLORS.diningWall} />
          <rect x={1280} y={740} width={640} height={340} fill={COLORS.diningFloor} />
          {/* Mini red calendar "15" in background */}
          <g transform="translate(1335, 195)">
            <rect x={0} y={0} width={96} height={124} rx={8} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={4} />
            <rect x={0} y={0} width={96} height={36} rx={6} fill={COLORS.diningCalendarRed} stroke={COLORS.ink} strokeWidth={4} />
            <text x={48} y={96} textAnchor="middle" fill={COLORS.diningCalendarRed} fontFamily='"BeVietnamPro", sans-serif' fontWeight={700} fontSize={44}>
              15
            </text>
          </g>

          <TypingBubble x={1600} y={295} phaseOffset={20} />
          <Character
            type="diningGuy"
            mood="happy"
            x={1600}
            y={750}
            scale={1.36}
            faceGlow="#6EE7B7"
            leftHand={{ x: -58, y: -4 + tapOsc }}
            rightHand={{ x: 58, y: -4 - tapOsc }}
            seed={23}
          />
          <SmartphoneProp x={1600} y={735} scale={1.08} mode="greenGlow" glow />
        </g>

        {/* Bold comic divider bars separating the 3 screens */}
        <line x1={640} y1={0} x2={640} y2={1080} stroke={COLORS.ink} strokeWidth={12} />
        <line x1={1280} y1={0} x2={1280} y2={1080} stroke={COLORS.ink} strokeWidth={12} />

        <Vignette strength={0.18} />
      </svg>
    </CameraRig>
  );
};

/** Shot 13 (0–149f): Voice Switch (Adam bựa!) — Headphone Guy clamping headphones + Notebook "QUẢN TRỊ VỐN 1%" */
export const Scene13HeadphoneBot: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const notePop = frame < 36 ? 0 : spring({ frame: frame - 36, fps, config: { damping: 11, stiffness: 185 } });
  const headShake = Math.sin(frame * 0.25) * 3.5;

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.055}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <StudioDefs />
        <OfficeBg warm />

        {/* Headphone Guy centered, clamping both hands over his ear cups */}
        <Character
          type="headphoneGuy"
          mood={frame < 40 ? "shock" : "curious"}
          x={920}
          y={750}
          scale={1.48}
          tilt={headShake}
          speaking={frame <= 141}
          leftHand={{ x: -102, y: -100 }}
          rightHand={{ x: 102, y: -100 }}
          seed={30}
        />

        {/* Animated Risk Management Notebook pops in on right */}
        {frame >= 36 && (
          <g transform={`translate(1415, 650) scale(${notePop * 1.15})`}>
            <NotebookProp x={0} y={0} title="QUẢN TRỊ" subtitle="VỐN 1%" rotate={-5} />
          </g>
        )}

        {/* Foreground desk left corner */}
        <g transform="translate(-20, 740)">
          <rect x={0} y={30} width={220} height={330} rx={14} fill="#363D49" stroke={COLORS.ink} strokeWidth={6} />
          <g transform="translate(152, 24) rotate(8)">
            <rect x={0} y={0} width={86} height={90} rx={4} fill={COLORS.stickyYellow} stroke={COLORS.ink} strokeWidth={4.5} />
          </g>
        </g>

        <Vignette strength={0.18} />
      </svg>
    </CameraRig>
  );
};

/** Shot 14 (0–178f): Sleepy Office ("CHART SIDEWAY") -> BOOM! Punchline SpeedLines + Glasses + "BOT MT5 · TP +3R!" */
export const Scene14OfficePunchline: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Line 2 starts at local frame 74 ("Chẳng qua là chưa có hệ thống chạy tự động thôi!")
  const isPunchline = frame >= 74;
  const burst = spring({
    frame: Math.max(0, frame - 74),
    fps,
    config: { damping: 10, stiffness: 210 },
  });

  const sleepyNod = Math.sin(frame * 0.14) * 5;

  return (
    <CameraRig
      startFrame={74}
      endFrame={92}
      zoomFrom={1.0}
      zoomTo={1.1}
      shakeAt={74}
      shakeDuration={14}
      shakeIntensity={12}
    >
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <StudioDefs />
        <OfficeBg warm={isPunchline} showWalkingCoworker={!isPunchline} />

        {/* Radiating golden anime speed lines on punchline! */}
        {isPunchline && <SpeedLines cx={960} cy={540} color="#FDE047" opacity={0.78} />}

        {!isPunchline ? (
          /* Part A: Sleepy Mascot nodding off at boring sideway chart */
          <g>
            <Character
              type="mascot"
              mood="sleepy"
              x={745}
              y={728}
              scale={1.32}
              tilt={6 + sleepyNod}
              speaking={frame <= 68}
              leftHand={{ x: 64, y: 20 }}
              rightHand={{ x: 145, y: 22 }}
              seed={40}
            />
            <ZzzBubbles x={848} y={455} />

            {/* Office desk + paper stack + monitor showing boring "CHART SIDEWAY" */}
            <g transform="translate(550, 748)">
              <rect x={0} y={0} width={810} height={38} rx={8} fill={COLORS.officeDesk} stroke={COLORS.ink} strokeWidth={5} />
              <rect x={44} y={38} width={44} height={240} fill={COLORS.officeDeskShadow} stroke={COLORS.ink} strokeWidth={4.5} />
              <rect x={720} y={38} width={44} height={240} fill={COLORS.officeDeskShadow} stroke={COLORS.ink} strokeWidth={4.5} />

              {/* Stacked boring trade logs */}
              {[0, -14, -28].map((py, i) => (
                <rect key={i} x={430} y={py - 18} width={220} height={18} rx={4} fill="#F8FAFC" stroke={COLORS.ink} strokeWidth={3.5} />
              ))}

              {/* Monitor screen facing viewer */}
              <g transform="translate(465, -268)">
                <rect x={0} y={0} width={275} height={224} rx={14} fill="#334155" stroke={COLORS.ink} strokeWidth={5.5} />
                <rect x={16} y={16} width={243} height={192} rx={8} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={3} />
                <text
                  x={137}
                  y={58}
                  textAnchor="middle"
                  fill={COLORS.ink}
                  fontFamily='"BeVietnamPro", sans-serif'
                  fontWeight={700}
                  fontSize={24}
                >
                  CHART SIDEWAY
                </text>
                {/* Flat choppy boring line chart */}
                <polyline
                  points="36,136 74,126 108,142 146,128 184,140 232,134"
                  fill="none"
                  stroke="#64748B"
                  strokeWidth={5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <line x1={32} y1={174} x2={240} y2={174} stroke="#CBD5E1" strokeWidth={3} />
              </g>
            </g>

            <ForegroundProp variant="officeMonitorRight" />
          </g>
        ) : (
          /* Part B: BOOM! Mascot leaps up wearing glasses showing "BOT MT5 · TP +3R!" */
          <g transform={`translate(960, 745) scale(${0.86 + burst * 0.16}) translate(-960, -745)`}>
            <Character
              type="mascot"
              mood="excited"
              showGlasses
              x={920}
              y={758}
              scale={1.55}
              tilt={11}
              speaking={frame <= 145}
              leftHand={{ x: -128, y: -56 }}
              rightHand={{ x: 158, y: -38 }}
              seed={41}
            />

            {/* Giant crispy TP +3R Phone! */}
            <SmartphoneProp
              x={1265}
              y={645}
              scale={1.58}
              rotate={-11}
              mode="botTP"
              glow
            />

            {/* Floating celebratory badge top-left */}
            <g transform={`translate(455, 290) rotate(-7) scale(${burst})`}>
              <rect x={-168} y={-44} width={336} height={88} rx={22} fill={COLORS.bullGreen} stroke={COLORS.ink} strokeWidth={6} />
              <text
                x={0}
                y={12}
                textAnchor="middle"
                fill={COLORS.white}
                fontFamily='"BeVietnamPro", sans-serif'
                fontWeight={700}
                fontSize={36}
              >
                KỶ LUẬT · AUTO!
              </text>
            </g>
          </g>
        )}

        <Vignette strength={isPunchline ? 0.14 : 0.2} />
      </svg>
    </CameraRig>
  );
};
