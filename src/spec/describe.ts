// describeSpec(spec, language?): a one-line human summary of a Spec, for the UI, toasts and the edit loop.
// Deterministic and instant (no AI call): "Emerald silk dress · wrap · V-neck · midi · three-quarter sleeves".
// Languages: en (default), de, es. Anything else falls back to English.
import type { Garment, Spec } from "../contract";

type Lang = "en" | "de" | "es";
const pickLang = (l?: string): Lang => {
  const s = (l ?? "en").toLowerCase().slice(0, 2);
  return s === "de" || s === "es" ? s : "en";
};

// ---- Colour names: nearest of a small fashion palette ----
const PALETTE: [hex: string, en: string, de: string, es: string][] = [
  ["#f5f5f2", "white", "weiß", "blanco"], ["#fffff0", "ivory", "elfenbein", "marfil"], ["#d8c8ad", "beige", "beige", "beige"],
  ["#c19a6b", "camel", "camel", "camel"], ["#8b5a2b", "brown", "braun", "marrón"], ["#4a3426", "chocolate", "schokobraun", "chocolate"],
  ["#1c1c1c", "black", "schwarz", "negro"], ["#3a3d42", "charcoal", "anthrazit", "gris marengo"], ["#8a8d91", "grey", "grau", "gris"],
  ["#c8cacc", "light grey", "hellgrau", "gris claro"], ["#1f2a44", "navy", "marineblau", "azul marino"], ["#3b5ba5", "blue", "blau", "azul"],
  ["#9dbdeb", "light blue", "hellblau", "azul claro"], ["#2a8fbd", "sky blue", "himmelblau", "celeste"], ["#1f7a7a", "teal", "petrol", "verde azulado"],
  ["#1f7a5a", "emerald", "smaragdgrün", "verde esmeralda"], ["#3f8f3f", "green", "grün", "verde"], ["#6b6b3a", "olive", "oliv", "verde oliva"],
  ["#a8c5a0", "sage", "salbeigrün", "verde salvia"], ["#b3262e", "red", "rot", "rojo"], ["#6d1f2f", "burgundy", "bordeaux", "burdeos"],
  ["#e8a0b0", "pink", "rosa", "rosa"], ["#d1477a", "fuchsia", "fuchsia", "fucsia"], ["#e07b39", "orange", "orange", "naranja"],
  ["#c75b39", "terracotta", "terrakotta", "terracota"], ["#e8c547", "yellow", "gelb", "amarillo"], ["#c9a227", "mustard", "senfgelb", "mostaza"],
  ["#6a4c93", "purple", "lila", "morado"], ["#b9a5d6", "lavender", "lavendel", "lavanda"], ["#c0c0c0", "silver", "silber", "plateado"],
];
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export function colorName(hex: string, language?: string): string {
  const lang = pickLang(language);
  const [r, g, b] = rgb(hex);
  let best = PALETTE[0], bestD = Infinity;
  for (const p of PALETTE) {
    const [pr, pg, pb] = rgb(p[0]);
    const rm = (r + pr) / 2; // "redmean" weighting: cheap and close to perceived difference
    const d = (2 + rm / 256) * (r - pr) ** 2 + 4 * (g - pg) ** 2 + (2 + (255 - rm) / 256) * (b - pb) ** 2;
    if (d < bestD) { bestD = d; best = p; }
  }
  return best[{ en: 1, de: 2, es: 3 }[lang]];
}

