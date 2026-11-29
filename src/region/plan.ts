// Placement and zone-print sentences as tool calls, without a model (instant, deterministic, the same in the browser
// router and in the server's routeCommand for hands-free Talk). Pure: src/region/check.ts runs it.
//   "I want two flowers in the bottom left corner of the dress" -> place_graphic { prompt: flower, count: 2, where }
//   "scatter small stars across the skirt"                      -> place_graphic { prompt: star, count: 8, size: small, where }
//   "flowers blooming up from the bottom left"                  -> place_graphic { artwork: true, where }
//   "make the bottom half of the skirt flower-printed"          -> set_print { part: all, type: motif, motif: flower, zone }
import type { Call } from "../voice/tools";
import { countOf, motifWords, parseSpot, parseZone, sizeWord } from "./spot";

const ADD = /\b(i want|i'd like|i would like|we want|can (you|we) (have|add|put|get)|could you (add|put)|please add|put|add|place|give (it|me|the \w+)|draw|embroider|stick|scatter|sprinkle|let'?s (have|add|put)|there should be|i need|füg\w*|setz\w*|platzier\w*|pon(er|lo|la)?|añad\w*|agreg\w*|quiero)\b/i;
const EDIT_VERB = /\b(move|shift|nudge|slide|push|resize|rotate|turn|remove|delete|bigger|smaller|larger|enlarge|shrink|wider|narrower)\b/i;
const FEATURE = /\b(pocket|flap|zip(per)?|buttons?|buttonholes?|slit|pleats?|darts?|vent|seam|hood|loop|patch pocket|kangaroo|drawstring|ruffles?|frills?|belt|bow|tie|lace|trim|piping|collar|cuffs?|sleeves?)\s*$|\b(add|put)\s+(a|an|two|some)?\s*(pocket|flap|zip|zipper|slit|pleat|dart|vent|hood|ruffle|frill|belt|bow|collar|cuff|sleeve)s?\b/i;
const COLOURISH = /^(?:make|paint|colou?r|turn)\b/i;
/** A noun worth drawing: anything left after the place, count and size words, except garment words. */
const GARMENT_ONLY = /^(dress|shirt|skirt|garment|top|it|them|this|that|piece|fabric|print|pattern)$/i;
const PRINT_MOTIF = /\b([a-z]+(?:\s+[a-z]+)?)(?:-|\s+)print(?:ed|s)?\b|\b(floral|flowery|flowered|leopard|paisley|botanical|tropical|polka[- ]dot)\b/i;

/** The motif of a zone print sentence ("make the bottom half of the skirt flower-printed" -> "flower"). */
function zoneMotif(t: string): string | null {
  const m = PRINT_MOTIF.exec(t);
  if (!m) return null;
  let motif = (m[1] ?? m[2] ?? "").toLowerCase().trim();
  motif = motif.replace(/^(a|an|the|with|in|of|skirt|dress|shirt|blouse|top|body|bodice|trousers|jacket|coat|hoodie|garment|hem|half|side|left|right|bottom|lower|upper)\s+/, "").replace(/^(floral|flowery|flowered)$/, "flower");
  if (!motif || /^(the|a|an|with|in|of|skirt|dress|hem|half|side|border|band|placement|engineered|zone)$/.test(motif)) {
    // "a floral border along the hem": the motif is the adjective before border
    const b = /\b([a-z]+)\s+(border|band|trim)\b/i.exec(t);
    motif = b ? b[1].toLowerCase().replace(/^(floral|flowery|flowered)$/, "flower") : "";
  }
  return motif || null;
}

/** The calls for a placement or zone-print sentence, or null (the model, or another local plan, handles it). */
export function placementPlan(text: string): Call[] | null {
  const t = text.trim().replace(/[.!?]+$/, "");
  if (!t || t.length > 160) return null;
  // 1. a print on part of the garment
  const zone = parseZone(t);
  if (zone) {
    const motif = zoneMotif(t) ?? (/\b(flowers?|blumen|flores)\b/i.test(t) ? "flower" : null) ?? (motifWords(t.replace(/\b(gradient|fad(e|es|ing)|ombr[eé]|thinning|up|down|upwards|towards|print(ed)?|only)\b/gi, " ")) || null);
    if (motif && !/^(stripe[sd]?|striped|check(ed)?|plaid|dots?|dotted|polka dot)$/i.test(motif)) {
      return [{ name: "set_print", args: { part: "all", type: "motif", motif, zone: t } }];
    }
  }
  // a verb that adds, or a sentence that is only "<count> <motif> <place>" ("two flowers in the bottom left")
  const bare = /^(a|an|one|two|three|four|five|six|some|a few|a couple of|a pair of|\d+)\s+\S+/i.test(t);
  const spot = parseSpot(t);
  if (!spot) return null;
  if ((!ADD.test(t) && !bare && !spot.artwork) || EDIT_VERB.test(t) || FEATURE.test(t)) return null;
  if (COLOURISH.test(t) && !/\b(with|of)\b/i.test(t)) return null;
  const motif = motifWords(t);
  if (!spot.artwork && (GARMENT_ONLY.test(motif) || /\b(print|pattern)\b/i.test(motif))) return null;
  const { n } = countOf(t);
  const size = sizeWord(t);
  return [{
    name: "place_graphic",
    args: {
      prompt: spot.artwork ? t.replace(/^(?:i want|i'd like|i would like|please|can you|could you|add|put|place|give it|let'?s have)\s+/i, "").replace(/\s+(on|to)\s+(it|the (dress|shirt|skirt|garment))$/i, "") : motif,
      where: t,
      ...(spot.count > 1 ? { count: spot.count } : n > 1 ? { count: n } : {}),
      ...(size ? { size } : {}),
      ...(spot.artwork ? { artwork: true } : {}),
    },
  }];
}
