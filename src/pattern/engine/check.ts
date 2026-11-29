// Engine checks, run with `npm run check:pattern`. No browser, no server.
// 1. Golden: the default spec at sizes M and L must match mocks/pieces_M.json and pieces_L.json (the Python output).
// 2. Variants: every spec combination must give valid pieces and seams that C can drape.
import { readFileSync } from "node:fs";
import type { Measurements, Seam, SeamSide, Spec } from "../../contract";
import { generatePattern, type Pattern } from "./index";
import { signedArea, walk } from "./geometry";
import { toleranceOf } from "./seamCheck";
import { computeLayout, layoutProblems } from "./layout";

const root = new URL("../../../", import.meta.url);
const json = (p: string) => JSON.parse(readFileSync(new URL(p, root), "utf8"));
const spec: Spec = json("mocks/spec.json");
const grading: Record<string, Omit<Measurements, "size">> = json("mocks/grading.json").sizes;

let failures = 0;
const fail = (msg: string) => { failures++; console.error("  FAIL " + msg); };
const near = (a: number, b: number, tol = 0.011) => Math.abs(a - b) <= tol;

function golden(size: "M" | "L") {
  const mock = json(`mocks/pieces_${size}.json`) as Pattern;
  const out = generatePattern(spec, grading[size]);
  console.log(`golden ${size}: ${out.pieces.length} pieces, ${out.seams.length} seams`);
  if (out.pieces.length !== mock.pieces.length) fail(`${size} piece count ${out.pieces.length} != ${mock.pieces.length}`);
  for (const mp of mock.pieces) {
    const p = out.pieces.find((q) => q.id === mp.id);
    if (!p) { fail(`${size} missing piece ${mp.id}`); continue; }
    for (const k of ["name", "pattern", "side", "drape", "cutInFabric", "grain", "seamAllowanceCm"] as const) {
      if (p[k] !== mp[k]) fail(`${size} ${mp.id}.${k}: ${p[k]} != ${mp[k]}`);
    }
    if (p.outline.length !== mp.outline.length) { fail(`${size} ${mp.id} outline ${p.outline.length} != ${mp.outline.length} points`); continue; }
    const bad = p.outline.findIndex((pt, i) => !near(pt[0], mp.outline[i][0]) || !near(pt[1], mp.outline[i][1]));
    if (bad >= 0) fail(`${size} ${mp.id} point ${bad}: ${p.outline[bad]} != ${mp.outline[bad]}`);
    if (!near(p.areaCm2, mp.areaCm2, 0.11)) fail(`${size} ${mp.id} area ${p.areaCm2} != ${mp.areaCm2}`);
    if (p.bbox.some((v, i) => !near(v, mp.bbox[i]))) fail(`${size} ${mp.id} bbox ${p.bbox} != ${mp.bbox}`);
    if (p.notches.length !== mp.notches.length) fail(`${size} ${mp.id} notches`);
  }
  for (const ms of mock.seams) {
    const s = out.seams.find((q) => q.id === ms.id);
    if (!s) { fail(`${size} missing seam ${ms.id}`); continue; }
    if (s.type !== ms.type || s.order !== ms.order) fail(`${size} seam ${ms.id} type/order`);
    for (const key of ["a", "b"] as const) {
      const x = s[key] as Record<string, unknown> | undefined, y = ms[key] as Record<string, unknown> | undefined;
      if (!x || !y) { if (x !== y) fail(`${size} seam ${ms.id}.${key} presence`); continue; }
      for (const f of ["piece", "start", "end", "dir", "placeOn"]) if (x[f] !== y[f]) fail(`${size} seam ${ms.id}.${key}.${f}: ${x[f]} != ${y[f]}`);
      if (typeof y.lengthCm === "number" && !near(x.lengthCm as number, y.lengthCm)) fail(`${size} seam ${ms.id}.${key}.lengthCm ${x.lengthCm} != ${y.lengthCm}`);
    }
  }
  if (out.seams.length !== mock.seams.length) fail(`${size} seam count ${out.seams.length} != ${mock.seams.length}`);
}


