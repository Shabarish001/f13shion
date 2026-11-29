// What a sentence asks of a graphic or of a box drawn on the sketch, without a model: instant, offline, en/de/es.
//   graphicCommand("make the logo bigger"), ("8 cm wide"), ("move it up 2 cm"), ("move it to the left sleeve"),
//     ("rotate it 15 degrees"), ("remove the bee") -> ops, or null when the sentence is not about a graphic.
//   regionCommand("put the logo here" | "make this area navy" | "add a pocket here") with a box drawn -> what to do.
// Pure (no store): src/region/check.ts runs it.
import { PALETTE } from "../spec/colors";

export type Placement = "chest" | "left chest" | "right chest" | "back" | "left sleeve" | "right sleeve" | "pocket";
export type GraphicOp =
  | { op: "resize"; factor?: number; widthCm?: number }
  | { op: "move"; dx?: number; dy?: number; to?: Placement; centre?: boolean; steps?: boolean }
  | { op: "rotate"; deg: number; absolute?: boolean }
  | { op: "remove" };

const NUM_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30,
  eins: 1, ein: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, zwölf: 12, zwanzig: 20,
  uno: 1, un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, doce: 12, quince: 15, veinte: 20,
};
const NUM = String.raw`(\d+(?:[.,]\d+)?|${Object.keys(NUM_WORDS).sort((a, b) => b.length - a.length).join("|")})`;
const num = (s: string) => NUM_WORDS[s.toLowerCase()] ?? parseFloat(s.replace(",", "."));
const CM = String.raw`\s*(cm|centimet(?:er|re)s?|zentimeter|cent[ií]metros?)\b`;
const INCH = String.raw`\s*(in(?:ch(?:es)?)?|"|zoll|pulgadas?)(?=\s|$|[.,!?])`;

/** A length in the sentence, in cm (inches converted). */
function length(t: string): number | null {
  const cm = new RegExp(NUM + CM, "i").exec(t);
  if (cm) return num(cm[1]);
  const inch = new RegExp(NUM + INCH, "i").exec(t);
  return inch ? Math.round(num(inch[1]) * 2.54 * 10) / 10 : null;
}

// Words that point at a graphic. "it" only counts when the caller says a graphic is in play.
const GRAPHIC_NOUN = /\b(logo|logos|graphic|graphics|motif|motiv|emblem|badge|patch|print|embroidery|stickerei|bordado|gr[aá]fico|lettering|text|schriftzug|aufdruck|dibujo|icon)\b/i;
const IT = /\b(it|that|this one|them|they|those|these|both|es|ihn|das|sie|lo|la|los|las|eso)\b/i;

const BIGGER = /\b(bigger|larger|enlarge|grow|scale up|größer|grösser|vergrößer\w*|gross|más grande|mas grande|agrand\w*|ampl[ií]a\w*)\b/i;
const SMALLER = /\b(smaller|shrink|reduce|scale down|tinier|kleiner|verkleiner\w*|más pequeñ[oa]|mas pequeñ[oa]|más chic[oa]|reduc\w*|achic\w*)\b/i;
const A_BIT = /\b(a (little|bit|touch)|slightly|a tad|etwas|ein (bisschen|wenig)|leicht|un poco|ligeramente)\b/i;
const A_LOT = /\b(much|a lot|way|lots|far|viel|deutlich|mucho|bastante)\b/i;
const DOUBLE = /\b(twice|double|2x|two times|doppelt|zweimal|el doble|dos veces)\b/i;
const HALF = /\b(half|halb|halbe|la mitad|mitad)\b/i;
const PCT = /(\d+)\s*%\s*(bigger|larger|smaller|größer|kleiner|más grande|más pequeño)/i;
const WIDE = /\b(wide|width|across|breit|breite|de ancho|ancho)\b/i;
const SET_SIZE = /\b(make|set|resize|scale|size|mach\w*|setz\w*|haz(lo|la)?|pon(lo|la)?|ponlo)\b/i;

const MOVE = /\b(move|shift|nudge|put|place|bring|slide|push|verschieb\w*|beweg\w*|setz\w*|rück\w*|mueve\w*|mu[eé]velo|desplaza\w*|pon(lo|la)?|lleva\w*)\b/i;
const UP = /\b(up|upwards|higher|nach oben|hoch|höher|rauf|arriba|más arriba|sube\w*)\b/i;
const DOWN = /\b(down|downwards|lower|nach unten|tiefer|runter|abajo|más abajo|baja\w*)\b/i;
const LEFT = /\b(left|links|nach links|izquierda)\b/i;
const RIGHT = /\b(right|rechts|nach rechts|derecha)\b/i;
const CENTRE = /\b(cent(er|re)(d)?|middle|zentrier\w*|mittig|in die mitte|centra\w*|al centro|en el centro)\b/i;
const ROTATE = /\b(rotate|turn|tilt|spin|angle|dreh\w*|neig\w*|gira\w*|rota\w*|incl[ií]na\w*)\b/i;
const STRAIGHT = /\b(straight(en)?|level|upright|gerade|recto|derecho)\b/i;
const CCW = /\b(counter-?clockwise|anti-?clockwise|to the left|left|gegen den uhrzeigersinn|links|antihorario|a la izquierda)\b/i;
const REMOVE = /\b(remove|delete|take (it )?(off|away)|take off|get rid of|drop|entfern\w*|lösch\w*|weg|quita\w*|elimina\w*|borra\w*|saca\w*)\b/i;

