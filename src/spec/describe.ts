// describeSpec(spec, language?): a one-line human summary of a Spec, for the UI, toasts and the edit loop.
// Deterministic and instant (no AI call):
//   en "Emerald silk dress · V-neck · midi · three-quarter sleeves"
//   de "Smaragdgrünes Kleid aus Seide · V-Ausschnitt · Midi · Dreiviertelärmel"
//   es "Vestido verde esmeralda de seda · escote en V · midi · manga tres cuartos"
// describeSpecParts() returns the same line as segments tagged with the spec paths they show and whether those
// values were assumed (Spec.assumed), so the UI can style assumptions. Languages: en, de, es; others -> English.
import { skinOf } from "./skins";
import type { Garment, PartName, Spec } from "../contract";
import { colorName, type Gender } from "./colors";

type Lang = "en" | "de" | "es";
const pickLang = (l?: string): Lang => {
  const s = (l ?? "en").toLowerCase().slice(0, 2);
  return s === "de" || s === "es" ? s : "en";
};
const I = { en: 0, de: 1, es: 2 } as const;

export interface SummaryPart {
  /** Text of this segment. */
  text: string;
  /** Separator printed before it: "" for the first, " " inside the head, " · " between details. */
  sep: string;
  /** Spec paths this segment shows, e.g. ["colors.body"], ["features.length"], ["sleeve"]. */
  paths: string[];
  /** True when every path it shows is in spec.assumed (the brief did not say it). */
  assumed: boolean;
}

// ---- nouns with grammatical gender: [word, gender, plural?, es tail after the adjective?] ----
interface Noun { de: [string, Gender, boolean?]; es: [string, Gender, boolean?, string?] }
const GARMENT: Record<Garment, { en: string } & Noun> = {
  shirt: { en: "shirt", de: ["Hemd", "n"], es: ["camisa", "f"] },
  blouse: { en: "blouse", de: ["Bluse", "f"], es: ["blusa", "f"] },
  "t-shirt": { en: "T-shirt", de: ["T-Shirt", "n"], es: ["camiseta", "f"] },
  dress: { en: "dress", de: ["Kleid", "n"], es: ["vestido", "m"] },
  skirt: { en: "skirt", de: ["Rock", "m"], es: ["falda", "f"] },
  trousers: { en: "trousers", de: ["Hose", "f"], es: ["pantalón", "m"] },
  shorts: { en: "shorts", de: ["Shorts", "f", true], es: ["pantalón corto", "m"] },
  jacket: { en: "jacket", de: ["Jacke", "f"], es: ["chaqueta", "f"] },
  coat: { en: "coat", de: ["Mantel", "m"], es: ["abrigo", "m"] },
  hoodie: { en: "hoodie", de: ["Hoodie", "m"], es: ["sudadera", "f", false, "con capucha"] },
  jumpsuit: { en: "jumpsuit", de: ["Overall", "m"], es: ["mono", "m"] },
};
const PART: Partial<Record<PartName, { en: string } & Noun>> = {
  collar: { en: "collar", de: ["Kragen", "m"], es: ["cuello", "m"] },
  cuff: { en: "cuffs", de: ["Manschetten", "f", true], es: ["puños", "m", true] },
  sleeve: { en: "sleeves", de: ["Ärmel", "m", true], es: ["mangas", "f", true] },
  pocket: { en: "pocket", de: ["Tasche", "f"], es: ["bolsillo", "m"] },
  placket: { en: "placket", de: ["Knopfleiste", "f"], es: ["tapeta", "f"] },
  waistband: { en: "waistband", de: ["Bund", "m"], es: ["cinturilla", "f"] },
  hood: { en: "hood", de: ["Kapuze", "f"], es: ["capucha", "f"] },
  lapel: { en: "lapels", de: ["Revers", "n", true], es: ["solapas", "f", true] },
  belt: { en: "belt", de: ["Gürtel", "m"], es: ["cinturón", "m"] },
  yoke: { en: "yoke", de: ["Passe", "f"], es: ["canesú", "m"] },
  strap: { en: "straps", de: ["Träger", "m", true], es: ["tirantes", "m", true] },
  lining: { en: "lining", de: ["Futter", "n"], es: ["forro", "m"] },
  bodice: { en: "bodice", de: ["Oberteil", "n"], es: ["cuerpo", "m"] },
  skirt: { en: "skirt", de: ["Rock", "m"], es: ["falda", "f"] },
  hem: { en: "hem", de: ["Saum", "m"], es: ["bajo", "m"] },
};

