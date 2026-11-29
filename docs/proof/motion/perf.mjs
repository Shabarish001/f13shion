// Performance of the motion (docs/design/motion.md): long tasks (> 50 ms) and frame times while things animate,
// with normal motion and with prefers-reduced-motion (the difference is what the animations cost).
//   CACHE_ONLY=1 PORT=8811 APP_PORT=5211 npm run dev; node docs/proof/motion/perf.mjs   → docs/proof/motion/perf.json
import { createRequire } from "node:module";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const URL = process.env.URL ?? "http://localhost:5211";
const OUT = process.env.OUT ?? "docs/proof/motion/perf.json";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const PROBE = () => {
  window.__lt = [];
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push({ t: e.startTime, ms: e.duration }); }).observe({ type: "longtask", buffered: true });
  window.__fr = [];
  let last = performance.now();
  const f = (t) => { window.__fr.push({ t, dt: t - last }); last = t; requestAnimationFrame(f); };
  requestAnimationFrame(f);
};
const windowStats = (page, t0, t1) => page.evaluate(([a, b]) => {
  const lt = window.__lt.filter((e) => e.t >= a && e.t <= b);
  const dts = window.__fr.filter((e) => e.t >= a && e.t <= b).map((e) => e.dt).sort((x, y) => x - y);
  const q = (p) => dts.length ? +dts[Math.min(dts.length - 1, Math.floor(p * dts.length))].toFixed(1) : null;
  return { ms: Math.round(b - a), longTasks: lt.length, longestTask: lt.length ? Math.round(Math.max(...lt.map((e) => e.ms))) : 0,
    frames: dts.length, frameP50: q(0.5), frameP95: q(0.95), over50: dts.filter((d) => d > 50).length };
}, [t0, t1]);
const now = (page) => page.evaluate(() => performance.now());

async function settle(page) {
  await wait(300);
  await page.waitForFunction(() => { const s = window.__store?.getState(); return s && !s.busy.sketch && !s.busy.spec; }, null, { timeout: 120_000 });
}

async function run(reduced) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: reduced ? "reduce" : "no-preference" });
  await ctx.route("**/api/**", async (r) => { if (r.request().method() === "POST" && /draw|sketch/.test(r.request().url())) await wait(2500); await r.continue(); });
  await ctx.addInitScript(PROBE);
  const page = await ctx.newPage();
  const out = {};
  await page.goto(`${URL}/`); await page.waitForFunction(() => !!window.__store);
  await page.evaluate(() => localStorage.clear());
  await wait(800);
  // 1. F13 drawing (pen trace + chip) and the drawing arriving (parts draw in)
  let t0 = await now(page);
  await page.locator(".gl-card", { hasText: "Oxford shirt" }).click();
  await page.waitForFunction(() => !!window.__store.getState().sketch);
  let t1 = await now(page);
  out.drawing = await windowStats(page, t0 + 500, t1);
  await wait(1600);
  out.drawIn = await windowStats(page, t1, await now(page));
  await settle(page); await wait(1000);
  // 2. screen transitions (the screens' own mount is included; compare with reduced motion)
  const tab = (name) => page.locator(".gl-dots").getByRole("button", { name, exact: true }).click();
  t0 = await now(page); await tab("Design & pattern"); await page.waitForSelector("g.pe-piece"); await wait(800);
  out.toPattern = await windowStats(page, t0, await now(page));
  // 3. pattern rebuild: pieces travel and morph
  t0 = await now(page);
  await page.locator('.gl-pat [role="group"][aria-label="Size"] button', { hasText: /^XL$/ }).click(); await settle(page); await wait(900);
  out.patternMorph = await windowStats(page, t0, await now(page));
  t0 = await now(page); await tab("Sketch"); await wait(900);
  out.toSketch = await windowStats(page, t0, await now(page));
  // 4. the 3D studio: frames while the cloth settles, with the progress line running
  await tab("3D studio"); await page.waitForSelector(".gl-3d canvas"); await wait(1500);
  t0 = await now(page); await wait(6000);
  out.studio = await windowStats(page, t0, await now(page));
  await browser.close();
  return out;
}

const result = { at: new Date().toISOString(), url: URL, note: "headless Chromium, software GL (the Waves shader is replaced by its static gradient); 2.5 s added to drawing requests",
  normal: await run(false), reduced: await run(true) };
fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
