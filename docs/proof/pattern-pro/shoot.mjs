// Proof screenshots for the pattern-pro rounds (docs/handoffs/pattern-pro.md).
//   CACHE_ONLY=1 npm run dev   (in another shell), then
//   node docs/proof/pattern-pro/shoot.mjs <scenario> <out-prefix> [design card]
// Scenarios: open (the pattern screen), sleeve-drag (drag the left sleeve's back underarm corner 11 cm),
// select:<pieceId> (select a piece, zoomed to it). Writes small JPGs into docs/proof/pattern-pro/.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const [scenario = "open", prefix = "shot", card = "Oxford shirt"] = process.argv.slice(2);
const URL = process.env.URL ?? "http://localhost:5173";
const DIR = path.dirname(fileURLToPath(import.meta.url));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const shot = async (name) => {
  const file = path.join(DIR, `${prefix}-${name}.jpg`);
  await page.screenshot({ path: file, type: "jpeg", quality: 55 });
  console.log("wrote", path.relative(process.cwd(), file));
};
const settle = async () => {
  await page.waitForTimeout(500);
  await page.waitForFunction(() => { const s = window.__store?.getState(); return s && !s.busy.sketch && !s.busy.spec && !document.querySelector(".sk-progress"); }, null, { timeout: 180_000 });
  await page.waitForTimeout(400);
};

await page.goto(`${URL}/`);
await page.waitForFunction(() => !!window.__store, null, { timeout: 30_000 });
if (card !== "-") {
  if (await page.locator(".gl-card", { hasText: card }).count()) await page.locator(".gl-card", { hasText: card }).first().click();
  else { await page.locator("summary", { hasText: "More designs" }).click(); await page.locator(".gl-btn", { hasText: card }).first().click(); }
  await settle();
}
await page.locator(".gl-dots").getByRole("button", { name: "Design & pattern", exact: true }).click();
await page.waitForSelector("g.pe-piece", { timeout: 60_000 });
await page.waitForTimeout(800);

if (process.env.DARTS) { await page.locator("label.pe-check", { hasText: "Darts" }).locator("input").check(); await page.waitForTimeout(600); }
const cmToPx = () => page.evaluate(() => document.querySelector("svg.pe-mat").getScreenCTM().a);
const zoomOn = async (steps = 2) => {
  const c = await page.$eval("g.pe-piece.is-selected", (g) => { const b = g.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
  await page.mouse.move(c[0], c[1]);
  for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, -250); await page.waitForTimeout(80); }
  await page.waitForTimeout(300);
};
const select = async (id) => { await page.evaluate((id) => window.__store.getState().selectPiece(id), id); await page.waitForTimeout(400); };

