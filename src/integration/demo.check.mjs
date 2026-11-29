// The demo, end to end, with the internet OFF (docs/demo-script.md is the same script for people).
//   npm run check:demo                 # starts its own server + app in demo mode, network blocked, and runs the script
//   DEMO_ONLINE=1 npm run check:demo   # same steps live (F13 + Gemini allowed), to warm cache/ after a change
//   DEMO_URL=http://localhost:5173 npm run check:demo   # run against an app that is already up (you set its mode)
// Offline means: CACHE_ONLY=1, the server's HTTPS_PROXY points at a dead port (every outbound call fails at once),
// and the browser may only talk to localhost. A step that needs the internet fails, with its error shown.
// Env: OUT (screenshot folder, default the system temp dir), PORT / APP_PORT (default 8797 / 5197).
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const ONLINE = process.env.DEMO_ONLINE === "1";
const OUT = process.env.OUT ?? os.tmpdir();
const API_PORT = process.env.PORT ?? "8797";
const APP_PORT = process.env.APP_PORT ?? "5197";
const URL = process.env.DEMO_URL ?? `http://localhost:${APP_PORT}`;
const DEAD = "http://127.0.0.1:9";   // nothing listens here: the offline "internet"

const OXFORD = "Light blue oxford shirt, button-down collar, chest pocket";
const DRESS = "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves";
const HOODIE = "Grauer Hoodie mit Kängurutasche und Kordelzug";
const SKIRT = "Navy pleated school skirt";

// ---------- servers ----------
const kids = [];
function start(cmd, args, env) {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  const tag = args.includes("vite") ? "app" : "server";
  p.stdout.on("data", (d) => { if (process.env.VERBOSE) process.stdout.write(`[${tag}] ${d}`); });
  p.stderr.on("data", (d) => { if (process.env.VERBOSE) process.stderr.write(`[${tag}] ${d}`); });
  kids.push(p);
  return p;
}
const stopAll = () => { for (const k of kids) k.kill("SIGTERM"); };
process.on("exit", stopAll);

async function waitFor(url, ms = 60_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(url); if (r.ok) return r; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`${url} did not come up in ${ms / 1000} s`);
}

/** A previous run may still be shutting down: wait until nothing answers on the port. */
async function waitFree(port, ms = 20_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(1000) }); } catch { return; }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`port ${port} is still in use (another check:demo or dev server?). Stop it, or set PORT / APP_PORT.`);
}

if (!process.env.DEMO_URL) {
  await waitFree(API_PORT);
  await waitFree(APP_PORT);
  const net = ONLINE ? {} : { HTTPS_PROXY: DEAD, HTTP_PROXY: DEAD, https_proxy: DEAD, http_proxy: DEAD, NO_PROXY: "localhost,127.0.0.1" };
  start(process.execPath, ["--import", "tsx", "--env-file-if-exists=.env", "server/index.ts"], {
    PORT: API_PORT, CACHE_ONLY: ONLINE ? "0" : "1", NODE_USE_ENV_PROXY: "1", NODE_NO_WARNINGS: "1", ...net,
  });
  start(process.execPath, ["node_modules/vite/bin/vite.js", "--port", APP_PORT, "--strictPort", "--bypass-lock"], { PORT: API_PORT, APP_PORT });
  await waitFor(`http://localhost:${API_PORT}/api/health`);
  await waitFor(URL);
}

// ---------- the run ----------
const health = await (await fetch(`${URL}/api/health`)).json();
console.log(`demo check · ${ONLINE ? "ONLINE (warming)" : "OFFLINE"} · cacheOnly=${health.cacheOnly} · commit ${health.commit} · ${URL}`);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
if (!ONLINE) {
  // The browser may only reach the app itself: no fonts, CDNs or APIs from outside.
  await ctx.route("**/*", (r) => (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(r.request().url()) ? r.continue() : r.abort("internetdisconnected")));
}
const page = await ctx.newPage();
const pageErrors = [];
const consoleErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::ERR_FAILED/.test(m.text())) consoleErrors.push(m.text()); });

let failed = 0, n = 0;
const ok = (cond, what) => { n++; console.log(`${cond ? "PASS" : "FAIL"} ${String(n).padStart(2)} ${what}`); if (!cond) failed++; return cond; };
const shot = (name) => page.screenshot({ path: path.join(OUT, `demo-${String(n).padStart(2, "0")}-${name}.png`) }).catch(() => {});
const S = () => page.evaluate(() => {
  const s = window.__store.getState();
  return { busy: s.busy, error: s.error, size: s.measurements.size, spec: s.spec, history: s.history.length,
    graphics: s.pieces.reduce((n, p) => n + p.graphics.length, 0), sketch: !!s.sketch?.svg, request: s.sketch?.request ?? "", selected: s.selectedPieceId };
});
const appError = () => page.$eval(".gl-error", (e) => e.innerText.replace(/×$/, "").trim()).catch(() => null);

