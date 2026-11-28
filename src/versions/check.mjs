// Versions by comment, end to end in the Glass /sketch screen: draw the demo design, pin the demo comment on its
// part, wait for V2, check V1 and V2 are side by side, try "Use this version" and undo. Screenshots to OUT.
//   CACHE_ONLY=1 npm run dev                                       # in another terminal (or live, to warm cache/)
//   NODE_PATH=$(npm root -g) node src/versions/check.mjs [0|1|all]  # 0 = oxford shirt, 1 = wrap dress
// Env: URL (default http://localhost:5173), OUT (screenshot folder, default the system temp dir), MAX_MS (V2 limit).
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const DEMOS = [
  { brief: "Light blue oxford shirt, button-down collar, chest pocket", part: "Collar", text: "Points a little longer" },
  { brief: "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves", part: "Skirt", text: "Add a high slit on the left side" },
];
const URL = process.env.URL ?? "http://localhost:5173";
const OUT = process.env.OUT ?? os.tmpdir();
const MAX_MS = Number(process.env.MAX_MS ?? 3000);
const which = process.argv[2] ?? "all";
const list = which === "all" ? [0, 1] : [Number(which)];

const browser = await chromium.launch();
let failed = 0;
for (const i of list) {
  const d = DEMOS[i];
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const ok = (cond, what) => { console.log(`${cond ? "PASS" : "FAIL"} [${i}] ${what}`); if (!cond) failed++; };
  try {
    await page.goto(`${URL}/sketch`);
    await page.fill("#gl-reply", d.brief);
    await page.press("#gl-reply", "Enter");
    let t0 = Date.now();
    await page.waitForFunction(() => window.__versions?.useVersions.getState().versions.length === 1, null, { timeout: 180_000 });
    await page.waitForFunction(() => !document.querySelector(".sk-progress"), null, { timeout: 60_000 });
    const v1ms = Date.now() - t0;
    ok(true, `V1 drawn in ${v1ms} ms`);
    await page.getByRole("button", { name: "Comment", exact: true }).click();
    // Click the part on the drawing itself (centre of its box), as a designer would.
    const box = await page.evaluate((part) => {
      const v = window.__versions.useVersions.getState().versions[0];
      const ids = v.sketch.parts[part.toLowerCase() === "sleeves" ? "sleeve" : part.toLowerCase()] ?? [];
      const rs = ids.map((id) => document.querySelector(`.sk-host svg #${CSS.escape(id)}`)?.getBoundingClientRect()).filter(Boolean);
      const r = rs.sort((a, b) => b.width * b.height - a.width * a.height)[0];
      return r ? { x: r.left + r.width / 2, y: r.top + r.height * 0.4 } : null;
    }, d.part);
    ok(!!box, `${d.part} found on the drawing`);
    await page.mouse.click(box.x, box.y);
    const card = page.getByRole("dialog", { name: new RegExp(`New comment on ${d.part}`, "i") });
    ok(await card.isVisible(), "comment card opens on the clicked part");
    await page.fill("#vr-text", d.text);
    await page.screenshot({ path: path.join(OUT, `versions-${i}-1-comment.png`) });
    t0 = Date.now();
    await page.press("#vr-text", "Enter");
    await page.waitForSelector(".vr-compare", { timeout: 240_000 });
    const v2ms = Date.now() - t0;
    ok(v2ms <= MAX_MS, `V2 drawn and shown next to V1 in ${v2ms} ms (limit ${MAX_MS})`);
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, `versions-${i}-2-compare.png`) });
    const st = await page.evaluate(() => { const s = window.__versions.useVersions.getState(); return { n: s.versions.length, current: s.current, pin: s.pins[0], cmp: s.compare }; });
    ok(st.n === 2 && st.current === 2 && st.pin?.made === 2 && st.cmp?.join() === "1,2", "two versions, V2 live, pin 1 made V2, comparing V1/V2");
    ok(await page.locator('.vr-fig[data-version="1"] svg').count() === 1 && await page.locator('.vr-fig[data-version="2"] svg').count() === 1, "both drawings on screen side by side");
    await page.locator('.vr-fig[data-version="1"]').getByRole("button", { name: "Use this version" }).click();
    ok(await page.evaluate(() => window.__versions.useVersions.getState().current) === 1, "Use this version: V1 is live again");
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    ok(await page.evaluate(() => window.__versions.useVersions.getState().current) === 2, "Undo: back to V2");
    await page.getByRole("button", { name: "Comment", exact: true }).click(); // leave comment mode
    await page.locator(".vr-pin").first().click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `versions-${i}-3-pin.png`) });
    ok(errors.length === 0, `no console errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
  } catch (e) {
    ok(false, String(e));
    await page.screenshot({ path: path.join(OUT, `versions-${i}-error.png`) }).catch(() => {});
  }
  await page.close();
}
await browser.close();
console.log(failed ? `${failed} check(s) failed` : `all passed · screenshots in ${OUT}`);
process.exit(failed ? 1 : 0);
