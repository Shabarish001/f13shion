// "Add 2 cm ease" in the studio's strain view (src/mark/ease.ts), offline: a navy hoodie in M, strain map on, the
// chest-pull note's button adds 2 cm of ease to the garment (not to the body), the pattern grows, the 3D settles
// again on the same person, the chest band flashes and the chest pull drops.
//   NODE_PATH=<playwright> node scripts/qa/ease-shots.mjs     # -> docs/proof/ease/*.png
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startServers } from "./servers.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = process.env.OUT ?? path.join(root, "docs", "proof", "ease");
mkdirSync(OUT, { recursive: true });
let base = process.env.EASE_URL, stop = () => {};
if (!base) ({ base, stop } = await startServers({ root, online: false, apiPort: Number(process.env.PORT ?? 8799), appPort: Number(process.env.APP_PORT ?? 5199) }));

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 960 } });
await ctx.route("**/*", (r) => (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(r.request().url()) ? r.continue() : r.abort("internetdisconnected")));
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const ok = (c, what) => { console.log(`${c ? "PASS" : "FAIL"} ${what}`); if (!c) failed++; return c; };
const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const settled = async () => {
  await page.waitForTimeout(800);
  await page.waitForFunction(() => /SETTLED|STATIC|NO PHYSICS/.test(document.querySelector("[data-agent=simulate]")?.textContent ?? ""), null, { timeout: 90_000 }).catch(() => null);
  await page.waitForTimeout(800);
};
const pull = () => page.evaluate(async () => {
  const { chestPull } = await import("/src/three/fitmap.ts");
  const v = window.__shirt3d;
  return chestPull(v.objects.values(), v.avatar);
});
const chestWidth = () => page.evaluate(() => window.__store.getState().pieces.filter((p) => /^(bodice_)?(front|back)$/.test(p.pattern)).reduce((t, p) => t + p.bbox[2] - p.bbox[0], 0));

try {
  await page.goto(`${base}/`);
  await page.waitForFunction(() => !!window.__store, null, { timeout: 30_000 });
  await page.locator(".gl-card", { hasText: "Oxford shirt" }).click();
  await page.waitForFunction(() => { const s = window.__store.getState(); return s.sketch && !s.busy.sketch && !s.busy.spec; }, null, { timeout: 120_000 });
  await page.goto(`${base}/studio`);
  await page.waitForSelector(".gl-3d canvas", { timeout: 60_000 });
  await page.waitForFunction(() => !!window.__store.getState().sketch, null, { timeout: 30_000 }).catch(() => null);
  await page.waitForTimeout(1200);
  // the same design as a navy hoodie in M (what Boris tried)
  await page.evaluate(() => {
    const s = window.__store.getState();
    s.setSpec({ ...s.spec, garment: "hoodie", collar: "none", cuff: "none", pocket: "none", fit: "regular", colors: { body: "#1f2a44" }, prints: {}, features: { hood: "yes" } });
    s.set_size("M");
  });
  await page.waitForTimeout(1500);
  if (!(await page.locator('[aria-pressed="true"][data-agent="simulate"]').count())) await page.locator('[data-agent="simulate"]').click().catch(() => {});
  await page.locator('[data-agent="shade-strain"]').click();
  await settled();
  const p0 = await pull(), w0 = await chestWidth();
  const before = await page.evaluate(() => ({ chest: window.__store.getState().measurements.chest, garment: window.__store.getState().spec.garment }));
  const note = page.getByRole("status").filter({ hasText: "Chest pulls" });
  const shown = await note.count() > 0;
  ok(before.garment === "hoodie" && p0 !== null, `${before.garment} M in strain view · chest pull ${p0 === null ? "—" : (p0 * 100).toFixed(1) + " %"} · ease note ${shown ? "shown" : "not shown"}`);
  await shot("1-hoodie-strain-before");
  const label = shown ? await note.getByRole("button").innerText() : "";
  if (shown) await note.getByRole("button").click();
  else await page.evaluate(() => window.__ease.add(2));   // pull under the note's threshold: the same action
  console.log(`info  pressed “${label}”`);
  await page.waitForTimeout(500);
  const mid = await page.evaluate(() => ({ ease: window.__store.getState().spec.features.ease, chest: window.__store.getState().measurements.chest,
    flash: window.__mark.state().flashDabs.length, overlay: [...window.__shirt3d.objects.values()].some((o) => o.mesh.children.some((c) => c.userData.mark)),
    pat: document.querySelectorAll(".pe-mat .mk-zone--flash circle").length }));
  const w1 = await chestWidth();
  ok(/^\+\d+ cm$/.test(mid.ease ?? "") && mid.chest === before.chest && w1 > w0 + 1.5, `${label || "Add 2 cm"} → features.ease ${mid.ease}, body chest stays ${mid.chest} cm, fronts+backs ${w0.toFixed(1)} → ${w1.toFixed(1)} cm wide`);
  ok(mid.flash > 0 && (mid.pat > 0 || mid.overlay), `the chest band flashes: ${mid.pat} dabs on the pattern, on the cloth ${mid.overlay}`);
  await shot("2-ease-added-flash");
  await settled();
  const p1 = await pull();
  const gone = !(await note.count());
  ok(p0 !== null && p1 !== null && p1 < p0 - 0.005, `the 3D settled again and the chest pulls less (note ${gone ? "gone" : "still shown"}): ${(p0 * 100).toFixed(1)} % → ${(p1 * 100).toFixed(1)} %`);
  await shot("3-ease-settled");
  await page.evaluate(() => window.__store.getState().undo());
  await page.waitForTimeout(400);
  ok(await page.evaluate(() => !window.__store.getState().spec.features.ease), "undo takes the ease away again");
  ok(!errors.length, `no page errors${errors.length ? ": " + errors.join(" | ").slice(0, 300) : ""}`);
} catch (e) {
  ok(false, String(e).slice(0, 300));
  await shot("error").catch(() => {});
} finally {
  await browser.close();
  stop();
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
