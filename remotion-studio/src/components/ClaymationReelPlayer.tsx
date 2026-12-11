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
import { loadStudioFonts } from "../design/fonts";

loadStudioFonts();

export interface ClayMidReframe {
  splitRatio: number;
  boostScale: number;
  shiftX: number;
  shiftY: number;
}

export interface ClayShotSfx {
  offset?: number;
  src: string;
  volume?: number;
  durationInFrames?: number;
}

export interface ClayTimelineShot {
  id: string;
  image: string;
  camera: string;
  isChart?: boolean;
  objectPosition?: string;
  baseScale?: number;
  midReframe?: ClayMidReframe | null;
  sfx?: ClayShotSfx[];
  startFrame: number;
  endFrame: number;
  durationInFrames: number;
}

export interface ClayCaptionChunk {
  text: string;
  startFrame: number;
  endFrame: number;
}

export interface ClayTimelineData {
  fps: number;
  width: number;
  height: number;
  voiceFile: string;
  bgmFile?: string;
  bgmVolume?: number;
  complianceFooter?: string;
  totalFrames: number;
  shots: ClayTimelineShot[];
  captions: ClayCaptionChunk[];
}

const hashSeed = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
};

const ClayShotLayer: React.FC<{ shot: ClayTimelineShot; shotIndex: number }> = ({
  shot,
  shotIndex,
}) => {
  const localFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const dur = Math.max(1, shot.durationInFrames);
  const progress = Math.min(1, localFrame / dur);

  const isChart = Boolean(shot.isChart);
  const baseScale = shot.baseScale ?? 1.04;

  // Authentic 10fps stop-motion camera texture (gentler on clay charts to keep digits razor sharp)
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

  let midFlash = 0;
  if (shot.midReframe) {
    const splitFrame = Math.floor(dur * shot.midReframe.splitRatio);
    if (localFrame >= splitFrame) {
      const mSpring = spring({
        fps,
        frame: localFrame - splitFrame,
        config: { damping: 16, stiffness: 185, mass: 0.9 },
      });
      scale += mSpring * shot.midReframe.boostScale;
      tx += mSpring * shot.midReframe.shiftX;
      ty += mSpring * shot.midReframe.shiftY;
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
            objectPosition: shot.objectPosition ?? "center center",
          }}
        />
      </AbsoluteFill>

      {/* Pure cinema subtle vignette — ZERO header boxes, progress bars, or HTML HUDs */}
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

const CleanWhiteCaptions: React.FC<{ captions: ClayCaptionChunk[] }> = ({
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

export const ClaymationReelPlayer: React.FC<{ timeline: ClayTimelineData }> = ({
  timeline,
}) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  const targetBgm = timeline.bgmVolume ?? 0.2;
  const bgmVolume = interpolate(
    frame,
    [0, 18, durationInFrames - 36, durationInFrames],
    [0.04, targetBgm, targetBgm, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  return (
    <AbsoluteFill style={{ backgroundColor: "#060A10" }}>
      {timeline.shots.map((shot, idx) => (
        <Sequence
          key={shot.id}
          name={shot.id}
          from={shot.startFrame}
          durationInFrames={shot.durationInFrames}
        >
          <ClayShotLayer shot={shot} shotIndex={idx} />
        </Sequence>
      ))}

      <CleanWhiteCaptions captions={timeline.captions} />

      {timeline.complianceFooter ? (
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
          {timeline.complianceFooter}
        </div>
      ) : null}

      <Audio src={staticFile(timeline.voiceFile)} volume={1.22} />

      <Audio
        src={staticFile(timeline.bgmFile ?? "audio/bgm/b8-vivaldi-winter-drama.mp3")}
        volume={bgmVolume}
        loop
      />

      {timeline.shots.flatMap((shot) =>
        (shot.sfx ?? []).map((cue, idx) => (
          <Sequence
            key={`${shot.id}-sfx-${idx}`}
            from={shot.startFrame + (cue.offset ?? 0)}
            durationInFrames={cue.durationInFrames ?? 36}
          >
            <Audio src={staticFile(cue.src)} volume={cue.volume ?? 0.35} />
          </Sequence>
        ))
      )}
    </AbsoluteFill>
  );
};
