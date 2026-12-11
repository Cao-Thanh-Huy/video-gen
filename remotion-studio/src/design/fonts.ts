import { continueRender, delayRender, staticFile } from "remotion";

let fontsLoaded = false;

export const loadStudioFonts = () => {
  if (fontsLoaded || typeof window === "undefined") {
    return;
  }
  fontsLoaded = true;
  const handle = delayRender("Loading local Vietnamese fonts");

  const faces = [
    new FontFace("BeVietnamPro", `url(${staticFile("fonts/BeVietnamPro-SemiBold.ttf")}) format("truetype")`, {
      weight: "600",
      style: "normal",
    }),
    new FontFace("BeVietnamPro", `url(${staticFile("fonts/BeVietnamPro-Bold.ttf")}) format("truetype")`, {
      weight: "700",
      style: "normal",
    }),
    new FontFace("PlaypenSans", `url(${staticFile("fonts/PlaypenSans.ttf")}) format("truetype")`, {
      weight: "600",
      style: "normal",
    }),
  ];

  Promise.all(faces.map((f) => f.load().then((loaded) => document.fonts.add(loaded))))
    .then(() => continueRender(handle))
    .catch((err) => {
      console.warn("Font loading fallback:", err);
      continueRender(handle);
    });
};