/** Wait until the design and any edit are finished (store idle, no working toast, no sketch progress). */
async function settle(ms = 180_000) {
  await page.waitForTimeout(500);
  await page.waitForFunction(() => {
    const s = window.__store?.getState();
    // the co-pilot (src/agent): no plan running, nothing queued, no card still "Planning"
    const a = window.__agent?.state(), p = a?.plans.at(-1);
    const planning = !!p && p.status === "running" && !p.steps.length && !p.answer;
    return s && !s.busy.sketch && !s.busy.spec && !document.querySelector(".edit-toast--working") && !document.querySelector(".sk-progress") &&
      (!a || (!a.busy && !a.queue.length && !planning));
  }, null, { timeout: ms });
  await page.waitForTimeout(400);
}
const lastToast = () => page.$$eval(".edit-toast", (ts) => ts.at(-1)?.innerText.replace(/\s+/g, " ").replace(/ ×$/, "") ?? "").catch(() => "");

async function design(brief, cardName) {
  await page.goto(`${URL}/`);
  await page.waitForFunction(() => !!window.__store, null, { timeout: 30_000 });
  const t0 = Date.now();
  await page.locator(".gl-card", { hasText: cardName }).click();
  await settle();
  const s = await S();
  const err = await appError();
  ok(s.sketch && !err && !s.error, `design "${cardName}" drawn in ${((Date.now() - t0) / 1000).toFixed(1)} s${err ? ` · error: ${err}` : ""}${s.error ? ` · ${s.error}` : ""}`);
  await shot(cardName.replace(/\W+/g, "-").toLowerCase());
  return s;
}

/** The chips and the comment pins live on the sketch; the co-pilot may have moved to the screen of its last step. */
async function toSketch() {
  if (await page.evaluate(() => location.pathname === "/sketch")) return;
  await page.locator('[data-agent="tab-sketch"]').click();
  await page.waitForFunction(() => location.pathname === "/sketch");
  await page.waitForTimeout(400);
}

async function chip(text, check) {
  await toSketch();
  const before = await S();
  const t0 = Date.now();
  await page.locator(".gl-chip", { hasText: text }).first().click();
  await settle();
  const after = await S();
  const toast = await lastToast();
  const err = (await appError()) ?? after.error;
  const good = !err && !/error/i.test(await page.$$eval(".edit-toast", (ts) => ts.at(-1)?.className ?? "").catch(() => "")) && check(before, after);
  ok(good, `chip "${text}" (${((Date.now() - t0) / 1000).toFixed(1)} s) · ${toast}${err ? ` · error: ${err}` : ""}`);
  await shot(text.replace(/\W+/g, "-").toLowerCase());
}

const near = (hex, rgb) => {
  const h = (hex ?? "#000000").replace("#", "");
  const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return Math.hypot(c[0] - rgb[0], c[1] - rgb[1], c[2] - rgb[2]) < 110;
};

async function comment(part, text) {
  await toSketch();
  const t0 = Date.now();
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  const box = await page.evaluate((part) => {
    const ids = window.__store.getState().sketch?.parts?.[part.toLowerCase()] ?? [];
    const rs = ids.map((id) => document.querySelector(`.sk-host svg #${CSS.escape(id)}`)?.getBoundingClientRect()).filter(Boolean);
    const r = rs.sort((a, b) => b.width * b.height - a.width * a.height)[0];
    return r ? { x: r.left + r.width / 2, y: r.top + r.height * 0.4 } : null;
  }, part);
  if (!ok(!!box, `comment mode: ${part} found on the drawing`)) return;
  await page.mouse.click(box.x, box.y);
  await page.fill("#vr-text", text);
  await page.press("#vr-text", "Enter");
  let compared = false;
  try { await page.waitForSelector(".vr-compare", { timeout: 240_000 }); compared = true; } catch { /* shown below */ }
  await settle();
  const err = (await appError()) ?? (await S()).error;
  ok(compared && !err, `comment on ${part} "${text}" → V2 next to V1 in ${((Date.now() - t0) / 1000).toFixed(1)} s${err ? ` · error: ${err}` : ""}`);
  await shot(`comment-${part}`);
  await page.getByRole("button", { name: "Comment", exact: true }).click().catch(() => {});   // leave comment mode
}

// The screens are the page dots at the bottom centre (no labels; each dot is named for screen readers).
const tab = (label) => page.locator(".gl-dots").getByRole("button", { name: label, exact: true }).click();

