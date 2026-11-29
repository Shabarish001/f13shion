// Loaded before the demo check by demo-video.mjs: the same Playwright, but every browser it opens films itself in
// Full HD, shows a pointer, moves at a human pace and holds each step's result on screen (the check takes its
// screenshot there).
const pw = require(process.env.QA_PLAYWRIGHT);

const SIZE = { width: 1920, height: 1080 };
const HOLD_MS = Number(process.env.QA_HOLD_MS || 2500);
const GPU = process.platform === "darwin" ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
  : process.platform === "win32" ? ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] : [];

// headless films have no mouse pointer: draw one, and a ring where it clicks
const POINTER = () => {
  addEventListener("DOMContentLoaded", () => {
    const dot = document.createElement("div");
    dot.style.cssText = "position:fixed;left:-40px;top:-40px;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:rgba(229,57,53,.75);border:2px solid #fff;pointer-events:none;z-index:2147483647;transition:left .18s ease-out,top .18s ease-out,transform .15s";
    document.documentElement.appendChild(dot);
    addEventListener("mousemove", (e) => { dot.style.left = `${e.clientX}px`; dot.style.top = `${e.clientY}px`; }, true);
    addEventListener("mousedown", () => { dot.style.transform = "scale(2.2)"; setTimeout(() => { dot.style.transform = ""; }, 220); }, true);
  });
};

const launch = pw.chromium.launch.bind(pw.chromium);
pw.chromium.launch = async (options = {}) => {
  const browser = await launch({ channel: "chromium", ...options, slowMo: 150, args: [...(options.args ?? []), ...GPU] });
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (o = {}) => {
    const context = await newContext({ ...o, viewport: SIZE, recordVideo: { dir: process.env.QA_VIDEO_DIR, size: SIZE } });
    await context.addInitScript(POINTER);
    context.on("page", (page) => {
      const shot = page.screenshot.bind(page);
      page.screenshot = async (s) => { await page.waitForTimeout(HOLD_MS).catch(() => {}); return shot(s); };
    });
    return context;
  };
  return browser;
};
