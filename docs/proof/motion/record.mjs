// Records short WebM clips of the Glass UI's motion (docs/design/motion.md), in demo mode.
//   CACHE_ONLY=1 PORT=8811 APP_PORT=5211 npm run dev     # then:
//   node docs/proof/motion/record.mjs [scene…]          # URL (default http://localhost:5211), OUT (default docs/proof/motion), TAG (before|after)
//   SLOW=3000 node docs/proof/motion/record.mjs draw    # every POST /api/* answers 3 s later, so the loaders show
//   REDUCED=1 node docs/proof/motion/record.mjs draw     # the same with prefers-reduced-motion
// Scenes: draw (start → F13 draws → it arrives), nav (the three screens with the dots and ←/→), edit (a chip edit:
// redraw + pattern rebuild), pattern (size change: pieces fly), studio (3D arranging and sewing), pack (factory pack
// tab), voice (push-to-talk with a fake mic), copilot (plan card), buttons (hover/press/focus).
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const URL = process.env.URL ?? "http://localhost:5211";
const OUT = process.env.OUT ?? "docs/proof/motion";
const TAG = process.env.TAG ?? "after";
const REDUCED = process.env.REDUCED === "1";
const SLOW = Number(process.env.SLOW ?? 0);   // ms added to every POST /api/* (the demo cache answers at once; loaders need time to show)
const W = 1440, H = 900;
const scenes = process.argv.slice(2).length ? process.argv.slice(2) : ["intro", "draw", "nav", "edit", "comment", "redraw", "repaint", "pattern", "fabric", "studio", "pack", "voice", "copilot", "buttons"];

const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function settle(page, ms = 120_000) {
  await wait(300);
  await page.waitForFunction(() => {
    const s = window.__store?.getState();
    const a = window.__agent?.state();
    return s && !s.busy.sketch && !s.busy.spec && !document.querySelector(".sk-progress") && (!a || (!a.busy && !a.queue.length));
  }, null, { timeout: ms });
}

async function fresh(page, card = "Oxford shirt") {
  await page.goto(`${URL}/`);
  await page.waitForFunction(() => !!window.__store);
  await page.evaluate(() => localStorage.clear());
  await page.locator(".gl-card", { hasText: card }).click();
  await settle(page);
}

