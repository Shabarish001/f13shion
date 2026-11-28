// Plain names for seams, as a sewer would say them.
import type { Seam } from "../../contract";

const NAMES: [RegExp, string][] = [
  [/^yoke_back$/, "Yoke to back"],
  [/^shoulder_/, "Shoulder"],
  [/^armhole_yoke_/, "Sleeve cap to yoke"],
  [/^armhole_back_/, "Sleeve cap to back"],
  [/^armhole_front_/, "Sleeve cap to front"],
  [/^side_/, "Side seam"],
  [/^underarm_/, "Underarm seam"],
  [/^cuff_/, "Cuff to sleeve"],
  [/^collar_to_stand$/, "Collar to stand"],
  [/^neck_front_/, "Stand to front neckline"],
  [/^neck_back$/, "Stand to back neckline"],
  [/^closure$/, "Button closure"],
  [/^pocket_flap_/, "Pocket flap placement"],
  [/^pocket/, "Pocket placement"],
  [/^loop$/, "Hanger loop"],
  [/^patch_/, "Elbow patch placement"],
  [/^join_/, "Seam added by hand"],
];

export function seamName(s: Pick<Seam, "id">): string {
  const base = NAMES.find(([re]) => re.test(s.id))?.[1] ?? s.id.replace(/_/g, " ");
  const side = s.id.match(/_(left|right)$/)?.[1];
  return side ? `${base}, ${side}` : base;
}
