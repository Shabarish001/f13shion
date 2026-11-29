// Colour names for summaries: nearest palette colour by CIEDE2000 (perceptual), with English, German and Spanish
// forms that agree with the noun (roter Mantel / rotes Kleid / rote Jacke; camisa blanca / vestido blanco).

export type Gender = "m" | "f" | "n";

interface Named {
  hex: string;
  en: string;
  /** German adjective stem; endings are added (-er/-e/-es). Indeclinable colours use a "-farben" stem. */
  de: string;
  /** Spanish: "blanco/blanca" for -o/-a adjectives; one form for the others.
   *  A leading "+" means the form takes a plural (azul -> azules); otherwise it never changes (rosa, azul marino). */
  es: string;
}

export const PALETTE: Named[] = [
  { hex: "#f5f5f2", en: "white", de: "weiß", es: "blanco/blanca" },
  { hex: "#f2ead8", en: "cream", de: "cremefarben", es: "crudo/cruda" },
  { hex: "#e8e0d0", en: "natural", de: "naturfarben", es: "natural+" },
  { hex: "#d8c8ad", en: "beige", de: "beigefarben", es: "beige" },
  { hex: "#c9b28f", en: "sand", de: "sandfarben", es: "arena" },
  { hex: "#c3b091", en: "khaki", de: "khakifarben", es: "caqui" },
  { hex: "#b9b1a3", en: "stone", de: "steingrau", es: "piedra" },
  { hex: "#8b7d6b", en: "taupe", de: "taupefarben", es: "topo" },
  { hex: "#c19a6b", en: "camel", de: "camelfarben", es: "camel" },
  { hex: "#a5703f", en: "tan", de: "hellbraun", es: "tostado/tostada" },
  { hex: "#6f4e37", en: "brown", de: "braun", es: "+marrón" },
  { hex: "#3f2a1e", en: "chocolate", de: "schokobraun", es: "chocolate" },
  { hex: "#1c1c1c", en: "black", de: "schwarz", es: "negro/negra" },
  { hex: "#3a3d42", en: "charcoal", de: "anthrazitfarben", es: "gris marengo" },
  { hex: "#8a8d91", en: "grey", de: "grau", es: "+gris" },
  { hex: "#c8cacc", en: "light grey", de: "hellgrau", es: "gris claro" },
  { hex: "#c0c0c0", en: "silver", de: "silbern", es: "plateado/plateada" },
  { hex: "#1f2a44", en: "navy", de: "marineblau", es: "azul marino" },
  { hex: "#3b5b8a", en: "denim blue", de: "jeansblau", es: "azul vaquero" },
  { hex: "#3b5ba5", en: "blue", de: "blau", es: "+azul" },
  { hex: "#1f4fbf", en: "cobalt", de: "kobaltblau", es: "azul cobalto" },
  { hex: "#9dbdeb", en: "light blue", de: "hellblau", es: "azul claro" },
  { hex: "#b8d0e8", en: "powder blue", de: "puderblau", es: "azul empolvado" },
  { hex: "#2a8fbd", en: "sky blue", de: "himmelblau", es: "azul cielo" },
  { hex: "#1f7a7a", en: "teal", de: "petrolfarben", es: "verde azulado" },
  { hex: "#3fbfbf", en: "turquoise", de: "türkisfarben", es: "turquesa" },
  { hex: "#b8e6cf", en: "mint", de: "mintgrün", es: "verde menta" },
  { hex: "#a8b89a", en: "sage", de: "salbeigrün", es: "verde salvia" },
  { hex: "#6b6b3a", en: "olive", de: "olivgrün", es: "verde oliva" },
  { hex: "#2d5a3d", en: "forest green", de: "waldgrün", es: "verde bosque" },
  { hex: "#1f7a5a", en: "emerald", de: "smaragdgrün", es: "verde esmeralda" },
  { hex: "#3f8f3f", en: "green", de: "grün", es: "+verde" },
  { hex: "#a8cf45", en: "lime", de: "limettengrün", es: "verde lima" },
  { hex: "#e8c547", en: "yellow", de: "gelb", es: "amarillo/amarilla" },
  { hex: "#f6e7a1", en: "butter yellow", de: "buttergelb", es: "amarillo mantequilla" },
  { hex: "#c9a227", en: "mustard", de: "senfgelb", es: "mostaza" },
  { hex: "#c9a54c", en: "gold", de: "golden", es: "dorado/dorada" },
  { hex: "#e07b39", en: "orange", de: "orangefarben", es: "naranja" },
  { hex: "#f5c2a0", en: "peach", de: "pfirsichfarben", es: "melocotón" },
  { hex: "#f08070", en: "coral", de: "korallenrot", es: "coral" },
  { hex: "#c75b39", en: "terracotta", de: "terrakottafarben", es: "terracota" },
  { hex: "#a5482a", en: "rust", de: "rostrot", es: "óxido" },
  { hex: "#b3262e", en: "red", de: "rot", es: "rojo/roja" },
  { hex: "#6d1f2f", en: "burgundy", de: "weinrot", es: "burdeos" },
  { hex: "#e8a0b0", en: "pink", de: "rosafarben", es: "rosa" },
  { hex: "#f8c8dc", en: "pastel pink", de: "zartrosafarben", es: "rosa pastel" },
  { hex: "#ecc5c0", en: "blush", de: "puderrosafarben", es: "rosa palo" },
  { hex: "#c98f96", en: "dusty rose", de: "altrosafarben", es: "rosa empolvado" },
  { hex: "#d1477a", en: "fuchsia", de: "pinkfarben", es: "fucsia" },
  { hex: "#c8a2c8", en: "lilac", de: "fliederfarben", es: "lila" },
  { hex: "#b9a5d6", en: "lavender", de: "lavendelfarben", es: "lavanda" },
  { hex: "#6a4c93", en: "purple", de: "violett", es: "morado/morada" },
  { hex: "#5e2a4e", en: "plum", de: "pflaumenfarben", es: "ciruela" },
];

