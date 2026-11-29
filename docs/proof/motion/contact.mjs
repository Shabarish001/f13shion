// Contact sheet of the motion clips: frames from after-*.webm (and a before/after pair), in the Glass type.
//   node docs/proof/motion/contact.mjs   → docs/proof/motion/contact-sheet.jpg
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const DIR = "docs/proof/motion";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mo-contact-"));
// [clip, seconds, caption, crop (x, y, w, h in the 720×450 clip) or null]
const ROWS = JSON.parse(fs.readFileSync(path.join(DIR, "contact.json"), "utf8"));

const cells = ROWS.map(({ title, frames }, r) => ({
  title,
  frames: frames.map(([clip, t, cap, crop], i) => {
    const file = path.join(tmp, `r${r}-${i}.png`);
    const vf = crop ? `crop=${crop.join(":")},scale=480:-1` : "scale=480:-1";
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-ss", String(t), "-i", path.join(DIR, clip), "-frames:v", "1", "-vf", vf, file]);
    return { src: `data:image/png;base64,${fs.readFileSync(file).toString("base64")}`, cap };
  }),
}));

const font = (p) => `file://${path.resolve("node_modules", p)}`;
const html = `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: Michroma; src: url(${font("@fontsource/michroma/files/michroma-latin-400-normal.woff2")}); }
@font-face { font-family: Mono; src: url(${font("@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2")}); }
body { margin: 0; padding: 36px; background: #eef0fa; color: #1a1423; font-family: system-ui, sans-serif; width: 2000px; }
h1 { font: 400 30px Michroma; text-transform: uppercase; margin: 0 0 6px; letter-spacing: -.01em; }
p.sub { font: 500 13px Mono; letter-spacing: .08em; text-transform: uppercase; color: #5b4d5d; margin: 0 0 26px; }
section { margin-bottom: 22px; }
h2 { font: 500 13px Mono; letter-spacing: .1em; text-transform: uppercase; margin: 0 0 8px; }
.row { display: flex; gap: 10px; }
figure { margin: 0; flex: 1 1 0; background: #fff; border: 1px solid rgba(26,20,35,.12); box-shadow: 0 18px 40px -20px rgba(26,20,35,.35); }
figure img { display: block; width: 100%; }
figcaption { font: 500 11px Mono; letter-spacing: .06em; text-transform: uppercase; padding: 7px 9px; border-top: 1px solid rgba(26,20,35,.1); }
</style><h1>f13shion · motion</h1><p class="sub">docs/design/motion.md · frames from docs/proof/motion/after-*.webm</p>
${cells.map((c) => `<section><h2>${c.title}</h2><div class="row">${c.frames.map((f) => `<figure><img src="${f.src}"><figcaption>${f.cap}</figcaption></figure>`).join("")}</div></section>`).join("")}`;
const htmlFile = path.join(tmp, "sheet.html");
fs.writeFileSync(htmlFile, html);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 2072, height: 1000 } });
await page.goto(`file://${htmlFile}`);
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(DIR, "contact-sheet.jpg"), fullPage: true, type: "jpeg", quality: 82 });
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${DIR}/contact-sheet.jpg · ${ROWS.length} rows`);