function valid(label: string, p: Pattern) {
  const ids = new Set(p.pieces.map((x) => x.id));
  if (ids.size !== p.pieces.length) fail(`${label}: duplicate piece ids`);
  for (const pc of p.pieces) {
    if (pc.outline.length < 3) fail(`${label}: ${pc.id} has < 3 points`);
    if (signedArea(pc.outline) <= 0) fail(`${label}: ${pc.id} area not positive`);
    if (pc.outline.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) fail(`${label}: ${pc.id} non-finite point`);
  }
  const seamIds = new Set<string>();
  for (const s of p.seams as Seam[]) {
    if (seamIds.has(s.id)) fail(`${label}: duplicate seam ${s.id}`);
    seamIds.add(s.id);
    const sides = [s.a, s.b].filter((x): x is SeamSide => !!x && "start" in x);
    for (const sd of sides) {
      const pc = p.pieces.find((x) => x.id === sd.piece);
      if (!pc) { fail(`${label}: seam ${s.id} names missing piece ${sd.piece}`); continue; }
      const n = pc.outline.length;
      if (sd.start < 0 || sd.start >= n || sd.end < 0 || sd.end >= n) fail(`${label}: seam ${s.id} index out of range on ${sd.piece}`);
      else if (walk(n, sd.start, sd.end, sd.dir).length < 2) fail(`${label}: seam ${s.id} side on ${sd.piece} is empty`);
    }
    if ("placeOn" in s.a && !ids.has(s.a.placeOn)) fail(`${label}: seam ${s.id} placed on missing ${s.a.placeOn}`);
    if ("placeOn" in s.a && !ids.has(s.a.piece)) fail(`${label}: seam ${s.id} places missing ${s.a.piece}`);
    if (sides.length === 2 && s.type === "seam") {
      const d = sides[0].lengthCm - sides[1].lengthCm;
      const max = toleranceOf(s.id);
      if (Math.abs(d) > max) fail(`${label}: seam ${s.id} sides differ by ${d.toFixed(2)} cm (max ${max})`);
    }
  }
  // Every drape piece must be joined to something.
  for (const pc of p.pieces.filter((x) => x.drape)) {
    const used = p.seams.some((s) => [s.a, s.b].some((x) => x && "piece" in x && x.piece === pc.id && "start" in x));
    if (!used) fail(`${label}: drape piece ${pc.id} has no seam`);
  }
}

golden("M");
golden("L");

// Shirt sleeve cap: 1 cm of ease in all, 0.5 cm into the back (yoke + back armhole) and 0.5 cm into the front,
// at every size and fit (pattern review: it was +3.1 cm, 2.7 of it in the front).
for (const size of ["XS", "S", "M", "L", "XL"]) for (const fit of ["slim", "regular", "oversized"] as const) {
  const out = generatePattern({ ...spec, fit }, grading[size]);
  const len = (id: string) => { const s = out.seams.find((x) => x.id === id)!; return [(s.a as SeamSide).lengthCm, (s.b as SeamSide).lengthCm]; };
  const [ya, yb] = len("armhole_yoke_left"), [ba, bb] = len("armhole_back_left"), [fa, fb] = len("armhole_front_left");
  const back = yb + bb - ya - ba, front = fb - fa;
  if (Math.abs(back - 0.5) > 0.06 || Math.abs(front - 0.5) > 0.06 || Math.abs(yb - ya) > 0.06)
    fail(`shirt ${size} ${fit}: cap ease back ${back.toFixed(2)} front ${front.toFixed(2)} yoke ${(yb - ya).toFixed(2)} (want 0.5 / 0.5 / 0)`);
}
console.log("shirt sleeve cap: +0.5 cm back, +0.5 cm front at XS–XL, every fit");

const variants: Partial<Spec>[] = [];
const NECKS: Record<string, string>[] = [{}, { neckline: "v-neck" }, { neckline: "scoop" }, { neckline: "boat" }, { neckline: "square" }, { neckline: "crew neck" }];
const CLOSURES: Record<string, string>[] = [{}, { closure: "pullover" }, { closure: "front zip" }];
for (const collar of ["button-down", "spread", "cutaway", "mandarin", "none"] as const)
  for (const neck of collar === "none" ? NECKS : [{}])
  for (const closure of CLOSURES)
  for (const features of [{ ...neck, ...closure }])
    for (const pocket of ["none", "chest", "two-flap"] as const)
      for (const [sleeve, cuff] of [["long", "barrel-1"], ["long", "barrel-2"], ["long", "french"], ["long", "none"], ["short", "none"],
        ["three-quarter", "none"], ["three-quarter", "barrel-1"], ["none", "none"]] as const)
        for (const fit of ["slim", "regular", "oversized"] as const) variants.push({ collar, features, pocket, sleeve, cuff, fit });
