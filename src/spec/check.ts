// Spec stage checks: offline rules + a live accuracy suite against Gemini.
//   npx tsx --env-file=.env src/spec/check.ts                 # offline + live with the default model
//   npx tsx --env-file=.env src/spec/check.ts m1 m2 ...       # compare models
//   OFFLINE=1 npx tsx src/spec/check.ts                       # offline only (no network)
//   VERBOSE=1 ...                                             # print every spec and its summary
// (npm run dev already sets NODE_USE_ENV_PROXY=1; set it yourself here when behind the cloud proxy.)
import { generateSpecServer, parseModelAnswer } from "../../server/routes/spec.ts";
import { negations, specConflicts } from "./schema";
import type { Garment, PartName, Sketch, Spec } from "../contract";
import { colorName, colorsNamedIn } from "./colors";
import { describeSpec, describeSpecParts } from "./describe";
import type { ModelSpec } from "./schema";

// ---------- parts fixtures (what the sketch indexer would return) ----------
const P = (...names: PartName[]): Sketch["parts"] => Object.fromEntries(names.map((n, i) => [n, [`component-${i + 1}`]]));
const SHIRT = P("body", "collar", "sleeve", "cuff", "placket");
const SHIRT_POCKET = P("body", "collar", "sleeve", "cuff", "placket", "pocket");
const SHIRT_SHORT = P("body", "collar", "sleeve", "placket");
const NONE: Sketch["parts"] = {};

// ---------- expectations ----------
type Check = (s: Spec) => true | string;
const is = <K extends keyof Spec>(k: K, ...v: Spec[K][]): Check => (s) => v.includes(s[k]) || `${String(k)} ${JSON.stringify(s[k])}`;
const feat = (k: string, ...v: string[]): Check => (s) => v.includes(s.features[k]) || `features.${k} ${s.features[k] ?? "—"}`;
const noFeat = (k: string): Check => (s) => !(k in s.features) || `features.${k} should be absent (${s.features[k]})`;
const print = (part: PartName, type: string): Check => (s) => s.prints[part]?.type === type || `prints.${part} ${JSON.stringify(s.prints[part] ?? null)}`;
const noPrints: Check = (s) => Object.keys(s.prints).length === 0 || `prints ${Object.keys(s.prints)}`;
const noColor = (part: PartName): Check => (s) => !(part in s.colors) || `colors.${part} should be absent`;
const fabric = (...words: string[]): Check => (s) => words.some((w) => s.fabric.includes(w)) || `fabric ${s.fabric}`;
const hue = (name: "blue" | "red" | "green" | "grey" | "black" | "white" | "camel" | "navy" | "olive" | "beige", part?: PartName): Check => (s) => {
  const h = part ? s.colors[part] : s.colors.body ?? s.colors.bodice ?? s.colors.skirt ?? s.colors.leg;
  if (!h) return `no main colour`;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, sat = max - min;
  const ok = {
    blue: b > r && b >= g, navy: b > r && b >= g && l < 90, red: r > g + 40 && r > b + 30, green: g > r && g >= b - 10,
    grey: sat < 30 && l > 60 && l < 200, black: l < 50, white: l > 220 && sat < 30,
    camel: r > g && g > b && r > 150 && r - b > 50, olive: g >= b + 15 && r >= b + 15 && l < 140, beige: r > b && l > 170 && sat < 80,
  }[name];
  return ok || `colour ${h} is not ${name}`;
};

const named = (...want: string[]): Check => (s) => {
  const h = s.colors.body ?? s.colors.bodice ?? s.colors.skirt ?? s.colors.leg;
  return (h !== undefined && want.includes(colorName(h))) || `colour ${h} is "${h && colorName(h)}" (want ${want.join("/")})`;
};
const assumes = (...paths: string[]): Check => (s) => {
  const miss = paths.filter((p) => !(s.assumed ?? []).some((a) => a === p || (p.endsWith(".*") && a.startsWith(p.slice(0, -1)))));
  return miss.length === 0 || `assumed lacks ${miss.join(", ")} (has ${JSON.stringify(s.assumed)})`;
};
const states = (...paths: string[]): Check => (s) => {
  const bad = paths.filter((p) => (s.assumed ?? []).includes(p));
  return bad.length === 0 || `${bad.join(", ")} marked assumed but the brief states it`;
};
const noNone: Check = (s) => !/\bnone\b/.test(describeSpec(s)) || `"none" in summary: ${describeSpec(s)}`;

