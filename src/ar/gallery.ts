// The public gallery (docs/ar, served by GitHub Pages) as the app knows it. models.json is the one list both
// read. The phone opens a published garment, not the live design: the closest one to what is on screen.
import models from "../../docs/ar/models.json";
import type { Spec } from "../contract";

export const GALLERY_URL = "https://shabarish001.github.io/f13shion/ar/";

export type GalleryModel = (typeof models)[number];

export const modelUrl = (m: GalleryModel) => `${GALLERY_URL}?m=${m.id}`;

/** The published garment most like this design, or null when the gallery has nothing of its kind. */
export function closestModel(spec: Spec): GalleryModel | null {
  const garment = spec.garment ?? "shirt";
  let id: string | null = null;
  if (garment === "dress") id = "dress";
  else if (garment === "t-shirt") id = "tshirt";
  else if (garment === "trousers") id = "trousers";
  else if (garment === "shirt" || garment === "blouse") {
    if (Object.values(spec.prints ?? {}).some(Boolean)) id = "striped-shirt";
    else if (spec.collar === "mandarin" || /linen/i.test(spec.fabric ?? "")) id = "linen-shirt";
    else id = "oxford-shirt";
  }
  return models.find((m) => m.id === id) ?? null;
}
