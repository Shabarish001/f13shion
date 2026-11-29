// Functional audit: every button, tab, chip, select, slider and switch on every screen must DO something visible.
// For each control: set the screen up, snapshot (store, URL, DOM, screenshot, network, downloads, popups), use the
// control, snapshot again. PASS = at least one observable change and no new console error. Controls that a click
// reveals (menus, panels) are audited one level deeper (open the parent, then use the child).
//
//   node scripts/qa/audit-all.mjs                    # starts its own server+app offline (CACHE_ONLY=1)
//   AUDIT_ONLINE=1 node scripts/qa/audit-all.mjs     # same, with the keys in .env (F13 + Gemini)
//   AUDIT_URL=http://localhost:5180 node scripts/qa/audit-all.mjs   # an app that is already up
//   AUDIT_ONLY=studio,pattern ...                    # only some scenarios (one process, in order)
//   AUDIT_MERGE=1 node scripts/qa/audit-all.mjs      # only rebuild the report from qa-report/audit/parts/*
// Without AUDIT_ONLY each screen runs in its own process, side by side (start, sketch, pattern, studio, pack); a busy
// machine slows the 3D a lot (every change re-simulates the cloth, ~15-20 s). The sketch and pattern start every
// control from the same clean design (the app's autosave, restored and reloaded), the studio keeps its state.
// Read the FALLA rows: "error del script" (a timeout, a reload) is the audit's own trouble, not the app's; a current
// page dot or a tab that is already selected rightly does nothing.
// Env: PORT / APP_PORT (default 8795 / 5180). Output: qa-report/audit/index.html + results.json + parts/<screen>/.
import { createRequire } from "node:module";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { playwrightEnv, HOW_TO_INSTALL } from "./playwright.mjs";
import { startServers } from "./servers.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const OUT = process.env.AUDIT_OUT ?? path.join(root, "qa-report", "audit");
const SHOTS = path.join(OUT, "shots");
const ONLINE = process.env.AUDIT_ONLINE === "1";
const ONLY = (process.env.AUDIT_ONLY ?? "").split(",").filter(Boolean);
const API_PORT = Number(process.env.PORT ?? 8795), APP_PORT = Number(process.env.APP_PORT ?? 5180);

const env = playwrightEnv(root, path.join(root, "qa-report", ".playwright"));
if (!env) { console.error(`Playwright is not on this machine. Run: ${HOW_TO_INSTALL}`); process.exit(1); }
if (env.NODE_PATH) { process.env.NODE_PATH = env.NODE_PATH; (await import("node:module")).default._initPaths(); }
const { chromium } = createRequire(path.join(root, "package.json"))("playwright");

const MERGE = process.env.AUDIT_MERGE === "1";   // only rebuild the report from qa-report/audit/parts/*
if (!MERGE) rmSync(OUT, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });

let URL = process.env.AUDIT_URL, stop = () => {};
if (!URL) ({ base: URL, stop } = await startServers({ root, online: ONLINE, apiPort: API_PORT, appPort: APP_PORT, log: process.env.VERBOSE ? (s) => process.stdout.write(s) : null }));
process.on("exit", () => stop());

