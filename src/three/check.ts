// 3D drape checks, run with `npx tsx src/three/check.ts` (add `--quick` for a smaller sweep).
// Every shirt variant B's engine drafts (collar, sleeve, cuff, pocket, closure; fit and sizes XS to XL) and every
// approximate garment, built exactly like the view does (layout.ts, then the cloth), without a browser.
// Fails on: a NaN, a spike (an edge stretched past 2x its flat length), a drape piece left undraped, a cloth that
// fails or a console error or warning from the 3D code.
import { readFileSync } from "node:fs";
import type { Measurements, Piece, Seam, Size, Spec } from "../contract";
import { generatePattern } from "../pattern/engine";
import { type Body, makeAvatar } from "./avatar";
import { Cloth } from "./cloth";
import { clothPins } from "./physics";
import { physicsOf } from "./fabric";
import { layoutGarment, maxStretch } from "./layout";
import { proxyPattern } from "./proxyPatterns";
import type { PieceObject } from "./scene";

const root = new URL("../../", import.meta.url);
const json = (p: string) => JSON.parse(readFileSync(new URL(p, root), "utf8"));
const grading = json("mocks/grading.json").sizes as Record<Size, Omit<Measurements, "size">>;
const baseSpec = json("mocks/spec.json") as Spec;
const QUICK = process.argv.includes("--quick");
const SPIKE = 2;

// console errors and warnings from the 3D code are failures too
const logged: string[] = [];
for (const k of ["error", "warn"] as const) {
  const orig = console[k].bind(console);
  console[k] = (...a: unknown[]) => { logged.push(a.map(String).join(" ")); if (k === "error") orig(...a); };
}

const avatars = { man: makeAvatar(grading.M, "man"), woman: makeAvatar(grading.M, "woman") } as Record<Body, ReturnType<typeof makeAvatar>>;
let failures = 0, runs = 0;
const fail = (what: string, why: string) => { failures++; console.log(`  FAIL ${what}: ${why}`); };

function check(what: string, spec: Spec, pieces: Piece[], seams: Seam[], body: Body, physics: boolean) {
  runs++;
  const before = logged.length;
  const av = avatars[body];
  let lay;
  try { lay = layoutGarment(pieces, seams, av, { cuff: spec.cuff }); } catch (e) { return fail(what, `layout threw ${(e as Error).message}`); }
  for (const id of lay.hidden) {
    const p = pieces.find((q) => q.id === id);
    if (p?.drape) fail(what, `drape piece ${id} (${p.pattern}) not draped`);
  }
  for (const p of pieces) if (p.drape && !lay.laid.has(p.id) && !lay.hidden.includes(p.id)) fail(what, `drape piece ${p.id} missing`);
  for (const L of lay.laid.values()) {
    if (L.rest.some((v) => !Number.isFinite(v))) fail(what, `NaN in ${L.piece.id}`);
    const s = maxStretch(L.flat, L.rest);
    if (s > SPIKE) fail(what, `spike in ${L.piece.id} without physics (edge ×${s.toFixed(2)})`);
  }
  if (physics) {
    const objs = [...lay.laid.values()].filter((L) => L.piece.drape && !["collar", "hood"].includes(L.piece.pattern))
      .map((L) => ({ piece: L.piece, flat: L.flat, rest: L.rest }) as unknown as PieceObject);
    if (objs.length) {
      const c = new Cloth(av, objs, seams, [], clothPins, physicsOf(spec.fabric));
      let i = 0;
      while (c.status === "running" && i < 400) { c.step(); i++; }
      if (c.status === "failed") fail(what, `cloth failed: ${c.failure}`);
      else {
        const P = c.pos;
        if (P.some((v) => !Number.isFinite(v))) fail(what, "NaN in the cloth");
        let off = 0;
        for (const o of objs) {
          const n = o.rest.length;
          const s = maxStretch(o.flat, P.subarray(off, off + n));
          if (s > SPIKE) fail(what, `spike in ${o.piece.id} with physics (edge ×${s.toFixed(2)})`);
          off += n;
        }
      }
    }
  }
  if (logged.length > before) fail(what, `console: ${logged.slice(before).join(" | ").slice(0, 300)}`);
}

