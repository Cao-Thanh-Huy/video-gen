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
import timeline from "./data/timeline-tap8-clay.json";
import { loadStudioFonts } from "./design/fonts";

loadStudioFonts();

interface TimelineShot {
  id: string;
  image: string;
  camera: string;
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

// Focal crop adjustments for shots that benefit from tighter framing
const SHOT_FRAMING: Record<
  string,
  { objectPosition?: string; baseScale?: number; isChart?: boolean }
> = {
  e03_95_percent_crash: { objectPosition: "50% 62%", baseScale: 1.07 },
  e04_two_traps_brain: { objectPosition: "50% 68%", baseScale: 1.1 },
  e08_entry_32_buy: { objectPosition: "50% 48%", baseScale: 1.04, isChart: true },
  e09_shakeout_minus20: { objectPosition: "50% 48%", baseScale: 1.04, isChart: true },
  e10_spike_pullback_diamond_hands: { objectPosition: "50% 48%", baseScale: 1.04, isChart: true },
  e11_break_streak_tp: { objectPosition: "50% 48%", baseScale: 1.04, isChart: true },
  e12_equity_recovery_32: { objectPosition: "50% 50%", baseScale: 1.03, isChart: true },
  e13_emotion_vs_system: { objectPosition: "50% 65%", baseScale: 1.1 },
};

// Mid-shot dynamic reframing beats for longer narrative shots (>6s)
const MID_REFRAME: Record<
  string,
  { splitRatio: number; boostScale: number; shiftX: number; shiftY: number }
> = {
  e05_trap1_fear_skip: { splitRatio: 0.48, boostScale: 0.09, shiftX: -22, shiftY: 20 },
  e06_trap2_revenge_allin: { splitRatio: 0.5, boostScale: 0.1, shiftX: 0, shiftY: -22 },
  e08_entry_32_buy: { splitRatio: 0.52, boostScale: 0.06, shiftX: -12, shiftY: -8 },
  e11_break_streak_tp: { splitRatio: 0.46, boostScale: 0.07, shiftX: -18, shiftY: 16 },
  e12_equity_recovery_32: { splitRatio: 0.52, boostScale: 0.06, shiftX: -14, shiftY: 12 },
  e13_emotion_vs_system: { splitRatio: 0.52, boostScale: 0.09, shiftX: 0, shiftY: -24 },
  e14_choice_a_or_b: { splitRatio: 0.52, boostScale: 0.06, shiftX: 0, shiftY: -8 },
};

const hashSeed = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
};