const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--enable-unsafe-swiftshader"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
if (!ONLINE) await ctx.route("**/*", (r) => (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(r.request().url()) ? r.continue() : r.abort("internetdisconnected")));
// ---------- signals ----------
const consoleErrors = [];
let requests = [], downloads = [], popups = [], choosers = [], crashed = false;
let page;
async function newPage() {
  if (page) await page.close().catch(() => {});
  page = await ctx.newPage();
  crashed = false;
  page.on("crash", () => { crashed = true; consoleErrors.push("la pestaña se cayó (page crashed)"); });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${String(e).slice(0, 300)}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::ERR_FAILED|favicon/.test(m.text())) consoleErrors.push(m.text().slice(0, 300)); });
  page.on("request", (r) => { const u = r.url(); if (!/\/(@vite|@fs|node_modules|src\/|@react-refresh)|\.(js|css|png|jpg|svg|woff2?|glb|hdr|ktx2|wasm|frag|json)(\?|$)/.test(u) || /\/api\//.test(u)) { const q = `${r.method()} ${u.replace(URL, "")}`; if (q !== "GET /api/health") requests.push(q); } });   // the health poll runs on its own
  page.on("download", (d) => downloads.push(d.suggestedFilename()));
  page.on("filechooser", (f) => choosers.push(f.isMultiple() ? "varios" : "uno"));
}
ctx.on("page", (p) => { if (p !== page) popups.push(p); });
await newPage();

const snapshot = () => page.evaluate(() => {
  const strip = (v, d = 0) => {
    if (d > 6 || v == null) return v ?? null;
    if (typeof v === "function") return undefined;
    if (Array.isArray(v)) return v.length > 60 ? `[${v.length}]` + JSON.stringify(v.slice(0, 3)).length : v.map((x) => strip(x, d + 1));
    if (typeof v === "object") { const o = {}; for (const k of Object.keys(v)) { const s = strip(v[k], d + 1); if (s !== undefined) o[k] = s; } return o; }
    if (typeof v === "string" && v.length > 400) return `${v.length}:${v.slice(0, 80)}${v.slice(-80)}`;
    return v;
  };
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
  const stores = {};
  for (const k of ["__store", "__agent", "__region", "__c3", "__versions", "__studio"]) {
    try { const w = window[k]; const st = w?.getState?.() ?? w?.state?.(); if (st) stores[k] = hash(JSON.stringify(strip(st))); } catch { /* skip */ }
  }
  // one hash per element (tag, attributes but style/qa key, own text, form value), keyed by its path in the tree
  const dom = {};
  const walk = (e, p) => {
    let a = e.tagName;
    for (const at of e.attributes) if (at.name !== "style" && at.name !== "data-qa-key") a += ` ${at.name}=${at.value.length > 200 ? at.value.length + hash(at.value) : at.value}`;
    for (const n of e.childNodes) if (n.nodeType === 3) a += n.textContent;
    if ("value" in e && /INPUT|SELECT|TEXTAREA/.test(e.tagName)) a += `=${e.type === "checkbox" || e.type === "radio" ? e.checked : e.value}`;
    const st = e.getAttribute?.("style"); if (st && /display|visibility|opacity: 0|transform/.test(st)) a += ` style:${st.replace(/[\d.]+/g, "#")}`;
    dom[p] = hash(a);
    let i = 0; for (const c of e.children) walk(c, `${p}/${i++}`);
  };
  walk(document.body, "b");
  return { url: location.pathname + location.search + location.hash, stores, dom, text: hash(document.body.innerText), title: document.title };
});

const ENUM = `(() => {
  const sel = 'button, [role=button], [role=tab], [role=switch], [role=radio], [role=checkbox], [role=menuitem], [role=option], [role=slider], input, select, textarea, a[href], summary, [tabindex="0"]';
  const seen = new Map(); const out = [];
  const label = (e) => (e.getAttribute("aria-label") || e.getAttribute("title") || (e.innerText || "").trim() || e.getAttribute("placeholder") || e.getAttribute("name") || e.id || e.getAttribute("data-agent") || e.className?.baseVal || e.className || e.tagName).toString().replace(/\\s+/g, " ").slice(0, 70);
  for (const e of document.querySelectorAll(sel)) {
    const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    if (r.width < 3 || r.height < 3 || cs.visibility === "hidden" || cs.display === "none" || +cs.opacity === 0) continue;
    if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) continue;
    if (e.closest("[aria-hidden=true],[inert]")) continue;
    if (e.matches('[tabindex="0"]') && e.querySelector(sel)) continue;
    const hit = document.elementFromPoint(Math.min(innerWidth - 1, r.left + r.width / 2), Math.min(innerHeight - 1, r.top + r.height / 2));
    const covered = hit && hit !== e && !e.contains(hit) && !hit.contains(e);
    const kind = e.tagName === "INPUT" ? "input:" + (e.type || "text") : e.tagName === "SELECT" ? "select" : e.tagName === "TEXTAREA" ? "textarea" : (e.getAttribute("role") || e.tagName.toLowerCase());
    const base = kind + "|" + label(e);
    const n = (seen.get(base) ?? 0) + 1; seen.set(base, n);
    const key = base + "#" + n;
    e.setAttribute("data-qa-key", key);
    out.push({ key, kind, label: label(e), current: e.getAttribute("aria-current") === "page", disabled: e.disabled || e.getAttribute("aria-disabled") === "true", covered: !!covered,
      area: (e.closest("[class*=gl-],[class*=sd-],[class*=pk-],[class*=fc-],[class*=sk-],[class*=pe-],[class*=vr-]")?.className?.toString().split(" ")[0]) || "",
      title: e.getAttribute("title") || "", box: { x: r.left, y: r.top, w: r.width, h: r.height } });
  }
  return out;
})()`;
const enumerate = () => page.evaluate(ENUM);

const wait = (ms) => page.waitForTimeout(ms);
async function settle(ms = 60_000) {
  await wait(250);
  await page.waitForFunction(() => {
    const s = window.__store?.getState();
    const a = window.__agent?.state?.();
    return (!s || (!s.busy?.sketch && !s.busy?.spec)) && !document.querySelector(".edit-toast--working, .sk-progress") && (!a || (!a.busy && !a.queue?.length));
  }, null, { timeout: ms }).catch(() => {});
  await wait(350);
}

// the shader background moves on its own: hidden while the page is photographed
async function shotPng() { return page.screenshot({ type: "jpeg", quality: 55, scale: "css", animations: "disabled", style: ".gl-shader{visibility:hidden!important}" }).catch(() => null); }
const domDiff = (a, b, noisy) => { let n = 0; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[k] !== b[k] && !noisy.has(k)) n++; return n; };
const same = (a, b) => a && b && a.length === b.length && a.equals(b);

// ---------- scenarios ----------
const isUp = () => page.evaluate(() => !!window.__store).catch(() => false);
async function open(p) {
  if (crashed || page.isClosed()) await newPage();
  await page.goto(`${URL}${p}`, { timeout: 60_000 }).catch(async () => { await newPage(); await page.goto(`${URL}${p}`, { timeout: 60_000 }); });
  await page.waitForFunction(() => !!window.__store || document.readyState === "complete", null, { timeout: 30_000 });
  await wait(600);
}
// each screen is audited on the Oxford shirt: a control that loaded another design (a card, a version) is undone here
const hasDesign = () => crashed ? Promise.resolve(false) : page.evaluate(() => !!window.__store?.getState().sketch?.svg && /oxford/i.test(window.__store.getState().brief)).catch(() => false);
async function ensureDesign(card = "Oxford shirt") {
  if (await hasDesign()) return;
  await open("/");
  await page.locator(".gl-card", { hasText: card }).first().click();
  await settle(180_000);
  await page.waitForFunction(() => !!window.__store.getState().sketch?.svg, null, { timeout: 120_000 }).catch(() => {});
  await settle();
}
const dots = (label) => page.locator(".gl-dots").getByRole("button", { name: label, exact: true }).click();
async function toRoute(route, dotLabel) {
  if (await page.evaluate(() => location.pathname) === route) return;
  await dots(dotLabel).catch(async () => { await page.evaluate((r) => { history.pushState(null, "", r); dispatchEvent(new PopStateEvent("popstate")); }, route); });
  await page.waitForFunction((r) => location.pathname === r, route, { timeout: 10_000 }).catch(() => {});
  await wait(900);
}
const closeOverlays = async () => { for (let i = 0; i < 2; i++) { await page.keyboard.press("Escape").catch(() => {}); await wait(120); } };

// A clean start for every control: the first time, draw the Oxford shirt and keep the browser's storage (the app
// autosaves the design there, src/glass/autosave.ts); after that, put that storage back and reload the screen, so
// what an earlier control changed (a colour, a mode, a version) never hides the next one.
let clean = null;
async function fresh(route, dotLabel) {
  if (!clean || crashed) {
    if (crashed) await newPage();
    await ensureDesign(); await toRoute(route, dotLabel); await settle();
    clean = await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(localStorage))));
    return;
  }
  await page.evaluate((c) => { localStorage.clear(); for (const [k, v] of Object.entries(JSON.parse(c))) localStorage.setItem(k, v); }, clean).catch(() => {});
  await open(route);
  await page.waitForFunction(() => !!window.__store?.getState().sketch?.svg, null, { timeout: 20_000 }).catch(() => {});
  if (!(await hasDesign())) { clean = null; return fresh(route, dotLabel); }
  await settle(20_000);
}