const SCENES = {
  async draw(page) {
    await page.goto(`${URL}/`); await page.waitForFunction(() => !!window.__store);
    await page.evaluate(() => localStorage.clear());
    await wait(900);
    await page.locator(".gl-card", { hasText: "Wrap dress" }).hover(); await wait(500);
    await page.locator(".gl-card", { hasText: "Wrap dress" }).click();
    await settle(page); await wait(2600);
  },
  async intro(page) {
    await page.goto(`${URL}/?intro`); await page.waitForSelector(".mo-intro");
    await wait(3000);
    // the cursor runs along the letters: they rise and the light follows the outlines
    for (let i = 0; i <= 40; i++) { await page.mouse.move(360 + i * 18, 430 + Math.sin(i / 4) * 30); await wait(45); }
    await wait(500);
    await page.mouse.click(720, 700); await wait(1600);
  },
  async nav(page) {
    await fresh(page); await wait(800);
    for (const label of ["Design & pattern", "3D studio"]) { await page.locator(".gl-dots").getByRole("button", { name: label, exact: true }).click(); await wait(1600); }
    await page.mouse.click(W / 2, 20); await wait(200);
    await page.keyboard.press("ArrowLeft"); await wait(1400);
    await page.keyboard.press("ArrowLeft"); await wait(1400);
  },
  async edit(page) {
    await fresh(page); await wait(800);
    await page.locator(".gl-chip").first().click();
    await settle(page); await wait(2400);
    await page.locator(".gl-dots").getByRole("button", { name: "Design & pattern", exact: true }).click(); await wait(1500);
  },
  async comment(page) {
    await fresh(page); await wait(600);
    await page.getByRole("button", { name: "Comment", exact: true }).click(); await wait(300);
    const box = await page.evaluate(() => {
      const ids = window.__store.getState().sketch?.parts?.collar ?? [];
      const r = ids.map((id) => document.querySelector(`.sk-host svg #${CSS.escape(id)}`)?.getBoundingClientRect()).filter(Boolean).sort((a, b) => b.width * b.height - a.width * a.height)[0];
      return r ? { x: r.left + r.width / 2, y: r.top + r.height * 0.4 } : null;
    });
    await page.mouse.click(box.x, box.y); await wait(500);
    await page.fill("#vr-text", "Points a little longer"); await wait(300);
    await page.press("#vr-text", "Enter");
    await page.waitForSelector(".vr-compare", { timeout: 120_000 }).catch(() => {});
    await wait(1200);
    await page.getByRole("button", { name: "Close compare" }).click().catch(() => {}); await wait(2500);
  },
  async redraw(page) {
    await fresh(page, "Wrap dress"); await wait(800);
    await page.fill("#gl-reply", "make it maxi length"); await wait(200);
    await page.press("#gl-reply", "Enter");
    await settle(page, 180_000).catch(() => {}); await wait(2500);
    await page.locator('[data-agent="undo"]').click(); await wait(2500);
  },
  async repaint(page) {
    await fresh(page); await wait(800);
    await page.locator(".gl-chip", { hasText: "make the collar black" }).click();
    await settle(page); await wait(2200);
    await page.locator('[data-agent="undo"]').click(); await wait(2200);
  },
  async pattern(page) {
    await fresh(page);
    await page.locator(".gl-dots").getByRole("button", { name: "Design & pattern", exact: true }).click();
    await page.waitForSelector("g.pe-piece"); await wait(1200);
    for (const z of ["XL", "S", "M"]) { await page.locator('.gl-pat [role="group"][aria-label="Size"] button', { hasText: new RegExp(`^${z}$`) }).click(); await settle(page); await wait(1300); }
    await page.locator("g.pe-piece").first().click(); await wait(1200);
  },
  async fabric(page) {
    await fresh(page);
    await page.locator(".gl-dots").getByRole("button", { name: "Design & pattern", exact: true }).click();
    await page.waitForSelector("g.pe-piece"); await wait(1500);
    await page.locator(".gl-pat .pe-bar button", { hasText: /^On fabric$/ }).click(); await wait(2200);
    await page.locator(".gl-pat .pe-bar button", { hasText: /^Pieces$/ }).click(); await wait(2200);
  },
  async studio(page) {
    await fresh(page);
    await page.locator(".gl-dots").getByRole("button", { name: "3D studio", exact: true }).click();
    await wait(9000);
  },
  async pack(page, ctx) {
    await fresh(page);
    const popped = ctx.waitForEvent("page");
    await page.locator('[data-agent="pack"]').click();
    const tab = await popped;
    await tab.waitForSelector(".pack-doc:not(.pack-wait)", { timeout: 90_000 }).catch(() => {});
    await wait(3000);
    await tab.mouse.wheel(0, 1400); await wait(1200);
    await tab.close();
    const v = tab.video();
    if (v) { await v.saveAs(path.join(OUT, `${TAG}-pack-tab${REDUCED ? "-reduced" : ""}.webm`)); await v.delete(); }
  },
  async voice(page) {
    await fresh(page); await wait(600);
    const orb = page.locator('[data-agent="orb"]').first();
    const b = await orb.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down(); await wait(2600); await page.mouse.up();
    await wait(3000);
  },
  async copilot(page) {
    await fresh(page); await wait(600);
    await page.fill("#gl-reply", "make it navy and show me the pattern");
    await page.press("#gl-reply", "Enter");
    await settle(page, 180_000).catch(() => {}); await wait(3000);
  },
  async buttons(page) {
    await fresh(page); await wait(600);
    const cta = page.locator(".gl-cta", { hasText: "Continue to pattern" });
    await cta.hover(); await wait(700);
    for (const c of await page.locator(".gl-chip").all()) { await c.hover(); await wait(350); }
    await page.locator(".gl-seg .gl-btn", { hasText: "Comment" }).hover(); await wait(300);
    await page.mouse.down(); await wait(250); await page.mouse.up(); await wait(500);
    await page.keyboard.press("Escape");
    await page.mouse.click(W / 2, 20);
    for (let i = 0; i < 6; i++) { await page.keyboard.press("Tab"); await wait(320); }
    await cta.hover(); await page.mouse.down(); await wait(220); await page.mouse.up();
    await wait(1600);
  },
};

fs.mkdirSync(OUT, { recursive: true });
for (const name of scenes) {
  const dir = path.join(OUT, ".tmp");
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, reducedMotion: REDUCED ? "reduce" : "no-preference",
    recordVideo: { dir, size: { width: W / 2, height: H / 2 } } });
  if (SLOW) await ctx.route("**/api/**", async (r) => { if (r.request().method() === "POST") await wait(SLOW); await r.continue(); });
  const page = await ctx.newPage();
  const t0 = Date.now();
  try { await SCENES[name](page, ctx); } catch (e) { console.warn(`${name}: ${e.message.split("\n")[0]}`); }
  const video = page.video();
  await ctx.close();
  const file = path.join(OUT, `${TAG}-${name}${REDUCED ? "-reduced" : ""}.webm`);
  if (video) { await video.saveAs(file); await video.delete(); }
  console.log(`${file} · ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
fs.rmSync(path.join(OUT, ".tmp"), { recursive: true, force: true });
await browser.close();
