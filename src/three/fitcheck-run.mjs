// Fit check of all 11 garments on their person, with physics (src/three/fitcheck.ts does the measuring in the
// page). Needs the dev server on :5173. Run: node src/three/fitcheck-run.mjs [msBudget]
// Fails (exit 1) when a garment's drape fails, or when more than LIMIT of the skin it covers shows through.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LIMIT = 0.015;   // share of the covered skin points allowed out through the cloth
const EDGE = process.env.EDGE ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const budget = process.argv[2] ?? "900000";
const prof = mkdtempSync(join(tmpdir(), "fitcheck-"));
let html = "";
try {
  html = execFileSync(EDGE, ["--headless=new", `--user-data-dir=${prof}`, "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
    "--window-size=1200,800", `--virtual-time-budget=${budget}`, "--dump-dom", "http://localhost:5173/dev/3d?grid=0&demo=fitcheck"],
  { encoding: "utf8", maxBuffer: 64 << 20, timeout: 1_500_000 });
} finally { rmSync(prof, { recursive: true, force: true }); }
const m = /data-fit="([^"]*)"/.exec(html);
if (!m) { console.error("fitcheck: no result (is the dev server on :5173 running?)"); process.exit(2); }
const rows = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
let bad = 0;
console.log("garment    person  physics   body chest/waist/hip   cloth chest/waist/hip   hem   skin through");
for (const r of rows) {
  const share = r.checked ? r.through / r.checked : 0;
  const fail = r.status === "failed" || share > LIMIT;
  if (fail) bad++;
  console.log(`${r.name.padEnd(10)} ${r.body.padEnd(7)} ${r.status.padEnd(9)} ${r.bodyG.join("/").padEnd(22)} ${r.clothG.map((x) => x ?? "-").join("/").padEnd(23)} ${String(r.hem ?? "-").padEnd(5)} ${(100 * share).toFixed(1)}%${r.worstY !== null ? ` (most at ${r.worstY} cm)` : ""}${fail ? "  FAIL" : ""}`);
}
console.log(rows.length < 11 ? `\nonly ${rows.length} of 11 garments measured (raise the budget)` : bad ? `\n${bad} garment(s) fail` : "\nall 11 garments fit");
process.exit(bad || rows.length < 11 ? 1 : 0);
