// Suggested comments per part (shown as a one-click "Try" in the comment card). The first two are the demo:
// their redraws are in cache/, so V2 appears instantly under CACHE_ONLY=1 (see src/versions/warm.ts).
import type { PartName } from "../contract";

export const DEMO_COMMENTS: { brief: string; part: PartName; text: string }[] = [
  { brief: "Light blue oxford shirt, button-down collar, chest pocket", part: "collar", text: "Points a little longer" },
  { brief: "Emerald silk wrap dress, V-neck, midi length, three-quarter sleeves", part: "skirt", text: "Add a high slit on the left side" },
];

const GENERIC: Partial<Record<PartName, string>> = {
  collar: "Points a little longer", sleeve: "Make them a little fuller", cuff: "Make them deeper, with two buttons",
  pocket: "Add a flap with a button", skirt: "Add a high slit on the left side", bodice: "A deeper V-neck",
  body: "A little longer, with a curved hem", placket: "Hidden buttons", hem: "A curved shirt-tail hem",
  yoke: "Add a box pleat under the yoke", belt: "Tie it in a bow at the side", hood: "Make it bigger",
  leg: "A little wider at the hem", waistband: "Add belt loops", lapel: "Wider lapels", strap: "Thinner straps",
};

export function suggestion(brief: string, part: PartName): string | null {
  const demo = DEMO_COMMENTS.find((d) => d.part === part && d.brief === brief.trim());
  return demo?.text ?? GENERIC[part] ?? null;
}