/** Where to type to the co-pilot on this screen: the sketch's reply box, the docked ask box, or (3D studio) the
 *  floating Assistant, opened from its orb if folded. */
async function askBox() {
  for (const sel of ["#gl-reply", "#gl-ask"]) if (await page.locator(sel).count()) return sel;
  if (!(await page.locator("#fc-text").count())) await page.getByRole("button", { name: "Open the chat" }).click().catch(() => {});
  await page.waitForSelector("#fc-text", { timeout: 10_000 }).catch(() => {});
  return "#fc-text";
}

/** Type a line to the co-pilot (src/agent) and wait for its plan: the card's steps, the screen, the store. */
const planOf = () => page.evaluate(() => {
  const p = window.__agent?.state().plans.at(-1);
  return p && { title: p.title, status: p.status, sentence: p.sentence, answer: typeof p.answer === "string" ? p.answer : JSON.stringify(p.answer ?? ""), steps: p.steps.map((x) => ({ label: x.label, status: x.status, note: x.note ?? "" })) };
});
async function copilot(text, check, { popup = false } = {}) {
  const t0 = Date.now();
  const box = await askBox();
  await page.fill(box, text);
  const popped = popup ? ctx.waitForEvent("page", { timeout: 30_000 }).catch(() => null) : null;
  await page.press(box, "Enter");
  let plan = null, err = null;
  try {
    await page.waitForFunction((t) => window.__agent?.state().plans.some((p) => p.title === `“${t}”` && (p.steps.length || p.answer)), text, { timeout: 30_000 });
    await page.waitForFunction(() => !window.__agent.state().busy, null, { timeout: 120_000 });
    if (popup) await page.waitForFunction(() => window.__agent.state().plans.at(-1)?.status !== "running", null, { timeout: 300_000 });
    plan = await planOf();
  } catch (e) { err = String(e).slice(0, 160); }
  const s = await S();
  const path = await page.evaluate(() => location.pathname);
  const tabPage = popped ? await popped : null;
  const good = !err && plan && plan.steps.every((x) => x.status === "done") && check({ plan, s, path, tab: tabPage });
  ok(good, `co-pilot "${text}" (${((Date.now() - t0) / 1000).toFixed(1)} s) · “${plan?.sentence ?? ""}” · ${plan?.steps.map((x) => `${x.status === "done" ? "✓" : x.status} ${x.label}${x.note ? ` (${x.note})` : ""}`).join(" → ") ?? ""} · on ${path}${err ? ` · ${err}` : ""}`);
  await shot(`copilot-${text.replace(/\W+/g, "-").toLowerCase().slice(0, 30)}`);
  if (tabPage) { await tabPage.screenshot({ path: path_join(OUT, "demo-copilot-pack-tr.png") }).catch(() => {}); await tabPage.close(); }
}
const path_join = (...a) => path.join(...a);

/** A new design typed on the start page (not a card). */
async function typedDesign(brief) {
  await page.goto(`${URL}/`);
  await page.waitForFunction(() => !!window.__store, null, { timeout: 30_000 });
  const t0 = Date.now();
  await page.fill("#gl-brief", brief);
  await page.press("#gl-brief", "Enter");
  await page.waitForFunction((b) => window.__store.getState().brief === b && !!window.__store.getState().sketch?.svg, brief, { timeout: 180_000 }).catch(() => {});
  await settle();
  const s = await S(), err = await appError();
  ok(s.sketch && !err && !s.error, `design "${brief}" typed and drawn in ${((Date.now() - t0) / 1000).toFixed(1)} s${err ? ` · error: ${err}` : ""}${s.error ? ` · ${s.error}` : ""}`);
  await shot(brief.replace(/\W+/g, "-").toLowerCase());
}

/** Spec paths that differ (the same rule as specDiff in src/voice/surgical.ts). */
function specPaths(a, b) {
  const out = [];
  for (const k of ["garment", "collar", "pocket", "cuff", "sleeve", "fit", "fabric"]) if (a[k] !== b[k]) out.push(k);
  for (const g of ["features", "colors"]) for (const k of new Set([...Object.keys(a[g]), ...Object.keys(b[g])])) if (a[g][k] !== b[g][k]) out.push(`${g}.${k}`);
  return out;
}

