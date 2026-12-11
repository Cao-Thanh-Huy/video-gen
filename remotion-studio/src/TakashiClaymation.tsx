import React from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import timeline from "./data/timeline-takashi-clay.json";
import { loadStudioFonts } from "./design/fonts";

loadStudioFonts();

type BadgeTone = "gold" | "cyan" | "green" | "red" | "amber";

interface ShotBadge {
  eyebrow: string;
  main: string;
  sub?: string;
  tone: BadgeTone;
}

interface TimelineShot {
  id: string;
  image: string;
  camera: string;
  badge: ShotBadge | null;
  startSec: number;
  endSec: number;
  durationSec: number;
  startFrame: number;
  endFrame: number;
  durationInFrames: number;
}

interface CaptionWord {
  word: string;
  start: number;
  end: number;
}

interface CaptionChunk {
  text: string;
  startSec: number;
  endSec: number;
  startFrame: number;
  endFrame: number;
  words: CaptionWord[];
}

interface SfxCue {
  from: number;
  src: string;
  volume?: number;
  durationInFrames?: number;
}

const TONE_STYLES: Record<
  BadgeTone,
  { border: string; accent: string; glow: string; bgTint: string }
> = {
  gold: {
    border: "rgba(250, 204, 85, 0.72)",
    accent: "#FFD86B",
    glow: "rgba(245, 185, 50, 0.32)",
    bgTint: "rgba(24, 19, 8, 0.80)",
  },
  cyan: {
    border: "rgba(96, 212, 248, 0.68)",
    accent: "#7BE3FF",
    glow: "rgba(56, 189, 248, 0.28)",
    bgTint: "rgba(8, 22, 32, 0.80)",
  },
  green: {
    border: "rgba(74, 222, 128, 0.72)",
    accent: "#5FF59B",
    glow: "rgba(34, 197, 94, 0.30)",
    bgTint: "rgba(7, 26, 16, 0.82)",
  },
  red: {
    border: "rgba(248, 113, 113, 0.76)",
    accent: "#FF7B7B",
    glow: "rgba(239, 68, 68, 0.34)",
    bgTint: "rgba(32, 10, 12, 0.82)",
  },
  amber: {
    border: "rgba(251, 191, 36, 0.72)",
    accent: "#FCD34D",
    glow: "rgba(245, 158, 11, 0.30)",
    bgTint: "rgba(28, 18, 6, 0.80)",
  },
};

// Mid-shot dynamic reframing focus targets for 2-sentence scenes (>5.5s)
const MID_REFRAME: Record<
  string,
  { splitRatio: number; boostScale: number; shiftX: number; shiftY: number }
> = {
  s05_two_briefcases: { splitRatio: 0.48, boostScale: 0.1, shiftX: 0, shiftY: -55 },
  s06_cash_pie_2pct: { splitRatio: 0.49, boostScale: 0.13, shiftX: -12, shiftY: -85 },
  s10_candle_pizza_rr: { splitRatio: 0.5, boostScale: 0.11, shiftX: 16, shiftY: -60 },
  s16_capital_fortress: { splitRatio: 0.52, boostScale: 0.08, shiftX: 0, shiftY: -32 },
};

const hashSeed = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
};