const FABRIC: Record<string, [string, string]> = {
  silk: ["Seide", "seda"], wool: ["Wolle", "lana"], linen: ["Leinen", "lino"], cotton: ["Baumwolle", "algodón"],
  denim: ["Denim", "denim"], oxford: ["Oxford", "oxford"], poplin: ["Popeline", "popelina"], crepe: ["Crêpe", "crepé"],
  "cotton jersey": ["Baumwolljersey", "punto de algodón"], jersey: ["Jersey", "punto"], "cotton fleece": ["Baumwollfleece", "felpa de algodón"],
  fleece: ["Fleece", "forro polar"], leather: ["Leder", "cuero"], suede: ["Wildleder", "ante"], velvet: ["Samt", "terciopelo"],
  satin: ["Satin", "satén"], chiffon: ["Chiffon", "gasa"], tweed: ["Tweed", "tweed"], corduroy: ["Cord", "pana"],
  cashmere: ["Kaschmir", "cachemir"], "cotton twill": ["Baumwolltwill", "sarga de algodón"], twill: ["Twill", "sarga"],
  chino: ["Chino", "chino"], knit: ["Strick", "punto"], chambray: ["Chambray", "chambray"], canvas: ["Canvas", "lona"],
  nylon: ["Nylon", "nailon"], "cotton gabardine": ["Baumwollgabardine", "gabardina de algodón"], gabardine: ["Gabardine", "gabardina"], organza: ["Organza", "organza"], seersucker: ["Seersucker", "sirsaca"], viscose: ["Viskose", "viscosa"],
};
export const SLEEVE_WORDS: Record<string, [string, string, string]> = {
  long: ["long sleeves", "lange Ärmel", "manga larga"], short: ["short sleeves", "kurze Ärmel", "manga corta"],
  "three-quarter": ["three-quarter sleeves", "Dreiviertelärmel", "manga tres cuartos"], none: ["sleeveless", "ärmellos", "sin mangas"],
};
export const COLLAR_WORDS: Record<string, [string, string, string]> = {
  "button-down": ["button-down collar", "Button-down-Kragen", "cuello abotonado"], spread: ["spread collar", "Haifischkragen", "cuello italiano"],
  cutaway: ["cutaway collar", "Cutaway-Kragen", "cuello francés"], mandarin: ["mandarin collar", "Stehkragen", "cuello mao"],
};
const CUFF: Record<string, [string, string, string]> = {
  "barrel-1": ["one-button cuffs", "Manschetten mit einem Knopf", "puños de un botón"],
  "barrel-2": ["two-button cuffs", "Manschetten mit zwei Knöpfen", "puños de dos botones"],
  french: ["French cuffs", "Umschlagmanschetten", "puños dobles"],
};
const POCKET: Record<string, [string, string, string]> = {
  chest: ["chest pocket", "Brusttasche", "bolsillo de pecho"], "two-flap": ["two flap pockets", "zwei Pattentaschen", "dos bolsillos con solapa"],
};
export const FIT_WORDS: Record<string, [string, string, string]> = { slim: ["slim fit", "tailliert", "entallado"], oversized: ["oversized", "oversized", "oversize"] };
/** Print adjective: en; de stem (declined like a colour); es (invariable phrase). */
const PRINT: Record<string, [string, string, string]> = { stripes: ["striped", "gestreift", "de rayas"], check: ["checked", "kariert", "de cuadros"], dots: ["dotted", "gepunktet", "de lunares"], f13: ["printed", "bedruckt", "estampado"] };