/** An edit typed to the co-pilot that must change exactly `specRe` in the spec and `piecesRe` in the pattern. */
async function surgical(text, check, specRe, piecesRe) {
  const before = await S();
  const v0 = await page.evaluate(() => window.__store.getState().version);
  const t0 = Date.now();
  const box = await askBox();
  await page.fill(box, text);
  await page.press(box, "Enter");
  await page.waitForTimeout(800);
  await settle(300_000);
  const after = await S();
  const changed = await page.evaluate((v0) => { const s = window.__store.getState(); return s.version > v0 ? s.changedPieceIds : []; }, v0);
  const diff = specPaths(before.spec, after.spec);
  const err = (await appError()) ?? after.error;
  const extraSpec = diff.filter((p) => !specRe.test(p)), extraPieces = changed.filter((id) => !piecesRe.test(id));
  const good = !err && check(after) && diff.some((p) => specRe.test(p)) && !extraSpec.length && changed.length > 0 && !extraPieces.length;
  ok(good, `fidelity "${text}" (${((Date.now() - t0) / 1000).toFixed(1)} s) · spec ${diff.join(", ") || "-"} · pieces ${changed.join(", ") || "-"}${extraSpec.length || extraPieces.length ? ` · NOT ASKED: ${[...extraSpec, ...extraPieces].join(", ")}` : ""}${err ? ` · error: ${err}` : ""}`);
  await shot(`fidelity-${text.replace(/\W+/g, "-").toLowerCase()}`);
}