const RuleBadge: React.FC<{
  badge: ShotBadge;
  localFrame: number;
  durationInFrames: number;
}> = ({ badge, localFrame, durationInFrames }) => {
  const { fps } = useVideoConfig();
  const style = TONE_STYLES[badge.tone] ?? TONE_STYLES.gold;

  const enter = spring({
    fps,
    frame: Math.max(0, localFrame - 3),
    config: { damping: 14, stiffness: 220, mass: 0.85 },
  });

  const exitOpacity = interpolate(
    localFrame,
    [Math.max(0, durationInFrames - 8), durationInFrames],
    [1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  const translateY = interpolate(enter, [0, 1], [-36, 0]);
  const scale = interpolate(enter, [0, 1], [0.88, 1]);

  return (
    <div
      style={{
        position: "absolute",
        top: 72,
        left: 0,
        right: 0,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
        opacity: enter * exitOpacity,
        transform: `translateY(${translateY}px) scale(${scale})`,
        zIndex: 20,
      }}
    >
      <div
        style={{
          background: style.bgTint,
          border: `2.5px solid ${style.border}`,
          borderRadius: 22,
          padding: "13px 30px 15px",
          boxShadow: `0 14px 40px rgba(0,0,0,0.58), 0 0 28px ${style.glow}, inset 0 1px 0 rgba(255,255,255,0.16)`,
          backdropFilter: "blur(10px)",
          textAlign: "center",
          maxWidth: 920,
        }}
      >
        <div
          style={{
            fontFamily: "BeVietnamPro, sans-serif",
            fontWeight: 700,
            fontSize: 20,
            letterSpacing: "2.4px",
            color: style.accent,
            textTransform: "uppercase",
            marginBottom: 3,
            opacity: 0.96,
          }}
        >
          {badge.eyebrow}
        </div>
        <div
          style={{
            fontFamily: "BeVietnamPro, sans-serif",
            fontWeight: 700,
            fontSize: 42,
            lineHeight: 1.12,
            color: "#FFFFFF",
            textShadow: "0 3px 14px rgba(0,0,0,0.65)",
            letterSpacing: "-0.3px",
          }}
        >
          {badge.main}
        </div>
        {badge.sub ? (
          <div
            style={{
              fontFamily: "BeVietnamPro, sans-serif",
              fontWeight: 600,
              fontSize: 23,
              lineHeight: 1.24,
              color: "rgba(241, 245, 249, 0.92)",
              marginTop: 5,
            }}
          >
            {badge.sub}
          </div>
        ) : null}
      </div>
    </div>
  );
};

const ClaySceneShot: React.FC<{ shot: TimelineShot; shotIndex: number }> = ({
  shot,
  shotIndex,
}) => {
  const localFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const dur = Math.max(1, shot.durationInFrames);
  const progress = Math.min(1, localFrame / dur);

  // Stop-motion 10fps tactile miniature jitter (subtle camera breath)
  const stopStep = Math.floor(localFrame / 3) + shotIndex * 97;
  const jitterX = (hashSeed(stopStep * 1.3) - 0.5) * 3.0;
  const jitterY = (hashSeed(stopStep * 2.7 + 19) - 0.5) * 3.0;
  const jitterRot = (hashSeed(stopStep * 3.9 + 41) - 0.5) * 0.24;

  let scale = 1.06;
  let tx = 0;
  let ty = 0;
  let rot = 0;

  if (shot.camera === "punch-in") {
    const punch = spring({
      fps,
      frame: localFrame,
      config: { damping: 16, stiffness: 170, mass: 0.9 },
    });
    scale = 1.03 + punch * 0.055 + progress * 0.085;
    ty = interpolate(progress, [0, 1], [8, -16]);
  } else if (shot.camera === "zoom-out") {
    scale = interpolate(progress, [0, 1], [1.18, 1.04], {
      easing: Easing.out(Easing.cubic),
    });
    ty = interpolate(progress, [0, 1], [-12, 10]);
  } else if (shot.camera === "slow-zoom-in") {
    scale = interpolate(progress, [0, 1], [1.04, 1.16], {
      easing: Easing.inOut(Easing.sin),
    });
    rot = interpolate(progress, [0, 1], [-0.4, 0.4]);
  } else if (shot.camera === "dolly-left") {
    scale = interpolate(progress, [0, 1], [1.12, 1.17]);
    tx = interpolate(progress, [0, 1], [34, -34], {
      easing: Easing.inOut(Easing.quad),
    });
    rot = interpolate(progress, [0, 1], [0.45, -0.35]);
  } else if (shot.camera === "dolly-right") {
    scale = interpolate(progress, [0, 1], [1.12, 1.17]);
    tx = interpolate(progress, [0, 1], [-34, 34], {
      easing: Easing.inOut(Easing.quad),
    });
    rot = interpolate(progress, [0, 1], [-0.45, 0.35]);
  } else if (shot.camera === "impact-shake") {
    const damp = Math.exp(-localFrame * 0.16);
    const shakeX = Math.sin(localFrame * 2.4) * 14 * damp;
    const shakeY = Math.cos(localFrame * 3.1) * 10 * damp;
    scale = 1.11 + (1 - damp) * 0.05 + progress * 0.04;
    tx = shakeX;
    ty = shakeY;
    rot = Math.sin(localFrame * 2.2) * 1.1 * damp;
  }

  // Dynamic mid-shot punch-in reframe for 2-sentence scenes
  const mid = MID_REFRAME[shot.id];
  let midFlash = 0;
  if (mid) {
    const splitFrame = Math.floor(dur * mid.splitRatio);
    if (localFrame >= splitFrame) {
      const mSpring = spring({
        fps,
        frame: localFrame - splitFrame,
        config: { damping: 15, stiffness: 185, mass: 0.9 },
      });
      scale += mSpring * mid.boostScale;
      tx += mSpring * mid.shiftX;
      ty += mSpring * mid.shiftY;
      midFlash = interpolate(localFrame - splitFrame, [0, 5], [0.16, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
    }
  }

  // Crisp 5-frame cut-in exposure pop & micro settle
  const cutFlash = interpolate(localFrame, [0, 5], [0.22, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const brightness = 1 + cutFlash + midFlash;

  return (
    <AbsoluteFill style={{ backgroundColor: "#070C14", overflow: "hidden" }}>
      <AbsoluteFill
        style={{
          transform: `translate3d(${(tx + jitterX).toFixed(2)}px, ${(ty + jitterY).toFixed(2)}px, 0) scale(${scale.toFixed(4)}) rotate(${(rot + jitterRot).toFixed(3)}deg)`,
          transformOrigin: "50% 46%",
          filter: `brightness(${brightness.toFixed(3)}) contrast(1.04) saturate(1.05)`,
        }}
      >
        <Img
          src={staticFile(shot.image)}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "center center",
          }}
        />
      </AbsoluteFill>

      {/* Subtle cinematic vignette + caption legibility floor */}
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(ellipse at 50% 44%, rgba(0,0,0,0) 46%, rgba(4,8,14,0.52) 100%)",
          pointerEvents: "none",
        }}
      />
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(180deg, rgba(5,10,16,0.44) 0%, rgba(5,10,16,0) 20%, rgba(5,10,16,0) 56%, rgba(4,8,14,0.68) 82%, rgba(4,8,14,0.88) 100%)",
          pointerEvents: "none",
        }}
      />

      {shot.badge ? (
        <RuleBadge
          badge={shot.badge}
          localFrame={localFrame}
          durationInFrames={dur}
        />
      ) : null}
    </AbsoluteFill>
  );
};

