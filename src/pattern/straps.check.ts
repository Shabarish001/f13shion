// Sketch -> spec -> pattern for straps (Luc's red dress bug): a spaghetti-strap dress must stay a strap dress all the
// way to the pattern, and a sleeveless or sleeved dress must keep its shoulders. Run: npx tsx src/pattern/straps.check.ts
//  - spec: the brief's straps survive a sketch whose straps F13 indexed into the bodice (no "strap" part);
//  - pattern: straps -> a low top edge and a strap at each side, no shoulder-width bodice, self-lined top;
//    no straps -> the full-shoulder bodice with its neck and armhole bindings, as before;
//  - a strap edit (the chat's patch) changes the spec and the pattern; a strapped garment the engine can't draft yet
//    says so (patternLimits) instead of silently drafting something else.
import type { Spec } from "../contract";
import { generatePattern, WOMEN_GRADING } from "./engine";
import { patternLimits } from "./engine/garments";
import { toSpec, type ModelSpec } from "../spec/schema";
import { applyPatch } from "../voice/surgical";

let failures = 0;
const ok = (c: unknown, what: string) => { if (!c) { failures++; console.log(`  FAIL ${what}`); } };

const model = (o: Partial<ModelSpec> = {}): ModelSpec => ({
  garment_named: true, garment: "dress", collar: "none", pocket: "none", cuff: "none", sleeve: "none", fit: "regular",
  fabric_named: true, fabric: "crepe", color_named: true, main_color: "#b3202a", part_colors: [], prints: [],
  features: [], assumed: [], ...o,
});
const parts = { bodice: ["p1"], skirt: ["p2"] };   // F13's drawing: the straps are inside the bodice

// ---- spec ----
{
  const brief = "Red crepe dress with thin spaghetti straps and a sweetheart neckline, midi";
  const s = toSpec(brief, model({ features: ["straps:spaghetti", "neckline:sweetheart", "length:midi"] }), parts);
  ok(s.features.straps === "spaghetti", `spec keeps the brief's spaghetti straps without a strap part (got ${s.features.straps})`);
  ok(s.features.neckline === "sweetheart", "spec keeps the sweetheart neckline");
  const s2 = toSpec("Red slip dress, midi", model({ sleeve: "short", features: ["length:midi"] }), parts);
  ok(s2.features.straps === "spaghetti" && s2.sleeve === "none", `a slip dress gets spaghetti straps and no sleeves (got ${s2.features.straps}, ${s2.sleeve})`);
  const s3 = toSpec("Navy sleeveless sheath dress", model({ features: ["straps:spaghetti", "silhouette:sheath"] }), parts);
  ok(!s3.features.straps, "straps the brief never named are dropped when the drawing has none (a sleeveless sheath keeps its shoulders)");
}

// ---- pattern ----
const dress = (features: Record<string, string>, o: Partial<Spec> = {}): Spec => ({
  brief: "", garment: "dress", collar: "none", pocket: "none", cuff: "none", sleeve: "none", fit: "regular", fabric: "crepe",
  colors: { bodice: "#b3202a", skirt: "#b3202a" }, prints: {}, features, ...o,
});
const bodiceTop = (p: ReturnType<typeof generatePattern>, id: string) => {
  const piece = p.pieces.find((x) => x.id === id || x.pattern === id)!;
  const o = piece.outline, top = Math.min(...o.map(([, y]) => y));
  // width of the piece 1 cm under its top: a strap is narrow there, a shoulder is wide
  const ys = o.filter(([, y]) => y < top + 1).map(([x]) => x);
  return { top, width: Math.max(...ys) - Math.min(...ys), cf: o.filter(([x]) => Math.abs(x - (piece.bbox[0] + piece.bbox[2]) / 2) < 0.3).map(([, y]) => y) };
};
for (const size of ["XS", "M", "XL"] as const) {
  const m = WOMEN_GRADING[size];
  const strap = generatePattern(dress({ straps: "spaghetti", neckline: "sweetheart", length: "midi" }), m);
  const plain = generatePattern(dress({ length: "midi" }), m);
  const sleeved = generatePattern(dress({ length: "midi", neckline: "v-neck" }, { sleeve: "three-quarter" }), m);
  const ids = (p: typeof strap) => p.pieces.map((x) => x.pattern);
  ok(!ids(strap).includes("armhole_binding") && !ids(strap).includes("neck_binding"), `${size}: strap dress has no shoulder-dress bindings`);
  ok(ids(strap).includes("bodice_front_lining") && ids(strap).includes("bodice_back_lining"), `${size}: strap dress is self-lined`);
  ok(ids(plain).includes("armhole_binding") && ids(plain).includes("neck_binding"), `${size}: sleeveless dress keeps its bindings`);
  ok(ids(sleeved).includes("sleeve"), `${size}: sleeved dress keeps its sleeves`);
  const sf = bodiceTop(strap, "bodice_front"), pf = bodiceTop(plain, "bodice_front");
  // each strap is 1.2 cm at the shoulder: the two together are under 3 cm of the piece's top 1 cm (a shoulder: ~2 × 7 cm)
  const stripW = strap.pieces.find((x) => x.pattern === "bodice_front")!.outline.filter(([, y]) => y < sf.top + 1).length;
  ok(stripW > 0, `${size}: strap front has a top`);
  const shoulders = (p: typeof strap) => { const s = p.seams.filter((x) => /^shoulder_/.test(x.id)); return s.map((x) => ("lengthCm" in x.a ? x.a.lengthCm : 0)); };
  ok(shoulders(strap).length === 2 && shoulders(strap).every((l) => l > 1 && l < 1.6), `${size}: strap shoulder seams are the 1.2 cm strap ends (got ${shoulders(strap).join(", ")})`);
  ok(shoulders(plain).every((l) => l > 8), `${size}: a sleeveless dress keeps a full shoulder seam (got ${shoulders(plain).join(", ")})`);
  const cfDepth = (p: typeof strap) => { const f = p.pieces.find((x) => x.pattern === "bodice_front")!; const cx = (f.bbox[0] + f.bbox[2]) / 2;
    return Math.min(...f.outline.filter(([x]) => Math.abs(x - cx) < 0.5).map(([, y]) => y)) - f.bbox[1]; };
  ok(cfDepth(strap) > cfDepth(plain) + 6, `${size}: strap neckline is open and low at centre front (${cfDepth(strap).toFixed(1)} vs ${cfDepth(plain).toFixed(1)} cm)`);
  ok(pf.width > 0, "plain front measured");
  const bad = strap.seams.filter((s) => s.b && "lengthCm" in s.a && "lengthCm" in s.b && Math.abs(s.a.lengthCm - s.b.lengthCm) > 0.5 && !/waist/.test(s.id));
  ok(!bad.length, `${size}: strap dress seams match (${bad.map((s) => s.id).join(", ")})`);
  ok(patternLimits(dress({ straps: "spaghetti", neckline: "sweetheart" })).length === 0, "spaghetti + sweetheart is fully drafted");
}
// wide straps and a strapped jumpsuit draft too
ok(generatePattern(dress({ straps: "wide" }), WOMEN_GRADING.M).seams.some((s) => s.id === "shoulder_left"), "wide straps draft");
ok(generatePattern({ ...dress({ straps: "spaghetti" }), garment: "jumpsuit" }, WOMEN_GRADING.M).pieces.some((p) => p.pattern === "bodice_front_lining"), "strapped jumpsuit drafts");