try {
  // 1. Oxford shirt and the edit chips
  await design(OXFORD, "Oxford shirt");
  await chip("make the sleeves red and size L", (b, a) => near(a.spec.colors.sleeve, [200, 30, 40]));
  await chip("make the collar black", (b, a) => near(a.spec.colors.collar, [20, 20, 20]));
  await chip("put a bee on the chest", (b, a) => a.graphics === b.graphics + 1);
  await chip("add stripes in navy", (b, a) => Object.keys(a.spec.prints).length > 0);
  await chip("undo that", (b, a) => Object.keys(a.spec.prints).length === 0 && a.history === b.history - 1);

  // 1a. Region select + graphic size (src/region): box over the left chest -> "put the logo here" -> "8 cm wide" -> drag a corner
  {
    const G = () => page.evaluate(() => window.__store.getState().pieces.flatMap((p) => p.graphics.map((g) => ({ piece: p.id, id: g.id, x: g.x, y: g.y, w: g.widthCm }))));
    const before = await G();
    await page.getByRole("button", { name: "Region", exact: true }).click();
    const pk = await page.evaluate(() => {
      const ids = window.__store.getState().sketch?.parts?.pocket ?? [];
      const r = ids.map((id) => document.querySelector(`.sk-host svg #${CSS.escape(id)}`)?.getBoundingClientRect()).find((q) => q && q.width);
      return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
    });
    if (ok(!!pk, "region: the chest pocket is on the drawing (to aim the box above it)")) {
      await page.mouse.move(pk.x + 5, pk.y - 80); await page.mouse.down();
      await page.mouse.move(pk.x + pk.w - 5, pk.y - 8, { steps: 6 }); await page.mouse.up();
      const draft = await page.evaluate(() => window.__region.state().draft);
      const t0 = Date.now();
      await page.fill("#rg-text", "put the logo here");
      await page.press("#rg-text", "Enter");
      await settle();
      const after = await G();
      const logo = after.find((g) => !before.some((b) => b.id === g.id));
      const err = (await appError()) ?? (await S()).error;
      ok(!!draft && draft.pieceId === "front_left" && !!logo && logo.piece === "front_left" && Math.abs(logo.x - draft.x) < 4 && Math.abs(logo.y - draft.y) < 4 && !err,
        `region: box over the ${draft?.where} (${draft?.widthCm} × ${draft?.heightCm} cm) + "put the logo here" → logo ${logo?.w} cm at (${logo?.x}, ${logo?.y}) on ${logo?.piece} in ${((Date.now() - t0) / 1000).toFixed(1)} s${err ? ` · error: ${err}` : ""}`);
      await shot("region-logo");
      await copilot("8 cm wide", ({ plan }) => /8 cm/.test(plan.steps[0]?.note ?? ""));
      const w8 = (await G()).find((g) => g.id === logo?.id);
      ok(w8?.w === 8, `graphic: "8 cm wide" → the logo is ${w8?.w} cm wide on the pattern piece`);
      // drag a corner on the sketch: the pattern piece's graphic takes the new size
      await page.locator(`[data-testid="graphic-hit"][data-graphic="${logo?.id}"]`).click().catch(() => {});
      const se = await page.locator(".rg-handle--se").boundingBox().catch(() => null);
      if (se) { await page.mouse.move(se.x + 6, se.y + 6); await page.mouse.down(); await page.mouse.move(se.x + 20, se.y + 20, { steps: 5 }); await page.mouse.up(); }
      await page.waitForTimeout(500);
      const dragged = (await G()).find((g) => g.id === logo?.id);
      const label = await page.locator(".rg-size").innerText().catch(() => "");
      ok(!!se && !!dragged && dragged.w > 8.5 && label.includes(`${dragged.w.toFixed(1)} cm`), `graphic: dragging a corner → ${dragged?.w} cm on the piece, the sketch says "${label}"`);
      await shot("region-drag");
      await page.keyboard.press("Escape");
    }
  }

  // 1b. Part link: click the collar on the drawing -> the collar piece is selected (pattern and 3D follow)
  {
    const pt = await page.evaluate(() => {
      const gs = [...document.querySelectorAll('.sk-host g[data-part="collar"]')].map((g) => g.getBoundingClientRect()).filter((r) => r.width * r.height > 0);
      const r = gs.sort((a, b) => b.width * b.height - a.width * a.height)[0];
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    });
    if (ok(!!pt, "part link: the collar is a clickable part of the drawing")) {
      await page.mouse.click(pt.x, pt.y);
      await page.waitForTimeout(600);
      const sel = (await S()).selected;
      ok(/^collar/.test(sel ?? ""), `part link: clicking the collar selects the collar piece (${sel})`);
      await shot("part-link-collar");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
    }
  }

  // 2. Drawing <-> photo slider
  const slider = page.getByTestId("photo-slider");
  if (await slider.count()) {
    await slider.fill("100").catch(async () => { await slider.focus(); await page.keyboard.press("End"); });
    await page.waitForTimeout(2500);
    const psErr = await page.$eval(".ps-err", (e) => e.innerText).catch(() => null);
    ok(!psErr, `photo slider to 100% photo${psErr ? ` · ${psErr}` : ""}`);
    await shot("photo");
    await slider.fill("0").catch(() => {});
  } else ok(false, "photo slider is on the sketch screen");

  // 3. Versions by comment
  await comment("Collar", "Points a little longer");

  // 3b. The co-pilot drives the app (docs/critique/agent-pack.md): navigate, a three-step plan, the pack in Turkish
  await copilot("show me the pattern", ({ path }) => path === "/pattern");
  await copilot("make it size L and show me in 3D", ({ s, path, plan }) => s.size === "L" && path === "/studio" &&
    ["Size L", "Open 3D studio", "Simulate"].every((l) => plan.steps.some((x) => x.label === l)));
  await copilot("open the factory pack in Turkish", ({ tab, plan }) => !!tab && tab.url().includes("lang=tr") && /ready/.test(plan.steps[0]?.note ?? ""), { popup: true });

  // 4. Pattern: size L, click a piece
  await tab("Design & pattern");
  await page.waitForSelector("g.pe-piece", { timeout: 60_000 });
  await page.locator('[role="group"][aria-label="Size"] button', { hasText: /^L$/ }).click();
  await page.waitForTimeout(800);
  const piece = page.locator("g.pe-piece[tabindex='0']").first();
  const pieceName = await piece.getAttribute("aria-label");
  await piece.click({ force: true });
  await page.waitForTimeout(500);
  const sp = await S();
  ok(sp.size === "L" && !!sp.selected && !(await appError()), `pattern: size ${sp.size}, clicked "${pieceName}" → selected ${sp.selected}`);
  await shot("pattern");

  // 5. 3D studio
  await tab("3D studio");
  await page.waitForSelector(".gl-3d canvas", { timeout: 60_000 });
  await page.waitForTimeout(4000);
  ok(!(await appError()), `3D studio shows the garment${(await appError()) ? ` · ${await appError()}` : ""}`);
  await shot("studio");

  // 5b. Comment on the 3D sleeve (src/agent/comments3d.ts): Comment mode, click the sleeve on the garment, "make this
  // longer" -> a plan sets the sleeve 2 cm longer, the studio stays on screen, a numbered pin rides on the sleeve
  {
    const t0 = Date.now();
    const before = await page.evaluate(() => window.__store.getState().measurements.sleeve);
    await page.locator('[data-agent="comment-3d"]').click();
    let pt = null, opened = false;
    for (let i = 0; i < 3 && !opened; i++) {   // the cloth may still move a little between aiming and the click
      pt = await page.evaluate(() => window.__c3.pointOn("^sleeve$"));
      if (!pt) break;
      await page.mouse.click(pt.x, pt.y);
      opened = await page.waitForSelector("#c3-text", { timeout: 4_000 }).then(() => true, () => false);
      // the box opened on another piece (the click hit the body next to the sleeve): close it and aim again
      const on = opened ? await page.evaluate(() => window.__c3.state().draft?.pieceId ?? null) : null;
      if (opened && on && on !== pt.pieceId) {
        await page.keyboard.press("Escape");
        await page.waitForTimeout(300);
        opened = false;
      }
    }
    let msg = pt ? `clicked ${pt.pieceId}` : "no sleeve to click on the 3D garment";
    let good = false;
    if (pt && !opened) msg += " · the comment box didn't open";
    if (pt && opened) {
      await page.fill("#c3-text", "make this longer");
      await page.press("#c3-text", "Enter");
      try {
        await page.waitForFunction(() => window.__c3.state().items.at(-1)?.status !== "working", null, { timeout: 120_000 });
        await page.waitForTimeout(800);
        const r = await page.evaluate(() => ({ it: window.__c3.state().items.at(-1), sleeve: window.__store.getState().measurements.sleeve, path: location.pathname,
          pin: [...document.querySelectorAll(".c3-pin[data-pin]")].some((e) => e.style.display !== "none") }));
        good = r.it.status === "done" && r.it.kind === "measure" && Math.abs(r.sleeve - before - 2) < 0.01 && r.path === "/studio" && r.pin;
        msg += ` · “make this longer” → ${r.it.kind}: ${r.it.note ?? ""} (sleeve ${before} → ${r.sleeve} cm) · on ${r.path} · pin ${r.pin ? "on the cloth" : "missing"}`;
      } catch (e) { msg += ` · ${String(e).slice(0, 160)}`; }
    }
    ok(good, `comment on the 3D sleeve (${((Date.now() - t0) / 1000).toFixed(1)} s) · ${msg}`);
    await shot("comment-3d-sleeve");
    await page.locator('[data-agent="comment-3d"]').click().catch(() => {});   // leave comment mode
  }

  // 5c. Everything said shows as text (src/assistant/voiceTurn.ts): a spoken turn as Live transcribes it, in the floating
  // chat on the studio. The user's words greyed while they come, then a final "You" line; the agent's words as a
  // "Said" line. Dictation: the words so far stand in the text box while the mic is held.
  {
    if (!(await page.locator("#fc-text").count())) await page.getByRole("button", { name: "Open the chat" }).click().catch(() => {});
    await page.waitForSelector("#fc-text", { timeout: 10_000 }).catch(() => {});
    const box = "#fc-text";
    const step = async (fn) => { await page.evaluate(fn); await page.waitForTimeout(150); };
    const lines = () => page.$$eval(".as-log .as-line", (ls) => ls.map((l) => ({ cls: l.className, who: l.querySelector(".as-who")?.textContent, text: l.querySelector(".as-text")?.textContent })));
    await step(() => { window.__vt = window.__voiceTurn(); window.__vt.heardPart("What fabric "); });
    const interim1 = (await lines()).find((l) => /as-line--interim/.test(l.cls) && l.who === "You");
    await step(() => window.__vt.heardPart("is it?"));
    await step(() => window.__vt.saidPart("It's made of oxford "));
    const mid = await lines();
    await step(() => window.__vt.saidPart("fabric."));
    await step(() => window.__vt.complete());
    const done = await lines();
    const you = done.filter((l) => l.who === "You" && !/interim/.test(l.cls)).at(-1), said = done.filter((l) => l.who === "Said" && !/interim/.test(l.cls)).at(-1);
    const noInterim = !done.some((l) => /interim/.test(l.cls));
    await page.evaluate(() => window.__chat?.getState().setDraft("make the sleeves"));
    const draftShown = await page.$eval(box, (i) => i.value).catch(() => "");
    await page.evaluate(() => window.__chat?.getState().setDraft(null));
    const path = await page.evaluate(() => location.pathname);
    ok(!!interim1 && interim1.text?.trim() === "What fabric" && mid.some((l) => l.who === "You" && l.text === "What fabric is it?" && !/interim/.test(l.cls)) && mid.some((l) => l.who === "Said" && /interim/.test(l.cls))
      && you?.text === "What fabric is it?" && said?.text === "It's made of oxford fabric." && noInterim && draftShown === "make the sleeves" && path === "/studio",
      `voice turn as text in the chat on ${path}: interim “${interim1?.text ?? "—"}” → You “${you?.text ?? "—"}” · Said “${said?.text ?? "—"}” · dictation in the box “${draftShown}”`);
    await shot("voice-as-text");
  }

  // 6. Factory pack in Turkish (the header opens it in English; the factory's language is picked on the pack)
  const [packPage] = await Promise.all([ctx.waitForEvent("page", { timeout: 90_000 }), page.getByRole("button", { name: "Factory pack" }).click()]);
  let t0 = Date.now();
  let packOk = false, packMsg = "";
  try {
    // On a busy machine the dev server takes long to serve a new page, and a first-time reload can drop the pick:
    // wait for the new address (not for every module), and pick again if it never came.
    for (let i = 0; i < 3 && !/lang=tr/.test(packPage.url()); i++) {
      await packPage.waitForSelector(".pack-lang select", { timeout: 120_000 });
      await packPage.selectOption(".pack-lang select", "tr", { timeout: 60_000 });
      await packPage.waitForURL(/lang=tr/, { timeout: 45_000, waitUntil: "commit" }).catch(() => {});
    }
    t0 = Date.now();
    await packPage.waitForSelector(".pack-doc:not(.pack-wait)", { timeout: 240_000 });
    // Every section done (sketches, charts, cover): nothing busy any more.
    await packPage.waitForFunction(() => !document.querySelector('[aria-busy="true"], .cover-wait'), null, { timeout: 300_000 });
    await packPage.waitForTimeout(1000);
    packMsg = await packPage.title();
    const errs = await packPage.$$eval('[role="alert"], .pack-err, .pack-error', (es) => es.map((e) => e.innerText.trim()).filter(Boolean)).catch(() => []);
    packOk = errs.length === 0;
    if (errs.length) packMsg += ` · ${errs.join(" | ").slice(0, 300)}`;
  } catch (e) { packMsg = String(e).slice(0, 200); }
  ok(packOk && packPage.url().includes("lang=tr"), `factory pack (tr) in ${((Date.now() - t0) / 1000).toFixed(1)} s · ${packMsg}`);
  await packPage.screenshot({ path: path.join(OUT, "demo-pack-tr.png"), fullPage: false }).catch(() => {});
  await packPage.close();

  // 7. Emerald dress: maxi length, then a comment on the skirt
  await design(DRESS, "Wrap dress");
  await chip("make it maxi length", (b, a) => a.request !== b.request && /maxi/i.test(a.request));
  await comment("Skirt", "Add a high slit on the left side");
  // A part the dress doesn't have: an honest answer at once, nothing drawn
  {
    const req0 = (await S()).request;
    await copilot("make the collar navy", ({ plan, s }) => /has no collar/i.test(`${plan.answer} ${plan.sentence} ${plan.steps.map((x) => x.label + x.note).join(" ")}`) && s.request === req0 && !s.spec.colors.collar);
  }

  // 7c. A motif print on the whole dress, said the way Luc said it in the 3D studio
  await copilot("add flower print please", ({ s }) => ["skirt", "bodice"].every((p) => s.spec.prints[p]?.type === "f13"));

  // 7d. Placement as a designer means it (docs/proof/placement): Luc's sentences on a fresh dress. Where, how many,
  //     how big, and "bigger" that shows; a print on only part of the skirt.
  await design(DRESS, "Wrap dress");
  {
    const G = () => page.evaluate(() => window.__store.getState().pieces.flatMap((p) => p.graphics.map((g) => ({ piece: p.id, pattern: p.pattern, x: g.x, y: g.y, w: g.widthCm, bottom: (g.y - p.bbox[1]) / (p.bbox[3] - p.bbox[1]) }))));
    await copilot("I want two flowers in the bottom left corner of the dress", ({ plan }) => /two flowers/i.test(plan.steps.map((x) => x.note).join(" ")));
    const two = await G();
    ok(two.length === 2 && two.every((g) => /skirt/.test(g.pattern) && g.bottom > 0.75 && g.x < 0 && g.w >= 7), `two flowers at the bottom left of the skirt (viewer's left = wearer's right, x < 0): ${two.map((g) => `${g.piece} (${g.x}, ${g.y}) ${g.w} cm`).join("; ")}`);
    // A move never changes size: drag one flower skirt -> bodice -> skirt -> sideways (mouse, on the sketch)
    await toSketch();
    await page.keyboard.press("Escape");
    const sizes = [(await G())[0].w];
    const pieces = [(await G())[0].piece];
    for (const [dx, dy] of [[30, -330], [0, 300], [-60, 20]]) {
      const el = page.locator(".sk-host [data-graphic-id]").first();
      const bb = await el.boundingBox();
      if (!bb) break;
      const cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2;
      await page.mouse.click(cx, cy);
      await page.waitForTimeout(250);
      await page.mouse.move(cx, cy); await page.mouse.down();
      for (let i = 1; i <= 10; i++) await page.mouse.move(cx + (dx * i) / 10, cy + (dy * i) / 10);
      await page.mouse.up();
      await page.waitForTimeout(600);
      const id = await page.evaluate(() => window.__region.state().selected?.graphicId ?? window.__region.state().last);
      const now = await page.evaluate((gid) => window.__store.getState().pieces.flatMap((p) => p.graphics.filter((x) => x.id === gid).map((x) => ({ piece: p.id, w: x.widthCm })))[0], id);
      if (now) { sizes.push(now.w); pieces.push(now.piece); }
    }
    ok(sizes.length === 4 && sizes.every((w) => Math.abs(w - sizes[0]) <= sizes[0] * 0.02) && new Set(pieces).size >= 2,
      `three drags across parts keep the size: ${sizes.join(" → ")} cm on ${pieces.join(" → ")}`);
    await page.keyboard.press("Escape");
    await copilot("make them bigger", () => true);
    const big = await G();
    const ws = (a) => a.map((g) => g.w).sort((x, y) => x - y);
    ok(big.length === 2 && ws(big).every((w, i) => w >= ws(two)[i] * 1.4), `"make them bigger" grows both ×1.5: ${ws(two).join("/")} → ${ws(big).join("/")} cm`);
    await copilot("Make the bottom half of the skirt flower-printed", ({ s }) => s.spec.prints.skirt?.type === "f13" && s.spec.prints.skirt.zone?.y0 === 0.5 && !s.spec.prints.bodice);
  }

  // 8. The German hoodie
  await design(HOODIE, "Grauer Hoodie");

  // 9. Edit fidelity (docs/proof/fidelity): each edit changes exactly what was asked, in the drawing, the recipe
  //    and the pattern (only the pieces that field shapes, so the 3D re-wraps only those).
  await typedDesign(SKIRT);
  await surgical("make it ankle length", (a) => a.spec.features.length === "ankle" && /maxi/.test(a.request), /^features\.length$/, /^skirt_(front|back)/);
  await surgical("add a slit on the left side", (a) => a.spec.features.slit === "left" && /slit/i.test(a.request), /^features\.slit$/, /^skirt_(front|back_left)$/);
  await surgical("make it knee length", (a) => a.spec.features.length === "knee" && /slit/i.test(a.request), /^features\.length$/, /^skirt_(front|back)/);
  await surgical("add two patch pockets", (a) => a.spec.pocket !== "none", /^(pocket|features\.pocket_style|colors\.pocket)$/, /^pocket_(left|right)$/);

  ok(pageErrors.length === 0, `no page errors${pageErrors.length ? `: ${pageErrors.join(" | ").slice(0, 400)}` : ""}`);
  ok(consoleErrors.length === 0, `no console errors${consoleErrors.length ? `: ${[...new Set(consoleErrors)].join(" | ").slice(0, 600)}` : ""}`);
} catch (e) {
  ok(false, `stopped: ${String(e).slice(0, 400)}`);
  await shot("stopped");
}

