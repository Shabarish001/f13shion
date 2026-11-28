// Which dress form the 3D shows: a man or a woman. Local 3D state (not the contract, not the store): "auto"
// picks the woman for blouse, dress and skirt and the man for everything else; the panel can override it.
import { create } from "zustand";
import type { Garment } from "../contract";
import type { Body } from "./avatar";

export type BodyChoice = "auto" | Body;

export const useBody = create<{ choice: BodyChoice }>(() => ({ choice: "auto" }));

const WOMAN_FIRST: readonly Garment[] = ["blouse", "dress", "skirt"];

export function bodyFor(choice: BodyChoice, garment: Garment | undefined): Body {
  if (choice !== "auto") return choice;
  return garment && WOMAN_FIRST.includes(garment) ? "woman" : "man";
}