if (scenario === "open") await shot("pattern");
else if (scenario.startsWith("select:")) {
  const id = scenario.slice(7);
  await select(id);
  await page.evaluate(() => { for (const g of document.querySelectorAll(".pe-seam")) g.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })); });
  await shot(id);
  console.log((await page.evaluate((id) => window.__store.getState().seams.filter((s) => [s.a, s.b].some((x) => x?.piece === id))
    .map((s) => `${s.id} ${s.a.lengthCm} / ${s.b.lengthCm}  (${(s.b.lengthCm - s.a.lengthCm).toFixed(2)})`), id)).join("\n"));
}
else if (scenario === "sleeve-drag") {
  await select("sleeve_left");
  const corners = await page.$$eval(".pe-smart .pe-corner", (rs) => rs.map((r) => { const b = r.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }));
  const [x, y] = corners.reduce((a, b) => (b[0] < a[0] ? b : a));   // the back underarm: the leftmost corner
  const px = (await cmToPx()) * 11;
  await shot("before-drag");
  await page.mouse.move(x, y); await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(x - (px * i) / 10, y + (px * i) / 20);
  await page.mouse.up();
  await page.waitForTimeout(600);
  await select(null);
  await shot("after-drag");
  const st = await page.evaluate(() => window.__store.getState().seams.filter((s) => /armhole|cap|sleeve/.test(s.id)).map((s) => `${s.id} ${s.a.lengthCm}/${s.b.lengthCm}`));
  console.log(st.join("\n"));
}
else if (scenario.startsWith("waist:")) {
  const box = page.getByLabel("Waist in cm");
  await box.fill(scenario.slice(6)); await box.press("Enter");
  await page.waitForTimeout(800);
  const st = await page.evaluate(() => { const s = window.__store.getState(); return { m: s.measurements, error: s.error,
    waist: s.seams.filter((q) => /waist/.test(q.id)).map((q) => `${q.id} ${q.a.lengthCm}/${q.b?.lengthCm}`) }; });
  console.log(JSON.stringify(st, null, 1));
  await shot("waist");
}
else if (scenario === "measure") {
  await select("sleeve_left");
  const cs = await page.$$eval(".pe-smart .pe-corner", (rs) => rs.map((r) => { const b = r.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }));
  const top = cs.reduce((a, b) => (b[1] < a[1] ? b : a)), fu = cs.reduce((a, b) => (b[0] > a[0] ? b : a));
  // hover the middle of each edge of the selected piece: the edge's length is written next to it
  const mids = await page.$$eval(".pe-smart .pe-edge", (es) => es.map((e) => {
    const L = e.getTotalLength(), p = e.getPointAtLength(L / 2), m = e.getScreenCTM();
    const q = new DOMPoint(p.x, p.y).matrixTransform(m); return [q.x, q.y];
  }));
  const lens = [];
  for (const [x, y] of mids) {
    await page.mouse.move(x, y); await page.waitForTimeout(80);
    lens.push(await page.$eval(".pe-smart .pe-len", (e) => e.textContent).catch(() => "—"));
  }
  console.log("edge lengths on hover:", lens.join(" | "));
  await page.mouse.move(mids[1][0], mids[1][1]); await page.waitForTimeout(100);
  await shot("hover-seam");
  await page.getByRole("button", { name: "Ruler" }).click();
  const bu = cs.reduce((a, b) => (b[0] < a[0] ? b : a));
  await page.mouse.click(bu[0], bu[1]); await page.mouse.move(fu[0], fu[1]); await page.mouse.click(fu[0], fu[1]);
  await page.waitForTimeout(300);
  console.log("ruler:", (await page.$eval(".pe-info", (e) => e.innerText)).replace(/\s+/g, " "));
  await shot("ruler");
  await page.keyboard.press("Escape"); await select(null);
  const hits = await page.$$eval(".pe-seam-hit", (es) => es.map((e) => {
    const L = e.getTotalLength(), p = e.getPointAtLength(L * 0.4), m = e.getScreenCTM();
    const q = new DOMPoint(p.x, p.y).matrixTransform(m); return [q.x, q.y];
  }));
  for (const [x, y] of hits) {
    await page.mouse.move(x, y); await page.waitForTimeout(60);
    if (/cap to front/i.test(await page.$eval(".pe-info", (e) => e.innerText))) break;
  }
  console.log("seam hover:", (await page.$eval(".pe-info", (e) => e.innerText)).replace(/\s+/g, " "));
  console.log("labels:", await page.$$eval("svg.pe-mat > text.pe-len", (ts) => ts.map((t) => t.textContent).join(" | ")));
  await shot("seam-labels");
}
else if (scenario.startsWith("edge:")) {
  // zoom on a piece, click its lowest edge (the hem), set its seam allowance to the button given (default 4 cm)
  const [id, cm = "4"] = scenario.slice(5).split("=");
  await select(id);
  const box = await page.$eval(`g.pe-piece[aria-label="${await page.evaluate((id) => window.__store.getState().pieces.find((p) => p.id === id).name, id)}"]`, (g) => { const b = g.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
  await page.mouse.move(box[0], box[1]);
  for (let i = 0; i < 2; i++) { await page.mouse.wheel(0, -250); await page.waitForTimeout(60); }
  await page.waitForTimeout(300);
  await shot("zoom");
  const mids = await page.$$eval(".pe-smart .pe-edge", (es) => es.map((e) => {
    const L = e.getTotalLength(), p = e.getPointAtLength(L * 0.3), m = e.getScreenCTM();
    const q = new DOMPoint(p.x, p.y).matrixTransform(m); return [q.x, q.y];
  }));
  const low = mids.reduce((a, b) => (b[1] > a[1] ? b : a));
  await page.mouse.click(low[0], low[1]);
  await page.waitForTimeout(300);
  console.log("edge:", (await page.$eval(".pe-info", (e) => e.innerText)).replace(/\s+/g, " "));
  await page.locator(".pe-sa button", { hasText: new RegExp(`^${cm}$`) }).click();
  await page.waitForTimeout(500);
  console.log("after:", (await page.$eval(".pe-info", (e) => e.innerText)).replace(/\s+/g, " "));
  console.log("inspector SA:", await page.$eval(".gl-dl", (e) => e.innerText.replace(/\s+/g, " ")).catch(() => "?"));
  await shot("sa");
}
else if (scenario.startsWith("bend:")) {
  // drag the bend dot of a piece's lowest edge 5 cm down, then report the sharpest turn along the outline's bottom
  const [id, dir = "down"] = scenario.slice(5).split(":");   // down: the lowest edge, 5 cm down; right: the rightmost, 3 cm out
  await select(id);
  const dots = await page.$$eval(".pe-smart .pe-bend", (cs) => cs.map((c) => { const b = c.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }));
  console.log("bend dots:", dots.length);
  const [x, y] = dir === "right" ? dots.reduce((a, b) => (b[0] > a[0] ? b : a)) : dots.reduce((a, b) => (b[1] > a[1] ? b : a));
  const px = (await cmToPx()) * (dir === "right" ? 3 : 5);
  await page.mouse.move(x, y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) { await page.mouse.move(x + (dir === "right" ? (px * i) / 8 : 0), y + (dir === "right" ? 0 : (px * i) / 8)); await page.waitForTimeout(30); }
  console.log("during:", (await page.$eval(".pe-info", (e) => e.innerText)).replace(/\s+/g, " ").slice(0, 160));
  await page.mouse.up(); await page.waitForTimeout(500);
  console.log("info:", (await page.$eval(".pe-info", (e) => e.innerText)).replace(/\s+/g, " ").slice(0, 160));
  const turn = await page.evaluate((id) => {
    const o = window.__store.getState().pieces.find((p) => p.id === id).outline, n = o.length;
    const ymax = Math.max(...o.map((p) => p[1]));
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const p = o[(i - 1 + n) % n], q = o[i], r = o[(i + 1) % n];
      if (q[1] < ymax - 8) continue;   // the bottom 8 cm only
      const a = Math.atan2(q[1] - p[1], q[0] - p[0]), b = Math.atan2(r[1] - q[1], r[0] - q[0]);
      let d = Math.abs(b - a) * 180 / Math.PI; if (d > 180) d = 360 - d;
      if (d < 60) worst = Math.max(worst, d);   // corners (side seam meets hem) are not cusps
    }
    return { points: n, worstTurnDeg: Math.round(worst * 10) / 10 };
  }, id);
  console.log("after bend:", JSON.stringify(turn));
  const box = await page.$eval(`g.pe-piece.is-selected`, (g) => { const b = g.getBoundingClientRect(); return { x: b.x - 20, y: b.y - 20, width: b.width + 40, height: b.height + 40 }; });
  await page.screenshot({ path: path.join(DIR, `${prefix}-bend.jpg`), type: "jpeg", quality: 60, clip: box });
  console.log("wrote", `${prefix}-bend.jpg`);
}
else if (scenario.startsWith("dart:")) {
  // cut a dart by hand in the middle of a piece's lowest edge, then widen it to 3 cm
  const id = scenario.slice(5);
  await select(id);
  await zoomOn(1);
  const mids = await page.$$eval(".pe-smart .pe-edge", (es) => es.map((e) => {
    const L = e.getTotalLength(), p = e.getPointAtLength(L * 0.5), m = e.getScreenCTM();
    const q = new DOMPoint(p.x, p.y).matrixTransform(m); return [q.x, q.y];
  }));
  const low = mids.reduce((a, b) => (b[1] > a[1] ? b : a));
  await page.getByRole("button", { name: "Dart", exact: true }).click();
  await page.mouse.click(low[0], low[1]);
  await page.waitForTimeout(500);
  console.log("info:", (await page.$eval(".pe-info", (e) => e.innerText)).replace(/\s+/g, " "));
  await page.getByLabel("Dart width in cm").fill("3"); await page.getByLabel("Dart width in cm").press("Enter");
  await page.waitForTimeout(500);
  const st = await page.evaluate(() => { const s = window.__store.getState(); return { darts: s.seams.filter((x) => /dart/.test(x.id)).map((x) => `${x.id} ${x.a.lengthCm}/${x.b.lengthCm}`), version: s.version, changed: s.changedPieceIds }; });
  console.log(JSON.stringify(st));
  const box = await page.$eval(`g.pe-piece.is-selected`, (g) => { const b = g.getBoundingClientRect(); return { x: b.x - 20, y: b.y - 20, width: b.width + 40, height: b.height + 40 }; });
  await page.screenshot({ path: path.join(DIR, `${prefix}-dart.jpg`), type: "jpeg", quality: 60, clip: box });
  await shot("dart-full");
}
else if (scenario.startsWith("piece:")) {
  // a piece zoomed in: its darts, grain, notches
  const id = scenario.slice(6);
  await select(id);
  await zoomOn(2);
  const box = await page.$eval(`g.pe-piece.is-selected`, (g) => { const b = g.getBoundingClientRect(); return { x: b.x - 15, y: b.y - 15, width: b.width + 30, height: b.height + 30 }; });
  await page.screenshot({ path: path.join(DIR, `${prefix}-${id}.jpg`), type: "jpeg", quality: 60, clip: box });
  console.log("seams:", (await page.evaluate((id) => window.__store.getState().seams.filter((x) => [x.a, x.b].some((y) => y?.piece === id)).map((x) => `${x.id} ${x.a.lengthCm}/${x.b?.lengthCm}`), id)).join(" · "));
}
else if (scenario.startsWith("nest:")) {
  const id = scenario.slice(5);
  await select(id);
  await page.getByRole("button", { name: "Nest", exact: true }).click();
  await page.waitForTimeout(800);
  await zoomOn(1);
  console.log("info:", (await page.$eval(".pe-info", (e) => e.innerText)).replace(/\s+/g, " "));
  const box = await page.$eval("g.pe-nest", (g) => { const b = g.getBoundingClientRect(); return { x: b.x - 20, y: b.y - 20, width: b.width + 50, height: b.height + 40 }; });
  await page.screenshot({ path: path.join(DIR, `${prefix}-nest-${id}.jpg`), type: "jpeg", quality: 60, clip: box });
  await shot("nest-full");
  // the DXF of every size (the button reads "DXF, all sizes" in the nest view)
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "DXF, all sizes" }).click()]);
  const file = path.join(process.env.DXF_DIR ?? DIR, dl.suggestedFilename());
  await dl.saveAs(file);
  const txt = (await import("node:fs")).readFileSync(file, "utf8");
  console.log("dxf:", dl.suggestedFilename(), txt.length, "bytes,", (txt.match(/\r\nBLOCK\r\n/g) ?? []).length, "blocks, $INSUNITS", /\$INSUNITS\r\n70\r\n4/.test(txt) ? "mm" : "?");
}
if (errors.length) console.log("page errors:", errors);
await browser.close();
