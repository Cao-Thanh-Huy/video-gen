const fs = require("node:fs");
const { Config } = require("@remotion/cli/config");

Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);
Config.setPixelFormat("yuv420p");

const macChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const winChromeCandidates = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
];
if (process.platform === "darwin" && fs.existsSync(macChrome)) {
  Config.setBrowserExecutable(macChrome);
} else if (process.platform === "win32") {
  const winChrome = winChromeCandidates.find((p) => fs.existsSync(p));
  if (winChrome) {
    Config.setBrowserExecutable(winChrome);
  }
}