// ---------- CIEDE2000 ----------
type Lab = [number, number, number];
function hexToLab(hex: string): Lab {
  const lin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3) h = [...h].map((ch) => ch + ch).join("");
  const [r, g, b] = [0, 2, 4].map((i) => lin(parseInt(h.slice(i, i + 2), 16)));
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** CIEDE2000 colour difference (Sharma, Wu & Dalal 2005). */
export function deltaE2000([L1, a1, b1]: Lab, [L2, a2, b2]: Lab): number {
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const h = (a: number, b: number) => { if (a === 0 && b === 0) return 0; const d = Math.atan2(b, a) / rad; return d < 0 ? d + 360 : d; };
  const h1p = h(a1p, b1), h2p = h(a2p, b2);
  const dLp = L2 - L1, dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) { dhp = h2p - h1p; if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360; }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad);
  const Lm = (L1 + L2) / 2, Cmp = (C1p + C2p) / 2;
  let hm = h1p + h2p;
  if (C1p * C2p !== 0) hm = Math.abs(h1p - h2p) > 180 ? (h1p + h2p + (h1p + h2p < 360 ? 360 : -360)) / 2 : (h1p + h2p) / 2;
  const T = 1 - 0.17 * Math.cos((hm - 30) * rad) + 0.24 * Math.cos(2 * hm * rad) + 0.32 * Math.cos((3 * hm + 6) * rad) - 0.2 * Math.cos((4 * hm - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hm - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cmp ** 7 / (Cmp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lm - 50) ** 2) / Math.sqrt(20 + (Lm - 50) ** 2), Sc = 1 + 0.045 * Cmp, Sh = 1 + 0.015 * Cmp * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;
  return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
}

const LABS = PALETTE.map((p) => hexToLab(p.hex));
const cache = new Map<string, Named>();
export function nearestColor(hex: string): Named {
  const key = hex.toLowerCase();
  let hit = cache.get(key);
  if (!hit) {
    const lab = hexToLab(key);
    let best = 0, bestD = Infinity;
    LABS.forEach((l, i) => { const d = deltaE2000(lab, l); if (d < bestD) { bestD = d; best = i; } });
    hit = PALETTE[best];
    cache.set(key, hit);
  }
  return hit;
}

// ---------- agreement ----------
/** German strong (article-less) nominative: roter Mantel, rote Jacke, rotes Kleid, rote Ärmel. */
export function deAdjective(stem: string, gender: Gender, plural = false): string {
  return stem + (plural ? "e" : { m: "er", f: "e", n: "es" }[gender]);
}

/** Spanish adjective form for a noun's gender and number. */
export function esAdjective(form: string, gender: Gender, plural = false): string {
  const inflects = form.startsWith("+") || form.endsWith("+");
  let s = form.replace(/\+/g, "");
  if (s.includes("/")) {
    const [m, f] = s.split("/");
    s = gender === "f" ? f : m;
    return plural ? s + "s" : s;
  }
  if (!plural || !inflects) return s;
  if (s.endsWith("ón")) return s.slice(0, -2) + "ones";
  return /[aeiou]$/.test(s) ? s + "s" : s + "es";
}

export function colorName(hex: string, language = "en", gender: Gender = "m", plural = false): string {
  const c = nearestColor(hex);
  const l = language.slice(0, 2).toLowerCase();
  if (l === "de") return deAdjective(c.de, gender, plural);
  if (l === "es") return esAdjective(c.es, gender, plural);
  return c.en;
}

/** Colours a brief names, in order of appearance, as palette hex values ("red and green tartan" -> red, green). */
export function colorsNamedIn(brief: string): string[] {
  const t = brief.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const fold = (w: string) => w.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const hits: [number, string, number][] = [];
  for (const c of PALETTE) {
    const words = [c.en, c.de.replace(/farben$/, ""), ...c.es.replace(/\+/g, "").split("/")].map(fold).filter((w) => w.length >= 3);
    for (const w of words) {
      const m = new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").exec(t);
      if (m) { hits.push([m.index + m[1].length, c.hex, w.length]); break; }
    }
  }
  // at one position keep the longest name: "azul marino" beats "azul"
  const best = new Map<number, [string, number]>();
  for (const [at, hex, len] of hits) if (!best.has(at) || best.get(at)![1] < len) best.set(at, [hex, len]);
  return [...new Set([...best.entries()].sort((a, b) => a[0] - b[0]).map(([, [h]]) => h))];
}
