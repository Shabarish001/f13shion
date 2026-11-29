// Edits aimed at a part the garment doesn't have ("red stars print on the cuffs" on a T-shirt) are answered at once,
// honestly, without any F13 call or redraw: "This T-shirt has no cuffs. Put them on the sleeve hems instead?".
// Runs on the router's answer (server/routes/command.ts routeCached), so typed, spoken and cached plans all get it.
import type { Garment, PartName } from "../contract";
import { GARMENT_RULES } from "../spec/vocab";
import type { Call } from "./tools";

const WORDS: [RegExp, PartName][] = [
  [/\bcuffs?\b/i, "cuff"], [/\bcollars?\b/i, "collar"], [/\bhoods?\b/i, "hood"], [/\bsleeves?\b/i, "sleeve"],
  [/\bpockets?\b/i, "pocket"], [/\blapels?\b/i, "lapel"], [/\bstraps?\b/i, "strap"], [/\bbelt\b/i, "belt"],
  [/\bwaistband\b/i, "waistband"], [/\blegs?\b/i, "leg"], [/\bplacket\b/i, "placket"], [/\byoke\b/i, "yoke"],
];
const PLURAL: Partial<Record<PartName, string>> = { cuff: "cuffs", sleeve: "sleeves", pocket: "pockets", lapel: "lapels", strap: "straps", leg: "legs" };
const NAME: Partial<Record<PartName, string>> = { cuff: "the sleeve hems", collar: "the neckline", hood: "the collar", pocket: "the front", lapel: "the collar", placket: "the front", yoke: "the back", strap: "the neckline", belt: "the waistband" };
/** Where the thing could go instead, if the garment has that part. */
const INSTEAD: Partial<Record<PartName, PartName[]>> = { cuff: ["sleeve"], collar: ["body", "bodice"], hood: ["collar"], pocket: ["body", "skirt", "leg"], lapel: ["collar"], placket: ["body"], yoke: ["body"], strap: ["bodice", "body"], belt: ["waistband"] };

const garmentPhrase = (g: string) => (g === "trousers" || g === "shorts" ? `These ${g} have` : `This ${g === "t-shirt" ? "T-shirt" : g} has`);

/** The part a call aims at, if any. */
function callTarget(c: Call): PartName | null {
  const a = c.args as { part?: string };
  if (["recolor", "set_print", "comment", "select_part"].includes(c.name) && a.part && a.part !== "all") return a.part as PartName;
  return null;
}

/** A part the sentence puts something on or changes ("print on the cuffs", "make the collar navy"), not one it adds
 *  ("add cuffs", "with a hood"). */
function textTarget(text: string): PartName | null {
  for (const [re, p] of WORDS) {
    const m = text.match(re);
    if (!m || m.index == null) continue;
    const before = text.slice(0, m.index).toLowerCase();
    if (/\b(add|adding|with|give it|put (?:a|an|some|two)|attach|hinzufügen|añade|añadir)\b[^,.;]*$/.test(before) && !/\b(on|onto|to|at) (?:the |its |both |each )?$/.test(before)) continue;
    if (/\b(no|without|remove|take off|ohne|sin)\b[^,.;]*$/.test(before)) continue;
    return p;
  }
  return null;
}

/** The calls, or one honest reply when a call aims at a part this garment doesn't have. */
export function guardParts(calls: Call[], text: string, state: { garment?: string; parts?: string[] } | undefined): { calls: Call[]; missing?: PartName } {
  const g = (state?.garment ?? "") as Garment;
  if (!g || !(g in GARMENT_RULES)) return { calls };
  const drawn = new Set(state?.parts ?? []);
  const has = (p: PartName) => drawn.has(p) || (GARMENT_RULES[g].core as readonly string[]).includes(p);
  const aimed = [...calls.map(callTarget), textTarget(text)].filter((p): p is PartName => !!p);
  for (const p of aimed) {
    if (has(p)) continue;
    const alt = (INSTEAD[p] ?? []).find(has);
    const what = PLURAL[p] ?? (p === "waistband" ? "waistband" : p);
    const message = `${garmentPhrase(g)} no ${what}.${alt ? ` Put ${PLURAL[p] ? "them" : "it"} on ${NAME[p] ?? `the ${alt}`} instead?` : ""}`;
    return { calls: [{ name: "say", args: { message } } as Call], missing: p };
  }
  return { calls };
}
