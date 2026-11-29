// End-to-end check for the command bar (Brief). Drives /dev/brief and / in headless Chromium with a fake mic.
//
//   npm run dev                                  # app on 5173, API on 8787 (or set APP_PORT / PORT)
//   node src/brief/e2e.mjs <audio-dir> [base-url]
//
// <audio-dir> holds spoken test clips (any TTS or your own voice), each about 5 s, 48 kHz mono WAV, plus
// expected.json: { "en.wav": "Light blue oxford shirt, ...", "de.wav": "...", "es.wav": "..." }.
// A silent clip is generated here. Images and SVGs are generated here too. Nothing is written to the repo.
// Needs Playwright with Chromium (preinstalled in Claude cloud sessions). Prints one line per check and
// exits 1 if any check fails.
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// CommonJS resolution so a global Playwright install (NODE_PATH) is found too.
const { chromium } = createRequire(import.meta.url)("playwright");

const AUDIO = process.argv[2];
const BASE = process.argv[3] ?? `http://localhost:${process.env.APP_PORT ?? 5173}`;
if (!AUDIO) { console.error("usage: node src/brief/e2e.mjs <audio-dir> [base-url]"); process.exit(2); }
const expected = JSON.parse(readFileSync(join(AUDIO, "expected.json"), "utf8"));
const tmp = mkdtempSync(join(tmpdir(), "brief-e2e-"));

let failed = 0;
const check = (ok, label, detail = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`); };
const words = (s) => s.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
function wordAccuracy(got, want) {
  const g = words(got), w = words(want);
  const d = Array.from({ length: w.length + 1 }, (_, i) => [i, ...Array(g.length).fill(0)]);
  for (let j = 1; j <= g.length; j++) d[0][j] = j;
  for (let i = 1; i <= w.length; i++) for (let j = 1; j <= g.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (w[i - 1] === g[j - 1] ? 0 : 1));
  return Math.max(0, 1 - d[w.length][g.length] / w.length);
}
function silentWav(seconds) {
  const n = 48000 * seconds, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  return b;
}
writeFileSync(join(tmp, "silent.wav"), silentWav(8));

const state = async (page) => JSON.parse(await page.textContent("[data-testid=state]"));
const errorText = async (page) => (await page.$(".brief-error")) ? (await page.textContent(".brief-error")).trim() : null;
const status = async (page) => (await page.textContent(".brief-status")).trim();
const briefStarts = (page, prefix, timeout = 8000) => page.waitForFunction((p) =>
  JSON.parse(document.querySelector("[data-testid=state]").textContent).brief.startsWith(p), prefix, { timeout }).then(() => true, () => false);
const idle = (page, timeout = 90_000) => page.waitForFunction(() => {
  const s = JSON.parse(document.querySelector("[data-testid=state]").textContent);
  return !s.busy.sketch && !s.busy.spec && !s.busy.transcribe && !s.task;
}, null, { timeout });

async function open(audioFile, { grant = true } = {}) {
  const args = ["--use-fake-device-for-media-stream"];
  if (audioFile) args.push(`--use-file-for-fake-audio-capture=${audioFile}`);
  if (grant) args.push("--use-fake-ui-for-media-stream");
  const browser = await chromium.launch({ args });
  const ctx = await browser.newContext({ permissions: grant ? ["microphone"] : [], viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${BASE}/dev/brief`);
  return { browser, page, errors };
}

async function holdMic(page, ms) {
  const box = await page.locator(".brief-mic").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  const t = Date.now();
  await page.mouse.up();
  return t;
}

// ---------- 1. Voice in every language: 5+ s hold, release -> text in the box ----------
// Chromium's fake mic loops the file from the moment the mic opens, so each take gets a fresh browser
// (the bar keeps the mic open between takes) and holds for the clip's length plus a little.
const clipMs = (file) => { const b = readFileSync(file); return Math.round(((b.length - 44) / b.readUInt32LE(28)) * 1000); };
const times = [];
for (const [file, want] of Object.entries(expected)) {
  const holdMs = clipMs(join(AUDIO, file)) + 400;
  for (let run = 1; run <= 2; run++) {
    const { browser, page, errors } = await open(join(AUDIO, file));
    await page.evaluate(() => document.activeElement?.blur());
    const released = await holdMic(page, holdMs);
    await page.waitForFunction(() => document.querySelector(".brief-input").value || document.querySelector(".brief-error"), null, { timeout: 15_000 });
    const ms = Date.now() - released;
    const got = await page.inputValue(".brief-input");
    const acc = wordAccuracy(got, want);
    times.push(ms);
    check(ms < 1500 && acc >= 0.8, `voice ${file} run ${run} (${holdMs} ms hold): ${ms} ms after release, ${(acc * 100).toFixed(0)}% words`, JSON.stringify(got || await errorText(page)));
    check(errors.length === 0, `no console errors (${file} run ${run})`, errors.join(" | "));
    await browser.close();
  }
}
// Space bar does the same as the button when no field has focus.
{
  const [file] = Object.keys(expected);
  const { browser, page, errors } = await open(join(AUDIO, file));
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.down("Space");
  await page.waitForTimeout(clipMs(join(AUDIO, file)) + 400);
  const t = Date.now();
  await page.keyboard.up("Space");
  await page.waitForFunction(() => document.querySelector(".brief-input").value || document.querySelector(".brief-error"), null, { timeout: 15_000 });
  const got = await page.inputValue(".brief-input");
  check(wordAccuracy(got, expected[file]) >= 0.8, `space bar ${file}: ${Date.now() - t} ms after release`, JSON.stringify(got));
  check(errors.length === 0, `no console errors (space bar)`, errors.join(" | "));
  await browser.close();
}

