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
import timeline from "./data/timeline.json";
import { loadStudioFonts } from "./design/fonts";
import {
  Scene01CafeWide,
  Scene02CafeMenu,
  Scene03CafeOverShoulder,
  Scene04CafeDrinks,
  Scene05TopDownSlide,
} from "./scenes/CafeScenes";
import {
  Scene06SpotlightStage,
  Scene07BedroomPhone,
  Scene08RadarNetwork,
} from "./scenes/MidStoryScenes";
import {
  Scene09MontageOffice,
  Scene10MontageBedroom,
  Scene11MontageDining,
  Scene12SplitScreen,
  Scene13HeadphoneBot,
  Scene14OfficePunchline,
} from "./scenes/MontageAndEndingScenes";

loadStudioFonts();

const SCENE_MAP: Record<string, React.FC> = {
  scene01_cafe_wide: Scene01CafeWide,
  scene02_cafe_menu: Scene02CafeMenu,
  scene03_cafe_overshoulder: Scene03CafeOverShoulder,
  scene04_cafe_drinks: Scene04CafeDrinks,
  scene05_topdown_slide: Scene05TopDownSlide,
  scene06_spotlight_stage: Scene06SpotlightStage,
  scene07_bedroom_phone: Scene07BedroomPhone,
  scene08_radar_network: Scene08RadarNetwork,
  scene09_montage_office: Scene09MontageOffice,
  scene10_montage_bedroom: Scene10MontageBedroom,
  scene11_montage_dining: Scene11MontageDining,
  scene12_split_screen: Scene12SplitScreen,
  scene13_headphone_bot: Scene13HeadphoneBot,
  scene14_office_punchline: Scene14OfficePunchline,
};

interface SfxCue {
  from: number;
  src: string;
  volume?: number;
  durationInFrames?: number;
}

const getShotStart = (id: string): number =>
  timeline.shots.find((s) => s.id === id)?.startFrame ?? 0;

const buildSfxCues = (): SfxCue[] => {
  const s1 = getShotStart("scene01_cafe_wide");
  const s2 = getShotStart("scene02_cafe_menu");
  const s3 = getShotStart("scene03_cafe_overshoulder");
  const s4 = getShotStart("scene04_cafe_drinks");
  const s5 = getShotStart("scene05_topdown_slide");
  const s6 = getShotStart("scene06_spotlight_stage");
  const s7 = getShotStart("scene07_bedroom_phone");
  const s8 = getShotStart("scene08_radar_network");
  const s9 = getShotStart("scene09_montage_office");
  const s10 = getShotStart("scene10_montage_bedroom");
  const s11 = getShotStart("scene11_montage_dining");
  const s12 = getShotStart("scene12_split_screen");
  const s13 = getShotStart("scene13_headphone_bot");
  const s14 = getShotStart("scene14_office_punchline");

  return [
    { from: s1 + 84, src: "audio/sfx/ui-slide.wav", volume: 0.45, durationInFrames: 18 },
    { from: s2 + 60, src: "audio/sfx/ui-slide.wav", volume: 0.5, durationInFrames: 18 },
    { from: s3 + 74, src: "audio/sfx/sl4-mt5-stoploss-alert.mp3", volume: 0.34, durationInFrames: 45 },
    { from: s4 + 14, src: "audio/sfx/ui-pop.wav", volume: 0.42, durationInFrames: 12 },
    { from: s4 + 24, src: "audio/sfx/ui-pop.wav", volume: 0.42, durationInFrames: 12 },
    { from: s4 + 34, src: "audio/sfx/ui-pop.wav", volume: 0.48, durationInFrames: 12 },
    { from: s4 + 44, src: "audio/sfx/ui-pop.wav", volume: 0.42, durationInFrames: 12 },
    { from: s4 + 54, src: "audio/sfx/ui-pop.wav", volume: 0.42, durationInFrames: 12 },
    { from: s5 + 36, src: "audio/sfx/ui-slide.wav", volume: 0.52, durationInFrames: 20 },
    { from: s6 + 104, src: "audio/sfx/ui-xmark.wav", volume: 0.48, durationInFrames: 15 },
    { from: s6 + 144, src: "audio/sfx/ui-xmark.wav", volume: 0.48, durationInFrames: 15 },
    { from: s6 + 164, src: "audio/sfx/ui-pop.wav", volume: 0.55, durationInFrames: 14 },
    { from: s7 + 6, src: "audio/sfx/ui-ding.wav", volume: 0.52, durationInFrames: 24 },
    { from: s8 + 24, src: "audio/sfx/ui-ping.wav", volume: 0.46, durationInFrames: 16 },
    { from: s8 + 52, src: "audio/sfx/ui-ping.wav", volume: 0.5, durationInFrames: 16 },
    { from: s8 + 80, src: "audio/sfx/ui-ping.wav", volume: 0.54, durationInFrames: 16 },
    { from: s9 + 1, src: "audio/sfx/ui-pop.wav", volume: 0.32, durationInFrames: 12 },
    { from: s10 + 1, src: "audio/sfx/ui-pop.wav", volume: 0.32, durationInFrames: 12 },
    { from: s11 + 1, src: "audio/sfx/ui-pop.wav", volume: 0.32, durationInFrames: 12 },
    { from: s12 + 4, src: "audio/sfx/ui-typing.wav", volume: 0.45, durationInFrames: 55 },
    { from: s13 + 36, src: "audio/sfx/ui-pop.wav", volume: 0.48, durationInFrames: 14 },
    { from: s14 + 74, src: "audio/sfx/tp1-cash-register-kaching.mp3", volume: 0.45, durationInFrames: 60 },
    { from: s14 + 78, src: "audio/sfx/tp2-fintech-crystal-chime.mp3", volume: 0.38, durationInFrames: 60 },
  ];
};

const SFX_CUES = buildSfxCues();

export const TradingFomoDemo: React.FC = () => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  // Gentle BGM fade-in / fade-out underneath crisp voiceover
  const bgmVolume = interpolate(
    frame,
    [0, 30, durationInFrames - 45, durationInFrames],
    [0, 0.14, 0.14, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  return (
    <AbsoluteFill style={{ backgroundColor: "#14100D" }}>
      {/* Visual Layer: All 14 Synced Shots */}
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

      {/* Audio Layer 1: Multi-voice VieNeu-TTS Narration (100% Free & Local) */}
      <Audio src={staticFile("audio/voice/episode-voice.wav")} volume={1.0} />

      {/* Audio Layer 2: Upbeat Storytelling Jazz BGM */}
      <Audio src={staticFile("audio/bgm/b6-cool-vibes-jazz.mp3")} volume={bgmVolume} loop />

      {/* Audio Layer 3: Frame-accurate SFX Cues */}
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