// ---- Words ----
const GARMENT_WORD: Record<Garment, [string, string, string]> = {
  shirt: ["shirt", "Hemd", "camisa"], blouse: ["blouse", "Bluse", "blusa"], "t-shirt": ["T-shirt", "T-Shirt", "camiseta"],
  dress: ["dress", "Kleid", "vestido"], skirt: ["skirt", "Rock", "falda"], trousers: ["trousers", "Hose", "pantalón"],
  shorts: ["shorts", "Shorts", "pantalón corto"], jacket: ["jacket", "Jacke", "chaqueta"], coat: ["coat", "Mantel", "abrigo"],
  hoodie: ["hoodie", "Hoodie", "sudadera con capucha"], jumpsuit: ["jumpsuit", "Overall", "mono"],
};
const FABRIC_WORD: Record<string, [string, string]> = {
  silk: ["Seide", "seda"], wool: ["Wolle", "lana"], linen: ["Leinen", "lino"], cotton: ["Baumwolle", "algodón"],
  denim: ["Denim", "vaquero"], oxford: ["Oxford", "oxford"], poplin: ["Popeline", "popelina"], crepe: ["Crêpe", "crepé"],
  "cotton jersey": ["Baumwolljersey", "punto de algodón"], jersey: ["Jersey", "punto"], "cotton fleece": ["Baumwollfleece", "felpa de algodón"],
  fleece: ["Fleece", "forro polar"], leather: ["Leder", "cuero"], velvet: ["Samt", "terciopelo"], satin: ["Satin", "satén"],
  chiffon: ["Chiffon", "gasa"], tweed: ["Tweed", "tweed"], corduroy: ["Cord", "pana"], cashmere: ["Kaschmir", "cachemir"],
  "cotton twill": ["Baumwolltwill", "sarga de algodón"], twill: ["Twill", "sarga"], knit: ["Strick", "punto"], chambray: ["Chambray", "chambray"],
};
const SLEEVE_WORD: Record<string, [string, string, string]> = {
  long: ["long sleeves", "lange Ärmel", "manga larga"], short: ["short sleeves", "kurze Ärmel", "manga corta"],
  "three-quarter": ["three-quarter sleeves", "Dreiviertelärmel", "manga tres cuartos"], none: ["sleeveless", "ärmellos", "sin mangas"],
};
const COLLAR_WORD: Record<string, [string, string, string]> = {
  "button-down": ["button-down collar", "Button-down-Kragen", "cuello abotonado"], spread: ["spread collar", "Haifischkragen", "cuello italiano"],
  cutaway: ["cutaway collar", "Cutaway-Kragen", "cuello francés"], mandarin: ["mandarin collar", "Stehkragen", "cuello mao"],
};
const CUFF_WORD: Record<string, [string, string, string]> = {
  "barrel-1": ["one-button cuffs", "Manschette mit einem Knopf", "puño de un botón"],
  "barrel-2": ["two-button cuffs", "Manschette mit zwei Knöpfen", "puño de dos botones"],
  french: ["French cuffs", "Umschlagmanschetten", "puños dobles"],
};
const POCKET_WORD: Record<string, [string, string, string]> = {
  chest: ["chest pocket", "Brusttasche", "bolsillo de pecho"], "two-flap": ["two flap pockets", "zwei Pattentaschen", "dos bolsillos con solapa"],
};
const FIT_WORD: Record<string, [string, string, string]> = { slim: ["slim fit", "tailliert", "entallado"], oversized: ["oversized", "oversized", "oversize"] };
const PRINT_WORD: Record<string, [string, string, string]> = {
  stripes: ["striped", "gestreift", "de rayas"], check: ["checked", "kariert", "de cuadros"], dots: ["dotted", "gepunktet", "de lunares"],
};
/** Feature value -> words. English is the value itself unless listed. */
const FEATURE_WORD: Record<string, [string, string, string]> = {
  "neckline:v-neck": ["V-neck", "V-Ausschnitt", "escote en V"], "neckline:crew": ["crew neck", "Rundhals", "cuello redondo"],
  "neckline:scoop": ["scoop neck", "U-Ausschnitt", "escote redondo"], "neckline:square": ["square neck", "Karree-Ausschnitt", "escote cuadrado"],
  "neckline:boat": ["boat neck", "U-Boot-Ausschnitt", "cuello barco"], "neckline:sweetheart": ["sweetheart neckline", "Herzausschnitt", "escote corazón"],
  "neckline:halter": ["halter neck", "Neckholder", "cuello halter"], "neckline:off-shoulder": ["off-shoulder", "schulterfrei", "hombros descubiertos"],
  "neckline:cowl": ["cowl neck", "Wasserfallausschnitt", "cuello drapeado"], "neckline:turtleneck": ["turtleneck", "Rollkragen", "cuello alto"],
  "neckline:mock-neck": ["mock neck", "Stehbund", "cuello perkins"], "neckline:wrap": ["wrap neckline", "Wickelausschnitt", "escote cruzado"],
  "length:cropped": ["cropped", "cropped", "corto"], "length:mini": ["mini", "Mini", "mini"], "length:knee": ["knee-length", "knielang", "hasta la rodilla"],
  "length:midi": ["midi", "Midi", "midi"], "length:maxi": ["maxi", "Maxi", "maxi"], "length:ankle": ["ankle-length", "knöchellang", "hasta el tobillo"],
  "length:hip": ["hip-length", "hüftlang", "a la cadera"], "length:thigh": ["thigh-length", "oberschenkellang", "a medio muslo"],
  "silhouette:wrap": ["wrap", "Wickel", "cruzado"], "silhouette:a-line": ["A-line", "A-Linie", "línea A"], "silhouette:sheath": ["sheath", "Etui", "tubo"],
  "silhouette:pencil": ["pencil", "Bleistift", "lápiz"], "silhouette:pleated": ["pleated", "plissiert", "plisado"],
  "silhouette:fit-and-flare": ["fit-and-flare", "tailliert ausgestellt", "entallado y con vuelo"],
  "rise:high": ["high-waisted", "hohe Taille", "tiro alto"], "rise:low": ["low-rise", "tiefe Taille", "tiro bajo"],
  "leg:wide": ["wide-leg", "weites Bein", "pierna ancha"], "leg:straight": ["straight-leg", "gerades Bein", "pierna recta"],
  "leg:slim": ["slim-leg", "schmales Bein", "pierna estrecha"], "leg:skinny": ["skinny", "Skinny", "pitillo"],
  "leg:flared": ["flared", "ausgestellt", "acampanado"], "leg:tapered": ["tapered", "zulaufend", "tobillero"],
  "lapel:notch": ["notch lapels", "Kerbrevers", "solapa de muesca"], "lapel:peak": ["peak lapels", "spitze Revers", "solapa en pico"],
  "lapel:shawl": ["shawl collar", "Schalkragen", "cuello chal"],
  "breasted:double": ["double-breasted", "zweireihig", "cruzado"], "breasted:single": ["single-breasted", "einreihig", "de una fila"],
  "hood:drawstring": ["drawstring hood", "Kapuze mit Kordelzug", "capucha con cordón"], "hood:plain": ["hood", "Kapuze", "capucha"],
  "pocket_style:kangaroo": ["kangaroo pocket", "Kängurutasche", "bolsillo canguro"], "pocket_style:cargo": ["cargo pockets", "Cargotaschen", "bolsillos cargo"],
  "pocket_style:patch": ["patch pockets", "aufgesetzte Taschen", "bolsillos de parche"],
  "closure:back zip": ["back zip", "Reißverschluss hinten", "cremallera trasera"], "closure:front zip": ["front zip", "Frontreißverschluss", "cremallera delantera"],
  "closure:wrap tie": ["wrap tie", "Bindeband", "lazada cruzada"], "closure:drawstring": ["drawstring", "Kordelzug", "cordón"],
  "straps:spaghetti": ["spaghetti straps", "Spaghettiträger", "tirantes finos"], "straps:strapless": ["strapless", "trägerlos", "palabra de honor"],
  "pleats:front": ["front pleats", "Bundfalten", "pinzas delanteras"], "waist:belted": ["belted", "mit Gürtel", "con cinturón"],
  "closure:buttons": ["buttoned", "geknöpft", "con botones"], "closure:side zip": ["side zip", "seitlicher Reißverschluss", "cremallera lateral"],
  "closure:half zip": ["half zip", "Halbreißverschluss", "media cremallera"], "closure:pullover": ["pullover", "zum Überziehen", "sin cierre"],
  "closure:snaps": ["snaps", "Druckknöpfe", "automáticos"], "closure:toggles": ["toggles", "Knebelverschluss", "trenca"],
  "closure:fly zip": ["zip fly", "Hosenschlitz mit Reißverschluss", "bragueta con cremallera"], "closure:elastic": ["elastic", "Gummizug", "elástico"],
  "pocket_style:welt": ["welt pockets", "Paspeltaschen", "bolsillos de vivo"], "pocket_style:flap": ["flap pockets", "Pattentaschen", "bolsillos con solapa"],
  "pocket_style:slash": ["slash pockets", "Schubtaschen", "bolsillos al bies"], "pocket_style:side-seam": ["side-seam pockets", "Nahttaschen", "bolsillos de costura"],
  "pocket_style:jetted": ["jetted pockets", "Leistentaschen", "bolsillos ribeteados"],
  "pleats:box": ["box pleats", "Kellerfalten", "tablas"], "pleats:knife": ["knife pleats", "Messerfalten", "pliegues"],
  "waist:high": ["high waist", "hohe Taille", "talle alto"], "waist:low": ["low waist", "tiefe Taille", "talle bajo"],
  "waist:empire": ["empire waist", "Empire-Taille", "talle imperio"], "waist:drop": ["drop waist", "tiefe Taille", "talle bajo"],
  "waist:elastic": ["elastic waist", "Gummibund", "cintura elástica"], "waist:drawstring": ["drawstring waist", "Tunnelzug", "cintura con cordón"],
  "length:waist": ["waist-length", "taillenlang", "a la cintura"], "length:full": ["full-length", "lang", "largo completo"],
  "silhouette:shift": ["shift", "gerade", "recto"], "silhouette:bodycon": ["bodycon", "figurbetont", "ceñido"], "silhouette:empire": ["empire", "Empire", "imperio"],
  "silhouette:slip": ["slip", "Slip", "lencero"], "silhouette:shirt": ["shirt-style", "Hemdblusen-", "camisero"], "silhouette:straight": ["straight", "gerade", "recto"],
  "silhouette:circle": ["circle", "Teller", "capa"], "silhouette:tiered": ["tiered", "Stufen-", "de volantes"], "silhouette:boxy": ["boxy", "kastig", "recto amplio"],
  "silhouette:peplum": ["peplum", "Schößchen", "peplum"], "silhouette:trench": ["trench", "Trench", "gabardina"], "silhouette:fitted": ["fitted", "tailliert", "entallado"],
  "leg:barrel": ["barrel-leg", "Barrel-Bein", "pierna barril"], "leg:jogger": ["jogger", "Jogger", "jogger"], "leg:cargo": ["cargo", "Cargo", "cargo"],
  "leg:bootcut": ["bootcut", "Bootcut", "bootcut"], "hood:detachable": ["detachable hood", "abnehmbare Kapuze", "capucha desmontable"],
  "neckline:keyhole": ["keyhole neck", "Schlüssellochausschnitt", "escote cerradura"], "neckline:henley": ["henley", "Henley", "cuello henley"],
  "neckline:polo": ["polo collar", "Polokragen", "cuello polo"],
  "straps:wide": ["wide straps", "breite Träger", "tirantes anchos"], "straps:halter": ["halter straps", "Neckholder", "halter"],
  "straps:one-shoulder": ["one-shoulder", "One-Shoulder", "asimétrico"],
  "print:floral": ["floral", "geblümt", "de flores"], "print:paisley": ["paisley", "Paisley", "cachemira"], "print:animal": ["animal print", "Animal-Print", "estampado animal"],
};
const PART_WORD: Partial<Record<string, [string, string, string]>> = {
  collar: ["collar", "Kragen", "cuello"], cuff: ["cuffs", "Manschetten", "puños"], sleeve: ["sleeves", "Ärmel", "mangas"],
  pocket: ["pocket", "Tasche", "bolsillo"], placket: ["placket", "Knopfleiste", "tapeta"], waistband: ["waistband", "Bund", "cinturilla"],
  hood: ["hood", "Kapuze", "capucha"], lapel: ["lapels", "Revers", "solapas"], belt: ["belt", "Gürtel", "cinturón"],
  yoke: ["yoke", "Passe", "canesú"], strap: ["straps", "Träger", "tirantes"], lining: ["lining", "Futter", "forro"],
  bodice: ["bodice", "Oberteil", "cuerpo"], skirt: ["skirt", "Rock", "falda"], hem: ["hem", "Saum", "bajo"],
};