// ---------- 2. Silence, Escape, typing, routing, chips, import ----------
{
  const { browser, page, errors } = await open(join(tmp, "silent.wav"));
  let calls = 0;
  page.on("request", (r) => { if (r.url().endsWith("/api/transcribe")) calls++; });
  await holdMic(page, 2000);
  await page.waitForSelector(".brief-error", { timeout: 5000 });
  check(calls === 0, "silence: no server call", await errorText(page));

  // Escape while holding throws the take away.
  await page.fill(".brief-input", "");
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.down("Space");
  await page.waitForTimeout(800);
  await page.keyboard.press("Escape");
  await page.keyboard.up("Space");
  await page.waitForTimeout(500);
  check(calls === 0 && (await page.getAttribute(".brief-mic", "class")).includes("idle"), "Escape cancels a recording");

  // Space inside the text box types a space.
  await page.fill(".brief-input", "Navy");
  await page.focus(".brief-input");
  await page.keyboard.press("End");
  await page.keyboard.press("Space");
  check((await page.inputValue(".brief-input")) === "Navy ", "space in the text box types a space");

  // Typing + Enter starts a design and shows progress.
  await page.fill(".brief-input", "Navy denim shirt with western yoke");
  const seen = new Set();
  const watch = setInterval(async () => { try { const s = await status(page); if (s) seen.add(s); } catch {} }, 100);
  await page.press(".brief-input", "Enter");
  await page.waitForTimeout(300);
  check((await state(page)).brief === "Navy denim shirt with western yoke", "Enter sends: brief set");
  await idle(page);
  clearInterval(watch);
  check([...seen].some((s) => s.startsWith("Drawing")), "progress shown while drawing", [...seen].join(" → "));
  check(!(await errorText(page)) || !/microphone|import|transcri/i.test(await errorText(page)), "design ran; the bar is idle again", await errorText(page) ?? "no error");

  // With a design: the text goes through routeText (stub says "new-design" -> runDesign).
  // (the edit loop's router decides first: a real model call, so allow it a few seconds)
  await page.fill(".brief-input", "Grey cotton hoodie with kangaroo pocket");
  await page.press(".brief-input", "Enter");
  const routedAt = Date.now();
  check(await briefStarts(page, "Grey cotton hoodie"), "with a design, a new garment still starts a new design", `${Date.now() - routedAt} ms to start`);
  await idle(page);

  // A chip starts its design.
  await page.click(".brief-chip >> nth=3");
  await page.waitForTimeout(300);
  check((await state(page)).brief.startsWith("Emerald silk wrap dress"), "chip starts a design", await status(page));
  await idle(page);

  // Import with the repo's real garment samples (the server refuses drawings that aren't clothes).
  // The hand-drawn dress is blown up to 2400x3200 first, so the bar must scale it down before upload.
  const sample = (name) => readFileSync(new URL(`../sketch/samples/${name}`, import.meta.url));
  const dressPng = sample("hand-drawn-dress.png");
  const png = Buffer.from((await page.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = document.createElement("canvas"); c.width = 2400; c.height = 3200;
    c.getContext("2d").drawImage(img, 0, 0, 2400, 3200);
    return c.toDataURL("image/png");
  }, dressPng.toString("base64"))).split(",")[1], "base64");
  const svg = sample("line-art-dress.svg").toString("utf8");
  let uploaded = null;
  await page.route("**/api/import", async (r) => { uploaded = r.request().postDataBuffer()?.length ?? 0; await r.continue(); });
  const importSeen = new Set();
  const watch2 = setInterval(async () => { try { const s = await status(page); if (s) importSeen.add(s); } catch {} }, 100);
  await page.setInputFiles("input[type=file]", { name: "photo.png", mimeType: "image/png", buffer: png });
  await page.waitForTimeout(300);
  await idle(page);
  clearInterval(watch2);
  check([...importSeen].includes("Reading your sketch…"), "upload PNG: progress", [...importSeen].join(" → "));
  check((await state(page)).sketch.source === "import", "upload PNG: imported", `${await errorText(page) ?? "no error"}; ${png.length} B picked, ${uploaded === null ? "no server upload (client stub)" : `${uploaded} B uploaded`}`);
  check((await page.inputValue(".brief-input")) === (await state(page)).brief, "import fills the box with the brief it read");

  await page.setInputFiles("input[type=file]", { name: "sketch.svg", mimeType: "image/svg+xml", buffer: Buffer.from(svg) });
  await page.waitForTimeout(200); await idle(page);
  check((await state(page)).sketch.source === "import", "upload SVG: imported", await errorText(page) ?? "no error");

  // Drag-and-drop anywhere on the page.
  const dropped = await page.evaluateHandle((svgText) => {
    const dt = new DataTransfer();
    dt.items.add(new File([svgText], "drop.svg", { type: "image/svg+xml" }));
    return dt;
  }, svg);
  await page.dispatchEvent("h1", "dragenter", { dataTransfer: dropped });
  const overlay = await page.isVisible(".brief-drop");
  await page.dispatchEvent("h1", "drop", { dataTransfer: dropped });
  await page.waitForTimeout(200);
  check(overlay && !(await page.isVisible(".brief-drop")), "drag-and-drop: overlay shows, then hides on drop");
  check((await status(page)).startsWith("Reading") || (await state(page)).sketch.source === "import", "drag-and-drop: import starts", await status(page));
  await idle(page);

  // Paste an image file and paste SVG markup as text.
  // The clipboard is built in the page from a fixed kind; no code is passed as text (no eval / new Function).
  for (const [label, kind] of [["paste image", "png"], ["paste SVG text", "svg"]]) {
    await page.evaluate(([kind, s]) => {
      const dt = new DataTransfer();
      if (kind === "png") dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], "p.png", { type: "image/png" }));
      else dt.setData("text/plain", s);
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }, [kind, svg]);
    await page.waitForTimeout(300);
    const err = await errorText(page);
    // The 4-byte "PNG" is not a real image, so it must be rejected clearly; the SVG must import.
    if (label === "paste image") check(!!err && err.includes("couldn't be opened"), `${label}: handled (broken image rejected)`, err);
    else check(!(err && /import|svg/i.test(err)) && ((await status(page)).startsWith("Reading") || (await state(page)).sketch.source === "import"), `${label}: imports`, err ?? await status(page));
    await idle(page);
  }
  // Plain text pasted into the box is just text.
  await page.fill(".brief-input", "");
  await page.focus(".brief-input");
  await page.evaluate(() => {
    const dt = new DataTransfer(); dt.setData("text/plain", "wide collar");
    const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
    document.querySelector(".brief-input").dispatchEvent(ev);
    if (!ev.defaultPrevented) document.execCommand("insertText", false, "wide collar");
  });
  check((await page.inputValue(".brief-input")) === "wide collar", "plain text paste stays text");

  // Rejected types.
  for (const [name, type, want] of [["notes.txt", "text/plain", "can't be imported"], ["scan.pdf", "application/pdf", "can't be imported"], ["phone.heic", "image/heic", "HEIC"]]) {
    await page.setInputFiles("input[type=file]", { name, mimeType: type, buffer: Buffer.from("not an image") });
    await page.waitForTimeout(300);
    const err = await errorText(page);
    check(!!err && err.includes(want), `reject ${name}`, err);
  }
  await page.fill(".brief-input", "White linen shirt, mandarin collar, short sleeves");
  await page.press(".brief-input", "Enter");
  check(await briefStarts(page, "White linen"), "typing still works after a rejected import");
  await idle(page);
  check(errors.length === 0, "no console errors (bar)", errors.join(" | "));
  await browser.close();
}

