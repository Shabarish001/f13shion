// Which person the 3D shows, and its proportions. Local 3D state (not the contract, not the store).
// "auto" reads the brief first (a women's or men's garment), then falls back to the garment (blouse, dress and
// skirt on the woman, everything else on the man); the panel can override it. height and inseam (cm, null = the
// model's own) stretch the person and its collision shapes (people.ts reshape).
import { create } from "zustand";
import type { Garment } from "../contract";
import type { Body } from "./avatar";

export type BodyChoice = "auto" | Body;

export const useBody = create<{ choice: BodyChoice; height: number | null; inseam: number | null }>(() => ({ choice: "auto", height: null, inseam: null }));

const WOMAN_FIRST: readonly Garment[] = ["blouse", "dress", "skirt"];
const WOMAN = /\b(wom[ae]n'?s?|ladies|lady|female|feminine|girl'?s?|her|damen|frauen|mujer(es)?|femme|donna|kadın)\b/i;
const MAN = /\b(m[ae]n'?s?|gents?|male|masculine|boy'?s?|his|herren|männer|hombres?|homme|uomo|erkek)\b/i;

/** The brief's gender if it names one ("women's wide-leg trousers" -> woman). */
export function bodyFromBrief(brief: string | undefined): Body | null {
  const b = brief ?? "";
  if (WOMAN.test(b)) return "woman";   // first: "women" also contains "men"
  if (MAN.test(b)) return "man";
  return null;
}

export function bodyFor(choice: BodyChoice, garment: Garment | undefined, brief?: string): Body {
  if (choice !== "auto") return choice;
  return bodyFromBrief(brief) ?? (garment && WOMAN_FIRST.includes(garment) ? "woman" : "man");
}
