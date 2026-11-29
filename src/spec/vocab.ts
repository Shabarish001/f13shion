// Controlled design vocabulary for every garment (Spec subchat). One source of truth for:
//   - which garments exist, which parts each garment has, which shirt-only fields apply;
//   - Spec.features: the allowed keys and values, and which keys belong to which garment.
// The model may only pick from these lists (strict JSON schema), and toSpec() drops anything that
// does not belong to the detected garment, so a spec never carries a "lapel" on a skirt.
import type { Garment, PartName } from "../contract";

export const GARMENTS = [
  "shirt", "blouse", "t-shirt", "dress", "skirt", "trousers", "shorts", "jacket", "coat", "hoodie", "jumpsuit",
] as const satisfies readonly Garment[];

export const PART_NAMES = [
  "body", "collar", "sleeve", "cuff", "pocket", "placket",
  "bodice", "skirt", "waistband", "leg", "hood", "lapel", "strap", "belt", "yoke", "hem", "lining",
] as const satisfies readonly PartName[];

/** Feature key -> allowed values (lowercase English, whatever language the brief is in). */
export const FEATURES = {
  neckline: ["crew", "v-neck", "scoop", "square", "boat", "sweetheart", "halter", "off-shoulder", "cowl",
    "turtleneck", "mock-neck", "keyhole", "wrap", "henley", "polo"],
  length: ["cropped", "waist", "hip", "thigh", "mini", "knee", "midi", "ankle", "maxi", "full"],
  silhouette: ["fitted", "a-line", "sheath", "wrap", "shift", "bodycon", "fit-and-flare", "empire", "slip",
    "shirt", "straight", "pencil", "pleated", "circle", "tiered", "boxy", "peplum", "cocoon", "balloon"],
  /** Named jacket / coat / top types. */
  style: ["bomber", "biker", "blazer", "trucker", "utility", "field", "puffer", "parka", "trench", "peacoat",
    "varsity", "harrington", "shacket", "overshirt", "safari", "kimono", "cardigan", "smock", "workwear"],
  closure: ["buttons", "front zip", "back zip", "side zip", "half zip", "wrap tie", "pullover", "drawstring",
    "snaps", "toggles", "fly zip", "elastic"],
  waist: ["high", "natural", "low", "empire", "drop", "elastic", "drawstring", "belted"],
  rise: ["high", "mid", "low"],
  leg: ["wide", "straight", "slim", "skinny", "tapered", "flared", "bootcut", "barrel", "jogger", "cargo"],
  lapel: ["notch", "peak", "shawl"],
  breasted: ["single", "double"],
  hood: ["drawstring", "plain", "detachable"],
  pocket_style: ["kangaroo", "patch", "welt", "flap", "slash", "cargo", "side-seam", "jetted", "five-pocket", "utility"],
  hem: ["straight", "curved", "split", "ribbed", "raw", "asymmetric", "high-low", "turn-up", "ruffled", "elastic"],
  /** Cuffs on garments without shirt cuffs (shirt cuffs live in Spec.cuff). */
  cuff_style: ["ribbed", "elastic", "buttoned", "turn-up", "raw", "ruffled", "tab"],
  vent: ["single", "double"],
  /** A slit in the hem: which side (the wearer's), or centre front / centre back. */
  slit: ["left", "right", "front", "back"],
  sleeve_style: ["set-in", "raglan", "puff", "bishop", "cap", "bell", "flutter", "drop-shoulder", "kimono"],
  straps: ["spaghetti", "wide", "halter", "one-shoulder", "strapless"],
  pleats: ["front", "box", "knife", "pintuck"],
  lining: ["full", "half", "unlined"],
  /** One standout construction detail. */
  detail: ["smocked", "ruffles", "shirring", "pintucks", "embroidery", "quilted", "piping", "fringe", "lace trim",
    "cut-out", "bow", "ruching", "topstitching", "patchwork"],
  /** Prints the Print type cannot draw (stripes/check/dots go in Spec.prints). */
  print: ["floral", "paisley", "animal", "camouflage", "tie-dye", "houndstooth", "herringbone", "geometric", "abstract"],
} as const;
export type FeatureKey = keyof typeof FEATURES;
export const FEATURE_KEYS = Object.keys(FEATURES) as FeatureKey[];

interface GarmentRules {
  /** Feature keys that make sense for this garment. */
  features: readonly FeatureKey[];
  /** Parts every one of these garments has (always coloured). */
  core: readonly PartName[];
  /** Parts it may have; coloured when the spec, the sketch or the brief says they are there. */
  optional: readonly PartName[];
  /** Shirt-style fields that apply; the rest are forced to "none". */
  collar: boolean; cuff: boolean; chestPocket: boolean; sleeves: boolean;
}