// ---- shirts: B's engine ----
const COLLARS: Spec["collar"][] = ["button-down", "spread", "cutaway", "mandarin", "none"];
const SLEEVES: Spec["sleeve"][] = ["long", "short", "three-quarter", "none"];
const CUFFS: Spec["cuff"][] = ["barrel-1", "barrel-2", "french", "none"];
const POCKETS: Spec["pocket"][] = ["none", "chest", "two-flap"];
const CLOSURES = ["buttons", "pullover", "zip"];
const FITS: Spec["fit"][] = ["slim", "regular", "oversized"];
const SIZES: Size[] = ["XS", "S", "M", "L", "XL"];

const shirt = (o: Partial<Spec> & { closure?: string }, size: Size) => {
  const spec: Spec = { ...baseSpec, ...o, features: { ...(o.closure ? { closure: o.closure } : {}) } };
  const pat = generatePattern(spec, grading[size]);
  return { spec, pat };
};

console.log("shirts, every collar × sleeve × cuff × pocket × closure, size M, no physics:");
let n0 = failures, i0 = runs;
for (const collar of COLLARS) for (const sleeve of SLEEVES) for (const cuff of CUFFS) for (const pocket of POCKETS) for (const closure of CLOSURES) {
  if (QUICK && (collar !== "button-down" || pocket !== "chest")) continue;
  const { spec, pat } = shirt({ collar, sleeve, cuff, pocket, closure }, "M");
  check(`shirt ${collar}/${sleeve}/${cuff}/${pocket}/${closure}/M`, spec, pat.pieces, pat.seams, "man", false);
}
console.log(`  ${runs - i0} drapes, ${failures - n0} failures`);

console.log("shirts, every size and fit, covering every option, with physics:");
n0 = failures; i0 = runs;
let k = 0;
for (const size of SIZES) for (const fit of FITS) {
  const pick = <T,>(a: T[]) => a[k++ % a.length];
  for (let r = 0; r < (QUICK ? 1 : 3); r++) {
    const o = { collar: pick(COLLARS), sleeve: pick(SLEEVES), cuff: pick(CUFFS), pocket: pick(POCKETS), closure: pick(CLOSURES), fit };
    const { spec, pat } = shirt(o, size);
    check(`shirt ${o.collar}/${o.sleeve}/${o.cuff}/${o.pocket}/${o.closure}/${fit}/${size}`, spec, pat.pieces, pat.seams, "man", true);
  }
}
console.log(`  ${runs - i0} drapes, ${failures - n0} failures`);

console.log("shirts in every fabric, with physics:");
n0 = failures; i0 = runs;
for (const fabric of ["cotton poplin", "oxford", "linen", "silk", "denim", "cotton jersey knit", "wool flannel"]) for (const size of QUICK ? (["M"] as Size[]) : (["XS", "M", "XL"] as Size[])) {
  const { spec, pat } = shirt({ fabric }, size);
  check(`shirt ${fabric}/${size}`, spec, pat.pieces, pat.seams, "man", true);
}
console.log(`  ${runs - i0} drapes, ${failures - n0} failures`);

// ---- every other garment: the approximate patterns ----
console.log("approximate garments, with and without physics:");
n0 = failures; i0 = runs;
const GARMENTS = [
  { garment: "t-shirt", sleeve: "short", features: { neckline: "crew" } },
  { garment: "t-shirt", sleeve: "long", features: { neckline: "v-neck" } },
  { garment: "blouse", sleeve: "long", features: {} },
  { garment: "blouse", sleeve: "none", features: { closure: "pullover", neckline: "scoop" } },
  { garment: "dress", sleeve: "three-quarter", features: { neckline: "v-neck", length: "midi", silhouette: "a-line" } },
  { garment: "dress", sleeve: "none", features: { length: "mini", silhouette: "sheath" } },
  { garment: "dress", sleeve: "short", features: { length: "maxi", silhouette: "fit-and-flare" } },
  { garment: "skirt", sleeve: "none", features: { length: "knee", silhouette: "a-line" } },
  { garment: "skirt", sleeve: "none", features: { length: "midi", silhouette: "pencil" } },
  { garment: "trousers", sleeve: "none", features: {} },
  { garment: "shorts", sleeve: "none", features: {} },
  { garment: "jacket", sleeve: "long", features: { closure: "buttons" } },
  { garment: "coat", sleeve: "long", features: {} },
  { garment: "hoodie", sleeve: "long", features: { closure: "pullover" } },
  { garment: "hoodie", sleeve: "long", features: { closure: "zip" } },
  { garment: "jumpsuit", sleeve: "short", features: {} },
] as const;
for (const g of GARMENTS) for (const size of QUICK ? (["M"] as Size[]) : (["S", "M", "XL"] as Size[])) {
  const spec = { ...baseSpec, collar: "none", cuff: "none", pocket: "none", ...g, features: { ...g.features } } as Spec;
  const pat = proxyPattern(spec, grading[size]);
  if (!pat) { fail(`${g.garment}`, "no approximate pattern"); continue; }
  const body: Body = ["blouse", "dress", "skirt"].includes(g.garment) ? "woman" : "man";
  for (const physics of [false, true]) check(`${g.garment}/${g.sleeve}/${JSON.stringify(g.features)}/${size}/${physics ? "physics" : "static"}`, spec, pat.pieces, pat.seams, body, physics);
}
console.log(`  ${runs - i0} drapes, ${failures - n0} failures`);