interface Case { name: string; lang: "en" | "de" | "es"; brief: string; parts: Sketch["parts"]; garment: Garment; checks: Check[] }
const CASES: Case[] = [
  // the three shirt chips (no regressions)
  { name: "chip: oxford", lang: "en", brief: "Light blue oxford shirt, button-down collar, chest pocket", parts: SHIRT_POCKET, garment: "shirt",
    checks: [is("collar", "button-down"), is("pocket", "chest"), fabric("oxford"), hue("blue"), noPrints, states("colors.body", "fabric", "collar", "garment")] },
  { name: "chip: linen", lang: "en", brief: "White linen shirt, mandarin collar, short sleeves", parts: SHIRT_SHORT, garment: "shirt",
    checks: [is("collar", "mandarin"), is("sleeve", "short"), is("cuff", "none"), fabric("linen"), hue("white")] },
  { name: "chip: striped", lang: "en", brief: "Striped poplin shirt, spread collar, French cuffs", parts: SHIRT, garment: "shirt",
    checks: [is("collar", "spread"), is("cuff", "french"), print("body", "stripes"), fabric("poplin")] },
  { name: "defaults", lang: "en", brief: "A shirt", parts: SHIRT, garment: "shirt",
    checks: [is("fit", "regular"), is("cuff", "barrel-2"), is("sleeve", "long"), is("collar", "button-down"), fabric("oxford"), hue("white"),
      (s) => Object.keys(s.features).length === 0 || `features ${JSON.stringify(s.features)}`, assumes("colors.body", "fabric")] },
  // the new demo chips
  { name: "chip: wrap dress", lang: "en", brief: "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves", parts: NONE, garment: "dress",
    checks: [is("sleeve", "three-quarter"), is("collar", "none"), fabric("silk"), feat("neckline", "v-neck", "wrap"), feat("length", "midi"), feat("silhouette", "wrap"), hue("green")] },
  { name: "chip: trousers", lang: "en", brief: "High-waisted wide-leg trousers in camel wool", parts: NONE, garment: "trousers",
    checks: [is("sleeve", "none"), is("collar", "none"), is("cuff", "none"), is("pocket", "none"), fabric("wool"), feat("rise", "high"), feat("leg", "wide"), hue("camel")] },
  { name: "chip: coat", lang: "en", brief: "Black double-breasted wool coat with peak lapels", parts: NONE, garment: "coat",
    checks: [is("collar", "none"), fabric("wool"), feat("breasted", "double"), feat("lapel", "peak"), hue("black"), (s) => !s.features.silhouette || (s.assumed ?? []).includes("features.silhouette") || `unstated silhouette ${s.features.silhouette} not marked assumed`] },
  { name: "chip: hoodie (de)", lang: "de", brief: "Grauer Hoodie mit Kängurutasche und Kordelzug", parts: NONE, garment: "hoodie",
    checks: [is("collar", "none"), feat("hood", "drawstring"), feat("pocket_style", "kangaroo"), hue("grey")] },
  // more garments
  { name: "skirt", lang: "en", brief: "Navy pleated midi skirt with a back zip", parts: NONE, garment: "skirt",
    checks: [is("sleeve", "none"), is("collar", "none"), feat("length", "midi"), feat("silhouette", "pleated"), feat("closure", "back zip"), hue("navy")] },
  { name: "t-shirt", lang: "en", brief: "White crew-neck cotton t-shirt, relaxed fit", parts: NONE, garment: "t-shirt",
    checks: [is("collar", "none"), is("cuff", "none"), is("sleeve", "short"), feat("neckline", "crew"), is("fit", "oversized"), hue("white"), fabric("cotton", "jersey")] },
  { name: "jacket", lang: "en", brief: "Indigo denim jacket with chest flap pockets and a front button closure", parts: NONE, garment: "jacket",
    checks: [fabric("denim"), is("pocket", "two-flap", "chest"), feat("closure", "buttons"), hue("blue")] },
  { name: "jumpsuit", lang: "en", brief: "Olive utility jumpsuit with cargo pockets and a front zip", parts: NONE, garment: "jumpsuit",
    checks: [feat("pocket_style", "cargo"), feat("closure", "front zip"), hue("olive")] },
  { name: "shorts", lang: "en", brief: "Beige cotton chino shorts, knee length", parts: NONE, garment: "shorts",
    checks: [feat("length", "knee"), fabric("cotton", "twill", "chino"), hue("beige"), is("sleeve", "none")] },
  { name: "blouse + dots", lang: "en", brief: "Navy blouse with white polka dots and puff sleeves", parts: NONE, garment: "blouse",
    checks: [print("body", "dots"), feat("sleeve_style", "puff"), hue("navy")] },
  { name: "floral dress", lang: "en", brief: "Floral cotton sundress with spaghetti straps, knee length", parts: NONE, garment: "dress",
    checks: [feat("print", "floral"), feat("straps", "spaghetti"), is("sleeve", "none"), feat("length", "knee"), noPrints] },
  { name: "belted hooded coat", lang: "en", brief: "Red wool coat with a hood and a belted waist", parts: NONE, garment: "coat",
    checks: [feat("hood", "plain", "drawstring", "detachable"), feat("waist", "belted"), hue("red"), (s) => "belt" in s.colors || "no belt colour"] },
  // German
  { name: "de: suit trousers", lang: "de", brief: "Schwarze Anzughose aus Wolle mit Bundfalten und schmalem Bein", parts: NONE, garment: "trousers",
    checks: [feat("pleats", "front"), feat("leg", "slim", "tapered"), hue("black"), fabric("wool")] },
  { name: "de: linen shirt", lang: "de", brief: "Hellblaues Leinenhemd mit kurzen Ärmeln und Stehkragen", parts: SHIRT_SHORT, garment: "shirt",
    checks: [fabric("linen"), is("sleeve", "short"), is("collar", "mandarin"), hue("blue")] },
  { name: "de: dress", lang: "de", brief: "Ärmelloses rotes Etuikleid, knielang, mit Reißverschluss hinten", parts: NONE, garment: "dress",
    checks: [is("sleeve", "none"), feat("silhouette", "sheath"), feat("length", "knee"), feat("closure", "back zip"), hue("red")] },
  // Spanish
  { name: "es: linen dress", lang: "es", brief: "Vestido largo de lino rojo sin mangas", parts: NONE, garment: "dress",
    checks: [is("sleeve", "none"), feat("length", "maxi", "ankle"), fabric("linen"), hue("red")] },
  { name: "es: gingham shirt", lang: "es", brief: "Camisa de cuadros vichy azul y blanco con cuello abotonado", parts: SHIRT, garment: "shirt",
    checks: [print("body", "check"), is("collar", "button-down"), (s) => s.prints.body?.colors.length! >= 2 || "check needs 2 colours"] },
  { name: "es: flared jeans", lang: "es", brief: "Pantalón vaquero acampanado de tiro alto", parts: NONE, garment: "trousers",
    checks: [fabric("denim"), feat("leg", "flared", "bootcut"), feat("rise", "high"), hue("blue")] },
  // contradictions with the sketch's parts (parts win)
  { name: "parts: pocket asked, not drawn (brief wins)", lang: "en", brief: "Light blue oxford shirt, button-down collar, chest pocket", parts: SHIRT, garment: "shirt",
    checks: [is("pocket", "chest"), (s) => "pocket" in s.colors || "pocket not coloured"] },
  { name: "parts: pocket drawn, not asked", lang: "en", brief: "White poplin shirt with a spread collar", parts: SHIRT_POCKET, garment: "shirt",
    checks: [is("pocket", "chest"), (s) => "pocket" in s.colors || "pocket colour missing"] },
  { name: "parts: sleeves asked, none drawn (brief wins)", lang: "en", brief: "Black evening dress with long sleeves", parts: P("bodice", "skirt"), garment: "dress",
    checks: [is("sleeve", "long"), (s) => "sleeve" in s.colors || "sleeve not coloured"] },
  { name: "parts: hood asked, none drawn (brief wins)", lang: "en", brief: "Grey hoodie with a drawstring hood and kangaroo pocket", parts: P("body", "sleeve", "pocket", "cuff"), garment: "hoodie",
    checks: [feat("hood", "drawstring"), feat("pocket_style", "kangaroo"), (s) => "hood" in s.colors || "hood not coloured"] },
  { name: "parts: nothing said, drawing fills (pocket drawn)", lang: "en", brief: "White poplin shirt with a spread collar", parts: SHIRT_POCKET, garment: "shirt",
    checks: [is("pocket", "chest")] },
  // harder ones
  { name: "two-tone shirt", lang: "en", brief: "Blue poplin shirt with a white contrast collar and white cuffs", parts: SHIRT, garment: "shirt",
    checks: [hue("blue", "body"), hue("white", "collar"), hue("white", "cuff"), noPrints] },
  { name: "tartan skirt", lang: "en", brief: "Red and green tartan wool mini skirt, A-line", parts: NONE, garment: "skirt",
    checks: [print("skirt", "check"), (s) => s.prints.skirt?.colors.length! >= 2 || "tartan needs 2+ colours", feat("length", "mini"), feat("silhouette", "a-line"), fabric("wool")] },
  { name: "slip dress", lang: "en", brief: "Ivory satin slip dress with a cowl neck and thin straps, maxi", parts: NONE, garment: "dress",
    checks: [feat("silhouette", "slip"), feat("neckline", "cowl"), feat("straps", "spaghetti"), feat("length", "maxi"), is("sleeve", "none"), fabric("satin", "silk")] },
  { name: "cropped jacket", lang: "en", brief: "Cropped boxy light-wash denim jacket", parts: NONE, garment: "jacket",
    checks: [feat("length", "cropped"), feat("silhouette", "boxy"), fabric("denim"), hue("blue")] },
  { name: "de: puff-sleeve dress", lang: "de", brief: "Kurzes schwarzes Kleid mit Puffärmeln und Rundhalsausschnitt", parts: NONE, garment: "dress",
    checks: [feat("sleeve_style", "puff"), feat("neckline", "crew", "scoop"), feat("length", "mini"), hue("black"), is("sleeve", "short", "long", "three-quarter")] },
  { name: "de: jumpsuit", lang: "de", brief: "Ärmelloser Overall in Senfgelb mit weitem Bein", parts: NONE, garment: "jumpsuit",
    checks: [is("sleeve", "none"), feat("leg", "wide"), (s) => { const h = s.colors.bodice ?? s.colors.leg ?? ""; const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return (r > b + 60 && g > b + 30) || `colour ${h} not mustard`; }] },
  { name: "es: leather jacket", lang: "es", brief: "Chaqueta de cuero negra con cremallera", parts: NONE, garment: "jacket",
    checks: [fabric("leather"), feat("closure", "front zip"), hue("black")] },
  { name: "es: blouse", lang: "es", brief: "Blusa blanca de seda con lazo al cuello y mangas abullonadas", parts: NONE, garment: "blouse",
    checks: [fabric("silk"), feat("sleeve_style", "puff", "bishop"), hue("white")] },
  // round 3: pastels, denim, vocabulary gaps, assumptions, typos
  { name: "r3: summer wedding", lang: "en", brief: "summer wedding, flowy, pastel pink, no sleeves", parts: NONE, garment: "dress",
    checks: [is("sleeve", "none"), named("pastel pink", "blush", "pink"), assumes("garment", "fabric"), states("colors.bodice", "sleeve")] },
  { name: "r3: pastel linen dress", lang: "en", brief: "Pastel pink linen midi dress", parts: NONE, garment: "dress",
    checks: [named("pastel pink", "blush"), fabric("linen"), feat("length", "midi"), states("fabric", "features.length", "colors.bodice")] },
  { name: "r3: jeans", lang: "en", brief: "jeans", parts: NONE, garment: "trousers",
    checks: [fabric("denim"), named("denim blue", "blue"), noNone, assumes("colors.leg"), states("fabric", "garment")] },
  { name: "r3: bomber", lang: "en", brief: "Olive bomber jacket with ribbed cuffs", parts: NONE, garment: "jacket",
    checks: [feat("style", "bomber"), feat("cuff_style", "ribbed"), fabric("nylon"), (s) => "cuff" in s.colors || "cuff not coloured", named("olive"), states("colors.body", "features.style", "features.cuff_style")] },
  { name: "r3: look expensive", lang: "en", brief: "just make it look expensive", parts: NONE, garment: "dress",
    checks: [assumes("garment", "fabric", "colors.*")] },
  { name: "r3: es work overall", lang: "es", brief: "Mono de trabajo azul con muchos bolsillos", parts: NONE, garment: "jumpsuit",
    checks: [feat("pocket_style", "cargo", "utility", "patch", "flap"), hue("blue"), noNone] },
  { name: "r3: typos", lang: "en", brief: "blak lether biker jaket w/ zip, slim fitt", parts: NONE, garment: "jacket",
    checks: [fabric("leather"), named("black"), feat("style", "biker"), feat("closure", "front zip"), is("fit", "slim")] },
  { name: "r3: smocked lilac", lang: "en", brief: "Lilac smocked midi dress with puff sleeves", parts: NONE, garment: "dress",
    checks: [feat("detail", "smocked"), feat("sleeve_style", "puff"), named("lilac", "lavender"), feat("length", "midi")] },
  { name: "r3: khaki cargo", lang: "en", brief: "Khaki cargo trousers", parts: NONE, garment: "trousers",
    checks: [(s) => s.features.pocket_style === "cargo" || s.features.leg === "cargo" || `no cargo (${JSON.stringify(s.features)})`, named("khaki", "sand", "beige")] },
  { name: "r3: raglan hoodie", lang: "en", brief: "Mint green hoodie with raglan sleeves", parts: NONE, garment: "hoodie",
    checks: [feat("sleeve_style", "raglan"), named("mint", "sage")] },
  { name: "r3: velvet blazer", lang: "en", brief: "Burgundy velvet blazer with peak lapels", parts: NONE, garment: "jacket",
    checks: [feat("style", "blazer"), feat("lapel", "peak"), fabric("velvet"), named("burgundy", "plum")] },
  { name: "r3: de sage trousers", lang: "de", brief: "Weite Leinenhose in Salbeigrün mit Gummibund", parts: NONE, garment: "trousers",
    checks: [fabric("linen"), feat("leg", "wide"), feat("waist", "elastic", "drawstring"), named("sage", "mint", "olive")] },
  { name: "r3: es burgundy skirt", lang: "es", brief: "Falda midi plisada color burdeos", parts: NONE, garment: "skirt",
    checks: [feat("length", "midi"), feat("silhouette", "pleated"), named("burgundy", "plum")] },
  // negations (Person A's bug): stated, consistent, and stronger than the sketch
  { name: "neg: no buttons (en)", lang: "en", brief: "Short sleeve black shirt, men. no buttons", parts: SHIRT_POCKET, garment: "shirt",
    checks: [feat("closure", "pullover"), (s) => s.collar !== "button-down" || "button-down collar with no buttons", is("sleeve", "short"), is("cuff", "none"),
      states("features.closure"), named("black")] },
  { name: "neg: ohne Knöpfe (de)", lang: "de", brief: "Schwarzes Hemd ohne Knöpfe, kurze Ärmel", parts: SHIRT_SHORT, garment: "shirt",
    checks: [feat("closure", "pullover"), (s) => s.collar !== "button-down" || "button-down collar with no buttons", states("features.closure")] },
  { name: "neg: sin botones (es)", lang: "es", brief: "Camisa blanca de lino sin botones", parts: SHIRT, garment: "shirt",
    checks: [feat("closure", "pullover"), (s) => s.collar !== "button-down" || "button-down collar with no buttons", states("features.closure"), fabric("linen")] },
  { name: "neg: pullover shirt", lang: "en", brief: "Navy linen pullover shirt with a band collar", parts: SHIRT, garment: "shirt",
    checks: [feat("closure", "pullover"), is("collar", "mandarin"), states("features.closure")] },
  { name: "neg: no sleve sleeve (no drawing)", lang: "en", brief: "no sleve sleeve black shirt, men. no buttons", parts: NONE, garment: "shirt",
    checks: [is("sleeve", "none"), is("cuff", "none"), feat("closure", "pullover"), (s) => s.collar !== "button-down" || "button-down", states("sleeve", "features.closure"), named("black")] },
  { name: "neg: no sleve sleeve vs drawn sleeve", lang: "en", brief: "no sleve sleeve black shirt, men. no buttons", parts: P("body", "collar", "sleeve"), garment: "shirt",
    checks: [is("sleeve", "none"), noColor("sleeve"), feat("closure", "pullover"), (s) => s.collar !== "button-down" || "button-down", states("sleeve")] },
  { name: "neg: no pocket beats the sketch", lang: "en", brief: "White poplin shirt, no pocket", parts: SHIRT_POCKET, garment: "shirt",
    checks: [is("pocket", "none"), noColor("pocket"), states("pocket")] },
  // vague briefs
  { name: "vague: evening", lang: "en", brief: "Something elegant for an evening party", parts: NONE, garment: "dress", checks: [] },
  { name: "vague: beach (es)", lang: "es", brief: "Algo fresco para la playa", parts: NONE, garment: "shirt",
    checks: [(s) => ["linen", "cotton", "seersucker", "chambray", "poplin", "jersey"].some((f) => s.fabric.includes(f)) || `fabric ${s.fabric} for the beach?`] },
];
// "garment" in a vague case is a soft expectation: any garment passes, but we report it.
const SOFT_GARMENT = new Set(["vague: beach (es)", "r3: look expensive"]);