const TOP: FeatureKey[] = ["hem", "print", "detail"];
export const GARMENT_RULES: Record<Garment, GarmentRules> = {
  shirt: { features: [...TOP, "sleeve_style", "closure", "style", "pocket_style"], core: ["body", "placket"], optional: ["collar", "sleeve", "cuff", "pocket", "yoke", "hem"],
    collar: true, cuff: true, chestPocket: true, sleeves: true },
  blouse: { features: [...TOP, "neckline", "closure", "sleeve_style", "silhouette", "length", "cuff_style"], core: ["body"], optional: ["collar", "sleeve", "cuff", "placket", "yoke", "hem", "belt"],
    collar: true, cuff: true, chestPocket: true, sleeves: true },
  "t-shirt": { features: [...TOP, "neckline", "length", "sleeve_style", "cuff_style"], core: ["body"], optional: ["sleeve", "pocket", "hem", "collar", "placket"],
    collar: false, cuff: false, chestPocket: true, sleeves: true },
  dress: { features: ["print", "detail", "neckline", "length", "silhouette", "closure", "waist", "sleeve_style", "straps", "hem", "lining", "cuff_style", "slit"], core: ["bodice", "skirt"],
    optional: ["sleeve", "collar", "cuff", "placket", "waistband", "strap", "belt", "pocket", "hem", "lining"],
    collar: true, cuff: true, chestPocket: true, sleeves: true },
  skirt: { features: ["print", "detail", "length", "silhouette", "closure", "waist", "pleats", "hem", "lining", "pocket_style", "slit"], core: ["skirt", "waistband"],
    optional: ["pocket", "belt", "hem", "lining"], collar: false, cuff: false, chestPocket: false, sleeves: false },
  trousers: { features: ["print", "detail", "rise", "leg", "length", "closure", "waist", "pleats", "pocket_style", "hem"], core: ["leg", "waistband"],
    optional: ["pocket", "belt", "hem"], collar: false, cuff: false, chestPocket: false, sleeves: false },
  shorts: { features: ["print", "detail", "rise", "leg", "length", "closure", "waist", "pleats", "pocket_style", "hem"], core: ["leg", "waistband"],
    optional: ["pocket", "belt", "hem"], collar: false, cuff: false, chestPocket: false, sleeves: false },
  jacket: { features: ["print", "detail", "style", "lapel", "breasted", "closure", "length", "vent", "pocket_style", "lining", "hem", "cuff_style", "silhouette", "hood", "sleeve_style"], core: ["body"],
    optional: ["sleeve", "collar", "lapel", "pocket", "lining", "hood", "belt", "cuff", "hem", "placket"],
    collar: true, cuff: false, chestPocket: true, sleeves: true },
  coat: { features: ["print", "detail", "style", "lapel", "breasted", "closure", "length", "vent", "pocket_style", "lining", "hem", "cuff_style", "silhouette", "hood", "waist", "sleeve_style"], core: ["body"],
    optional: ["sleeve", "collar", "lapel", "pocket", "lining", "hood", "belt", "cuff", "hem", "placket"],
    collar: true, cuff: false, chestPocket: true, sleeves: true },
  hoodie: { features: ["print", "detail", "hood", "pocket_style", "closure", "length", "hem", "cuff_style", "sleeve_style"], core: ["body"],
    optional: ["hood", "sleeve", "cuff", "pocket", "hem", "waistband"], collar: false, cuff: false, chestPocket: false, sleeves: true },
  jumpsuit: { features: ["print", "detail", "style", "neckline", "leg", "length", "closure", "waist", "sleeve_style", "straps", "pocket_style", "cuff_style"], core: ["bodice", "leg"],
    optional: ["sleeve", "collar", "waistband", "belt", "strap", "pocket", "placket", "cuff", "hem"],
    collar: true, cuff: true, chestPocket: true, sleeves: true },
};

/** Default fabric per garment when the brief names none. */
export const DEFAULT_FABRIC: Record<Garment, string> = {
  shirt: "oxford", blouse: "crepe", "t-shirt": "cotton jersey", dress: "crepe", skirt: "cotton twill",
  trousers: "wool", shorts: "cotton twill", jacket: "wool", coat: "wool", hoodie: "cotton fleece", jumpsuit: "crepe",
};

/** Usual colour of a fabric when the brief names the fabric but no colour (jeans are denim blue, not navy). */
export const FABRIC_COLOR: Record<string, string> = {
  denim: "#3b5b8a", chambray: "#8fa8c8", leather: "#1c1c1c", suede: "#a0785a", chino: "#c3b091", khaki: "#c3b091",
  "cotton twill": "#c3b091", linen: "#e8e0d0", tweed: "#7d6e5a", corduroy: "#8b5a2b", camel: "#c19a6b",
  canvas: "#c8b99a", oxford: "#f5f5f2", poplin: "#f5f5f2", fleece: "#8a8d91", "cotton fleece": "#8a8d91",
};

/** Usual fabric of a named style when the brief names no fabric (a bomber is nylon, not wool). */
export const STYLE_FABRIC: Record<string, string> = {
  bomber: "nylon", biker: "leather", trench: "cotton gabardine", puffer: "nylon", parka: "cotton canvas",
  trucker: "denim", peacoat: "wool", varsity: "wool", harrington: "cotton twill", field: "cotton canvas",
  utility: "cotton twill", workwear: "cotton canvas", safari: "cotton twill", shacket: "wool", overshirt: "cotton twill",
};
