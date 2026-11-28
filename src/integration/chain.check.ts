// Chain check: proves the sketch is connected to the pattern. Drives the real app (/, with the API server) for
// a matrix of briefs, then asks every stage what it made and asserts they agree on sleeves (yes/no and length),
// collar, pocket and closure:
//   sketch  -> store.sketch (F13 drawing): its parts, and the named components (buttons, sleeve size)
//   recipe  -> store.spec
//   pattern -> store.pieces / store.seams (B)
//   3D      -> the meshes on the mannequin and the drape report (C), window.__drapeReport()
// Prints a table and exits 1 on any mismatch. F13 and the spec route serve their cache first, so cached briefs
// replay offline and new ones go live (start the server with CACHE_ONLY=0 for those).
//
//   npm run dev                      # app on 5173, API on 8787 (in another terminal)
//   npm run check:chain              # all briefs
//   npm run check:chain -- mandarin  # only briefs whose id or text contains "mandarin"
import { createRequire } from "node:module";
import { components } from "../sketch/indexParts";
import { ruledOut, suppressedIds } from "../sketch/suppress";
import type { Piece, Seam, Sketch, Spec } from "../contract";

const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE ?? "http://localhost:5173";
const DESIGN_MS = 120_000, DRAPE_MS = 60_000;

interface Brief { id: string; text: string; expect: Partial<Facts> }
// expect: what the brief says (only what it states). The stages must agree with each other AND with this.
const BRIEFS: Brief[] = [
  { id: "long", text: "Light blue oxford shirt, button-down collar, chest pocket", expect: { sleeve: "long", collar: "yes", pocket: "yes", closure: "buttons" } },
  { id: "short-mandarin", text: "White linen shirt, mandarin collar, short sleeves", expect: { sleeve: "short", collar: "mandarin" } },
  { id: "sleeveless", text: "Sleeveless white cotton shirt with a spread collar", expect: { sleeve: "none", collar: "yes" } },
  { id: "no-buttons", text: "Navy pullover shirt with no buttons, spread collar, long sleeves", expect: { sleeve: "long", collar: "yes", closure: "pullover" } },
  { id: "mandarin-no-pocket", text: "Grey shirt with a mandarin collar and no pocket", expect: { collar: "mandarin", pocket: "no" } },
  { id: "three-quarter", text: "Black shirt with three-quarter sleeves and no pocket", expect: { sleeve: "three-quarter", pocket: "no" } },
  { id: "de-sleeveless", text: "Ärmelloses weißes Hemd mit Stehkragen", expect: { sleeve: "none", collar: "mandarin" } },
  { id: "de-no-buttons", text: "Hellblaues Hemd ohne Knöpfe, kurze Ärmel, ohne Brusttasche", expect: { sleeve: "short", pocket: "no", closure: "pullover" } },
  { id: "es-short-mao", text: "Camisa blanca de manga corta con cuello mao", expect: { sleeve: "short", collar: "mandarin" } },
  { id: "es-sleeveless", text: "Camisa sin mangas y sin bolsillo", expect: { sleeve: "none", pocket: "no" } },
  { id: "typo-long", text: "light blu oxfrd shrit, buton-down colar, chest pockit", expect: { sleeve: "long", collar: "yes", pocket: "yes" } },
  { id: "typo-sleeveless", text: "sleveless shirt, no colar, no pocket", expect: { sleeve: "none", collar: "no", pocket: "no" } },
];

/** What one stage says about the structure. collar: "no" | "mandarin" | "yes" (a folded collar). */
interface Facts { sleeve: string; collar: string; pocket: string; closure: string }
type Stage = "sketch" | "recipe" | "pattern" | "3d";

interface Snapshot {
  error: string | null; brief: string;
  sketch: Sketch | null; spec: Spec; pieces: Piece[]; seams: Seam[];
  drape: { status: string; info: string; shown: string[]; missing: string[]; loose: string[]; maxStrain: number; nan: boolean } | null;
}

// ---- per stage ----

const SLEEVE_CLASS = (lenCm: number) => (lenCm < 32 ? "short" : lenCm < 58 ? "three-quarter" : "long");

/** What the sketch shows as the app shows it: Sketch.parts as stored (after dropRuledOut), and the named
 *  components minus the ones the panel paints over for the brief ("no buttons"). */
