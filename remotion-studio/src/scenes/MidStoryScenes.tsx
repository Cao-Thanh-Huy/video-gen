import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { COLORS, STROKE } from "../design/tokens";
import { CameraRig } from "../components/CameraRig";
import { Character, CharacterAvatar } from "../components/Character";
import { ForegroundProp, RedCrossMark, Vignette } from "../components/Effects";
import { SmartphoneProp } from "../components/TradingProps";
import {
  BedroomNightBg,
  NavyRadarBg,
  PurpleStageBg,
  StudioDefs,
} from "../backgrounds/Backgrounds";

/** Shot 6 (0–192f): Purple Spotlight Stage — Debunking "Chỉ báo thần thánh" & "Đoán đỉnh đáy", Play button pop! */
export const Scene06SpotlightStage: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const phase2 = frame >= 84;
  const leftPop = frame < 86 ? 0 : spring({ frame: frame - 86, fps, config: { damping: 12, stiffness: 190 } });
  const rightPop = frame < 126 ? 0 : spring({ frame: frame - 126, fps, config: { damping: 12, stiffness: 190 } });
  const playPop = frame < 164 ? 0 : spring({ frame: frame - 164, fps, config: { damping: 10, stiffness: 220 } });

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.05}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <StudioDefs />
        <PurpleStageBg />

        {/* Central Mascot under spotlight */}
        <Character
          type="mascot"
          mood={phase2 ? "deadpan" : "happy"}
          x={960}
          y={758}
          scale={1.34}
          speaking={frame <= 185}
          leftHand={{ x: -102, y: 12 }}
          rightHand={phase2 ? { x: 102, y: 12 } : { x: 118, y: -76 }}
          seed={10}
        />

        {/* Phone held up during first sentence */}
        {!phase2 && (
          <SmartphoneProp x={1125} y={635} scale={0.92} rotate={8} mode="greenGlow" glow />
        )}

        {/* Left Rejected Myth: Magic Wand / Indicator Spaghetti ("CHỈ BÁO THẦN THÁNH") */}
        {frame >= 86 && (
          <g transform={`translate(425, 515) scale(${leftPop})`}>
            <g transform="rotate(-14)">
              <rect x={-14} y={-20} width={28} height={148} rx={8} fill="#312E81" stroke={COLORS.ink} strokeWidth={5} />
              <rect x={-14} y={-20} width={28} height={32} rx={4} fill={COLORS.white} stroke={COLORS.ink} strokeWidth={4} />
              {/* Golden star tip */}
              <polygon
                points="0,-96 20,-42 78,-42 32,-8 50,48 0,14 -50,48 -32,-8 -78,-42 -20,-42"
                fill={COLORS.goldBright}
                stroke={COLORS.ink}
                strokeWidth={5}
                strokeLinejoin="round"
              />
            </g>
            <text
              x={0}
              y={178}
              textAnchor="middle"
              fill="#E9D5FF"
              fontFamily='"BeVietnamPro", sans-serif'
              fontWeight={700}
              fontSize={28}
            >
              CHỈ BÁO THẦN THÁNH
            </text>
          </g>
        )}
        <RedCrossMark x={425} y={500} size={74} startFrame={104} />

        {/* Right Rejected Myth: Crystal Ball ("ĐOÁN ĐỈNH ĐÁY") */}
        {frame >= 126 && (
          <g transform={`translate(1495, 515) scale(${rightPop})`}>
            <circle cx={0} cy={-16} r={76} fill="#818CF8" stroke={COLORS.ink} strokeWidth={5.5} />
            <ellipse cx={-24} cy={-44} rx={22} ry={12} fill="#E0E7FF" opacity={0.75} transform="rotate(-28 -24 -44)" />
            {/* Zigzag top/bottom guess inside ball */}
            <polyline
              points="-44,8 -16,-34 12,12 42,-28"
              fill="none"
              stroke={COLORS.goldBright}
              strokeWidth={6}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path d="M -52 60 L 52 60 L 66 96 L -66 96 Z" fill="#92400E" stroke={COLORS.ink} strokeWidth={5} strokeLinejoin="round" />
            <text
              x={0}
              y={178}
              textAnchor="middle"
              fill="#E9D5FF"
              fontFamily='"BeVietnamPro", sans-serif'
              fontWeight={700}
              fontSize={28}
            >
              ĐOÁN ĐỈNH ĐÁY
            </text>
          </g>
        )}
        <RedCrossMark x={1495} y={500} size={74} startFrame={144} />

        {/* Signature glowing Green Play button on Mascot's face right before the voice switch! */}
        {frame >= 164 && (
          <g transform={`translate(960, 588) scale(${playPop})`}>
            <circle cx={0} cy={0} r={74} fill={COLORS.bullGreen} stroke={COLORS.ink} strokeWidth={6} />
            <polygon points="-18,-32 40,0 -18,32" fill={COLORS.white} stroke={COLORS.ink} strokeWidth={4} strokeLinejoin="round" />
          </g>
        )}

        <ForegroundProp variant="teapotLeft" />
        <Vignette strength={0.25} />
      </svg>
    </CameraRig>
  );
};

