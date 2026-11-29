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
  const more = page.getByText("More designs", { exact: false });
  if (!(await page.locator(".gl-card", { hasText: card }).count()) && (await more.count())) await more.first().click();
  await page.locator(".gl-card", { hasText: card }).first().click();
  await settle();
}
await page.locator(".gl-tabs a", { hasText: "Design & pattern" }).click();
await page.waitForSelector("g.pe-piece", { timeout: 60_000 });
await page.waitForTimeout(800);

const cmToPx = () => page.evaluate(() => document.querySelector("svg.pe-mat").getScreenCTM().a);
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
if (errors.length) console.log("page errors:", errors);
await browser.close();