function sketchFacts(sk: Sketch | null, brief = "", spec: Spec | null = null): Partial<Facts> & { notes: string[] } {
  if (!sk) return { notes: ["no sketch"] };
  const hidden = new Set(suppressedIds(sk, ruledOut(brief, sk.request, spec)));
  const parts = sk.parts ?? {};
  const comps = components(sk.svg);
  const named = (re: RegExp) => comps.filter((c) => c.name && re.test(c.name) && !hidden.has(c.id));
  const buttons = named(/\b(button|buttons|buttonhole|knopf|knöpfe|knopfloch|bot[oó]n|botones|ojal)\b/);
  const notes: string[] = [];
  // sleeve length from the drawing: sleeve height over body height (rough; shown, compared loosely)
  let sleeve = parts.sleeve?.length ? "yes" : "none";
  const box = (ids: string[] | undefined) => {
    const bs = comps.filter((c) => ids?.includes(c.id) && c.bbox).map((c) => c.bbox!);
    return bs.length ? [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))] : null;
  };
  const sb = box(parts.sleeve), bb = box(parts.body);
  if (sleeve === "yes" && sb && bb) {
    const r = (sb[3] - sb[1]) / Math.max(1, bb[3] - bb[1]);
    sleeve = r < 0.42 ? "short" : r < 0.72 ? "three-quarter" : "long";
    notes.push(`sleeve/body height ${r.toFixed(2)}`);
  }
  return {
    sleeve, collar: parts.collar?.length ? "yes?" : "no", pocket: parts.pocket?.length ? "yes" : "no",
    closure: buttons.length ? "buttons" : "pullover", notes: [...notes, `${buttons.length} button groups`],
  };
}

function recipeFacts(s: Spec): Facts {
  const c = (s.features?.closure ?? "").toLowerCase();
  return {
    sleeve: s.sleeve, collar: s.collar === "none" ? "no" : s.collar === "mandarin" ? "mandarin" : "yes",
    pocket: s.pocket === "none" ? "no" : "yes",
    closure: !c || /button|snap|toggle/.test(c) ? "buttons" : /front zip/.test(c) ? "zip" : "pullover",
  };
}

function patternFacts(pieces: Piece[], seams: Seam[]): Facts {
  const ids = new Set(pieces.map((p) => p.id));
  const sl = pieces.find((p) => p.pattern === "sleeve");
  const cuff = pieces.find((p) => p.pattern === "cuff");
  const len = sl ? sl.bbox[3] - sl.bbox[1] + (cuff ? Math.min(cuff.bbox[3] - cuff.bbox[1], cuff.bbox[2] - cuff.bbox[0]) : 0) : 0;
  return {
    sleeve: sl ? SLEEVE_CLASS(len) : "none",
    collar: ids.has("collar") ? "yes" : ids.has("collar_stand") ? "mandarin" : "no",
    pocket: pieces.some((p) => p.pattern === "pocket") ? "yes" : "no",
    closure: seams.some((s) => s.type === "closure") ? "buttons" : ids.has("front") ? "pullover" : "?",
  };
}

function drapeFacts(snap: Snapshot): Facts | null {
  const d = snap.drape;
  if (!d) return null;
  const shown = new Set(d.shown);
  const byId = new Map(snap.pieces.map((p) => [p.id, p]));
  const pats = new Set(d.shown.map((id) => byId.get(id)?.pattern));
  const sl = d.shown.map((id) => byId.get(id)).find((p) => p?.pattern === "sleeve");
  const cuff = d.shown.map((id) => byId.get(id)).find((p) => p?.pattern === "cuff");
  const len = sl ? sl.bbox[3] - sl.bbox[1] + (cuff ? Math.min(cuff.bbox[3] - cuff.bbox[1], cuff.bbox[2] - cuff.bbox[0]) : 0) : 0;
  return {
    sleeve: sl ? SLEEVE_CLASS(len) : "none",
    collar: shown.has("collar") ? "yes" : shown.has("collar_stand") ? "mandarin" : "no",
    pocket: pats.has("pocket") ? "yes" : "no",
    closure: shown.has("front_left") && shown.has("front_right") ? "buttons" : shown.has("front") ? "pullover" : "?",
  };
}

// The sketch can't tell a mandarin from a folded collar by part name alone ("collar"); "yes?" matches both.
const agree = (key: keyof Facts, a: string, b: string) => {
  if (a === b) return true;
  if (key === "collar" && (a === "yes?" || b === "yes?")) return a !== "no" && b !== "no";
  if (key === "sleeve" && (a === "yes" || b === "yes")) return a !== "none" && b !== "none";
  return false;
};

// ---- driver ----

async function design(page: any, text: string): Promise<Snapshot> {
  await page.goto(`${BASE}/`);
  await page.waitForFunction(() => !!(window as any).__store && !!(window as any).__drapeReport, null, { timeout: 30000 });
  const input = page.getByLabel("Describe a garment");
  await input.fill(text);
  await input.press("Enter");
  // the run: busy goes on, then off with a new brief
  await page.waitForFunction((t: string) => {
    const s = (window as any).__store.getState();
    return s.brief === t && !s.busy.sketch && !s.busy.spec && s.spec.brief !== undefined && (s.spec.brief === t || !!s.error);
  }, text, { timeout: DESIGN_MS, polling: 250 });
  // the 3D drape settles (or fails) on the new pattern
  const t0 = Date.now();
  let drape = null;
  while (Date.now() - t0 < DRAPE_MS) {
    drape = await page.evaluate(() => (window as any).__drapeReport());
    if (drape.status !== "running") break;
    await page.waitForTimeout(300);
  }
  return page.evaluate((d: unknown) => {
    const s = (window as any).__store.getState();
    return { error: s.error, brief: s.brief, sketch: s.sketch, spec: s.spec, pieces: s.pieces, seams: s.seams, drape: d };
  }, drape);
}