/** Feature value -> words. Missing entries print the English value. */
export const FEATURE_WORDS: Record<string, [string, string, string]> = {
  "neckline:v-neck": ["V-neck", "V-Ausschnitt", "escote en V"], "neckline:crew": ["crew neck", "Rundhals", "cuello redondo"],
  "neckline:scoop": ["scoop neck", "U-Ausschnitt", "escote redondo"], "neckline:square": ["square neck", "Karree-Ausschnitt", "escote cuadrado"],
  "neckline:boat": ["boat neck", "U-Boot-Ausschnitt", "cuello barco"], "neckline:sweetheart": ["sweetheart neckline", "Herzausschnitt", "escote corazón"],
  "neckline:halter": ["halter neck", "Neckholder", "cuello halter"], "neckline:off-shoulder": ["off-shoulder", "schulterfrei", "hombros descubiertos"],
  "neckline:cowl": ["cowl neck", "Wasserfallausschnitt", "cuello drapeado"], "neckline:turtleneck": ["turtleneck", "Rollkragen", "cuello alto"],
  "neckline:mock-neck": ["mock neck", "Stehbund", "cuello perkins"], "neckline:wrap": ["wrap neckline", "Wickelausschnitt", "escote cruzado"],
  "neckline:keyhole": ["keyhole neck", "Schlüssellochausschnitt", "escote cerradura"], "neckline:henley": ["henley neck", "Henley-Ausschnitt", "cuello henley"],
  "neckline:polo": ["polo collar", "Polokragen", "cuello polo"],
  "length:cropped": ["cropped", "kurz geschnitten", "corto"], "length:waist": ["waist-length", "taillenlang", "a la cintura"],
  "length:hip": ["hip-length", "hüftlang", "a la cadera"], "length:thigh": ["thigh-length", "oberschenkellang", "a medio muslo"],
  "length:mini": ["mini", "Mini", "mini"], "length:knee": ["knee-length", "knielang", "hasta la rodilla"], "length:midi": ["midi", "Midi", "midi"],
  "length:ankle": ["ankle-length", "knöchellang", "hasta el tobillo"], "length:maxi": ["maxi", "Maxi", "maxi"], "length:full": ["full-length", "bodenlang", "largo"],
  "silhouette:fitted": ["fitted", "tailliert", "entallado"], "silhouette:a-line": ["A-line", "A-Linie", "línea A"], "silhouette:sheath": ["sheath", "Etui", "tubo"],
  "silhouette:wrap": ["wrap", "Wickel", "cruzado"], "silhouette:shift": ["shift", "gerade", "recto"], "silhouette:bodycon": ["bodycon", "figurbetont", "ceñido"],
  "silhouette:fit-and-flare": ["fit-and-flare", "tailliert ausgestellt", "entallado y con vuelo"], "silhouette:empire": ["empire", "Empire", "imperio"],
  "silhouette:slip": ["slip", "Slip", "lencero"], "silhouette:shirt": ["shirt-style", "Hemdblusen-Schnitt", "camisero"],
  "silhouette:straight": ["straight", "gerade", "recto"], "silhouette:pencil": ["pencil", "Bleistift", "lápiz"], "silhouette:pleated": ["pleated", "plissiert", "plisado"],
  "silhouette:circle": ["circle", "Teller", "capa"], "silhouette:tiered": ["tiered", "Stufen", "de volantes"], "silhouette:boxy": ["boxy", "kastig", "recto amplio"],
  "silhouette:peplum": ["peplum", "Schößchen", "peplum"], "silhouette:cocoon": ["cocoon", "Kokon", "capullo"], "silhouette:balloon": ["balloon", "Ballon", "globo"],
  "style:bomber": ["bomber", "Bomber", "bomber"], "style:biker": ["biker", "Biker", "motero"], "style:blazer": ["blazer", "Blazer", "blazer"],
  "style:trucker": ["trucker", "Trucker", "trucker"], "style:utility": ["utility", "Utility", "utilitario"], "style:field": ["field jacket", "Fieldjacket", "de campo"],
  "style:puffer": ["puffer", "Steppjacke", "acolchada"], "style:parka": ["parka", "Parka", "parka"], "style:trench": ["trench", "Trenchcoat", "gabardina"],
  "style:peacoat": ["peacoat", "Caban", "chaquetón marinero"], "style:varsity": ["varsity", "College-Jacke", "universitaria"],
  "style:harrington": ["harrington", "Harrington", "harrington"], "style:shacket": ["shacket", "Hemdjacke", "sobrecamisa"],
  "style:overshirt": ["overshirt", "Overshirt", "sobrecamisa"], "style:safari": ["safari", "Safari", "safari"], "style:kimono": ["kimono", "Kimono", "kimono"],
  "style:cardigan": ["cardigan", "Cardigan", "cárdigan"], "style:smock": ["smock", "Kittel", "blusón"], "style:workwear": ["workwear", "Workwear", "de trabajo"],
  "closure:buttons": ["buttoned", "geknöpft", "con botones"], "closure:front zip": ["front zip", "Frontreißverschluss", "cremallera delantera"],
  "closure:back zip": ["back zip", "Reißverschluss hinten", "cremallera trasera"], "closure:side zip": ["side zip", "seitlicher Reißverschluss", "cremallera lateral"],
  "closure:half zip": ["half zip", "Halbreißverschluss", "media cremallera"], "closure:wrap tie": ["wrap tie", "Bindeband", "lazada cruzada"],
  "closure:pullover": ["pullover, no buttons", "zum Überziehen, ohne Knöpfe", "sin botones"], "closure:drawstring": ["drawstring", "Kordelzug", "cordón"],
  "closure:snaps": ["snaps", "Druckknöpfe", "automáticos"], "closure:toggles": ["toggles", "Knebelverschluss", "trabillas"],
  "closure:fly zip": ["zip fly", "Reißverschluss-Schlitz", "bragueta con cremallera"], "closure:elastic": ["elastic", "Gummizug", "elástico"],
  "waist:high": ["high waist", "hohe Taille", "talle alto"], "waist:low": ["low waist", "tiefe Taille", "talle bajo"],
  "waist:empire": ["empire waist", "Empire-Taille", "talle imperio"], "waist:drop": ["drop waist", "tiefe Taille", "talle bajo"],
  "waist:elastic": ["elastic waist", "Gummibund", "cintura elástica"], "waist:drawstring": ["drawstring waist", "Tunnelzug", "cintura con cordón"],
  "waist:belted": ["belted", "mit Gürtel", "con cinturón"],
  "rise:high": ["high-waisted", "hohe Leibhöhe", "tiro alto"], "rise:low": ["low-rise", "tiefe Leibhöhe", "tiro bajo"],
  "leg:wide": ["wide-leg", "weites Bein", "pierna ancha"], "leg:straight": ["straight-leg", "gerades Bein", "pierna recta"],
  "leg:slim": ["slim-leg", "schmales Bein", "pierna estrecha"], "leg:skinny": ["skinny", "Skinny", "pitillo"], "leg:tapered": ["tapered", "zulaufend", "tobillero"],
  "leg:flared": ["flared", "ausgestellt", "acampanado"], "leg:bootcut": ["bootcut", "Bootcut", "bootcut"], "leg:barrel": ["barrel-leg", "Barrel-Bein", "pierna barril"],
  "leg:jogger": ["jogger", "Jogger", "jogger"], "leg:cargo": ["cargo leg", "Cargo-Bein", "pierna cargo"],
  "lapel:notch": ["notch lapels", "Kerbrevers", "solapa de muesca"], "lapel:peak": ["peak lapels", "spitze Revers", "solapa en pico"],
  "lapel:shawl": ["shawl collar", "Schalkragen", "cuello chal"],
  "breasted:single": ["single-breasted", "einreihig", "de una fila"], "breasted:double": ["double-breasted", "zweireihig", "cruzado"],
  "hood:drawstring": ["drawstring hood", "Kapuze mit Kordelzug", "capucha con cordón"], "hood:plain": ["hood", "Kapuze", "capucha"],
  "hood:detachable": ["detachable hood", "abnehmbare Kapuze", "capucha desmontable"],
  "pocket_style:kangaroo": ["kangaroo pocket", "Kängurutasche", "bolsillo canguro"], "pocket_style:patch": ["patch pockets", "aufgesetzte Taschen", "bolsillos de parche"],
  "pocket_style:welt": ["welt pockets", "Paspeltaschen", "bolsillos de vivo"], "pocket_style:flap": ["flap pockets", "Pattentaschen", "bolsillos con solapa"],
  "pocket_style:slash": ["slash pockets", "Schubtaschen", "bolsillos al bies"], "pocket_style:cargo": ["cargo pockets", "Cargotaschen", "bolsillos cargo"],
  "pocket_style:side-seam": ["side-seam pockets", "Nahttaschen", "bolsillos de costura"], "pocket_style:jetted": ["jetted pockets", "Leistentaschen", "bolsillos ribeteados"],
  "pocket_style:five-pocket": ["five-pocket", "Five-Pocket", "cinco bolsillos"], "pocket_style:utility": ["utility pockets", "Utility-Taschen", "bolsillos utilitarios"],
  "hem:curved": ["curved hem", "abgerundeter Saum", "bajo curvo"], "hem:split": ["split hem", "Saumschlitze", "bajo con aberturas"],
  "hem:ribbed": ["ribbed hem", "Rippbund", "bajo de canalé"], "hem:raw": ["raw hem", "offene Kante", "bajo deshilachado"],
  "hem:asymmetric": ["asymmetric hem", "asymmetrischer Saum", "bajo asimétrico"], "hem:high-low": ["high-low hem", "Vokuhila-Saum", "bajo asimétrico"],
  "hem:turn-up": ["turn-ups", "Umschlag", "dobladillo vuelto"], "hem:ruffled": ["ruffled hem", "Rüschensaum", "bajo con volantes"],
  "hem:elastic": ["elastic hem", "Gummisaum", "bajo elástico"],
  "cuff_style:ribbed": ["ribbed cuffs", "Rippbündchen", "puños de canalé"], "cuff_style:elastic": ["elastic cuffs", "Gummibündchen", "puños elásticos"],
  "cuff_style:buttoned": ["buttoned cuffs", "Knopfmanschetten", "puños abotonados"], "cuff_style:turn-up": ["turn-up cuffs", "Ärmelaufschläge", "puños vueltos"],
  "cuff_style:raw": ["raw cuffs", "offene Ärmelkanten", "puños deshilachados"], "cuff_style:ruffled": ["ruffled cuffs", "Rüschenbündchen", "puños con volantes"],
  "cuff_style:tab": ["cuff tabs", "Ärmelriegel", "trabillas en puños"],
  "vent:single": ["single vent", "Mittelschlitz", "abertura central"], "vent:double": ["double vents", "Seitenschlitze", "aberturas laterales"],
  "sleeve_style:raglan": ["raglan sleeves", "Raglanärmel", "manga ranglan"], "sleeve_style:puff": ["puff sleeves", "Puffärmel", "mangas abullonadas"],
  "sleeve_style:bishop": ["bishop sleeves", "Bischofsärmel", "mangas obispo"], "sleeve_style:cap": ["cap sleeves", "Flügelärmel", "manga casquillo"],
  "sleeve_style:bell": ["bell sleeves", "Trompetenärmel", "mangas acampanadas"], "sleeve_style:flutter": ["flutter sleeves", "Volantärmel", "mangas con volante"],
  "sleeve_style:drop-shoulder": ["drop shoulders", "überschnittene Schultern", "hombro caído"], "sleeve_style:kimono": ["kimono sleeves", "Kimonoärmel", "mangas kimono"],
  "straps:spaghetti": ["spaghetti straps", "Spaghettiträger", "tirantes finos"], "straps:wide": ["wide straps", "breite Träger", "tirantes anchos"],
  "straps:halter": ["halter straps", "Neckholder", "halter"], "straps:one-shoulder": ["one-shoulder", "One-Shoulder", "asimétrico"],
  "straps:strapless": ["strapless", "trägerlos", "palabra de honor"],
  "pleats:front": ["front pleats", "Bundfalten", "pinzas delanteras"], "pleats:box": ["box pleats", "Kellerfalten", "tablas"],
  "pleats:knife": ["knife pleats", "Messerfalten", "pliegues"], "pleats:pintuck": ["pintuck pleats", "Biesenfalten", "alforzas"],
  "lining:full": ["fully lined", "voll gefüttert", "forrado"], "lining:half": ["half-lined", "halb gefüttert", "medio forro"], "lining:unlined": ["unlined", "ungefüttert", "sin forro"],
  "detail:smocked": ["smocked", "gesmokt", "con nido de abeja"], "detail:ruffles": ["ruffles", "Rüschen", "volantes"], "detail:shirring": ["shirring", "Raffungen", "fruncidos"],
  "detail:pintucks": ["pintucks", "Biesen", "alforzas"], "detail:embroidery": ["embroidery", "Stickerei", "bordado"], "detail:quilted": ["quilted", "gesteppt", "acolchado"],
  "detail:piping": ["piping", "Paspeln", "vivos"], "detail:fringe": ["fringe", "Fransen", "flecos"], "detail:lace trim": ["lace trim", "Spitzenbesatz", "ribete de encaje"],
  "detail:cut-out": ["cut-out", "Cut-out", "abertura"], "detail:bow": ["bow", "Schleife", "lazo"], "detail:ruching": ["ruching", "Raffung", "drapeado"],
  "detail:topstitching": ["topstitching", "Ziernähte", "pespuntes"], "detail:patchwork": ["patchwork", "Patchwork", "patchwork"],
  "print:floral": ["floral", "geblümt", "de flores"], "print:paisley": ["paisley", "Paisley", "cachemira"], "print:animal": ["animal print", "Animal-Print", "estampado animal"],
  "print:camouflage": ["camouflage", "Camouflage", "camuflaje"], "print:tie-dye": ["tie-dye", "Batik", "tie-dye"], "print:houndstooth": ["houndstooth", "Hahnentritt", "pata de gallo"],
  "print:herringbone": ["herringbone", "Fischgrat", "espiga"], "print:geometric": ["geometric print", "geometrisches Muster", "estampado geométrico"],
  "print:abstract": ["abstract print", "abstraktes Muster", "estampado abstracto"],
};
/** Features worth naming, in order. */
const NAMED = ["print", "style", "silhouette", "breasted", "neckline", "lapel", "rise", "leg", "length", "hood", "pocket_style", "straps",
  "pleats", "cuff_style", "sleeve_style", "detail", "closure", "waist", "lining", "vent", "hem"];