// ---------- 3. Failures: no mic permission, transcription down ----------
{
  const { browser, page } = await open(null, { grant: false });
  await holdMic(page, 800);
  await page.waitForSelector(".brief-error", { timeout: 5000 });
  check(true, "no mic permission: clear message", await errorText(page));
  await page.fill(".brief-input", "Black double-breasted wool coat with peak lapels");
  await page.press(".brief-input", "Enter");
  await page.waitForTimeout(300);
  check((await state(page)).brief.startsWith("Black double"), "no mic permission: typing still works");
  await browser.close();
}
{
  const file = Object.keys(expected)[0];
  const { browser, page } = await open(join(AUDIO, file));
  await page.route("**/api/transcribe", (r) => r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "Transcription failed. Try again, or type your design." }) }));
  await holdMic(page, 2000);
  await page.waitForSelector(".brief-error", { timeout: 5000 });
  check((await state(page)).busy.transcribe === false, "transcription down: clear message, not stuck", await errorText(page));
  await browser.close();
}

// ---------- 4. Main app at 1280 px and on a phone ----------
for (const [label, viewport] of [["1280", { width: 1280, height: 800 }], ["phone", { width: 390, height: 844 }]]) {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport })).newPage();
  await page.goto(BASE + "/");
  const bar = await page.locator(".brief-bar").boundingBox();
  const row = await page.locator(".brief-row").boundingBox();
  check(bar && row && row.x + row.width <= viewport.width + 1, `layout ${label}: bar fits the width`, `${Math.round(row?.width ?? 0)} px`);
  await page.keyboard.press("Tab");
  await page.screenshot({ path: join(tmp, `app-${label}.png`) });
  await browser.close();
}

const sorted = [...times].sort((a, b) => a - b);
console.log(`\nvoice release->text: median ${sorted[Math.floor(sorted.length / 2)]} ms, max ${sorted.at(-1)} ms over ${sorted.length} runs`);
console.log(`screenshots: ${tmp}`);
console.log(failed ? `${failed} check(s) FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
