import React from "react";
import { Composition } from "remotion";
import tap07ClayTimeline from "./data/timeline-tap07-clay.json";
import {
  ClaymationReelPlayer,
  type ClayTimelineData,
} from "./components/ClaymationReelPlayer";

const tap07Data = tap07ClayTimeline as ClayTimelineData;

const Tap7Claymation: React.FC = () => (
  <ClaymationReelPlayer timeline={tap07Data} />
);

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="Tap7Claymation"
        component={Tap7Claymation}
        durationInFrames={tap07Data.totalFrames}
        fps={tap07Data.fps}
        width={tap07Data.width}
        height={tap07Data.height}
      />
    </>
  );
};