const ReelsCaptions: React.FC<{ captions: CaptionChunk[] }> = ({ captions }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentSec = frame / fps;

  const active = captions.find(
    (c) => frame >= c.startFrame && frame < c.endFrame
  );
  if (!active) return null;

  const localF = frame - active.startFrame;
  const pop = interpolate(localF, [0, 3], [0.92, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.back(1.8)),
  });

  return (
    <div
      style={{
        position: "absolute",
        bottom: 430,
        left: 72,
        right: 72,
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        pointerEvents: "none",
        zIndex: 40,
      }}
    >
      <div
        style={{
          transform: `scale(${pop.toFixed(3)})`,
          textAlign: "center",
          fontFamily: "BeVietnamPro, sans-serif",
          fontWeight: 700,
          fontSize: 52,
          lineHeight: 1.24,
          letterSpacing: "-0.3px",
          maxWidth: 920,
          padding: "8px 18px",
        }}
      >
        {active.words.map((w, idx) => {
          const isCurrent = currentSec >= w.start - 0.04 && currentSec <= w.end + 0.06;
          const isKeyNum = /[\d%$:]/.test(w.word);
          const color = isCurrent
            ? "#FFE15A"
            : isKeyNum
            ? "#FFF4B8"
            : "#FFFFFF";

          return (
            <span
              key={`${active.startFrame}-${idx}`}
              style={{
                display: "inline-block",
                marginRight: idx < active.words.length - 1 ? 12 : 0,
                color,
                WebkitTextStroke: "9px rgba(6, 9, 14, 0.94)",
                paintOrder: "stroke fill",
                textShadow:
                  "0 5px 16px rgba(0, 0, 0, 0.92), 0 2px 4px rgba(0, 0, 0, 0.98)",
                transform: isCurrent ? "scale(1.06)" : "scale(1)",
                transformOrigin: "center bottom",
              }}
            >
              {w.word}
            </span>
          );
        })}
      </div>
    </div>
  );
};

const shots = timeline.shots as TimelineShot[];
const captions = timeline.captions as CaptionChunk[];

const shotById = (id: string) => shots.find((s) => s.id === id);

