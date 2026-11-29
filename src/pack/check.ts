// Factory pack check: opens /pack in Chromium for each language (and optionally a non-pattern garment),
// waits until every section is done, and reports the time, failed sections, page count and console errors.
// Saves an A4 PDF and a screenshot per run in $PACK_OUT (default: /tmp/pack-check).
//
//   npm run dev                                  # in another terminal (CACHE_ONLY=1 to prove the cache)
//   npx tsx src/pack/check.ts pt tr zh es        # languages; add --dress to also check a dress pack
//
// A run from cache must be ready in under 2 s.
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

// Playwright is preinstalled globally (not a project dependency), so load it by its global path.
type Page = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const require = createRequire(import.meta.url);
const loadPlaywright = () => {
  if (process.env.PLAYWRIGHT_PATH) return require(process.env.PLAYWRIGHT_PATH);
  try { return require("playwright"); } catch { return require("/opt/node-tools/node_modules/playwright"); }
};
const { chromium } = loadPlaywright();

const BASE = process.env.PACK_URL ?? "http://localhost:5173";
const OUT = process.env.PACK_OUT ?? "/tmp/pack-check";
const args = process.argv.slice(2);
const langs = args.filter((a) => !a.startsWith("--"));
const withDress = args.includes("--dress");

// A non-pattern garment: the pack must leave the pattern sections out and say so.
const DRESS = {
  brief: "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves",
  spec: {
    brief: "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves", garment: "dress",
    collar: "none", pocket: "none", cuff: "none", sleeve: "three-quarter", fit: "regular", fabric: "silk",
    colors: { bodice: "#0f7b5a", skirt: "#0f7b5a", sleeve: "#0f7b5a", belt: "#0f7b5a" }, prints: {},
    features: { neckline: "v-neck", length: "midi", silhouette: "wrap", closure: "wrap tie" },
  },
  sketch: null,
  measurements: { size: "M", chest: 104, neck: 40, backLength: 78, shoulder: 46, sleeve: 64, wrist: 17.5 },
  grading: {}, layout: null, pieces: [], seams: [], renderImage: null, savedAt: "2026-11-28T12:00:00.000Z",
};

async function run(page: Page, lang: string, label: string) {
  const errors: string[] = [];
  page.on("console", (m: any) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e: Error) => errors.push(e.message));
  const t0 = Date.now();
  await page.goto(`${BASE}/pack?lang=${lang}`);
  let readyMs: number | null = null;
  try {
    // Stop at "ready" or at the first failed section, whichever comes first.
    await page.waitForFunction(() => document.documentElement.dataset.packReady || document.querySelector(".task-error"),
      null, { timeout: 240_000 });
    const ready = await page.evaluate(() => document.documentElement.dataset.packReady);
    readyMs = ready ? Number(ready) : null;
  } catch { /* reported below */ }
  const wall = Date.now() - t0;
  const failed = await page.$$eval(".task-error", (els: Element[]) => els.map((e) => e.textContent));
  const tasks = await page.$$eval(".task", (els: Element[]) => els.map((e) => e.textContent?.replace(/\s+/g, " ").trim()));
  const sections = await page.$$eval(".sheet h2", (els: Element[]) => els.map((e) => e.textContent));
  const notice = await page.$(".notice");
  await page.screenshot({ path: path.join(OUT, `${label}.png`), fullPage: true });
  await page.emulateMedia({ media: "print" });
  const pdf = await page.pdf({ path: path.join(OUT, `${label}.pdf`), format: "A4", printBackground: true, preferCSSPageSize: true });
  await page.emulateMedia({ media: "screen" });
  const pages = ((pdf as Buffer).toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  const ok = readyMs !== null && failed.length === 0 && errors.length === 0;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}: ready ${readyMs ?? "never"} ms (wall ${wall} ms), ${pages} A4 pages, ` +
    `sections: ${sections.join(" | ")}${notice ? " [no-pattern notice]" : ""}`);
  console.log(`     ${tasks.join(" · ")}`);
  for (const f of failed) console.log(`     failed: ${f}`);
  for (const e of errors) console.log(`     console: ${e}`);
  return { ok, readyMs };
}

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
const results: { label: string; ok: boolean; readyMs: number | null }[] = [];
for (const lang of langs.length ? langs : ["pt", "tr"]) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`${BASE}/pack`);
  await page.evaluate(() => localStorage.removeItem("f13shion.pack"));   // the app's starting shirt
  results.push({ label: `shirt-${lang}`, ...(await run(page, lang, `shirt-${lang}`)) });
  await page.close();
  if (withDress) {
    const p2 = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await p2.goto(`${BASE}/pack`);
    await p2.evaluate((d: unknown) => localStorage.setItem("f13shion.pack", JSON.stringify(d)), DRESS);
    results.push({ label: `dress-${lang}`, ...(await run(p2, lang, `dress-${lang}`)) });
    await p2.close();
  }
}
await browser.close();
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} passed. Output: ${OUT}`);
process.exit(passed === results.length ? 0 : 1);
