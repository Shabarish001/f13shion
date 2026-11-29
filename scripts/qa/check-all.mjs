// Every check of the project, one after another, into one HTML report: green and red per check, the exact error of
// each failure, and a screenshot of every demo step. Works on Windows and macOS. Close `npm run dev` first.
//
//   npm run check:all                       # offline: demo mode (CACHE_ONLY=1), the internet blocked
//   npm run check:all -- --online           # with the internet and the keys in .env (spends a little, fills cache/)
//   npm run check:all -- --only=demo,pack   # some of them; the report keeps the last result of the others
//   npm run check:all -- --full             # the full 3D sweeps (much slower)
//
// The report: qa-report/offline/index.html (or online/), logs beside it. qa-report/ is not committed.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HOW_TO_INSTALL, playwrightEnv } from "./playwright.mjs";
import { offlineEnv, onlineEnv, startServers } from "./servers.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = process.argv.slice(2);
const ONLINE = args.includes("--online");
const FULL = args.includes("--full");
const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const mode = ONLINE ? "online" : "offline";
const report = path.join(root, "qa-report");
const out = path.join(report, mode);
const summaryFile = path.join(out, "summary.json");
// running only some checks again: the others keep their last result
const before = only && existsSync(summaryFile) ? JSON.parse(readFileSync(summaryFile, "utf8")) : null;
if (!before) rmSync(out, { recursive: true, force: true });
else for (const id of only) rmSync(path.join(out, id), { recursive: true, force: true });
mkdirSync(path.join(out, "logs"), { recursive: true });

const git = (...a) => { try { return execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim(); } catch { return ""; } };
const commit = git("log", "-1", "--format=%h %s");
const pw = playwrightEnv(root, path.join(report, ".playwright"));
const APP_PORT = 5195, API_PORT = 8795;
const BASE = `http://localhost:${APP_PORT}`;
const net = ONLINE ? onlineEnv : offlineEnv;

// Who fixes what (ENCARGO 15).
const OWNER = { c1: "Boris · 3D (chat 1)", c3: "Boris · phone page (chat 3)", luc: "Luc · sketch, voice, app, pack", juan: "Juan · pattern" };

const ALL = [
  { id: "build", title: "Build: types and bundle", owner: "who pushed last", cmd: "npm run build" },
  { id: "pattern", title: "Pattern engine", owner: OWNER.juan, cmd: "npm run check:pattern" },
  { id: "region", title: "Region edits on the sketch", owner: OWNER.luc, cmd: "npm run check:region" },
  { id: "three", title: `3D drapes without a browser (${FULL ? "full" : "quick"} sweep)`, owner: OWNER.c1, cmd: `npx tsx src/three/check.ts${FULL ? "" : " --quick"}` },
  { id: "demo", title: "The demo script, end to end", owner: "per step, below", browser: true, cmd: "node src/integration/demo.check.mjs",
    env: () => ({ OUT: path.join(out, "demo"), DEMO_ONLINE: ONLINE ? "1" : "" }) },
  { id: "fidelity", title: "An edit changes only what was asked", owner: OWNER.luc, env: () => net,
    cmd: "npx tsx --env-file-if-exists=.env src/integration/fidelity.check.ts" },
  { id: "chain", title: "Sketch, spec, pattern and 3D agree", owner: `${OWNER.luc} / ${OWNER.juan}`, browser: true, servers: true,
    cmd: "npx tsx src/integration/chain.check.ts", env: () => ({ BASE: `${BASE}/classic` }), minutes: 45 },   // it needs the 3D on the start page
  { id: "drape", title: `3D drapes in the browser (${FULL ? "every combination" : "covering set"})`, owner: OWNER.c1, browser: true, servers: true,
    cmd: `node src/three/drape.check.mjs${FULL ? " --full" : ""}`, env: () => ({ BASE }), minutes: FULL ? 90 : 30 },
  { id: "pack", title: "Factory pack in several languages", owner: OWNER.luc, browser: true, servers: true,
    cmd: `npx tsx src/pack/check.ts pt tr${ONLINE ? " es zh" : ""} --dress`, env: () => ({ PACK_URL: BASE, PACK_OUT: path.join(out, "pack") }) },
];
const CHECKS = ALL.filter((c) => !only || only.includes(c.id));