async function main() {
  const filter = process.argv.slice(2).filter((a) => !a.startsWith("-"))[0];
  const briefs = BRIEFS.filter((b) => !filter || b.id.includes(filter) || b.text.toLowerCase().includes(filter.toLowerCase()));
  try { await fetch(`${BASE}/`); } catch { console.error(`No app at ${BASE}: start it with npm run dev.`); process.exit(2); }
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const pageErrors: string[] = [];
  page.on("pageerror", (e: Error) => pageErrors.push(String(e)));

  const KEYS: (keyof Facts)[] = ["sleeve", "collar", "pocket", "closure"];
  const rows: Record<string, string>[] = [];
  const problems: string[] = [];
  for (const b of briefs) {
    const t0 = Date.now();
    let snap: Snapshot;
    try { snap = await design(page, b.text); } catch (e) {
      problems.push(`${b.id}: the design did not finish (${String(e).split("\n")[0]})`);
      rows.push({ brief: b.id, result: "FAIL timeout" });
      continue;
    }
    const st: Record<Stage, Partial<Facts> | null> = {
      sketch: sketchFacts(snap.sketch, snap.brief, snap.spec), recipe: recipeFacts(snap.spec), pattern: patternFacts(snap.pieces, snap.seams), "3d": drapeFacts(snap),
    };
    const bad: string[] = [];
    if (snap.error) bad.push(`error: ${snap.error}`);
    if (snap.spec.garment !== "shirt") bad.push(`garment ${snap.spec.garment}`);
    for (const k of KEYS) {
      // the recipe is the hub: the sketch feeds it (A side), the pattern and 3D follow it (B and C)
      for (const stg of ["sketch", "pattern", "3d"] as Stage[]) {
        const r = st.recipe?.[k], v = st[stg]?.[k];
        if (r === undefined || v === undefined) continue;
        // the drawing's sleeve length is a rough bbox ratio: yes/no must match, the length is only shown
        if (stg === "sketch" && k === "sleeve") { if ((r === "none") !== (v === "none")) bad.push(`sleeve: recipe ${r} vs sketch ${v} [A side]`); continue; }
        if (!agree(k, r, v)) bad.push(`${k}: recipe ${r} vs ${stg} ${v}${stg === "sketch" ? " [A side]" : ""}`);
      }
      const want = b.expect[k];
      if (want && st.recipe?.[k] !== undefined && !agree(k, want, st.recipe[k]!)) bad.push(`${k}: brief says ${want}, recipe ${st.recipe[k]}`);
    }
    const d = snap.drape;
    if (!d) bad.push("no 3D report");
    else {
      if (d.status !== "settled") bad.push(`3D ${d.status}${d.info ? ` (${d.info})` : ""}`);
      if (d.missing.length) bad.push(`3D missing ${d.missing.join(",")}`);
      if (d.loose.length) bad.push(`3D loose seams ${d.loose.join(",")}`);
      if (d.nan) bad.push("3D NaN");
    }
    const uniq = [...new Set(bad)];
    if (uniq.length) problems.push(`${b.id} "${b.text}":\n      ${uniq.join("\n      ")}`);
    const cell = (k: keyof Facts) => (["sketch", "recipe", "pattern", "3d"] as Stage[]).map((s) => st[s]?.[k] ?? "-").join(" / ");
    rows.push({ brief: b.id, sleeve: cell("sleeve"), collar: cell("collar"), pocket: cell("pocket"), closure: cell("closure"),
      drape: d ? `${d.status} ${d.shown.length}p` : "-", s: ((Date.now() - t0) / 1000).toFixed(0), result: uniq.length ? "FAIL" : "ok" });
    console.log(`${uniq.length ? "FAIL" : "ok  "} ${b.id}  (${(st.sketch as { notes?: string[] })?.notes?.join(", ") ?? ""})${uniq.length ? "\n      " + uniq.join("\n      ") : ""}`);
  }
  console.log("\nEach cell: sketch / recipe / pattern / 3D");
  console.table(rows);
  await browser.close();
  if (pageErrors.length) problems.push(`page errors: ${[...new Set(pageErrors)].join(" | ")}`);
  if (problems.length) {
    console.error(`\nCHAIN MISMATCH in ${problems.length} brief(s):\n  ` + problems.join("\n  "));
    process.exit(1);
  }
  console.log(`\nchain agrees for all ${rows.length} briefs: sketch, recipe, pattern and 3D`);
}

main().catch((e) => { console.error(e); process.exit(1); });