const buildSfxCues = (): SfxCue[] => {
  const cues: SfxCue[] = [];
  const add = (
    id: string,
    offset: number,
    src: string,
    volume: number,
    durationInFrames = 36
  ) => {
    const s = shotById(id);
    if (!s) return;
    cues.push({ from: s.startFrame + offset, src, volume, durationInFrames });
  };

  add("s01_takashi_cash", 2, "audio/sfx/tp2-fintech-crystal-chime.mp3", 0.34, 48);
  add("s03_risk_cockpit", 0, "audio/sfx/ui-slide.wav", 0.32, 22);
  add("s04_cash_topdown", 0, "audio/sfx/ui-pop.wav", 0.36, 16);
  add("s05_two_briefcases", 0, "audio/sfx/ui-ding.wav", 0.34, 26);
  add("s05_two_briefcases", 90, "audio/sfx/tp4-mt5-target-coin.mp3", 0.34, 36);
  add("s06_cash_pie_2pct", 0, "audio/sfx/ui-ping.wav", 0.36, 20);
  add("s06_cash_pie_2pct", 119, "audio/sfx/ui-pop.wav", 0.36, 16);
  add("s07_red_stoploss_button", 0, "audio/sfx/sl1-stoic-shield-stop.mp3", 0.44, 44);
  add("s08_coin_stacks_sizing", 0, "audio/sfx/tp4-mt5-target-coin.mp3", 0.38, 36);
  add("s09_multi_monitor_setup", 0, "audio/sfx/ui-slide.wav", 0.28, 22);
  add("s10_candle_pizza_rr", 0, "audio/sfx/ui-ding.wav", 0.38, 26);
  add("s10_candle_pizza_rr", 94, "audio/sfx/ui-pop.wav", 0.34, 16);
  add("s11_calendar_30days", 0, "audio/sfx/ui-slide.wav", 0.32, 22);
  add("s12_loss_stress", 0, "audio/sfx/sl4-mt5-stoploss-alert.mp3", 0.34, 44);
  add("s13_win_green_bars", 0, "audio/sfx/tp1-cash-register-kaching.mp3", 0.4, 52);
  add("s14_profit_arrow_growth", 0, "audio/sfx/tp2-fintech-crystal-chime.mp3", 0.42, 52);
  add("s15_candle_throne", 0, "audio/sfx/tp3-victory-brass-fanfare.mp3", 0.22, 84);
  add("s16_capital_fortress", 0, "audio/sfx/sl1-stoic-shield-stop.mp3", 0.34, 44);

  return cues;
};

const SFX_CUES = buildSfxCues();

export const TakashiClaymation: React.FC = () => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  const bgmVolume = interpolate(
    frame,
    [0, 18, durationInFrames - 36, durationInFrames],
    [0.04, 0.2, 0.2, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  const progressPct = Math.min(100, (frame / Math.max(1, durationInFrames - 1)) * 100);

  return (
    <AbsoluteFill style={{ backgroundColor: "#070C14" }}>
      {shots.map((shot, idx) => (
        <Sequence
          key={shot.id}
          name={shot.id}
          from={shot.startFrame}
          durationInFrames={shot.durationInFrames}
        >
          <ClaySceneShot shot={shot} shotIndex={idx} />
        </Sequence>
      ))}

      {/* Subtle top progress bar */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: 6,
          backgroundColor: "rgba(255,255,255,0.12)",
          zIndex: 50,
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${progressPct.toFixed(2)}%`,
            background: "linear-gradient(90deg, #F59E0B, #FFE15A)",
            boxShadow: "0 0 12px rgba(255, 225, 90, 0.65)",
          }}
        />
      </div>

      {/* Word-synced Reels Captions */}
      <ReelsCaptions captions={captions} />

      {/* Vietnamese Narration (VieNeu-TTS Hải Đăng, 1.10x Reels tempo) */}
      <Audio
        src={staticFile(timeline.voiceFile)}
        volume={1.22}
      />

      {/* Dramatic Classical Violin/Strings BGM (Original CC0) */}
      <Audio
        src={staticFile("audio/bgm/b8-vivaldi-winter-drama.mp3")}
        volume={bgmVolume}
        loop
      />

      {/* Beat-synced SFX */}
      {SFX_CUES.map((cue, idx) => (
        <Sequence
          key={`${cue.src}-${idx}`}
          from={cue.from}
          durationInFrames={cue.durationInFrames ?? 32}
        >
          <Audio src={staticFile(cue.src)} volume={cue.volume ?? 0.35} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