const SCENARIOS = [
  { id: "start", name: "Inicio (diseños)", setup: async () => { await open("/"); } },
  { id: "sketch", name: "Boceto", setup: async () => { await fresh("/sketch", "Sketch"); } },
  { id: "pattern", name: "Patrón", setup: async () => { await fresh("/pattern", "Design & pattern"); await page.waitForSelector("g.pe-piece", { timeout: 30_000 }).catch(() => {}); await closeOverlays(); } },
  { id: "studio", name: "Estudio 3D", setup: async () => { await ensureDesign(); await toRoute("/studio", "3D studio"); await page.waitForSelector(".gl-3d canvas", { timeout: 60_000 }).catch(() => {}); await wait(2500); await closeOverlays(); } },
  // the pack reads the design the app saved (src/pack/snapshot.ts): save the Oxford shirt's, then open /pack
  { id: "pack", name: "Factory pack", setup: async () => {
    const onPack = await page.evaluate(() => location.pathname === "/pack" && !/No design was sent/.test(document.body.innerText)).catch(() => false);
    if (!onPack) {
      await ensureDesign();
      await page.evaluate(async () => { const m = await import("/src/pack/snapshot.ts"); m.saveSnapshot(m.snapshotOf(window.__store.getState())); });
    }
    await open("/pack?lang=en"); await wait(3000);
  } },
].filter((s) => !ONLY.length || ONLY.includes(s.id));