await browser.close();

// 10. The edit fidelity check without a browser (src/integration/fidelity.check.ts): the same router -> revise ->
//     F13 -> check -> spec patch -> pattern path, with exact spec and piece diffs, on a skirt and a shirt.
{
  const t0 = Date.now();
  const net = ONLINE ? {} : { HTTPS_PROXY: DEAD, HTTP_PROXY: DEAD, https_proxy: DEAD, http_proxy: DEAD, NO_PROXY: "localhost,127.0.0.1" };
  const out = await new Promise((resolve) => {
    const p = spawn(process.execPath, ["--import", "tsx", "--env-file-if-exists=.env", "src/integration/fidelity.check.ts"], {
      env: { ...process.env, CACHE_ONLY: ONLINE ? "0" : "1", NODE_USE_ENV_PROXY: "1", NODE_NO_WARNINGS: "1", OUT: path.join(OUT, "fidelity"), ...net },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let text = "";
    p.stdout.on("data", (d) => { text += d; });
    p.stderr.on("data", (d) => { text += d; });
    p.on("close", (code) => resolve({ code, text }));
  });
  const lines = out.text.split("\n").filter((l) => /^(PASS|FAIL)/.test(l));
  for (const l of lines) console.log(`     ${l}`);
  ok(out.code === 0, `fidelity check: ${lines.filter((l) => l.startsWith("PASS")).length}/${lines.length} edits exact (${((Date.now() - t0) / 1000).toFixed(1)} s)${out.code ? `\n${out.text.split("\n").filter((l) => /FAIL|^\s{5}\S/.test(l)).join("\n").slice(0, 1500)}` : ""}`);
}

console.log(failed ? `\n${failed} of ${n} step(s) failed · screenshots in ${OUT}` : `\nall ${n} steps passed ${ONLINE ? "online" : "OFFLINE"} · screenshots in ${OUT}`);
stopAll();
process.exit(failed ? 1 : 0);