let n = 0;
for (const size of Object.keys(grading))
  for (const v of variants)
    for (const extras of v.features?.closure ? [{ loop: true, patch: true }] : [{ loop: false, patch: false }, { loop: true, patch: true }]) {
      valid(`${size} ${JSON.stringify(v)} ${JSON.stringify(extras)}`, generatePattern(v, grading[size], extras));
      n++;
    }
console.log(`variants: ${n} patterns checked`);

// 3. Closure: a pullover has one front cut on the fold, no placket and no closure seam; buttons and zips keep two
// fronts with a placket and the closure seam.
for (const v of variants) {
  const p = generatePattern(v, grading.M);
  const ids = p.pieces.map((x) => x.id);
  const label = `closure ${JSON.stringify(v)}`;
  if (v.features?.closure === "pullover") {
    const f = p.pieces.find((x) => x.id === "front");
    if (!f || ids.includes("front_left") || ids.includes("front_right")) fail(`${label}: pullover needs one "front" piece, got ${ids.join(",")}`);
    else {
      if (f.side !== "center" || f.cutInFabric !== 1) fail(`${label}: pullover front must be centre, cut 1 (got ${f.side}, ${f.cutInFabric})`);
      const xs = f.outline.map(([x]) => x);
      if (Math.abs(Math.min(...xs) + Math.max(...xs)) > 0.02) fail(`${label}: pullover front is not symmetric about centre front`);
    }
    if (p.seams.some((s) => s.type === "closure")) fail(`${label}: pullover has a closure seam`);
  } else {
    if (!ids.includes("front_left") || !ids.includes("front_right") || ids.includes("front")) fail(`${label}: buttoned/zipped front needs front_left + front_right`);
    if (p.seams.filter((s) => s.type === "closure").length !== 1) fail(`${label}: needs exactly one closure seam`);
  }
}
console.log(`closure: ${variants.length} variants checked`);