// Controls not to press automatically (reason shown in the report).
const SKIP = [
  [/hold.*(talk|space)|push to talk|microphone|^mic\b/i, "micrófono: necesita voz real"],
  [/^input:file\|/i, "subida de archivo: requiere elegir un archivo"],
  [/^a\|.*(github|devpost|http)/i, "enlace externo"],
];
const skipReason = (c) => SKIP.find(([re]) => re.test(c.key) || re.test(c.label))?.[1];

async function use(c) {
  const loc = page.locator(`[data-qa-key="${c.key.replace(/"/g, '\\"')}"]`).first();
  if (!(await loc.count())) return "no encontrado tras preparar";
  if (c.kind === "input:range" || c.kind === "slider") {
    const v = await loc.evaluate((e) => { const min = +(e.min || 0), max = +(e.max || 100), cur = +e.value; const t = cur > (min + max) / 2 ? min + (max - min) * 0.25 : min + (max - min) * 0.75; return String(e.step && e.step !== "any" ? Math.round(t / +e.step) * +e.step : t); }).catch(() => null);
    if (v == null) { await loc.focus(); await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowRight"); } else await loc.fill(v);
    return `valor → ${v}`;
  }
  if (c.kind === "select") {
    const opts = await loc.evaluate((e) => [...e.options].map((o) => o.value).filter((v) => v !== e.value));
    if (!opts.length) return "sin otra opción";
    await loc.selectOption(opts[0]); return `opción → ${opts[0]}`;
  }
  if (/^input:(text|search|number|email|)$|^textarea$/.test(c.kind)) {
    if (c.kind === "input:number") { await loc.fill(String((+(await loc.inputValue()) || 0) + 1)); await loc.press("Tab"); return "número +1"; }
    await loc.fill("qa"); return "escribe «qa» (sin enviar)";
  }
  await loc.click({ timeout: 4000, force: c.covered }).catch(async () => { await loc.dispatchEvent("click", {}, { timeout: 3000 }).catch(() => {}); });
  return "clic";
}

const results = [];
let shotN = 0;
async function audit(sc, c, parent) {
  const id = `${sc.id}-${String(++shotN).padStart(3, "0")}`;
  const row = { screen: sc.name, control: c.label, key: c.key, kind: c.kind, area: c.area, parent: parent?.label ?? "", expected: c.title || c.label, status: "", did: "", shot: "", errors: [] };
  results.push(row);
  const reason = skipReason(c);
  if (reason) { row.status = "OMITIDO"; row.did = reason; return []; }
  if (c.current) { row.status = "OMITIDO"; row.did = "ya estás en esta pantalla (no debe hacer nada)"; return []; }
  if (c.disabled) { row.status = "DESACTIVADO"; row.did = "el control está desactivado en este estado"; return []; }
  try {
    const T = Date.now(); const tm = (w) => process.env.VERBOSE_T && console.log(`   t ${w} ${Date.now() - T} ms`);
    await sc.setup(); tm("setup");
    if (parent) { await enumerate(); const pr = await use(parent); await settle(20_000); row.did = `abre «${parent.label}» (${pr}) → `; }
    let list = await enumerate();
    let me = list.find((x) => x.key === c.key) ?? list.find((x) => x.label === c.label && x.kind === c.kind);
    if (!me && parent) {   // the parent was left open and the click closed it: open it again
      await use({ ...parent, key: (list.find((x) => x.label === parent.label && x.kind === parent.kind) ?? parent).key }); await settle(20_000);
      list = await enumerate();
      me = list.find((x) => x.key === c.key) ?? list.find((x) => x.label === c.label && x.kind === c.kind);
    }
    if (!me) { row.status = "NO VISIBLE"; row.did += "no aparece tras preparar la pantalla"; return []; }
    c = { ...c, key: me.key, covered: me.covered };
    const s1 = await snapshot(); const p1 = await shotPng();
    await wait(500); const p1b = await shotPng(); const s1b = await snapshot();
    const noisyPx = !same(p1, p1b), noisyStores = Object.keys(s1.stores).filter((k) => s1.stores[k] !== s1b.stores[k]);
    const noisyDom = new Set(Object.keys({ ...s1.dom, ...s1b.dom }).filter((k) => s1.dom[k] !== s1b.dom[k]));
    requests = []; downloads = []; popups = []; choosers = []; const e0 = consoleErrors.length;
    tm("before"); const how = await use(c); tm("use");
    await settle(ONLINE ? 120_000 : 45_000); tm("settle");
    await wait(500);
    const s2 = await snapshot(); const p2 = await shotPng();
    const after = await enumerate();
    const effects = [];
    if (s2.url !== s1b.url) effects.push(`URL ${s1b.url} → ${s2.url}`);
    for (const k of Object.keys(s2.stores)) if (s2.stores[k] !== s1b.stores[k] && !noisyStores.includes(k)) effects.push(`estado ${k.replace("__", "")}`);
    const nd = domDiff(s1b.dom, s2.dom, noisyDom); if (nd) effects.push(`DOM (${nd} elementos)`);
    if (choosers.length) effects.push("abre el selector de archivos");
    if (s2.text !== s1b.text) effects.push("texto");
    if (!same(p2, p1b) && !noisyPx) effects.push("píxeles");
    if (requests.length) effects.push(`red: ${[...new Set(requests)].slice(0, 3).join(", ")}${requests.length > 3 ? "…" : ""}`);
    if (downloads.length) effects.push(`descarga: ${downloads.join(", ")}`);
    if (popups.length) { effects.push(`pestaña nueva: ${popups.map((p) => p.url().replace(URL, "")).join(", ")}`); for (const p of popups) await p.close().catch(() => {}); }
    if (noisyPx && !effects.length && !same(p2, p1b)) effects.push("píxeles (lienzo animado)");
    const errs = consoleErrors.slice(e0);
    row.errors = errs;
    row.did += `${how} → ${effects.length ? effects.join(" · ") : "ningún cambio observable"}`;
    row.status = errs.length ? "FALLA" : effects.length ? (effects.every((x) => x === "píxeles (lienzo animado)") ? "DUDOSO" : "PASA") : "FALLA";
    if (errs.length) row.did += ` · error de consola: ${errs[0]}`;
    const name = `${id}`;
    if (p1b) writeFileSync(path.join(SHOTS, `${name}-a.jpg`), p1b);
    if (p2) writeFileSync(path.join(SHOTS, `${name}-b.jpg`), p2);
    row.shot = `shots/${name}`;
    writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ partial: true, results }, null, 2));   // so a stopped run still has its rows
    console.log(`${row.status.padEnd(9)} ${sc.id.padEnd(8)} ${parent ? parent.label + " › " : ""}${c.label} · ${row.did}`);
    // what this click revealed (menus, panels): audit them one level deeper, on the same screen
    if (!parent && s2.url === s1b.url) {
      const was = new Set(list.map((x) => x.key));
      return after.filter((x) => !was.has(x.key) && !x.disabled);
    }
  } catch (e) {
    row.status = "FALLA"; row.did += `error del script: ${String(e).split("\n")[0].slice(0, 200)}`;
    console.log(`FALLA     ${sc.id} ${c.label} · ${row.did}`);
  }
  return [];
}