console.log("B's exact patterns for every garment (sizes S, M, XL), with and without physics:");
n0 = failures; i0 = runs;
for (const g of GARMENTS) for (const size of QUICK ? (["M"] as Size[]) : (["S", "M", "XL"] as Size[])) {
  const spec = { ...baseSpec, collar: "none", cuff: "none", pocket: "none", ...g, features: { ...g.features } } as Spec;
  let pat;
  try { pat = generatePattern(spec, grading[size]); } catch (e) { fail(`${g.garment} exact`, `B's engine threw ${(e as Error).message}`); continue; }
  const body: Body = ["blouse", "dress", "skirt"].includes(g.garment) ? "woman" : "man";
  for (const physics of [false, true]) check(`exact ${g.garment}/${g.sleeve}/${JSON.stringify(g.features)}/${size}/${physics ? "physics" : "static"}`, spec, pat.pieces, pat.seams, body, physics);
}
console.log(`  ${runs - i0} drapes, ${failures - n0} failures`);

console.log("darted garments (darts: true), with and without physics:");
n0 = failures; i0 = runs;
for (const g of GARMENTS) {
  if (!["blouse", "dress", "skirt", "trousers", "shorts"].includes(g.garment)) continue;
  for (const size of QUICK ? (["M"] as Size[]) : (["S", "M", "XL"] as Size[])) {
    const spec = { ...baseSpec, collar: "none", cuff: "none", pocket: "none", ...g, features: { ...g.features } } as Spec;
    let pat;
    try { pat = generatePattern(spec, grading[size], { loop: false, patch: false, darts: true }); }
    catch (e) { fail(`${g.garment} darts`, `B's engine threw ${(e as Error).message}`); continue; }
    const body: Body = ["blouse", "dress", "skirt"].includes(g.garment) ? "woman" : "man";
    for (const physics of [false, true]) check(`darts ${g.garment}/${g.sleeve}/${JSON.stringify(g.features)}/${size}/${physics ? "physics" : "static"}`, spec, pat.pieces, pat.seams, body, physics);
  }
}
console.log(`  ${runs - i0} drapes, ${failures - n0} failures`);

console.log("approximate garments in every fabric, size XL, with physics:");
n0 = failures; i0 = runs;
for (const fabric of ["cotton poplin", "linen", "silk", "denim", "cotton jersey knit", "wool flannel"]) for (const gi of QUICK ? [4] : [4, 6, 7, 9, 11, 13]) {
  const g = GARMENTS[gi];
  const spec = { ...baseSpec, collar: "none", cuff: "none", pocket: "none", ...g, fabric, features: { ...g.features } } as Spec;
  const pat = proxyPattern(spec, grading.XL);
  if (!pat) continue;
  const body: Body = ["blouse", "dress", "skirt"].includes(g.garment) ? "woman" : "man";
  check(`${g.garment}/${JSON.stringify(g.features)}/${fabric}/XL/physics`, spec, pat.pieces, pat.seams, body, true);
}
console.log(`  ${runs - i0} drapes, ${failures - n0} failures`);

console.log(failures ? `\n${failures} failure(s) in ${runs} drapes` : `\nall ${runs} drapes passed`);
process.exit(failures ? 1 : 0);