const ClaySceneShot: React.FC<{ shot: TimelineShot; shotIndex: number }> = ({
  shot,
  shotIndex,
}) => {
  const localFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const dur = Math.max(1, shot.durationInFrames);
  const progress = Math.min(1, localFrame / dur);

  const framing = SHOT_FRAMING[shot.id] ?? {};
  const isChart = Boolean(framing.isChart);
  const baseScale = framing.baseScale ?? 1.04;

  // Authentic 10fps stop-motion miniature handheld texture (gentler on clay charts for readability)
  const stopStep = Math.floor(localFrame / 3) + shotIndex * 113;
  const jitterAmp = isChart ? 1.4 : 2.8;
  const jitterX = (hashSeed(stopStep * 1.3) - 0.5) * jitterAmp;
  const jitterY = (hashSeed(stopStep * 2.7 + 19) - 0.5) * jitterAmp;
  const jitterRot = (hashSeed(stopStep * 3.9 + 41) - 0.5) * (isChart ? 0.1 : 0.22);

  let scale = baseScale;
  let tx = 0;
  let ty = 0;
  let rot = 0;

  if (shot.camera === "punch-in") {
    const punch = spring({
      fps,
      frame: localFrame,
      config: { damping: 16, stiffness: 170, mass: 0.9 },
    });
    scale = baseScale + punch * (isChart ? 0.035 : 0.05) + progress * (isChart ? 0.055 : 0.08);
    ty = interpolate(progress, [0, 1], [6, -12]);
  } else if (shot.camera === "zoom-out") {
    scale = interpolate(progress, [0, 1], [baseScale + 0.13, baseScale], {
      easing: Easing.out(Easing.cubic),
    });
    ty = interpolate(progress, [0, 1], [-10, 8]);
  } else if (shot.camera === "slow-zoom-in") {
    scale = interpolate(progress, [0, 1], [baseScale, baseScale + (isChart ? 0.075 : 0.11)], {
      easing: Easing.inOut(Easing.sin),
    });
    rot = interpolate(progress, [0, 1], [-0.25, 0.25]);
  } else if (shot.camera === "dolly-left") {
    scale = interpolate(progress, [0, 1], [baseScale + 0.04, baseScale + 0.09]);
    tx = interpolate(progress, [0, 1], [isChart ? 16 : 30, isChart ? -16 : -30], {
      easing: Easing.inOut(Easing.quad),
    });
    rot = interpolate(progress, [0, 1], [0.25, -0.2]);
  } else if (shot.camera === "dolly-right") {
    scale = interpolate(progress, [0, 1], [baseScale + 0.04, baseScale + 0.09]);
    tx = interpolate(progress, [0, 1], [isChart ? -16 : -30, isChart ? 16 : 30], {
      easing: Easing.inOut(Easing.quad),
    });
    rot = interpolate(progress, [0, 1], [-0.25, 0.2]);
  } else if (shot.camera === "impact-shake") {
    const damp = Math.exp(-localFrame * 0.16);
    tx = Math.sin(localFrame * 2.6) * (isChart ? 12 : 15) * damp;
    ty = Math.cos(localFrame * 3.1) * (isChart ? 8 : 10) * damp;
    scale = baseScale + 0.03 + (1 - damp) * 0.04 + progress * 0.035;
    rot = Math.sin(localFrame * 2.2) * (isChart ? 0.7 : 1.1) * damp;
  }

  const mid = MID_REFRAME[shot.id];
  let midFlash = 0;
  if (mid) {
    const splitFrame = Math.floor(dur * mid.splitRatio);
    if (localFrame >= splitFrame) {
      const mSpring = spring({
        fps,
        frame: localFrame - splitFrame,
        config: { damping: 16, stiffness: 185, mass: 0.9 },
      });
      scale += mSpring * mid.boostScale;
      tx += mSpring * mid.shiftX;
      ty += mSpring * mid.shiftY;
      midFlash = interpolate(localFrame - splitFrame, [0, 5], [0.12, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
    }
  }

  const cutFlash = interpolate(localFrame, [0, 4], [0.18, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const brightness = 1 + cutFlash + midFlash;

  return (
    <AbsoluteFill style={{ backgroundColor: "#060A10", overflow: "hidden" }}>
      <AbsoluteFill
        style={{
          transform: `translate3d(${(tx + jitterX).toFixed(2)}px, ${(ty + jitterY).toFixed(2)}px, 0) scale(${scale.toFixed(4)}) rotate(${(rot + jitterRot).toFixed(3)}deg)`,
          transformOrigin: "50% 48%",
          filter: `brightness(${brightness.toFixed(3)}) contrast(1.03) saturate(1.04)`,
        }}
      >
        <Img
          src={staticFile(shot.image)}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: framing.objectPosition ?? "center center",
          }}
        />
      </AbsoluteFill>

      {/* Pure cinema subtle radial vignette — zero artificial boxes or HUD clutter */}
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(ellipse at 50% 48%, rgba(0,0,0,0) 56%, rgba(4,7,12,0.44) 100%)",
          pointerEvents: "none",
        }}
      />
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(180deg, rgba(4,7,12,0) 0%, rgba(4,7,12,0) 70%, rgba(4,7,12,0.52) 92%, rgba(4,7,12,0.72) 100%)",
          pointerEvents: "none",
        }}
      />
    </AbsoluteFill>
  );
};

