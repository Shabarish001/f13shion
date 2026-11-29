// The mark-and-change tool in the studio (src/mark), filmed offline: a right-drag mark on the sleeve of the 3D oxford,
// its zone on the pattern, "longer" applied and the 3D settled again, a recommendation kept as a pin, then approved.
//   NODE_PATH=<playwright> node scripts/qa/mark-shots.mjs     # -> docs/proof/mark/*.png (+ a .webm in qa-report/)
// Env: OUT (default docs/proof/mark), MARK_URL (an app already up), PORT / APP_PORT (default 8798 / 5198).
import { createRequire } from "node:module";
import { mkdirSync, readdirSync, renameSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startServers } from "./servers.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = process.env.OUT ?? path.join(root, "docs", "proof", "mark");
const VID = path.join(root, "qa-report", "mark-video");
mkdirSync(OUT, { recursive: true }); mkdirSync(VID, { recursive: true });
let base = process.env.MARK_URL, stop = () => {};
if (!base) ({ base, stop } = await startServers({ root, online: false, apiPort: Number(process.env.PORT ?? 8798), appPort: Number(process.env.APP_PORT ?? 5198) }));

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 960 }, recordVideo: { dir: VID, size: { width: 1600, height: 960 } } });
await ctx.route("**/*", (r) => (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(r.request().url()) ? r.continue() : r.abort("internetdisconnected")));
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let failed = 0;
const ok = (c, what) => { console.log(`${c ? "PASS" : "FAIL"} ${what}`); if (!c) failed++; return c; };
const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const settled = () => page.waitForFunction(() => {
  const t = (document.querySelector(".gl-3d .gl-label")?.textContent ?? "") + (document.querySelector("[data-agent=simulate]")?.textContent ?? "");
  return /SETTLED|STATIC|NO PHYSICS/.test(t);
}, null, { timeout: 60_000 }).catch(() => null);