const health = await (await fetch(`${URL}/api/health`)).json().catch(() => ({}));
console.log(`audit · ${ONLINE ? "ONLINE" : "OFFLINE"} · cacheOnly=${health.cacheOnly} · commit ${health.commit} · ${URL}`);
const t0 = Date.now();
// Without AUDIT_ONLY the screens run side by side, one process each (the whole audit in ~15 min instead of an hour).
const PARALLEL = !ONLY.length && !process.env.AUDIT_CHILD && process.env.AUDIT_SERIAL !== "1";
if (PARALLEL) {
  const { spawn } = await import("node:child_process");
  const { readFileSync, existsSync } = await import("node:fs");
  await browser.close();
  if (!MERGE) await Promise.all(SCENARIOS.map((sc) => new Promise((done) => {
    const kid = spawn(process.execPath, [fileURLToPath(import.meta.url)], { cwd: root, stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, AUDIT_CHILD: "1", AUDIT_ONLY: sc.id, AUDIT_URL: URL, AUDIT_OUT: path.join(OUT, "parts", sc.id) } });
    kid.stdout.on("data", (d) => process.stdout.write(String(d).split(/\r?\n/).filter(Boolean).map((l) => `[${sc.id}] ${l}\n`).join("")));
    kid.stderr.on("data", (d) => process.stderr.write(`[${sc.id}] ${d}`));
    kid.on("close", done);
  })));
  for (const sc of SCENARIOS) {
    const f = path.join(OUT, "parts", sc.id, "results.json");
    if (!existsSync(f)) { results.push({ screen: sc.name, control: "(toda la pantalla)", key: "", kind: "", area: "", parent: "", expected: "", status: "FALLA", did: "el proceso de esta pantalla no terminó", shot: "", errors: [] }); continue; }
    for (const r of JSON.parse(readFileSync(f, "utf8")).results) {
      const did = r.did.split(" · red: GET /api/health").join("").replace(/→ red: GET \/api\/health$/, "→ ningún cambio observable");
      const status = r.status === "PASA" && /→ ningún cambio observable$/.test(did) ? "FALLA" : r.status;
      results.push({ ...r, did, status, shot: r.shot ? `parts/${sc.id}/${r.shot}` : "" });
    }
  }
} else for (const sc of SCENARIOS) {
  await sc.setup();
  await settle();
  const list = await enumerate();
  await page.screenshot({ path: path.join(SHOTS, `${sc.id}-screen.jpg`), type: "jpeg", quality: 60 }).catch(() => {});
  console.log(`\n== ${sc.name}: ${list.length} controles`);
  const children = new Map();
  for (const c of list) {
    const kids = await audit(sc, c);
    for (const k of kids) if (!children.has(k.label + k.kind) && !list.some((x) => x.label === k.label && x.kind === k.kind)) children.set(k.label + k.kind, { child: k, parent: c });
  }
  for (const { child, parent } of [...children.values()].slice(0, 80)) await audit(sc, child, parent);
}

