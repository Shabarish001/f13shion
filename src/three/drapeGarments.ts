// C's list: garments the 3D drapes from B's EXACT pattern. Everything else drapes the 3D's own approximate
// pattern (proxyPatterns.ts). Split from the contract's PATTERN_GARMENTS (orchestrator, 28 Nov), so B's patterns for
// every garment can reach the factory pack and the app without the 3D trying B's new piece types before it places them.
// C: add a garment here once the 3D places its pieces (bodice_*, skirt_*, leg_*, hood, neckband...).
import type { Garment } from "../contract";

export const EXACT_DRAPE_GARMENTS: readonly Garment[] = ["shirt", "t-shirt", "blouse", "dress", "skirt", "trousers", "shorts", "jacket", "coat", "hoodie", "jumpsuit"];