try {
  await page.goto(`${base}/`);
  await page.waitForFunction(() => !!window.__store, null, { timeout: 30_000 });
  await page.evaluate(() => localStorage.removeItem("f13shion.marks.v1"));
  await page.locator(".gl-card", { hasText: "Oxford shirt" }).click();
  await page.waitForFunction(() => { const s = window.__store.getState(); return s.sketch && !s.busy.sketch && !s.busy.spec; }, null, { timeout: 120_000 });
  await page.waitForTimeout(800);
  await page.goto(`${base}/studio`);
  await page.waitForSelector(".gl-3d canvas", { timeout: 60_000 });
  await page.waitForFunction(() => !!window.__store.getState().sketch, null, { timeout: 30_000 }).catch(() => null);
  await page.waitForTimeout(1500);
  if (!(await page.locator('[aria-pressed="true"][data-agent="simulate"]').count())) await page.locator('[data-agent="simulate"]').click().catch(() => {});
  await settled();
  await page.waitForTimeout(1200);

  // a stroke along the sleeve: points of the sleeve's own mesh on screen, nearest the camera
  const stroke = await page.evaluate(() => {
    const view = window.__shirt3d;
    view.holdStill();
    const o = [...view.objects.values()].find((q) => /^sleeve$/.test(q.piece.pattern) && q.mesh.visible);
    if (!o) return null;
    const r = view.renderer.domElement.getBoundingClientRect();
    const pos = o.mesh.geometry.getAttribute("position");
    const f = o.flat.flat, [x0, y0, x1, y1] = o.piece.bbox;
    const pts = [];
    // a line down the middle of the sleeve, from 25 % to 70 % of its length
    for (let k = 0; k <= 8; k++) {
      const ty = y0 + (y1 - y0) * (0.25 + 0.45 * k / 8), tx = (x0 + x1) / 2;
      let best = -1, bd = Infinity;
      for (let i = 0; i < f.length / 2; i++) { const d = (f[2 * i] - tx) ** 2 + (f[2 * i + 1] - ty) ** 2; if (d < bd) { bd = d; best = i; } }
      const w = o.mesh.localToWorld(view.camera.position.clone().set(pos.getX(best), pos.getY(best), pos.getZ(best)));
      const p = w.clone().project(view.camera);
      pts.push({ x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height });
    }
    return { id: o.piece.id, pts };
  });
  if (!ok(!!stroke, `a sleeve on the 3D (${stroke?.id})`)) throw new Error("no sleeve");
  // a selection box around the sleeve's middle: right-drag from one corner to the other
  const xs = stroke.pts.map((p) => p.x), ys = stroke.pts.map((p) => p.y);
  const bx0 = Math.min(...xs) - 14, by0 = Math.min(...ys), bx1 = Math.max(...xs) + 14, by1 = Math.max(...ys);
  await page.mouse.move(bx0, by0);
  await page.mouse.down({ button: "right" });
  await page.mouse.move((bx0 + bx1) / 2, (by0 + by1) / 2, { steps: 6 });
  await page.mouse.move(bx1, by1, { steps: 6 });
  await shot("0-box-dragging");
  await page.mouse.up({ button: "right" });
  await page.waitForSelector("#mk-text", { timeout: 10000 });
  const m = await page.evaluate(() => ({ dabs: window.__mark.state().mark?.dabs.length ?? 0, pieces: [...new Set(window.__mark.state().mark?.dabs.map((d) => d.pieceId))],
    lit: window.__store.getState().selectedPieceIds, zone: document.querySelectorAll(".pe-mat .mk-zone--mark circle").length }));
  ok(m.dabs > 3 && m.pieces.length > 0, `right-drag box: ${m.dabs} dabs on ${m.pieces.join(", ")}`);
  ok(m.zone > 0 && m.lit.some((id) => /sleeve/.test(id)), `pattern shows the zone (${m.zone} dabs) and lights ${m.lit.join(", ")}`);
  await shot("1-mark-sleeve-3d-and-pattern");

  // "longer" -> the sleeve measurement +2 cm, the pattern rebuilt, the 3D settles again, the zone flashes
  const before = await page.evaluate(() => window.__store.getState().measurements.sleeve);
  await page.fill("#mk-text", "más larga");
  await page.click('[data-mk="apply"]');
  await page.waitForFunction(() => window.__mark.state().last?.status !== "working", null, { timeout: 60_000 });
  await page.waitForTimeout(400);
  const fl = await page.evaluate(() => ({ left: window.__mark.state().flashUntil - performance.now(), n: window.__mark.state().flashDabs.length,
    pat: document.querySelectorAll(".pe-mat .mk-zone--flash circle").length,
    gl: [...window.__shirt3d.objects.values()].reduce((n, o) => n + o.mesh.children.filter((c) => c.userData.mark).length, 0) }));
  ok(fl.left > 0 && fl.pat > 0 && fl.gl > 0, `the changed zone flashes: ${fl.pat} dabs on the pattern, ${fl.gl} overlay on the cloth, ${Math.round(fl.left)} ms left`);
  await shot("2-longer-applied-flash");
  await settled();
  await page.waitForTimeout(1000);
  const after = await page.evaluate(() => ({ sleeve: window.__store.getState().measurements.sleeve, last: window.__mark.state().last, path: location.pathname }));
  ok(after.last?.status === "done" && Math.abs(after.sleeve - before - 2) < 0.01 && after.path === "/studio", `“más larga” → sleeve ${before} → ${after.sleeve} cm · ${after.last?.note ?? ""}`);
  await shot("3-longer-settled");

  // a recommendation on the cuff/body: kept as a pin, nothing changes until approved
  const s2 = await page.evaluate(() => window.__c3.pointOn("pocket")) ?? await page.evaluate(() => window.__c3.pointOn("^front"));
  const at = s2 ?? stroke.pts[2];
  await page.mouse.move(at.x - 14, at.y - 14);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(at.x + 14, at.y + 14, { steps: 4 });
  await page.mouse.up({ button: "right" });
  await page.waitForSelector("#mk-text", { timeout: 10000 });
  const colorBefore = await page.evaluate(() => JSON.stringify(window.__store.getState().spec.pocket));
  await page.fill("#mk-text", "quita el bolsillo");
  await page.click('[data-mk="recommend"]');
  await page.waitForTimeout(600);
  const rec = await page.evaluate(() => ({ recs: window.__mark.state().recs, colors: JSON.stringify(window.__store.getState().spec.pocket),
    pin: [...document.querySelectorAll(".mk-pin[data-rec]")].some((e) => e.style.display !== "none"), list: !!document.querySelector(".mk-list") }));
  ok(rec.recs.length === 1 && rec.recs[0].status === "open" && rec.colors === colorBefore && rec.pin && rec.list, `recommendation #1 “${rec.recs[0]?.text}” on ${rec.recs[0]?.where}: pin on the cloth, nothing changed`);
  await page.locator(".mk-pin[data-rec]").first().click({ force: true });
  await page.waitForTimeout(400);
  await shot("4-recommendation-pin");
  await page.click('[data-mk="approve"]');
  await page.waitForFunction(() => window.__mark.state().recs[0]?.status !== "applying", null, { timeout: 60_000 });
  await page.waitForTimeout(700);
  const ap = await page.evaluate(() => ({ r: window.__mark.state().recs[0], colors: JSON.stringify(window.__store.getState().spec.pocket) }));
  ok(ap.r.status === "approved" && ap.colors !== colorBefore, `approved → ${ap.r.note} (pocket ${colorBefore} → ${ap.colors})`);
  await shot("5-recommendation-approved");

  // pattern -> 3D: a right-drag on a pattern piece marks it there and on the cloth
  const pp = await page.evaluate(() => {
    const g = [...document.querySelectorAll(".pe-mat .pe-piece[data-piece]")].find((e) => /^front_right$|^front_left$|front/.test(e.getAttribute("data-piece")));
    const r = g?.querySelector(".pe-sew")?.getBoundingClientRect();
    return r ? { id: g.getAttribute("data-piece"), x: r.left + r.width * 0.3, y: r.top + r.height / 2, w: r.width } : null;
  });
  if (ok(!!pp, `a pattern piece to mark (${pp?.id})`)) {
    // a selection box over the middle of the piece
    await page.mouse.move(pp.x, pp.y - 30);
    await page.mouse.down({ button: "right" });
    await page.mouse.move(pp.x + pp.w * 0.2, pp.y, { steps: 6 });
    await page.mouse.move(pp.x + pp.w * 0.45, pp.y + 30, { steps: 6 });
    await page.mouse.up({ button: "right" });
    await page.waitForSelector("#mk-text", { timeout: 10000 }).catch(() => null);
    await page.waitForTimeout(500);
    const pm = await page.evaluate(() => ({ dabs: window.__mark.state().mark?.dabs.length ?? 0, from: window.__mark.state().mark?.from,
      overlay: [...window.__shirt3d.objects.values()].some((o) => o.mesh.children.some((c) => c.userData.mark)), box: !!document.querySelector(".mk-box") }));
    ok(pm.dabs > 5 && pm.from === "pattern" && pm.overlay && pm.box, `pattern right-drag box: ${pm.dabs} dabs, shown on the 3D cloth: ${pm.overlay}, box on screen: ${pm.box}`);
    await shot("6-mark-from-pattern");
    const wide = await page.evaluate(() => window.__mark.plan("wider here"));
    ok(wide?.kind === "ease" && wide.ease > 0, `“wider here” on the front is ease on the garment (+${wide?.ease} cm), not the body's chest`);
    await page.keyboard.press("Escape");
  }
  ok(!errors.length, `no page errors${errors.length ? ": " + errors.join(" | ").slice(0, 300) : ""}`);
} catch (e) {
  ok(false, String(e).slice(0, 300));
  await shot("error").catch(() => {});
} finally {
  await ctx.close();
  await browser.close();
  stop();
  const vids = readdirSync(VID).filter((f) => f.endsWith(".webm")).map((f) => path.join(VID, f));
  if (vids.length) renameSync(vids.at(-1), path.join(VID, "mark-demo.webm"));
}
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
