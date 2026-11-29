// The backup video of the demo, in case the stage fails: the demo script (docs/demo-script.md, driven by
// src/integration/demo.check.mjs) played from the cache, with the internet off, and filmed at 1920×1080.
//
//   npm run demo:video                 # -> qa-report/video/demo-backup.webm (other tabs: demo-backup-tab-2.webm…)
//   DEMO_ONLINE=1 npm run demo:video   # the same, live
//
// Close `npm run dev` first. qa-report/ is not committed: copy the video where you keep it.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HOW_TO_INSTALL, playwrightEntry } from "./playwright.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const out = path.join(root, "qa-report", "video");
const raw = path.join(out, "raw");
rmSync(out, { recursive: true, force: true });
mkdirSync(raw, { recursive: true });

const entry = playwrightEntry(root);
if (!entry) { console.error(`Playwright is not on this machine. Run: ${HOW_TO_INSTALL}`); process.exit(1); }

const child = spawn(process.execPath, ["--require", path.join(here, "record-preload.cjs"), path.join(root, "src", "integration", "demo.check.mjs")], {
  cwd: root, stdio: "inherit",
  env: { ...process.env, ...(entry.env ?? {}), QA_PLAYWRIGHT: entry.file, QA_VIDEO_DIR: raw, OUT: path.join(out, "steps") },
});
child.on("close", (code) => {
  const films = existsSync(raw) ? readdirSync(raw).filter((f) => f.endsWith(".webm")).map((f) => path.join(raw, f)) : [];
  films.sort((a, b) => statSync(b).size - statSync(a).size);            // the app's own tab is by far the longest
  films.forEach((f, i) => renameSync(f, path.join(out, i ? `demo-backup-tab-${i + 1}.webm` : "demo-backup.webm")));
  if (!films.length) { console.error("No video was recorded."); process.exit(1); }
  const main = path.join(out, "demo-backup.webm");
  console.log(`\nVideo: ${main} (${(statSync(main).size / 1e6).toFixed(1)} MB)${films.length > 1 ? ` + ${films.length - 1} other tab(s)` : ""}`);
  if (code) console.log("Some demo steps failed (see above): watch the video before relying on it.");
  process.exit(code ?? 0);
});
