// Headless 3D check: every shirt option drapes with all pieces attached, no NaN and no overstretch.
// Drives /dev/3d in Chromium (SwiftShader WebGL), sets each spec through the store, waits for the cloth to
// settle, then reads window.__drapeReport() (src/three/report.ts).
//
//   npm run check:3d                       # covering set (every option value, ~20 drapes)
//   npm run check:3d -- --full             # every combination (sleeve x collar x pocket x closure, 120)
//   BASE=http://localhost:5173 npm run check:3d   # use a running dev server instead of starting one
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const FULL = process.argv.includes("--full");
const SHOTS = process.argv.includes("--shots");
let BASE = process.env.BASE ?? "http://localhost:5199";
const MAX_STRAIN = 1.6;      // an edge may stretch to 1.6x its flat length, no more (strain limit is 1.3 per substep)
const SETTLE_MS = 60000;

const SLEEVES = [["long", "barrel-2"], ["short", "none"], ["three-quarter", "none"], ["none", "none"]];
const COLLARS = ["button-down", "spread", "cutaway", "mandarin", "none"];
const POCKETS = ["none", "chest", "two-flap"];
const CLOSURES = ["buttons", "pullover"];

function matrix() {
  const out = [];
  if (FULL) {
    for (const [sleeve, cuff] of SLEEVES) for (const collar of COLLARS) for (const pocket of POCKETS) for (const closure of CLOSURES)
      out.push({ sleeve, cuff, collar, pocket, closure });
    return out;
  }
  // covering set: every value of every option at least once, rotating the others
  const n = Math.max(SLEEVES.length, COLLARS.length, POCKETS.length, CLOSURES.length) * 2;
  for (let i = 0; i < n; i++) {
    const [sleeve, cuff] = SLEEVES[i % SLEEVES.length];
    out.push({ sleeve, cuff, collar: COLLARS[(i * 3) % COLLARS.length], pocket: POCKETS[(i + Math.floor(i / 3)) % POCKETS.length], closure: CLOSURES[Math.floor(i / 2) % 2] });
  }
  out.push({ sleeve: "three-quarter", cuff: "barrel-1", collar: "button-down", pocket: "chest", closure: "buttons" });
  out.push({ sleeve: "long", cuff: "french", collar: "spread", pocket: "chest", closure: "pullover" });
  out.push({ sleeve: "long", cuff: "barrel-2", collar: "none", pocket: "none", closure: "buttons", neckline: "v-neck" });
  // mismatched seams (what a hand edit or a stale edit can do): must still drape, pieces attached, seams eased
  out.push({ sleeve: "long", cuff: "barrel-2", collar: "button-down", pocket: "chest", closure: "buttons", distort: { sleeve_left: [1.3, 1] } });
  out.push({ sleeve: "short", cuff: "none", collar: "mandarin", pocket: "none", closure: "pullover", distort: { yoke: [0.8, 1], sleeve_right: [0.8, 1] } });
  out.push({ sleeve: "long", cuff: "barrel-2", collar: "spread", pocket: "none", closure: "buttons", distort: { front_left: [1.15, 1], cuff_left: [1.5, 1] } });
  return out;
}

async function serverUp(url) {
  try { return (await fetch(url)).ok; } catch { return false; }
}