// Clean minimal white Reels captions matching the reference stop-motion clay film
const CleanClayCaptions: React.FC<{ captions: CaptionChunk[] }> = ({
  captions,
}) => {
  const frame = useCurrentFrame();

  const active = captions.find(
    (c) => frame >= c.startFrame && frame < c.endFrame
  );
  if (!active) return null;

  const localF = frame - active.startFrame;
  const pop = interpolate(localF, [0, 3], [0.95, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.quad),
  });

  return (
    <div
      style={{
        position: "absolute",
        bottom: 350,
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
          fontSize: 47,
          lineHeight: 1.25,
          letterSpacing: "-0.2px",
          maxWidth: 920,
          color: "#FFFFFF",
          WebkitTextStroke: "8.5px rgba(8, 10, 14, 0.94)",
          paintOrder: "stroke fill",
          textShadow:
            "0 4px 14px rgba(0, 0, 0, 0.90), 0 2px 4px rgba(0, 0, 0, 0.96)",
        }}
      >
        {active.text}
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

  add("e01_heavy_sl_55", 0, "audio/sfx/sl4-mt5-stoploss-alert.mp3", 0.36, 44);
  add("e02_six_red_streak", 0, "audio/sfx/ui-slide.wav", 0.32, 22);
  add("e03_95_percent_crash", 0, "audio/sfx/sl1-stoic-shield-stop.mp3", 0.36, 42);
  add("e04_two_traps_brain", 0, "audio/sfx/ui-pop.wav", 0.34, 16);
  add("e05_trap1_fear_skip", 0, "audio/sfx/ui-xmark.wav", 0.36, 18);
  add("e06_trap2_revenge_allin", 0, "audio/sfx/sl4-mt5-stoploss-alert.mp3", 0.34, 42);
  add("e07_stoic_discipline_small_lot", 0, "audio/sfx/tp2-fintech-crystal-chime.mp3", 0.36, 48);
  add("e08_entry_32_buy", 0, "audio/sfx/ui-ping.wav", 0.38, 22);
  add("e09_shakeout_minus20", 0, "audio/sfx/sl1-stoic-shield-stop.mp3", 0.44, 44);
  add("e10_spike_pullback_diamond_hands", 0, "audio/sfx/ui-ding.wav", 0.34, 26);
  add("e11_break_streak_tp", 0, "audio/sfx/tp1-cash-register-kaching.mp3", 0.42, 52);
  add("e11_break_streak_tp", 16, "audio/sfx/tp2-fintech-crystal-chime.mp3", 0.36, 48);
  add("e12_equity_recovery_32", 0, "audio/sfx/tp4-mt5-target-coin.mp3", 0.38, 38);
  add("e13_emotion_vs_system", 0, "audio/sfx/ui-slide.wav", 0.3, 22);
  add("e14_choice_a_or_b", 0, "audio/sfx/ui-pop.wav", 0.36, 16);
  add("e15_cta_follow_copytrade", 0, "audio/sfx/tp3-victory-brass-fanfare.mp3", 0.22, 84);

  return cues;
};

const SFX_CUES = buildSfxCues();

export const Tap8Claymation: React.FC = () => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  const bgmVolume = interpolate(
    frame,
    [0, 18, durationInFrames - 36, durationInFrames],
    [0.04, 0.2, 0.2, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  return (
    <AbsoluteFill style={{ backgroundColor: "#060A10" }}>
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

      {/* Clean centered white Reels captions (zero boxes, zero AI UI clutter) */}
      <CleanClayCaptions captions={captions} />

      {/* Whisper-subtle compliance credit */}
      <div
        style={{
          position: "absolute",
          bottom: 66,
          left: 48,
          right: 48,
          textAlign: "center",
          fontFamily: "BeVietnamPro, sans-serif",
          fontWeight: 600,
          fontSize: 16,
          letterSpacing: "0.3px",
          color: "rgba(226, 232, 240, 0.44)",
          textShadow: "0 2px 6px rgba(0,0,0,0.85)",
          pointerEvents: "none",
          zIndex: 35,
        }}
      >
        Hành Trình 100 Lệnh MT5 · Dữ liệu thật — Không phải lời khuyên đầu tư
      </div>

      {/* Vietnamese Narration (VieNeu-TTS Hải Đăng, 1.12x Reels tempo, fixed +1,13R) */}
      <Audio src={staticFile(timeline.voiceFile)} volume={1.22} />

      {/* Dramatic Classical Violin/Strings BGM (Original CC0) */}
      <Audio
        src={staticFile("audio/bgm/b8-vivaldi-winter-drama.mp3")}
        volume={bgmVolume}
        loop
      />

      {/* Beat-synced Trading SFX */}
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