// Every other garment, with the options that change its draft. Outlines must not cross themselves either.
function crosses(o: [number, number][]): boolean {
  const d = (a: number[], b: number[], c: number[]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const k = o.length;
  for (let i = 0; i < k; i++) for (let j = i + 2; j < k; j++) {
    if (i === 0 && j === k - 1) continue;
    const p1 = o[i], p2 = o[(i + 1) % k], p3 = o[j], p4 = o[(j + 1) % k];
    const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
    if (((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9))) return true;
  }
  return false;
}
const GARMENTS: [Spec["garment"], Partial<Spec>[]][] = [
  ["blouse", [{}, { collar: "mandarin" }, { collar: "spread", cuff: "barrel-1" }, { collar: "none", features: { neckline: "v-neck" } },
    { collar: "none", sleeve: "none", features: { neckline: "scoop", closure: "pullover" } }, { sleeve: "three-quarter", cuff: "french" }, { pocket: "chest" }]],
  ["t-shirt", [{}, { sleeve: "long" }, { sleeve: "none", features: { neckline: "scoop" } }, { features: { neckline: "v-neck", length: "cropped" } }, { pocket: "chest" }]],
  ["hoodie", [{}, { pocket: "chest" }, { features: { closure: "zip" } }, { features: { closure: "zip" }, pocket: "chest" }, { features: { hood: "none" } }, { sleeve: "short" }]],
  ["jacket", [{}, { pocket: "two-flap" }, { features: { closure: "double-breasted" } }, { collar: "mandarin" }, { sleeve: "three-quarter" }]],
  ["coat", [{}, { features: { length: "maxi", closure: "double-breasted" }, pocket: "chest" }, { features: { length: "short" } }]],
  ["dress", [{}, { features: { silhouette: "wrap", neckline: "v-neck", length: "midi" }, sleeve: "three-quarter" },
    { features: { silhouette: "sheath", length: "knee" }, sleeve: "none" }, { features: { silhouette: "flare", length: "mini" }, sleeve: "short", pocket: "chest" },
    { collar: "button-down", features: { closure: "buttons", length: "maxi" } }, { features: { neckline: "square", closure: "side zip" } }]],
  ["skirt", [{}, { features: { silhouette: "pencil", length: "knee" } }, { features: { silhouette: "circle", length: "mini" } }, { features: { silhouette: "wrap", length: "midi" }, pocket: "chest" }]],
  ["trousers", [{}, { features: { leg: "wide", rise: "high" } }, { features: { leg: "slim", rise: "low" }, pocket: "chest" }, { features: { leg: "flare" } }]],
  ["shorts", [{}, { features: { length: "knee" } }, { features: { length: "mini", leg: "wide" }, pocket: "chest" }]],
  ["jumpsuit", [{}, { sleeve: "none", features: { leg: "wide", neckline: "v-neck" } }, { sleeve: "short", collar: "spread", pocket: "chest" }]],
];
let gn = 0;
const tooWide: string[] = [];
for (const [garment, opts] of GARMENTS)
  for (const size of Object.keys(grading))
    for (const o of opts)
      for (const fit of ["slim", "regular", "oversized"] as const) {
        const v: Partial<Spec> = { collar: "none", pocket: "none", cuff: "none", sleeve: "long", ...o, garment, fit };
        const label = `${garment} ${size} ${fit} ${JSON.stringify(o)}`;
        let p: Pattern;
        try { p = generatePattern(v, grading[size]); } catch (e) { fail(`${label}: threw ${(e as Error).message}`); continue; }
        valid(label, p);
        // with darts (the women's block and the skirt / trouser backs): still valid, every seam sewn round them
        try {
          const pd = generatePattern(v, grading[size], { loop: false, patch: false, darts: true });
          valid(label + " +darts", pd);
          for (const pc of pd.pieces) if (crosses(pc.outline)) fail(`${label} +darts: ${pc.id} outline crosses itself`);
        } catch (e) { fail(`${label} +darts: threw ${(e as Error).message}`); }
        if (!p.pieces.length) fail(`${label}: no pieces`);
        for (const pc of p.pieces) if (crosses(pc.outline)) fail(`${label}: ${pc.id} outline crosses itself`);
        // the cutting layout: every copy on the fabric, none overlapping (fabric metres feed the cost chart)
        const mk = computeLayout(p.pieces, 150);
        // a strip longer than the fabric is wide (an XL wrap skirt's waistband) hangs off: the 2D shows it in red;
        // the 3D needs the band in one piece, so it is reported here, not split
        const wide = new Set(p.pieces.filter((pc) => pc.bbox[2] - pc.bbox[0] + 2 * pc.seamAllowanceCm > 150).map((pc) => pc.id));
        if (wide.size) tooWide.push(`${label}: ${[...wide].join(", ")}`);
        const bad = [...layoutProblems(mk, p.pieces)].filter((k) => !wide.has(k.split("#")[0]));
        if (bad.length) fail(`${label}: layout overlaps ${bad.join(", ")}`);
        if (!(mk.lengthCm > 0) || mk.usage <= 0 || mk.usage > 1) fail(`${label}: layout ${mk.lengthCm} cm, usage ${mk.usage}`);
        gn++;
      }
for (const w of tooWide) console.log(`  note: wider than 150 cm fabric: ${w}`);
console.log(`garments: ${gn} patterns checked (${GARMENTS.map(([g]) => g).join(", ")})`);

// Hang: a shirt flares only when its fit asks for it. Round the body (fronts + back, the centre fronts overlapping),
// the hem may not be wider than the chest, and the waist is a little narrower (slim, regular).
{
  const widthAt = (o: [number, number][], y: number) => {
    const xs: number[] = [];
    for (let i = 0; i < o.length; i++) { const [ax, ay] = o[i], [bx, by] = o[(i + 1) % o.length]; if ((ay - y) * (by - y) <= 0 && ay !== by) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax)); }
    return xs.length ? Math.max(...xs) - Math.min(...xs) : 0;
  };
  for (const fit of ["slim", "regular", "oversized"] as const) for (const size of Object.keys(grading)) {
    const m = grading[size];
    const p = generatePattern({ ...spec, fit }, m);
    const round = (y: number) => p.pieces.filter((x) => /^(front|back)/.test(x.id)).reduce((t, x) => t + widthAt(x.outline, y), 0) - 7;   // two 3.5 cm plackets
    const chest = round(m.chest / 4 + 3), waist = round(m.backLength * 0.56), hem = round(m.backLength - 8);
    if (hem > chest + 0.5) fail(`shirt ${fit} ${size}: flares, hem ${hem.toFixed(1)} > chest ${chest.toFixed(1)} cm round`);
    if (fit !== "oversized" && !(waist < chest - 1)) fail(`shirt ${fit} ${size}: no waist shaping (${waist.toFixed(1)} vs ${chest.toFixed(1)})`);
  }
  console.log("hang: shirts hang straight from the chest at every fit and size");
}

const t0 = performance.now();
for (let i = 0; i < 200; i++) generatePattern(spec, grading.M);
console.log(`speed: ${((performance.now() - t0) / 200).toFixed(2)} ms per pattern`);

if (failures) { console.error(`${failures} failure(s)`); process.exit(1); }
console.log("all pattern checks passed");