const PLACE_WORDS: [RegExp, Placement][] = [
  [/\b(left sleeve|linken ärmel|linker ärmel|manga izquierda)\b/i, "left sleeve"],
  [/\b(right sleeve|rechten ärmel|rechter ärmel|manga derecha)\b/i, "right sleeve"],
  [/\b(left chest|linke brust|pecho izquierdo|lado izquierdo del pecho)\b/i, "left chest"],
  [/\b(right chest|rechte brust|pecho derecho|lado derecho del pecho)\b/i, "right chest"],
  [/\b(sleeve|ärmel|manga)\b/i, "left sleeve"],
  [/\b(back|rücken|espalda)\b/i, "back"],
  [/\b(pocket|tasche|bolsillo)\b/i, "pocket"],
  [/\b(chest|front|brust|vorne|pecho|delante)\b/i, "chest"],
];
const TO_PLACE = /\b(to|onto|on|over|auf|an|zur?|zum|a|al|en|sobre|hacia)\s+(the\s+|den\s+|die\s+|der\s+|das\s+|el\s+|la\s+)?/i;

/** The placement a sentence names after "to / onto / auf / a la", or null. */
export function placementOf(t: string): Placement | null {
  for (const [re, p] of PLACE_WORDS) {
    const m = re.exec(t);
    if (m && TO_PLACE.test(t.slice(Math.max(0, m.index - 12), m.index + 1))) return p;
  }
  return null;
}

export interface GraphicCommand { target: string | null; ops: GraphicOp[] }

/**
 * A sentence about a placed graphic, or null. `labels`: what the placed graphics are ("logo", "bee") so "the bee"
 * finds one; `inPlay`: a graphic was just placed or is selected, so "it" and a bare "bigger" mean the graphic.
 */
export function graphicCommand(text: string, labels: string[], inPlay: boolean): GraphicCommand | null {
  const t = text.trim().replace(/[.!?]+$/, "");
  if (!t || t.length > 140) return null;
  const label = labels.find((l) => l && new RegExp(`\\b${l.replace(/[^\p{L}\p{N} ]/gu, "")}s?\\b`, "iu").test(t)) ?? null;
  const noun = GRAPHIC_NOUN.test(t);
  const refers = label != null || noun || (inPlay && IT.test(t));
  const bare = inPlay && t.split(/\s+/).length <= 6;   // "bigger", "8 cm wide", "a bit smaller", "up 2 cm"
  if (!refers && !bare) return null;
  // a colour or a new design is not a graphic edit ("make it navy")
  if (!noun && !label && colourIn(t)) return null;
  const ops: GraphicOp[] = [];
  const len = length(t);
  const dirs = { up: UP.test(t), down: DOWN.test(t), left: LEFT.test(t), right: RIGHT.test(t) };
  const place = placementOf(t);

  if (REMOVE.test(t) && (refers || inPlay)) return { target: label, ops: [{ op: "remove" }] };

  if (ROTATE.test(t) || STRAIGHT.test(t)) {
    if (STRAIGHT.test(t) && !/\d/.test(t)) ops.push({ op: "rotate", deg: 0, absolute: true });
    else {
      const m = /(-?\d+(?:[.,]\d+)?)\s*(°|deg|degrees?|grad|grados?)?/i.exec(t);
      const deg = m ? num(m[1]) : 15;
      ops.push({ op: "rotate", deg: CCW.test(t) ? -Math.abs(deg) : deg });
    }
    return { target: label, ops };
  }

  if (place && (MOVE.test(t) || CENTRE.test(t) || /\b(to|onto|auf|a la|al)\b/i.test(t)) && !/\b(wide|breit|ancho)\b/i.test(t)) {
    ops.push({ op: "move", to: place, centre: CENTRE.test(t) || undefined });
    return { target: label, ops };
  }
  if (CENTRE.test(t)) ops.push({ op: "move", centre: true });

  const anyDir = dirs.up || dirs.down || ((dirs.left || dirs.right) && !place);
  if (anyDir && (MOVE.test(t) || bare || refers)) {
    // no distance said: a step sized to the piece (src/region/ops.ts), half a step for "a bit", two for "a lot"
    const d = len ?? (A_BIT.test(t) ? 0.5 : A_LOT.test(t) ? 2 : 1);
    ops.push({ op: "move", dx: dirs.left ? -d : dirs.right ? d : 0, dy: dirs.up ? -d : dirs.down ? d : 0, ...(len == null ? { steps: true } : {}) });
  }

  // size
  const pct = PCT.exec(t);
  if (pct) ops.push({ op: "resize", factor: /smaller|kleiner|pequeño/i.test(pct[2]) ? 1 - +pct[1] / 100 : 1 + +pct[1] / 100 });
  else if (DOUBLE.test(t)) ops.push({ op: "resize", factor: 2 });
  else if (HALF.test(t)) ops.push({ op: "resize", factor: 0.5 });
  // "bigger" has to show: x1.5 (a bit x1.2, much x2); "smaller" the inverse
  else if (BIGGER.test(t)) ops.push({ op: "resize", factor: A_BIT.test(t) ? 1.2 : A_LOT.test(t) ? 2 : 1.5 });
  else if (SMALLER.test(t)) ops.push({ op: "resize", factor: A_BIT.test(t) ? 0.83 : A_LOT.test(t) ? 0.5 : 0.67 });
  else if (len != null && !anyDir && (WIDE.test(t) || SET_SIZE.test(t) || bare)) ops.push({ op: "resize", widthCm: len });

  return ops.length ? { target: label, ops } : null;
}