const clean = (s) => s.replace(/\u001b\[[0-9;]*m/g, "");
function killTree(p) {
  if (process.platform === "win32") { try { execFileSync("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* gone */ } }
  else { try { process.kill(-p.pid, "SIGKILL"); } catch { /* gone */ } }
}
function run(check) {
  return new Promise((resolve) => {
    let log = "";
    const t0 = Date.now();
    const p = spawn(check.cmd, { cwd: root, shell: true, detached: process.platform !== "win32", env: { ...process.env, ...(pw ?? {}), ...(check.env?.() ?? {}) } });
    const take = (d) => { log += d; };
    p.stdout.on("data", take);
    p.stderr.on("data", take);
    const timer = setTimeout(() => { log += `\nFAIL stopped after ${check.minutes ?? 20} minutes\n`; killTree(p); }, (check.minutes ?? 20) * 60_000);
    p.on("close", (code) => { clearTimeout(timer); resolve({ code, log: clean(log), seconds: (Date.now() - t0) / 1000 }); });
  });
}

/** The lines that say what failed; the end of the log when none does. */
function problems(log) {
  const lines = log.split(/\r?\n/);
  const hit = lines.filter((l) => /^\s*(FAIL\b|✗|✘|×)|^\s+(failed|console):|error TS\d+|\b[1-9]\d* (failures?|failed|mismatch)/i.test(l) || /Error:|✖/.test(l));
  return (hit.length ? hit : lines.filter((l) => l.trim()).slice(-12)).slice(0, 40);
}

/** Whose a failing demo step is, from its words. */
function demoOwner(text) {
  if (/phone|live|client review/i.test(text)) return OWNER.c3;
  if (/factory pack|\bpack\b/i.test(text)) return OWNER.luc;
  if (/3D|drape|studio|simulat|garment to click|sleeve to click/i.test(text)) return OWNER.c1;
  if (/pattern|piece|seam/i.test(text)) return OWNER.juan;
  return OWNER.luc;
}
function demoSteps(log) {
  const shots = existsSync(path.join(out, "demo")) ? readdirSync(path.join(out, "demo"), { recursive: true }).map(String) : [];
  return [...log.matchAll(/^(PASS|FAIL)\s+(\d+)\s+(.*)$/gm)].map(([, state, n, text]) => ({
    ok: state === "PASS", n: Number(n), text, owner: demoOwner(text),
    shots: shots.filter((f) => path.basename(f).startsWith(`demo-${n.padStart(2, "0")}-`) && f.endsWith(".png")).map((f) => `demo/${f.replace(/\\/g, "/")}`),
  }));
}

const results = [];
let servers = null, serverLog = "";
console.log(`check:all · ${mode} · ${commit}`);
for (const check of CHECKS) {
  process.stdout.write(`  ${check.id.padEnd(9)} … `);
  let r;
  if (check.browser && !pw) r = { code: 1, log: `FAIL Playwright is not on this machine. Run: ${HOW_TO_INSTALL}`, seconds: 0 };
  else {
    try {
      if (check.servers && !servers) servers = await startServers({ root, online: ONLINE, apiPort: API_PORT, appPort: APP_PORT, log: (d) => { serverLog += d; } });
      r = await run(check);
    } catch (e) { r = { code: 1, log: `FAIL ${e.message}`, seconds: 0 }; }
  }
  writeFileSync(path.join(out, "logs", `${check.id}.log`), r.log);
  const ok = r.code === 0;
  const hint = !ok && /Found another Vite dev process/.test(r.log) ? "Another dev server of this folder is running: close `npm run dev` and run this again." : "";
  results.push({ ...check, commit, ok, seconds: r.seconds, problems: ok ? [] : problems(r.log), hint, steps: check.id === "demo" ? demoSteps(r.log) : [] });
  console.log(`${ok ? "PASS" : "FAIL"} (${r.seconds.toFixed(0)} s)${hint ? ` ${hint}` : ""}`);
}
servers?.stop();
if (serverLog) writeFileSync(path.join(out, "logs", "servers.log"), clean(serverLog));

for (const old of before?.results ?? []) if (!results.some((r) => r.id === old.id)) results.push({ commit: before.commit, ...old });
results.sort((a, b) => ALL.findIndex((c) => c.id === a.id) - ALL.findIndex((c) => c.id === b.id));
const changed = git("status", "--short", "--untracked-files=all", "--", "cache").split("\n").filter(Boolean).length;
const failed = results.filter((r) => !r.ok);
const stamp = new Date().toLocaleString("en-GB");

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const page = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:14px/1.45 system-ui,sans-serif;margin:24px auto;max-width:1200px;padding:0 16px;background:#f6f6f4;color:#151515}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 8px}.meta{color:#555;margin:0 0 16px}
table{border-collapse:collapse;width:100%;background:#fff}td,th{border:1px solid #ddd;padding:8px;vertical-align:top;text-align:left}
.ok{background:#e4f5e6}.bad{background:#fde5e2}.tag{font-weight:700}.ok .tag{color:#17692a}.bad .tag{color:#a8261d}
pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0 0;font-size:12px;background:#fff;border:1px solid #eee;padding:8px;max-height:320px;overflow:auto}
.steps{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px}figure{margin:0;background:#fff;border:3px solid #7cc48a;padding:6px}
figure.bad{border-color:#d9534f}figure img{width:100%;display:block}figcaption{font-size:12px;margin-top:6px;overflow-wrap:anywhere}</style>${body}</html>`;

const rows = results.map((r) => `<tr class="${r.ok ? "ok" : "bad"}"><td class="tag">${r.ok ? "PASS" : "FAIL"}</td>
<td><b>${esc(r.title)}</b> <code>${esc(r.id)}</code>${r.commit && r.commit !== commit ? ` <small>(run on ${esc(r.commit.split(" ")[0])})</small>` : ""}${r.hint ? `<br><b>${esc(r.hint)}</b>` : ""}${r.problems.length ? `<pre>${esc(r.problems.join("\n"))}</pre>` : ""}</td>
<td>${r.ok ? "" : esc(r.id === "demo" ? [...new Set(r.steps.filter((s) => !s.ok).map((s) => s.owner))].join(", ") || "see the log" : r.owner)}</td>
<td>${r.seconds.toFixed(0)} s</td><td><a href="logs/${r.id}.log">log</a></td></tr>`).join("");
const demo = results.find((r) => r.id === "demo");
const steps = demo ? `<h2>The demo, step by step (${demo.steps.filter((s) => s.ok).length}/${demo.steps.length})</h2><div class="steps">${demo.steps.map((s) =>
  `<figure class="${s.ok ? "" : "bad"}">${s.shots.map((f) => `<a href="${esc(f)}"><img loading="lazy" src="${esc(f)}" alt="Step ${s.n}"></a>`).join("") || "<p>(no screenshot)</p>"}
<figcaption><b>${s.ok ? "PASS" : "FAIL"} ${s.n}</b> ${esc(s.text)}${s.ok ? "" : `<br><b>${esc(s.owner)}</b>`}</figcaption></figure>`).join("")}</div>` : "";
writeFileSync(path.join(out, "index.html"), page(`f13shion checks · ${mode}`,
  `<h1>f13shion · all checks · ${mode.toUpperCase()}: ${failed.length ? `${failed.length} of ${results.length} FAIL` : `all ${results.length} pass`}</h1>
<p class="meta">${esc(commit)} · ${esc(stamp)} · ${ONLINE ? "internet and keys" : "demo mode (CACHE_ONLY=1), internet blocked"} · ${process.platform}${changed ? ` · this run left ${changed} changed files under cache/` : ""}</p>
<table><tr><th></th><th>Check</th><th>Whose (if it fails)</th><th>Time</th><th></th></tr>${rows}</table>${steps}`));
writeFileSync(summaryFile, JSON.stringify({ mode, commit, stamp, results: results.map(({ env: _env, ...r }) => r) }, null, 1));

const index = ["offline", "online"].flatMap((m) => {
  const f = path.join(report, m, "summary.json");
  if (!existsSync(f)) return [];
  const s = JSON.parse(readFileSync(f, "utf8")), bad = s.results.filter((r) => !r.ok);
  return [`<tr class="${bad.length ? "bad" : "ok"}"><td class="tag">${bad.length ? "FAIL" : "PASS"}</td><td><a href="${m}/index.html">${m}</a></td>
<td>${bad.length ? esc(bad.map((r) => r.id).join(", ")) : "all pass"}</td><td>${esc(s.commit)}</td><td>${esc(s.stamp)}</td></tr>`];
}).join("");
writeFileSync(path.join(report, "index.html"), page("f13shion checks", `<h1>f13shion · all checks</h1><table><tr><th></th><th>Run</th><th>Failing</th><th>Commit</th><th>When</th></tr>${index}</table>`));

console.log(`\n${results.length - failed.length}/${results.length} pass. Report: ${path.join(out, "index.html")}`);
process.exit(failed.length ? 1 : 0);