// ---------- offline: validation + rules, no network ----------
function offline() {
  let ok = 0, n = 0;
  const t = (name: string, f: () => boolean) => { n++; let r = false; try { r = f(); } catch { r = false; } if (r) ok++; console.log(`${r ? "pass" : "FAIL"}  ${name}`); };
  const F = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${k}:${v}`);
  const base: ModelSpec = { garment: "shirt", collar: "spread", pocket: "none", cuff: "french", sleeve: "long", fit: "regular", fabric: "poplin",
    main_color: "#ffffff", part_colors: [], prints: [], features: [], assumed: [], garment_named: true, fabric_named: true, color_named: true };
  const parse = (m: unknown, parts = SHIRT) => parseModelAnswer("x", typeof m === "string" ? m : JSON.stringify(m), parts);
  const throws = (m: unknown) => { try { parse(m); return false; } catch { return true; } };

  t("rejects non-JSON", () => throws("Sure! {collar: spread"));
  t("rejects collar outside the enum", () => throws({ ...base, collar: "wing" }));
  t("rejects garment outside the enum", () => throws({ ...base, garment: "kimono" }));
  t("rejects missing field", () => throws({ ...base, fit: undefined }));
  t("rejects bad print colour", () => throws({ ...base, prints: [{ type: "stripes", colors: ["blue"], widthCm: 1, parts: ["body"] }] }));
  t("rejects negative print width", () => throws({ ...base, prints: [{ type: "dots", colors: ["#000000"], widthCm: -2, parts: ["body"] }] }));
  t("rejects a feature value outside the vocabulary", () => throws({ ...base, features: F({ hem: "zigzag" }) }));
  t("accepts valid output", () => parse(base).collar === "spread");
  t("drops features that don't belong to the garment (lapel on a shirt)", () => !("lapel" in parse({ ...base, features: F({ lapel: "peak" }) }).features));
  t("trousers: shirt fields forced to none", () => {
    const s = parse({ ...base, garment: "trousers", collar: "spread", cuff: "french", sleeve: "long", pocket: "chest" }, NONE);
    return s.collar === "none" && s.cuff === "none" && s.sleeve === "none" && s.pocket === "none" && !("sleeve" in s.colors) && "leg" in s.colors && "waistband" in s.colors;
  });
  t("short sleeves -> no cuff", () => parse({ ...base, sleeve: "short" }).cuff === "none");
  t("parts win: no pocket part -> pocket none", () => parse({ ...base, pocket: "chest" }, SHIRT).pocket === "none");
  t("parts win: pocket part on a shirt -> chest", () => parse({ ...base, pocket: "none" }, SHIRT_POCKET).pocket === "chest");
  t("parts win: no sleeve part -> sleeveless, no cuff", () => { const s = parse({ ...base, garment: "dress" }, P("bodice", "skirt")); return s.sleeve === "none" && s.cuff === "none"; });
  t("parts win: no hood part -> no hood feature", () => !("hood" in parse({ ...base, garment: "hoodie", features: F({ hood: "drawstring" }) }, P("body", "sleeve")).features));
  t("every sketch part gets a colour", () => { const s = parse({ ...base, main_color: "#112233" }, SHIRT); return (["body", "collar", "sleeve", "cuff", "placket"] as PartName[]).every((p) => s.colors[p] === "#112233"); });
  t("part colour overrides main", () => parse({ ...base, part_colors: [{ part: "collar", color: "#FFF" }], main_color: "#9dbdeb" }).colors.collar === "#ffffff");
  t("print without parts goes on the main fabric", () => { const s = parse({ ...base, prints: [{ type: "check", colors: ["#ffffff", "#3b5ba5"], widthCm: 0.6, parts: [] }] }); return s.prints.body?.type === "check"; });
  t("empty fabric -> garment default", () => parse({ ...base, garment: "hoodie", fabric: " " }, NONE).fabric === "cotton fleece");
  // describeSpec
  const dress: Spec = { brief: "", garment: "dress", collar: "none", pocket: "none", cuff: "none", sleeve: "three-quarter", fit: "regular", fabric: "silk",
    colors: { bodice: "#1f7a5a", skirt: "#1f7a5a", sleeve: "#1f7a5a" }, prints: {}, features: { neckline: "v-neck", length: "midi", silhouette: "wrap", closure: "wrap tie" } };
  const d = { en: describeSpec(dress), de: describeSpec(dress, "de"), es: describeSpec(dress, "es-ES"), fr: describeSpec(dress, "fr") };
  console.log("      describeSpec:", JSON.stringify(d));
  t("describeSpec en", () => d.en === "Emerald silk dress · wrap · V-neck · midi · three-quarter sleeves");
  t("describeSpec de (agreement)", () => d.de === "Smaragdgrünes Kleid aus Seide · Wickel · V-Ausschnitt · Midi · Dreiviertelärmel");
  t("describeSpec es (agreement)", () => d.es === "Vestido verde esmeralda de seda · cruzado · escote en V · midi · manga tres cuartos");
  t("describeSpec unknown language -> English", () => d.fr === d.en);
  const twoTone: Spec = { brief: "", garment: "shirt", collar: "spread", pocket: "none", cuff: "barrel-2", sleeve: "long", fit: "regular", fabric: "poplin",
    colors: { body: "#3b5ba5", sleeve: "#3b5ba5", placket: "#3b5ba5", collar: "#f5f5f2", cuff: "#f5f5f2" }, prints: {}, features: {} };
  console.log("      two-tone:", describeSpec(twoTone), "|", describeSpec(twoTone, "de"), "|", describeSpec(twoTone, "es"));
  t("describeSpec names contrast parts, agreeing", () => describeSpec(twoTone).includes("white collar") && describeSpec(twoTone, "de").includes("Weißer Kragen · Weiße Manschetten")
    && describeSpec(twoTone, "es").includes("cuello blanco · puños blancos"));

  // colour names: CIEDE2000, pastels and darks
  const names: [string, string][] = [["#f8c8dc", "pastel pink"], ["#f7cfe0", "pastel pink"], ["#ecc5c0", "blush"], ["#c8a2c8", "lilac"], ["#b8e6cf", "mint"],
    ["#a8b89a", "sage"], ["#f2ead8", "cream"], ["#d8c8ad", "beige"], ["#c19a6b", "camel"], ["#6d1f2f", "burgundy"], ["#1f7a7a", "teal"],
    ["#3b5b8a", "denim blue"], ["#1a2238", "navy"], ["#111111", "black"], ["#1e3b2a", "forest green"], ["#3b2416", "chocolate"], ["#5e2a4e", "plum"],
    ["#9dbdeb", "light blue"], ["#8a8d91", "grey"], ["#f5f5f2", "white"], ["#e9e4d4", "natural"], ["#c9a227", "mustard"]];
  const wrong = names.filter(([h, n]) => colorName(h) !== n).map(([h, n]) => `${h}→${colorName(h)} (want ${n})`);
  if (wrong.length) console.log("      colour misses:", wrong.join(", "));
  t(`colour names (${names.length} pastels, darks, neutrals)`, () => wrong.length === 0);
  t("pastel pink is never 'light grey'", () => colorName("#f8c8dc") !== "light grey");
  // agreement
  t("de: roter Mantel, rotes Kleid, rote Jacke, rote Shorts", () =>
    ["coat", "dress", "jacket", "shorts"].map((g) => describeSpec({ ...dress, garment: g as Garment, colors: { body: "#b3262e", bodice: "#b3262e", leg: "#b3262e" }, features: {} }, "de").split(" ").slice(0, 2).join(" ")).join("|")
    === "Roter Mantel|Rotes Kleid|Rote Jacke|Rote Shorts");
  t("es: camisa blanca, vestido blanco, sudadera gris con capucha", () =>
    describeSpec({ ...twoTone, colors: { body: "#f5f5f2" } }, "es").startsWith("Camisa blanca de popelina") &&
    describeSpec({ ...dress, colors: { bodice: "#f5f5f2" } }, "es").startsWith("Vestido blanco de seda") &&
    describeSpec({ ...dress, garment: "hoodie", fabric: "cotton fleece", colors: { body: "#8a8d91" }, features: {} }, "es").startsWith("Sudadera gris con capucha de felpa"));
  t("es plural: mangas azules", () => describeSpec({ ...twoTone, colors: { body: "#f5f5f2", sleeve: "#3b5ba5" } }, "es").includes("mangas azules"));
  // values meaning absence never print
  const jeans: Spec = { brief: "", garment: "trousers", collar: "none", pocket: "none", cuff: "none", sleeve: "none", fit: "regular", fabric: "denim",
    colors: { leg: "#3b5b8a", waistband: "#3b5b8a" }, prints: {}, features: { leg: "straight", pleats: "none", vent: "none", lining: "none", closure: "fly zip" } };
  t("no 'none' in summaries", () => !/\bnone\b/.test(describeSpec(jeans) + describeSpec(jeans, "de") + describeSpec(jeans, "es")));
  // vocabulary gaps
  t("bomber: style + ribbed cuffs, cuff part coloured", () => {
    const s = parse({ ...base, garment: "jacket", collar: "none", cuff: "none", fabric: "nylon", main_color: "#6b6b3a",
      features: F({ style: "bomber", cuff_style: "ribbed", hem: "ribbed" }) }, NONE);
    return s.features.style === "bomber" && s.features.cuff_style === "ribbed" && "cuff" in s.colors && describeSpec(s).includes("ribbed cuffs");
  });
  // assumed
  t("assumed: main_color expands to colours, forced values dropped", () => {
    const s = parse({ ...base, garment: "dress", collar: "spread", fabric: "silk", features: F({ length: "midi", lining: "full" }),
      color_named: false, fabric_named: false, assumed: ["features.lining", "features.length", "collar", "features.hood"] }, NONE);
    const a = new Set(s.assumed);
    return a.has("colors.bodice") && a.has("colors.skirt") && a.has("fabric") && a.has("features.lining") && a.has("features.length")
      && !a.has("features.hood") && !a.has("main_color");
  });
  t("assumed: values forced by the garment are not assumptions", () => {
    const s = parse({ ...base, garment: "trousers", assumed: ["collar", "cuff", "sleeve", "pocket", "fit"] }, NONE);
    return JSON.stringify(s.assumed) === JSON.stringify(["fit"]);
  });
  t("assumed colour + denim -> denim blue, not navy", () => {
    const s = parse({ ...base, garment: "trousers", fabric: "denim", main_color: "#1f2a44", color_named: false }, NONE);
    return s.colors.leg === "#3b5b8a" && describeSpec(s).startsWith("Blue denim trousers") && describeSpec(s, "de").startsWith("Blaue Hose aus Denim");
  });
  t("stated colour + denim keeps the stated colour", () => parse({ ...base, garment: "trousers", fabric: "denim", main_color: "#1c1c1c" }, NONE).colors.leg === "#1c1c1c");
  t("assumed guard: stated words un-assume (midi, bomber, Ärmellos, entallado)", () => {
    const p2 = (brief: string, m: object) => parseModelAnswer(brief, JSON.stringify({ ...base, ...m }), NONE);
    const a = p2("Pastel pink linen midi dress", { garment: "dress", features: ["length:midi", "lining:full"], assumed: ["features.length", "features.lining"] }).assumed;
    const b = p2("Olive bomber jacket", { garment: "jacket", features: ["style:bomber"], assumed: ["features.style"] }).assumed;
    const c = p2("Ärmelloses Kleid", { garment: "dress", sleeve: "none", assumed: ["sleeve"] }).assumed;
    const d = p2("Vestido entallado", { garment: "dress", fit: "slim", assumed: ["fit"] }).assumed;
    return JSON.stringify(a) === JSON.stringify(["features.lining"]) && b!.length === 0 && c!.length === 0 && d!.length === 0;
  });
  t("es feature adjectives agree: falda plisada, vestido plisado", () =>
    describeSpec({ ...dress, garment: "skirt", colors: { skirt: "#6d1f2f" }, features: { silhouette: "pleated" } }, "es").includes("plisada")
    && describeSpec({ ...dress, colors: { bodice: "#6d1f2f" }, features: { silhouette: "pleated" } }, "es").includes("plisado"));
  t("es: every agreeing word inflects (chaqueta recta amplia)", () =>
    describeSpec({ ...dress, garment: "jacket", colors: { body: "#1c1c1c" }, features: { silhouette: "boxy" } }, "es").includes("recta amplia"));
  t("style sets the fabric when none is named (bomber nylon, biker leather), not when one is", () =>
    parse({ ...base, garment: "jacket", fabric: "wool", fabric_named: false, features: ["style:bomber"] }, NONE).fabric === "nylon"
    && parse({ ...base, garment: "jacket", fabric: "wool", fabric_named: false, features: ["style:biker"] }, NONE).fabric === "leather"
    && parse({ ...base, garment: "jacket", fabric: "wool", fabric_named: true, features: ["style:bomber"] }, NONE).fabric === "wool");
  // negations
  const negCases: [string, string[]][] = [
    ["Short sleeve black shirt, men. no buttons", ["buttons"]], ["buttonless linen shirt", ["buttons"]],
    ["Schwarzes Hemd ohne Knöpfe", ["buttons"]], ["Camisa negra sin botones", ["buttons"]], ["knopflose Bluse", ["buttons"]],
    ["White shirt without a chest pocket", ["pocket"]], ["Hemd ohne Brusttasche, kragenlos", ["pocket", "collar"]],
    ["Vestido sin mangas y sin bolsillos", ["pocket", "sleeves"]], ["Ärmelloses Kleid", ["sleeves"]], ["unlined wool blazer", ["lining"]],
    ["Light blue oxford shirt, button-down collar, chest pocket", []], ["shirt with no-iron finish", []], ["Hoodie without hood", ["hood"]],
  ];
  const negWrong = negCases.filter(([b, want]) => JSON.stringify([...negations(b)].sort()) !== JSON.stringify([...want].sort()))
    .map(([b, w]) => `"${b}" -> ${JSON.stringify([...negations(b)])} (want ${JSON.stringify(w)})`);
  if (negWrong.length) console.log("      negation misses:", negWrong.join("; "));
  t(`negations detected in en/de/es (${negCases.length} briefs)`, () => negWrong.length === 0);
  t("no buttons: pullover, stated, no button-down collar, no cuffs on short sleeves", () => {
    const s = parseModelAnswer("Short sleeve black shirt, men. no buttons", JSON.stringify({ ...base, collar: "button-down", cuff: "barrel-2", sleeve: "short",
      features: [], assumed: ["features.closure", "collar"] }), SHIRT_POCKET);
    return s.features.closure === "pullover" && s.collar === "spread" && s.cuff === "none" && !(s.assumed ?? []).includes("features.closure")
      && describeSpec(s).includes("pullover, no buttons");
  });
  t("no buttons + band collar -> mandarin", () => parseModelAnswer("no buttons, band collar shirt", JSON.stringify({ ...base, collar: "button-down" }), SHIRT).collar === "mandarin");
  t("pullover closure from the model also rules out button-down", () => parse({ ...base, collar: "button-down", features: ["closure:pullover"] }).collar !== "button-down");
  t("negation beats the sketch: 'no pocket' with a drawn pocket", () => {
    const s = parseModelAnswer("White poplin shirt, no pocket", JSON.stringify({ ...base, pocket: "chest" }), SHIRT_POCKET);
    return s.pocket === "none" && !("pocket" in s.colors) && !(s.assumed ?? []).includes("pocket");
  });
  t("negation beats the sketch: 'ohne Kapuze' with a drawn hood", () => {
    const s = parseModelAnswer("Grauer Hoodie ohne Kapuze", JSON.stringify({ ...base, garment: "hoodie", features: ["hood:drawstring"] }), P("body", "sleeve", "hood"));
    return !("hood" in s.features) && !("hood" in s.colors);
  });
  // the brief beats the parts, and disagreements are reported
  t("'no sleve sleeve … no buttons' + parts {body, collar, sleeve}: sleeveless, no button-down, conflict reported", () => {
    const brief = "no sleve sleeve black shirt, men. no buttons";
    const parts = P("body", "collar", "sleeve");
    const s = parseModelAnswer(brief, JSON.stringify({ ...base, collar: "button-down", sleeve: "long", cuff: "barrel-2", main_color: "#1c1c1c" }), parts);
    const c = specConflicts(brief, s, parts);
    return s.sleeve === "none" && s.cuff === "none" && !("sleeve" in s.colors) && s.collar !== "button-down" && s.features.closure === "pullover"
      && c.length === 1 && c[0].path === "sleeve" && c[0].sketch === "drawn" && !(s.assumed ?? []).includes("sleeve");
  });
  t("typos negate too: 'no sleve', 'sleevless', 'no pockt', 'colarless'", () =>
    negations("no sleve shirt").has("sleeves") && negations("sleevless top").has("sleeves") && negations("no pockt").has("pocket") && negations("colarless shirt").has("collar"));
  t("conflict: pocket asked but not drawn -> the brief wins, conflict reported", () => {
    const brief = "Light blue oxford shirt, chest pocket";
    const s = parseModelAnswer(brief, JSON.stringify({ ...base, pocket: "chest" }), SHIRT);
    const c = specConflicts(brief, s, SHIRT);
    return s.pocket === "chest" && "pocket" in s.colors && c.length === 1 && c[0].path === "pocket" && c[0].sketch === "not drawn"
      && c[0].message.includes("follows your brief");
  });
  t("a print the brief names is never lost (tartan, Karo, rayas, lunares)", () =>
    [["Red and green tartan wool mini skirt", "skirt", "check"], ["Rock mit Karo-Muster", "skirt", "check"], ["Camisa de rayas", "shirt", "stripes"], ["Vestido de lunares", "dress", "dots"]]
      .every(([b, g, type]) => { const sp = parseModelAnswer(b, JSON.stringify({ ...base, garment: g, collar: "none", cuff: "none",
        prints: [{ type, colors: ["#b3262e", "#1f7a5a"], widthCm: 5, parts: ["body"] }] }), NONE);
        const main = sp.prints.body ?? sp.prints.skirt ?? sp.prints.bodice; return main?.type === type && main.colors.length === 2; }));
  t("colours named in a brief, longest first at a position", () =>
    JSON.stringify(colorsNamedIn("Falda de cuadros azul marino y blanco")) === JSON.stringify(["#1f2a44", "#f5f5f2"])
    && JSON.stringify(colorsNamedIn("Red and green tartan")) === JSON.stringify(["#b3262e", "#3f8f3f"]));
  t("brief silent: the drawing still decides (no pocket part -> none; pocket part -> chest)", () =>
    parseModelAnswer("White shirt", JSON.stringify({ ...base, pocket: "chest" }), SHIRT).pocket === "none"
    && parseModelAnswer("White shirt", JSON.stringify({ ...base, pocket: "none" }), SHIRT_POCKET).pocket === "chest");
  t("no conflicts when brief and drawing agree, or with no drawing", () =>
    specConflicts("Light blue oxford shirt, chest pocket", parse({ ...base, pocket: "chest" }, SHIRT_POCKET), SHIRT_POCKET).length === 0
    && specConflicts("no sleeves", parse({ ...base, sleeve: "none" }, NONE), NONE).length === 0);
  t("absent shirt parts are not 'assumed'", () => !(parse({ ...base, garment: "dress", collar: "none", pocket: "none", assumed: ["collar", "pocket", "fit"] }, NONE).assumed ?? []).includes("collar"));
  t("pleats on a skirt imply a pleated silhouette", () => parse({ ...base, garment: "skirt", features: ["pleats:knife"] }, NONE).features.silhouette === "pleated");
  t("describeSpecParts tags assumed segments", () => {
    const s = parse({ ...base, garment: "dress", fabric: "silk", features: F({ length: "midi" }), fabric_named: false, assumed: ["features.length"] }, NONE);
    const ps = describeSpecParts(s);
    return ps.find((p) => p.text === "silk")?.assumed === true && ps.find((p) => p.text === "midi")?.assumed === true && ps.find((p) => p.text === "dress")?.assumed === false
      && ps.map((p) => p.sep + p.text).join("") === describeSpec(s);
  });
  console.log(`offline: ${ok}/${n} pass\n`);
  return ok === n;
}

// ---------- live suite ----------
async function live(model?: string) {
  let pass = 0, garmentOk = 0;
  const times: number[] = [];
  const fails: string[] = [];
  for (const c of CASES) {
    const r = await generateSpecServer(c.brief, c.parts, model);
    times.push(r.ms);
    const problems: string[] = [];
    if (r.warning) problems.push("WARNING " + r.warning);
    else {
      if (r.spec.garment === c.garment) garmentOk++;
      else if (!SOFT_GARMENT.has(c.name)) problems.push(`garment ${r.spec.garment} (want ${c.garment})`);
      for (const ch of c.checks) { const v = ch(r.spec); if (v !== true) problems.push(v); }
    }
    if (!problems.length) pass++;
    else fails.push(`${c.name}: ${problems.join("; ")}`);
    console.log(`${r.model.padEnd(22)} ${String(r.ms).padStart(5)} ms  ${problems.length ? "FAIL" : "pass"}  [${c.lang}] ${c.name}${problems.length ? "  -> " + problems.join("; ") : ""}`);
    if (process.env.VERBOSE) console.log(`      ${describeSpec(r.spec)}  |  ${describeSpec(r.spec, c.lang)}\n      ${JSON.stringify({ ...r.spec, brief: undefined })}`);
  }
  const s = [...times].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  const summary = `${model ?? "default"}: ${pass}/${CASES.length} pass (${Math.round((100 * pass) / CASES.length)}%), garment ${garmentOk}/${CASES.length}, median ${q(0.5)} ms, p90 ${q(0.9)} ms, max ${s.at(-1)} ms`;
  console.log(summary + "\n");
  return { summary, fails };
}

const offlineOk = offline();
if (!process.env.OFFLINE) {
  const models = process.argv.slice(2);
  const results = [];
  for (const m of models.length ? models : [undefined]) results.push(await live(m));
  console.log("=== summary ===");
  for (const r of results) console.log(r.summary + (r.fails.length ? "\n  fails: " + r.fails.join("\n         ") : ""));
}
process.exit(offlineOk ? 0 : 1);
