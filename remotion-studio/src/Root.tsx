import React from "react";
import { Composition } from "remotion";
import bullBearTimeline from "./data/timeline-bull-bear.json";
import takashiClayTimeline from "./data/timeline-takashi-clay.json";
import tap8ClayTimeline from "./data/timeline-tap8-clay.json";
import fomoTimeline from "./data/timeline.json";
import { BullBearTrading } from "./BullBearTrading";
import { TakashiClaymation } from "./TakashiClaymation";
import { Tap8Claymation } from "./Tap8Claymation";
import { TradingFomoDemo } from "./TradingFomoDemo";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="Tap8Claymation"
        component={Tap8Claymation}
        durationInFrames={tap8ClayTimeline.totalFrames}
        fps={tap8ClayTimeline.fps}
        width={tap8ClayTimeline.width}
        height={tap8ClayTimeline.height}
      />
      <Composition
        id="TakashiClaymation"
        component={TakashiClaymation}
        durationInFrames={takashiClayTimeline.totalFrames}
        fps={takashiClayTimeline.fps}
        width={takashiClayTimeline.width}
        height={takashiClayTimeline.height}
      />
      <Composition
        id="BullBearTrading"
        component={BullBearTrading}
        durationInFrames={bullBearTimeline.totalFrames}
        fps={bullBearTimeline.fps}
        width={bullBearTimeline.width}
        height={bullBearTimeline.height}
      />
      <Composition
        id="TradingFomoDemo"
        component={TradingFomoDemo}
        durationInFrames={fomoTimeline.totalFrames}
        fps={fomoTimeline.fps}
        width={fomoTimeline.width}
        height={fomoTimeline.height}
      />
    </>
  );
};