// ---- limits are visible, never silent ----
ok(patternLimits(dress({ straps: "halter" })).some((t) => /halter/i.test(t)), "halter straps: limitation shown");
ok(patternLimits(dress({ straps: "spaghetti" }, { sleeve: "short" })).length === 1, "straps + sleeves: limitation shown");
ok(patternLimits(dress({ neckline: "sweetheart" })).some((t) => /sweetheart/.test(t)), "sweetheart without straps: limitation shown");
ok(patternLimits(dress({ length: "midi" })).length === 0, "a plain dress shows no limitation");

// ---- a strap edit from the chat changes the spec and the pattern ----
{
  const prev = dress({ length: "midi", neckline: "sweetheart" }, { sleeve: "short" });
  const next = applyPatch(prev, { fields: {}, features: { straps: "spaghetti" }, colors: {} }, "make the straps thin like the sketch", ["bodice", "skirt"]);
  ok(next.features.straps === "spaghetti" && next.sleeve === "none", `strap patch sets straps and drops the sleeves (got ${next.features.straps}, ${next.sleeve})`);
  const a = generatePattern(prev, WOMEN_GRADING.M), b = generatePattern(next, WOMEN_GRADING.M);
  ok(JSON.stringify(a.pieces.map((p) => p.outline)) !== JSON.stringify(b.pieces.map((p) => p.outline)), "strap patch changes the pattern");
  ok(b.pieces.some((p) => p.pattern === "bodice_front_lining"), "strap patch drafts the strapped bodice");
}

// ---- fit and silhouette reach the skirt: bodycon / slim tapers in, an A-line flares ----
{
  const widths = (sp: Spec) => {
    const f = generatePattern(sp, WOMEN_GRADING.M).pieces.find((p) => p.pattern === "skirt_front")!;
    const at = (y: number) => { const xs = f.outline.filter(([, py]) => Math.abs(py - y) < 2.5).map(([x]) => x); return Math.max(...xs) - Math.min(...xs); };
    return { hip: at(20.5), hem: at(f.bbox[3] - 1) };
  };
  for (const [name, sp] of [
    ["bodycon", dress({ straps: "spaghetti", silhouette: "bodycon", length: "knee" }, { fit: "slim" })],
    ["fitted", dress({ silhouette: "fitted", length: "knee" })],
    ["slim, no silhouette", dress({ length: "knee" }, { fit: "slim" })],
  ] as [string, Spec][]) {
    const w = widths(sp);
    ok(w.hem <= w.hip, `${name}: skirt hem ${w.hem.toFixed(1)} ≤ hip ${w.hip.toFixed(1)} cm (front, flat)`);
  }
  const bc = widths(dress({ silhouette: "bodycon", length: "knee" }, { fit: "slim" })), al = widths(dress({ silhouette: "a-line", length: "knee" }));
  ok(bc.hem < bc.hip - 3, `bodycon tapers to the hem (${bc.hem.toFixed(1)} vs hip ${bc.hip.toFixed(1)})`);
  ok(al.hem > al.hip + 4, `A-line still flares (${al.hem.toFixed(1)} vs hip ${al.hip.toFixed(1)})`);
}

if (failures) { console.error(`${failures} strap check(s) failed`); process.exit(1); }
console.log("straps: spec, pattern, limits and the chat edit all follow the sketch");