// ---------- report ----------
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const count = (st) => results.filter((r) => r.status === st).length;
const order = { FALLA: 0, DUDOSO: 1, "NO VISIBLE": 2, DESACTIVADO: 3, OMITIDO: 4, PASA: 5 };
const sorted = [...results].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ when: new Date().toISOString(), online: ONLINE, commit: health.commit, results }, null, 2));
writeFileSync(path.join(OUT, "index.html"), `<!doctype html><meta charset="utf-8"><title>f13shion · auditoría funcional</title>
<style>body{font:14px system-ui,sans-serif;margin:24px;background:#fafafa;color:#111}table{border-collapse:collapse;width:100%;background:#fff}
td,th{border:1px solid #ddd;padding:6px 8px;vertical-align:top;text-align:left}th{background:#f0f0f0;position:sticky;top:0}
.PASA{color:#0a7d32;font-weight:600}.FALLA{color:#c0161a;font-weight:700}.DUDOSO,.NO\\ VISIBLE{color:#b06a00;font-weight:600}.OMITIDO,.DESACTIVADO{color:#777}
img{width:220px;border:1px solid #ccc;display:block;margin-bottom:4px}code{font-size:12px;color:#555}</style>
<h1>f13shion · auditoría funcional de controles</h1>
<p>${new Date().toLocaleString("es")} · ${ONLINE ? "con llaves (en línea)" : "modo demo (CACHE_ONLY=1, sin red)"} · commit ${esc(health.commit)} · ${((Date.now() - t0) / 60000).toFixed(1)} min</p>
<p><b>${results.length}</b> controles · <span class="PASA">${count("PASA")} pasan</span> · <span class="FALLA">${count("FALLA")} fallan</span> · <span class="DUDOSO">${count("DUDOSO")} dudosos</span> · ${count("NO VISIBLE")} no visibles · ${count("DESACTIVADO")} desactivados · ${count("OMITIDO")} omitidos</p>
<p>Pantallas: ${SCENARIOS.map((s) => `<a href="${PARALLEL ? `parts/${s.id}/` : ""}shots/${s.id}-screen.jpg">${esc(s.name)}</a>`).join(" · ")}</p>
<table><tr><th>Pantalla</th><th>Control</th><th>Qué debería hacer</th><th>Qué hizo</th><th>Resultado</th><th>Antes / después</th></tr>
${sorted.map((r) => `<tr><td>${esc(r.screen)}</td><td>${r.parent ? `${esc(r.parent)} › ` : ""}<b>${esc(r.control)}</b><br><code>${esc(r.kind)} ${esc(r.area)}</code></td><td>${esc(r.expected)}</td><td>${esc(r.did)}${r.errors.length > 1 ? `<br><code>${r.errors.slice(1, 3).map(esc).join("<br>")}</code>` : ""}</td><td class="${esc(r.status)}">${esc(r.status)}</td><td>${r.shot ? `<a href="${r.shot}-a.jpg"><img loading="lazy" src="${r.shot}-a.jpg"></a><a href="${r.shot}-b.jpg"><img loading="lazy" src="${r.shot}-b.jpg"></a>` : ""}</td></tr>`).join("\n")}
</table>`);
console.log(`\n${results.length} controles · ${count("PASA")} PASA · ${count("FALLA")} FALLA · ${count("DUDOSO")} DUDOSO · ${count("NO VISIBLE")} NO VISIBLE · ${count("OMITIDO")} OMITIDO · ${count("DESACTIVADO")} DESACTIVADO`);
console.log(`Informe: ${path.join(OUT, "index.html")} (${((Date.now() - t0) / 60000).toFixed(1)} min)`);
await browser.close().catch(() => {});
stop();
process.exit(0);
