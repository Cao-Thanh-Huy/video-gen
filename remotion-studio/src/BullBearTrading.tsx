import React from "react";
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import timeline from "./data/timeline-bull-bear.json";
import { loadStudioFonts } from "./design/fonts";
import {
  BB01IntroFaceoff,
  BB02ResistanceSetup,
  BB03BullFomo,
  BB04BearSweep,
  BB05DrawdownPain,
} from "./scenes/BullBearPart1";
import {
  BB06ThreeShields,
  BB07DisciplinedWait,
  BB08RRExecution,
  BB09EquityCurve,
  BB10OutroClimax,
} from "./scenes/BullBearPart2";

loadStudioFonts();

const SCENE_MAP: Record<string, React.FC> = {
  bb01_intro_faceoff: BB01IntroFaceoff,
  bb02_resistance_setup: BB02ResistanceSetup,
  bb03_bull_fomo: BB03BullFomo,
  bb04_bear_sweep: BB04BearSweep,
  bb05_drawdown_pain: BB05DrawdownPain,
  bb06_three_shields: BB06ThreeShields,
  bb07_disciplined_wait: BB07DisciplinedWait,
  bb08_rr_execution: BB08RRExecution,
  bb09_equity_curve: BB09EquityCurve,
  bb10_outro_climax: BB10OutroClimax,
};

interface SfxCue {
  from: number;
  src: string;
  volume?: number;
  durationInFrames?: number;
}

const shotStart = (id: string) =>
  timeline.shots.find((s) => s.id === id)?.startFrame ?? 0;

const buildSfxCues = (): SfxCue[] => {
  const s1 = shotStart("bb01_intro_faceoff");
  const s2 = shotStart("bb02_resistance_setup");
  const s3 = shotStart("bb03_bull_fomo");
  const s4 = shotStart("bb04_bear_sweep");
  const s5 = shotStart("bb05_drawdown_pain");
  const s6 = shotStart("bb06_three_shields");
  const s7 = shotStart("bb07_disciplined_wait");
  const s8 = shotStart("bb08_rr_execution");
  const s9 = shotStart("bb09_equity_curve");
  const s10 = shotStart("bb10_outro_climax");

  return [
    { from: s1 + 85, src: "audio/sfx/ui-pop.wav", volume: 0.45, durationInFrames: 14 },
    { from: s1 + 135, src: "audio/sfx/ui-pop.wav", volume: 0.45, durationInFrames: 14 },
    { from: s2 + 34, src: "audio/sfx/ui-pop.wav", volume: 0.35, durationInFrames: 12 },
    { from: s2 + 68, src: "audio/sfx/ui-pop.wav", volume: 0.38, durationInFrames: 12 },
    { from: s2 + 102, src: "audio/sfx/ui-pop.wav", volume: 0.42, durationInFrames: 12 },
    { from: s3 + 74, src: "audio/sfx/ui-ding.wav", volume: 0.55, durationInFrames: 24 },
    { from: s4 + 38, src: "audio/sfx/sl1-stoic-shield-stop.mp3", volume: 0.46, durationInFrames: 45 },
    { from: s4 + 70, src: "audio/sfx/sl4-mt5-stoploss-alert.mp3", volume: 0.34, durationInFrames: 45 },
    { from: s5 + 12, src: "audio/sfx/sl2-sad-strings-trio.mp3", volume: 0.25, durationInFrames: 90 },
    { from: s6 + 82, src: "audio/sfx/ui-ping.wav", volume: 0.48, durationInFrames: 18 },
    { from: s6 + 126, src: "audio/sfx/ui-ping.wav", volume: 0.5, durationInFrames: 18 },
    { from: s6 + 170, src: "audio/sfx/ui-ping.wav", volume: 0.54, durationInFrames: 18 },
    { from: s7 + 36, src: "audio/sfx/ui-xmark.wav", volume: 0.45, durationInFrames: 16 },
    { from: s7 + 158, src: "audio/sfx/ui-ping.wav", volume: 0.54, durationInFrames: 18 },
    { from: s8 + 6, src: "audio/sfx/ui-pop.wav", volume: 0.44, durationInFrames: 14 },
    { from: s8 + 120, src: "audio/sfx/tp1-cash-register-kaching.mp3", volume: 0.42, durationInFrames: 60 },
    { from: s8 + 124, src: "audio/sfx/tp2-fintech-crystal-chime.mp3", volume: 0.4, durationInFrames: 60 },
    { from: s9 + 12, src: "audio/sfx/ui-slide.wav", volume: 0.38, durationInFrames: 22 },
    { from: s10 + 75, src: "audio/sfx/tp3-victory-brass-fanfare.mp3", volume: 0.26, durationInFrames: 95 },
  ];
};

const SFX_CUES = buildSfxCues();

export const BullBearTrading: React.FC = () => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  const bgmVolume = interpolate(
    frame,
    [0, 30, durationInFrames - 45, durationInFrames],
    [0, 0.13, 0.13, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  return (
    <AbsoluteFill style={{ backgroundColor: "#070C17" }}>
      {timeline.shots.map((shot) => {
        const SceneComp = SCENE_MAP[shot.id];
        if (!SceneComp) return null;
        return (
          <Sequence
            key={shot.id}
            name={shot.id}
            from={shot.startFrame}
            durationInFrames={shot.durationInFrames}
          >
            <SceneComp />
          </Sequence>
        );
      })}

      {/* 3-Voice Local VieNeu-TTS Narration (Hải Đăng + Thái Sơn + Adam bựa) */}
      <Audio src={staticFile("audio/voice/bull-bear-voice.wav")} volume={1.0} />

      {/* Fintech Algo-Trading BGM */}
      <Audio src={staticFile("audio/bgm/b3-cipher-algo-bot.mp3")} volume={bgmVolume} loop />

      {/* Frame-accurate Trading SFX */}
      {SFX_CUES.map((cue, idx) => (
        <Sequence
          key={`${cue.src}-${idx}`}
          from={cue.from}
          durationInFrames={cue.durationInFrames ?? 30}
        >
          <Audio src={staticFile(cue.src)} volume={cue.volume ?? 0.5} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