/** Values that mean absence or default: never printed. */
const SILENT = new Set(["none", "natural", "straight", "set-in", "mid", ""]);
/** Values another word already says: don't repeat them. */
const REDUNDANT = (spec: Spec, k: string, v: string) =>
  (k === "closure" && (v === "wrap tie" && spec.features.silhouette === "wrap" || v === "buttons" && Boolean(spec.features.breasted))) ||
  (k === "hem" && v === "ribbed" && spec.features.style === "bomber");

const MAIN: PartName[] = ["body", "bodice", "skirt", "leg"];
/** Spanish feature adjectives that agree with the garment (falda plisada, vestido plisado). */
const ES_AGREE = new Set(["plisado", "entallado", "cruzado", "recto", "ceñido", "acampanado", "forrado", "acolchado", "corto",
  "utilitario", "motero", "camisero", "lencero", "estrecho", "amplio", "abotonado", "elástico", "drapeado"]);
function esAgree(phrase: string, gender: Gender): string {
  if (gender !== "f") return phrase;
  return phrase.split(" ").map((w) => (ES_AGREE.has(w) ? w.slice(0, -1) + "a" : w)).join(" ");
}
const deBlue = (gender: Gender, plural?: boolean) => "blau" + (plural ? "e" : { m: "er", f: "e", n: "es" }[gender]);
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function describeSpecParts(spec: Spec, language?: string): SummaryPart[] {
  const l = pickLang(language), i = I[l];
  const assumed = new Set(spec.assumed ?? []);
  const isAssumed = (paths: string[]) => paths.length > 0 && paths.every((p) => assumed.has(p));
  const out: SummaryPart[] = [];
  const add = (text: string, paths: string[], sep: string) => { if (text) out.push({ text, sep, paths, assumed: isAssumed(paths) }); };
  const detail = (text: string, paths: string[]) => add(text, paths, " · ");

  const mainPart = MAIN.find((p) => spec.colors[p]) ?? (Object.keys(spec.colors)[0] as PartName | undefined);
  const mainHex = mainPart ? spec.colors[mainPart] : undefined;
  const colourPath = mainPart ? [`colors.${mainPart}`] : [];
  const printPart = (mainPart && spec.prints[mainPart] ? mainPart : Object.keys(spec.prints)[0]) as PartName | undefined;
  // an F13 print on one part (a floral collar) doesn't make the whole garment "printed"
  const print = printPart && !(spec.prints[printPart]?.type === "f13" && printPart !== mainPart) ? spec.prints[printPart] : undefined;
  const g = GARMENT[spec.garment];
  const fabric = l === "en" ? spec.fabric : (FABRIC[spec.fabric]?.[i - 1] ?? spec.fabric);

  // ---- head: colour + print + garment + fabric, with agreement ----
  const head: [string, string[]][] = [];
  // "Denim blue denim trousers" -> "Blue denim trousers"
  const plainBlue = mainHex && /denim/.test(spec.fabric) && colorName(mainHex) === "denim blue";
  const colourWord = (lang: Lang, gender?: Gender, plural?: boolean) =>
    plainBlue ? ({ en: "blue", de: deBlue(gender!, plural), es: plural ? "azules" : "azul" })[lang] : colorName(mainHex!, lang, gender, plural);
  // an animal skin names the garment by itself: "Leopard-print oxford shirt" (its ground is the garment's colour)
  const skin = print?.type === "f13" && print.motif ? skinOf(print.motif) : null;
  if (l === "en" && skin) {
    head.push([`${skin.name === "snakeskin" ? "snakeskin" : skin.name}-print`, [`prints.${printPart}`, ...colourPath]]);
    head.push([fabric, ["fabric"]], [g.en, ["garment"]]);
  } else if (l === "en") {
    if (mainHex) head.push([colourWord("en"), colourPath]);
    if (print) head.push([PRINT[print.type][0], [`prints.${printPart}`]]);
    head.push([fabric, ["fabric"]], [g.en, ["garment"]]);
  } else if (l === "de") {
    const [noun, gender, plural] = g.de;
    if (mainHex) head.push([colourWord("de", gender, plural), colourPath]);
    if (print) head.push([PRINT[print.type][1] + (plural ? "e" : { m: "er", f: "e", n: "es" }[gender]), [`prints.${printPart}`]]);
    head.push([noun, ["garment"]], ["aus", []], [fabric, ["fabric"]]);
  } else {
    const [noun, gender, plural, tail] = g.es;
    head.push([noun, ["garment"]]);
    if (mainHex) head.push([colourWord("es", gender, plural), colourPath]);
    if (tail) head.push([tail, ["garment"]]);
    if (print) head.push([PRINT[print.type][2], [`prints.${printPart}`]]);
    head.push(["de", []], [fabric, ["fabric"]]);
  }
  head[0][0] = cap(head[0][0]);
  head.forEach(([text, paths], k) => add(text, paths, k ? " " : ""));

  // ---- details ----
  for (const k of NAMED) {
    const v = spec.features[k];
    if (!v || SILENT.has(v) || REDUNDANT(spec, k, v)) continue;
    const word = FEATURE_WORDS[`${k}:${v}`]?.[i] ?? v;
    detail(l === "es" ? esAgree(word, GARMENT[spec.garment].es[1]) : word, [`features.${k}`]);
  }
  if (mainHex) {
    const mainName = colorName(mainHex);
    for (const [part, hex] of Object.entries(spec.colors) as [PartName, string][]) {
      const noun = PART[part];
      if (!noun || !hex || colorName(hex) === mainName) continue;
      if (l === "en") detail(`${colorName(hex)} ${noun.en}`, [`colors.${part}`]);
      else if (l === "de") detail(`${cap(colorName(hex, "de", noun.de[1], noun.de[2]))} ${noun.de[0]}`, [`colors.${part}`]);
      else detail(`${noun.es[0]} ${colorName(hex, "es", noun.es[1], noun.es[2])}`, [`colors.${part}`]);
    }
  }
  if (spec.collar !== "none") detail(COLLAR_WORDS[spec.collar][i], ["collar"]);
  if (spec.pocket !== "none") detail(POCKET[spec.pocket][i], ["pocket"]);
  const hasSleeves = !["skirt", "trousers", "shorts"].includes(spec.garment);
  const longIsNormal = ["shirt", "jacket", "coat", "hoodie"].includes(spec.garment);
  if (hasSleeves && (spec.sleeve !== "long" || !longIsNormal)) detail(SLEEVE_WORDS[spec.sleeve][i], ["sleeve"]);
  if (spec.cuff !== "none" && spec.cuff !== "barrel-2") detail(CUFF[spec.cuff][i], ["cuff"]);
  if (spec.fit !== "regular") detail(FIT_WORDS[spec.fit][i], ["fit"]);
  return out;
}

export function describeSpec(spec: Spec, language?: string): string {
  return describeSpecParts(spec, language).map((p) => p.sep + p.text).join("");
}
