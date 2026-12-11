const fs = require("node:fs");
const { Config } = require("@remotion/cli/config");

Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);
Config.setPixelFormat("yuv420p");

const macChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
if (process.platform === "darwin" && fs.existsSync(macChrome)) {
  Config.setBrowserExecutable(macChrome);
}
