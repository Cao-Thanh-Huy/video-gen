import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";

interface CameraRigProps {
  children: React.ReactNode;
  zoomFrom?: number;
  zoomTo?: number;
  panXFrom?: number;
  panXTo?: number;
  panYFrom?: number;
  panYTo?: number;
  tiltFrom?: number;
  tiltTo?: number;
  /** Optional micro camera shake starting at a local frame */
  shakeAt?: number;
  shakeDuration?: number;
  shakeIntensity?: number;
  /** Frame range for camera interpolation; defaults to full clip */
  startFrame?: number;
  endFrame?: number;
  origin?: string;
}

export const CameraRig: React.FC<CameraRigProps> = ({
  children,
  zoomFrom = 1,
  zoomTo = 1.04,
  panXFrom = 0,
  panXTo = 0,
  panYFrom = 0,
  panYTo = 0,
  tiltFrom = 0,
  tiltTo = 0,
  shakeAt,
  shakeDuration = 12,
  shakeIntensity = 8,
  startFrame = 0,
  endFrame,
  origin = "50% 50%",
}) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const end = endFrame ?? Math.max(startFrame + 1, durationInFrames - 1);

  const scale = interpolate(frame, [startFrame, end], [zoomFrom, zoomTo], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const tx = interpolate(frame, [startFrame, end], [panXFrom, panXTo], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const ty = interpolate(frame, [startFrame, end], [panYFrom, panYTo], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const rot = interpolate(frame, [startFrame, end], [tiltFrom, tiltTo], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  let sx = 0;
  let sy = 0;
  if (shakeAt !== undefined && frame >= shakeAt && frame < shakeAt + shakeDuration) {
    const p = (frame - shakeAt) / shakeDuration;
    const decay = 1 - p;
    sx = Math.sin(frame * 2.7) * shakeIntensity * decay;
    sy = Math.cos(frame * 3.4) * shakeIntensity * 0.7 * decay;
  }

  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <AbsoluteFill
        style={{
          transformOrigin: origin,
          transform: `translate(${tx + sx}px, ${ty + sy}px) scale(${scale}) rotate(${rot}deg)`,
        }}
      >
        {children}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