// ---------- a box drawn on the sketch ----------
const COLOUR_WORDS: { re: RegExp; hex: string; name: string }[] = PALETTE.flatMap((c) => {
  const forms = new Set([c.en, c.de.replace(/farben$/, ""), ...c.es.replace(/^\+/, "").split("/")].filter((f) => f.length > 2));
  return [...forms].map((f) => ({ re: new RegExp(`\\b${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(e|er|es|en|s)?\\b`, "i"), hex: c.hex, name: c.en }));
}).sort((a, b) => b.re.source.length - a.re.source.length);

/** The colour a sentence names (longest name first: "light blue" before "blue"), or null. */
export function colourIn(t: string): { hex: string; name: string } | null {
  const hex = /#([0-9a-f]{6})\b/i.exec(t);
  if (hex) return { hex: `#${hex[1].toLowerCase()}`, name: `#${hex[1].toLowerCase()}` };
  for (const c of COLOUR_WORDS) if (c.re.test(t)) return { hex: c.hex, name: c.name };
  return null;
}

const HERE = /(?<!\p{L})(right here|here|there|in this (area|box|spot|region|place)|in (the|that) box|this area|this part|this spot|hierhin|hier|dahin|da|in diesem bereich|diesen bereich|aquí|aqui|ahí|ahi|en esta zona|esta zona|en este sitio)(?!\p{L})/giu;
const PUT = /\b(put|add|place|draw|embroider|print|stick|give( it)?|set|i want|let'?s have|setz\w*|füg\w*|platzier\w*|stick\w*|druck\w*|mal\w*|zeichne\w*|pon(er|lo|la)?|añad\w*|agreg\w*|coloca\w*|dibuj\w*|borda\w*|quiero)\b/i;
const RECOLOUR = /\b(make|paint|colou?r|turn|dye|in|mach\w*|färb\w*|streich\w*|haz(lo|la)?|pinta\w*|ti[ñn]e\w*|de color|en)\b/i;
// Construction features: the drawing must change (F13 redraws), not a graphic on top.
const FEATURE = /\b(pocket|flap|zip(per)?|button(s|hole)?|slit|pleats?|darts?|vent|seam|hood|loop|patch pocket|kangaroo|drawstring|tasche|klappe|reißverschluss|knopf|knöpfe|schlitz|falte|abnäher|kapuze|kordel|bolsillo|solapa|cremallera|botones?|abertura|pliegue|pinza|capucha|cord[oó]n)\b/i;

export type RegionIntent =
  | { kind: "graphic"; prompt: string }
  | { kind: "recolor"; hex: string; name: string }
  | { kind: "model"; text: string };

/** What a sentence typed or said for a drawn box asks for. `where` ("left chest") replaces "here" for the model. */
export function regionCommand(text: string, where: string): RegionIntent {
  const t = text.trim().replace(/[.!]+$/, "");
  const located = (s: string) => {
    const r = s.replace(HERE, `on the ${where}`).replace(/\s+/g, " ").trim();
    return r === s.trim() ? `${s.trim()} on the ${where}` : r;
  };
  const colour = colourIn(t);
  const feature = FEATURE.test(t) && !GRAPHIC_NOUN.test(t);
  if (colour && !feature && (RECOLOUR.test(t) || t.split(/\s+/).length <= 3) && !/\b(logo|motif|bee|star|heart|flower|text|word|letters?)\b/i.test(t)) {
    return { kind: "recolor", hex: colour.hex, name: colour.name };
  }
  if (feature) return { kind: "model", text: located(t) };
  HERE.lastIndex = 0;
  const prompt = t.replace(HERE, " ").replace(/^\s*(please\s+)?/i, "").replace(PUT, " ").replace(/\s+/g, " ").replace(/^\s*(it|es|lo)\s+/i, "").trim();
  if (PUT.test(t) || GRAPHIC_NOUN.test(t) || /\b(a|an|the|ein\w*|un|una|el|la)\s+\S+/i.test(t)) {
    // "put it here": no motif named (the caller moves the graphic in play here, or places a logo)
    return { kind: "graphic", prompt: /^(it|that|this|es|das|lo|la|eso)?$/i.test(prompt) ? "" : prompt };
  }
  return { kind: "model", text: located(t) };
}