async function main() {
  let vite = null;
  if (!process.env.BASE && (await serverUp("http://localhost:5173/dev/3d"))) BASE = "http://localhost:5173";   // npm run dev is up
  if (!(await serverUp(BASE))) {
    const port = new URL(BASE).port;
    vite = spawn("npx", ["vite", "--port", port, "--strictPort", "--bypass-lock"], { stdio: "ignore", detached: true });
    for (let i = 0; i < 60 && !(await serverUp(BASE)); i++) await new Promise((r) => setTimeout(r, 500));
    if (!(await serverUp(BASE))) throw new Error(`dev server did not start on ${BASE}`);
  }
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(`${BASE}/dev/3d?grid=0&view=front`);
  await page.waitForFunction(() => !!window.__drapeReport && !!window.__store, null, { timeout: 30000 });

  const rows = [];
  let failures = 0;
  for (const c of matrix()) {
    const t0 = Date.now();
    const report = await page.evaluate(async ({ c, SETTLE_MS }) => {
      const st = window.__store.getState();
      const base = { ...st.spec, garment: "shirt", fit: "regular" };
      const features = { ...(c.closure === "pullover" ? { closure: "pullover" } : {}), ...(c.neckline ? { neckline: c.neckline } : {}) };
      // go through a neutral spec first so every combination is a fresh rebuild and a fresh drop
      st.setSpec({ ...base, sleeve: "long", cuff: "barrel-1", collar: "spread", pocket: "chest", features: { neckline: "boat" } });
      await new Promise((r) => setTimeout(r, 50));
      window.__store.getState().setSpec({ ...base, sleeve: c.sleeve, cuff: c.cuff, collar: c.collar, pocket: c.pocket, features });
      if (c.distort) {
        await new Promise((r) => setTimeout(r, 50));
        const s2 = window.__store.getState();
        const pieces = s2.pieces.map((p) => {
          const k = c.distort[p.id];
          if (!k) return p;
          const outline = p.outline.map(([x, y]) => [x * k[0], y * k[1]]);
          const xs = outline.map((q) => q[0]), ys = outline.map((q) => q[1]);
          return { ...p, outline, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
        });
        window.__store.setState({ pieces, version: s2.version + 1, changedPieceIds: Object.keys(c.distort) });
      }
      const t = performance.now();
      await new Promise((r) => setTimeout(r, 100));
      while (performance.now() - t < SETTLE_MS) {
        const r = window.__drapeReport();
        if (r.status !== "running") return r;
        await new Promise((res) => setTimeout(res, 200));
      }
      return { ...window.__drapeReport(), timeout: true };
    }, { c, SETTLE_MS });
    const ms = Date.now() - t0;
    const problems = [];
    if (report.timeout) problems.push("did not settle");
    if (report.status !== "settled") problems.push(`status ${report.status}${report.info ? ` (${report.info})` : ""}`);
    if (report.missing.length) problems.push(`missing ${report.missing.join(",")}`);
    if (report.loose.length && !c.distort) problems.push(`loose ${report.loose.map((id) => `${id} ${report.seams.find((s) => s.id === id).maxCm}cm`).join(", ")}`);
    // a distorted piece may gape where its seam can't close, but must stay on: no seam open wider than 8 cm
    if (c.distort && report.seams.some((s) => s.maxCm > 8)) problems.push(`came loose: ${report.seams.filter((s) => s.maxCm > 8).map((s) => `${s.id} ${s.maxCm}cm`).join(", ")}`);
    if (c.distort && !/eased/.test(report.info)) problems.push("mismatched seams not reported as eased");
    if (report.nan) problems.push("NaN");
    // a distorted (mismatched) seam may stretch its neighbourhood more; the cloth gives up past 2.5x
    if (report.maxStrain > (c.distort ? 2 : MAX_STRAIN)) problems.push(`strain ${report.maxStrain}`);
    if (problems.length) failures++;
    const worst = report.seams.reduce((a, s) => (s.maxCm > (a?.maxCm ?? -1) ? s : a), null);
    rows.push({ ...c, pieces: report.shown.length, status: report.status, worst: worst ? `${worst.id} ${worst.maxCm}` : "-", strain: report.maxStrain, s: (ms / 1000).toFixed(1), result: problems.length ? "FAIL " + problems.join("; ") : "ok" });
    console.log(`${problems.length ? "FAIL" : "ok  "} ${JSON.stringify(c)} pieces ${report.shown.length} ${report.status} worst ${rows.at(-1).worst} strain ${report.maxStrain} (${report.strainPiece}) ${rows.at(-1).s}s ${problems.join("; ")}`);
    if (SHOTS) await page.screenshot({ path: `${process.env.SHOT_DIR ?? "."}/drape-${c.sleeve}-${c.collar}-${c.pocket}-${c.closure}.png` });
  }
  console.table(rows.map(({ sleeve, collar, pocket, closure, pieces, status, worst, strain, s, result }) => ({ sleeve, collar, pocket, closure, pieces, status, worst, strain, s, result: result.slice(0, 60) })));
  if (errors.length) { console.error("page errors:\n  " + [...new Set(errors)].join("\n  ")); failures++; }
  await browser.close();
  if (vite) process.kill(-vite.pid);
  if (failures) { console.error(`${failures} drape check(s) failed`); process.exit(1); }
  console.log(`all ${rows.length} drapes settled with every piece attached`);
}

main().catch((e) => { console.error(e); process.exit(1); });
