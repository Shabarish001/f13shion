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
  [/^closure$/, "Front closure"],
  // other garments (engine/garments.ts)
  [/^centre_back$/, "Centre-back seam"],
  [/^neck_\d+$/, "Stand to neckline"],
  [/^neckband_join$/, "Neckband ring"],
  [/^neckband_\d+$/, "Neckband to neckline"],
  [/^collar_back$/, "Collar to back neckline"],
  [/^facing_/, "Facing to front edge"],
  [/^hood_centre$/, "Hood centre seam"],
  [/^hood_neck_front_/, "Hood to front neckline"],
  [/^hood_neck_back_/, "Hood to back neckline"],
  [/^skirt_side_/, "Skirt side seam"],
  [/^fly_facing$/, "Fly facing to left front"],
  [/^fly_shield$/, "Fly shield to right front"],
  [/^fly_zip$/, "Fly zip"],
  [/^pocket_bag_/, "Side-seam pocket bag"],
  [/^pocket_facing_/, "Pocket facing"],
  [/^tie_/, "Tie"],
  [/^hem_band_\d+$/, "Hem band"],
  [/^under_collar/, "Under collar"],
  [/^lining_/, "Lining"],
  [/^(bust|back|front)_dart_|^dart_/, "Dart"],
  [/^side_top_/, "Side seam above the dart"],
  [/^skirt_centre_back$/, "Skirt centre-back seam"],
  [/^skirt_closure$/, "Skirt front closure"],
  [/^waist_front/, "Bodice to front waist"],
  [/^waist_back/, "Bodice to back waist"],
  [/^waistband_\d+$/, "Waistband"],
  [/^outseam_/, "Outside leg seam"],
  [/^inseam_/, "Inside leg seam"],
  [/^crotch_front$/, "Front crotch seam"],
  [/^crotch_back$/, "Back crotch seam"],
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