/** Shot 7 (0–83f): Bedroom Night + Voice Switch (Trúc Ly!) + Huge Tilted Chat Phone! */
export const Scene07BedroomPhone: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const phonePop = spring({ frame, fps, config: { damping: 13, stiffness: 165 } });
  const bubblePop = spring({
    frame: Math.max(0, frame - 8),
    fps,
    config: { damping: 11, stiffness: 210 },
  });

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.05} shakeAt={10} shakeDuration={10} shakeIntensity={7}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <StudioDefs />
        <BedroomNightBg />

        {/* Cozy bed on left-center */}
        <g transform="translate(80, 650)">
          <rect x={0} y={100} width={880} height={190} rx={12} fill={COLORS.nightBedWood} stroke={COLORS.ink} strokeWidth={5} />
          <ellipse cx={165} cy={95} rx={125} ry={46} fill={COLORS.nightPillow} stroke={COLORS.ink} strokeWidth={4.5} />
          <path
            d="M 40 112 L 850 112 L 875 268 L 20 268 Z"
            fill={COLORS.nightDuvet}
            stroke={COLORS.ink}
            strokeWidth={5}
            strokeLinejoin="round"
          />
        </g>

        {/* Fomo Girl grinning excitedly speaking ("Ê! Vàng phá đỉnh rồi, mọi người vào lệnh chưa?!") */}
        <Character
          type="fomoGirl"
          mood="excited"
          x={665}
          y={805}
          scale={1.34}
          tilt={5}
          speaking={frame <= 76}
          faceGlow="#6EE7B7"
          leftHand={{ x: -95, y: 12 }}
          rightHand={{ x: 112, y: -32 }}
          seed={11}
        />

        {/* Giant angled Smartphone displaying Group Chat UI */}
        <g transform={`translate(1285, 580) rotate(-6) scale(${0.92 + phonePop * 0.08})`}>
          {/* Phone ambient glow */}
          <ellipse cx={0} cy={0} rx={270} ry={380} fill="url(#phoneGlowGrad)" opacity={0.7} />

          {/* Phone casing */}
          <rect x={-206} y={-328} width={412} height={656} rx={44} fill="#1E2530" stroke={COLORS.ink} strokeWidth={8} />
          {/* Screen */}
          <rect x={-182} y={-286} width={364} height={562} rx={22} fill="#F8FAFC" stroke={COLORS.ink} strokeWidth={4} />

          {/* Chat top header bar */}
          <rect x={-182} y={-286} width={364} height={86} rx={18} fill="#1D3557" />
          <rect x={-182} y={-224} width={364} height={24} fill="#1D3557" />
          <text
            x={0}
            y={-232}
            textAnchor="middle"
            fill={COLORS.goldBright}
            fontFamily='"BeVietnamPro", sans-serif'
            fontWeight={700}
            fontSize={28}
          >
            HỘI ĐỒNG TRADE (99+)
          </text>

          {/* Inactive timestamp divider */}
          <rect x={-96} y={-172} width={192} height={36} rx={18} fill="#E2E8F0" />
          <text
            x={0}
            y={-148}
            textAnchor="middle"
            fill="#64748B"
            fontFamily='"BeVietnamPro", sans-serif'
            fontWeight={600}
            fontSize={19}
          >
            3 tháng trước
          </text>

          {/* Animated Viral Green Message Bubble */}
          <g transform={`translate(0, 12) scale(${bubblePop})`}>
            <rect
              x={-152}
              y={-96}
              width={304}
              height={162}
              rx={28}
              fill={COLORS.bullGreen}
              stroke={COLORS.ink}
              strokeWidth={4.5}
            />
            <text
              x={0}
              y={-32}
              textAnchor="middle"
              fill={COLORS.white}
              fontFamily='"BeVietnamPro", sans-serif'
              fontWeight={700}
              fontSize={31}
            >
              Ê! VÀNG PHÁ
            </text>
            <text
              x={0}
              y={14}
              textAnchor="middle"
              fill={COLORS.goldBright}
              fontFamily='"BeVietnamPro", sans-serif'
              fontWeight={700}
              fontSize={33}
            >
              ĐỈNH RỒI?! 🔥
            </text>
            <text
              x={0}
              y={50}
              textAnchor="middle"
              fill="#DCFCE7"
              fontFamily='"BeVietnamPro", sans-serif'
              fontWeight={600}
              fontSize={21}
            >
              Vào lệnh chưa mọi người?!
            </text>
          </g>

          {/* Bottom input bar */}
          <rect x={-156} y={196} width={236} height={54} rx={27} fill="#E2E8F0" stroke={COLORS.ink} strokeWidth={3.5} />
          <circle cx={124} cy={223} r={27} fill={COLORS.bullGreen} stroke={COLORS.ink} strokeWidth={3.5} />
          <polygon points="116,211 138,223 116,235" fill={COLORS.white} />
        </g>

        <Vignette strength={0.28} />
      </svg>
    </CameraRig>
  );
};