/** The features worth naming, in order, per garment family. */
const NAMED_FEATURES = ["print", "silhouette", "breasted", "neckline", "lapel", "rise", "leg", "length", "hood", "pocket_style", "straps", "pleats", "closure", "waist"];

const idx = (l: Lang) => ({ en: 0, de: 1, es: 2 }[l]);
const featureWord = (k: string, v: string, l: Lang) => FEATURE_WORD[`${k}:${v}`]?.[idx(l)] ?? (l === "en" ? v : v);

export function describeSpec(spec: Spec, language?: string): string {
  const l = pickLang(language);
  const i = idx(l);
  const main = spec.colors.body ?? spec.colors.bodice ?? spec.colors.skirt ?? spec.colors.leg ?? Object.values(spec.colors)[0];
  const colour = main ? colorName(main, l) : "";
  const fabric = l === "en" ? spec.fabric : (FABRIC_WORD[spec.fabric]?.[i - 1] ?? spec.fabric);
  const garment = GARMENT_WORD[spec.garment][i];
  const mainPrint = Object.values(spec.prints)[0];
  const printWord = mainPrint ? PRINT_WORD[mainPrint.type][i] : "";

  let head: string;
  if (l === "en") head = [cap(colour), printWord, fabric, garment].filter(Boolean).join(" ");
  else if (l === "de") head = [garment, "aus", fabric].join(" ") + `, ${[colour, printWord].filter(Boolean).join(", ")}`;
  else head = [cap(garment), "de", fabric].join(" ") + `, ${[colour, printWord].filter(Boolean).join(", ")}`;
  if (l !== "en") head = cap(head);

  const bits: string[] = [];
  for (const k of NAMED_FEATURES) {
    const v = spec.features[k];
    if (v && !(k === "closure" && spec.features.silhouette === "wrap")) bits.push(featureWord(k, v, l));
  }
  // contrast parts: "white collar", "Kragen weiß"
  if (main) {
    const mainName = colorName(main, l);
    for (const [part, hex] of Object.entries(spec.colors)) {
      const word = PART_WORD[part]?.[i];
      const name = hex ? colorName(hex, l) : "";
      if (word && name && name !== mainName) bits.push(l === "en" ? `${name} ${word}` : `${word} ${name}`);
    }
  }
  if (spec.collar !== "none") bits.push(COLLAR_WORD[spec.collar][i]);
  if (spec.pocket !== "none") bits.push(POCKET_WORD[spec.pocket][i]);
  const sleevesMatter = !["skirt", "trousers", "shorts"].includes(spec.garment);
  if (sleevesMatter && (spec.sleeve !== "long" || !["shirt", "jacket", "coat", "hoodie"].includes(spec.garment))) bits.push(SLEEVE_WORD[spec.sleeve][i]);
  if (spec.cuff !== "none" && spec.cuff !== "barrel-2") bits.push(CUFF_WORD[spec.cuff][i]);
  if (spec.fit !== "regular") bits.push(FIT_WORD[spec.fit][i]);
  return [head, ...bits].join(" · ");
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