/** Shot 8 (0–119f): Dark Navy Radar Network — 3 Avatars flipping sequentially from "90 NGÀY" to "ONLINE!" */
export const Scene08RadarNetwork: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const a1Active = frame >= 24;
  const a2Active = frame >= 52;
  const a3Active = frame >= 80;

  const badgeBounce = spring({ frame: frame % 30, fps, config: { damping: 8, stiffness: 200 } });

  return (
    <CameraRig zoomFrom={1.0} zoomTo={1.045}>
      <svg viewBox="0 0 1920 1080" width="100%" height="100%">
        <StudioDefs />
        <NavyRadarBg />

        {/* Dashed connector lines from center phone (960, 570) to the 3 avatar nodes */}
        {[
          { x: 430, y: 410, active: a1Active },
          { x: 960, y: 245, active: a2Active },
          { x: 1490, y: 410, active: a3Active },
        ].map((node, i) => (
          <line
            key={i}
            x1={960}
            y1={570}
            x2={node.x}
            y2={node.y}
            stroke={node.active ? COLORS.bullGreenBright : "#475569"}
            strokeWidth={node.active ? 5 : 3.5}
            strokeDasharray="14 12"
            strokeDashoffset={node.active ? -frame * 2.5 : 0}
          />
        ))}

        {/* 3 Circular Character Avatars */}
        <CharacterAvatar
          type="officeGuy"
          mood="shock"
          x={430}
          y={410}
          radius={92}
          active={a1Active}
          offlineLabel="90 NGÀY"
          onlineLabel="ONLINE!"
          clipId="radar-av-1"
        />
        <CharacterAvatar
          type="bedroomGirl"
          mood="shock"
          x={960}
          y={245}
          radius={92}
          active={a2Active}
          offlineLabel="90 NGÀY"
          onlineLabel="ONLINE!"
          clipId="radar-av-2"
        />
        <CharacterAvatar
          type="diningGuy"
          mood="shock"
          x={1490}
          y={410}
          radius={92}
          active={a3Active}
          offlineLabel="90 NGÀY"
          onlineLabel="ONLINE!"
          clipId="radar-av-3"
        />

        {/* Central Glowing Breakout Smartphone */}
        <g transform="translate(960, 585)">
          <SmartphoneProp x={0} y={0} scale={1.48} mode="goldBreakout" glow />
          {/* Red 99+ Notification Badge */}
          <g transform={`translate(66, -104) scale(${0.92 + badgeBounce * 0.14})`}>
            <rect x={-38} y={-24} width={76} height={48} rx={24} fill={COLORS.bearRed} stroke={COLORS.ink} strokeWidth={4.5} />
            <text
              x={0}
              y={9}
              textAnchor="middle"
              fill={COLORS.white}
              fontFamily='"BeVietnamPro", sans-serif'
              fontWeight={700}
              fontSize={26}
            >
              99+
            </text>
          </g>
        </g>

        {/* Bottom HUD caption label */}
        <g transform="translate(960, 935)">
          <rect x={-260} y={-32} width={520} height={64} rx={32} fill="rgba(15, 23, 42, 0.85)" stroke={COLORS.gold} strokeWidth={3.5} />
          <text
            x={0}
            y={10}
            textAnchor="middle"
            fill={COLORS.goldBright}
            fontFamily='"BeVietnamPro", sans-serif'
            fontWeight={700}
            fontSize={28}
          >
            XAUUSD · PHÁ ĐỈNH +250 PIP!
          </text>
        </g>

        <ForegroundProp variant="tabletLeft" />
        <Vignette strength={0.24} />
      </svg>
    </CameraRig>
  );
};
