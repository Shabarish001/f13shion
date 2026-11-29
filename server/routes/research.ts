// POST /api/research { kind: "fabric" | "factory", garment, fabric?, country? }
//   -> { kind, query, answer, results: [{ title, url, site, snippet, price? }], cached, ms }
// The factory pack's sourcing: real fabric suppliers (with the € per metre a page states, when it states one) and
// real garment factories in a country, found on the web by Tavily (server/tavily.ts). Nothing is filled in for the
// user: the pack shows each find with its link and the user picks one.
import { Router } from "express";
import { search, TavilyError } from "../tavily.ts";

const router = Router();

/** A short plain value from the page: letters, digits, spaces and a little punctuation. */
const clean = (v: unknown, max = 60) =>
  typeof v === "string" ? v.replace(/[^\p{L}\p{N} .,'&/-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

// Social, finance and directory sites rarely state a mill's price per metre; they crowd out the suppliers.
const SKIP = ["pinterest.com", "instagram.com", "facebook.com", "tiktok.com", "youtube.com", "reddit.com", "linkedin.com",
  "yahoo.com", "rocketreach.co", "mapquest.com", "bbb.org", "zoominfo.com"];

/** A € price per metre stated in the text ("€8.50/m", "8,50 € per metre", "EUR 7.90 per meter", "9,95 €/lfm",
 *  "28 € (34 US$) per one running metre", "Price per meter - €14.50"); not "€27/m²", not "under €5/m" (a shop filter). */
export function pricePerMetre(text: string): number | null {
  const metre = String.raw`(?:running\s+|linear\s+)?(?:m(?![²³0-9a-z])|mtr|metre|meter|lfm|lm\b|lfd\.?\s*m)`;   // not m²
  const unit = String.raw`(?:\s*\([^)]{0,16}\))?\s*(?:\/|per|pro|le|al|a|the)?\s*(?:one\s+)?${metre}`;
  const num = String.raw`(\d{1,3}(?:[.,]\d{1,2})?)`;
  const notFilter = String.raw`(?<!(?:under|over|below|above|[-–])\s{0,2})`;   // nor the end of a range "€5 – €10/m"
  const patterns = [
    new RegExp(String.raw`${notFilter}(?:€|EUR)\s?${num}${unit}`, "i"),
    new RegExp(String.raw`${notFilter}(?<![\d.,])${num}\s?(?:€|EUR)${unit}`, "i"),
    new RegExp(String.raw`per\s*${metre}\s*[-:–]?\s*(?:€|EUR)\s?${num}(?![\d.,]*\s*(?:\/|-|–))`, "i"),
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (!m) continue;
    const n = Number(m[1].replace(",", "."));
    if (Number.isFinite(n) && n >= 1 && n <= 150) return n;
  }
  return null;
}

const site = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };

router.post("/research", async (req, res) => {
  const kind = req.body?.kind === "factory" ? "factory" : req.body?.kind === "fabric" ? "fabric" : null;
  const garment = clean(req.body?.garment, 30) || "shirt";
  const fabric = clean(req.body?.fabric, 40);
  const country = clean(req.body?.country, 40);
  if (!kind) return res.status(400).json({ error: "kind must be fabric or factory" });
  if (kind === "fabric" && !fabric) return res.status(400).json({ error: "Which fabric? The spec has none." });
  if (kind === "factory" && !country) return res.status(400).json({ error: "Type the factory's country first." });

  // "oxford" alone also finds 600D polyester outdoor cloth; "cotton shirting" keeps a shirt's search on shirt fabric
  const what = /shirt|blouse/i.test(garment) ? `${/cotton/i.test(fabric) ? "" : "cotton "}shirting` : `${garment}`;
  const query = kind === "fabric"
    ? `buy ${fabric} ${what} fabric by the metre, price € per metre`
    : `${garment} clothing manufacturer in ${country}, small batch production, minimum order`;
  try {
    // fabric: "advanced" reads deeper into shop pages, where the price per metre is (3-4 priced finds instead of 0-1)
    const r = await search({ query, maxResults: kind === "fabric" ? 10 : 7, answer: true, excludeDomains: SKIP,
      depth: kind === "fabric" ? "advanced" : "basic" });
    const results = r.results.map((h) => ({
      title: h.title || site(h.url),
      url: h.url,
      site: site(h.url),
      snippet: h.content.slice(0, 260),
      ...(kind === "fabric" ? { price: pricePerMetre(`${h.title} ${h.content}`) } : {}),
    }));
    // the finds with a price first, then Tavily's order
    if (kind === "fabric") results.sort((a, b) => Number(b.price != null) - Number(a.price != null));
    res.json({ kind, query, answer: r.answer, results, cached: r.cached, ms: r.ms, source: "tavily" });
  } catch (e) {
    const status = e instanceof TavilyError ? e.status : 500;
    res.status(status).json({ error: (e as Error).message });
  }
});

export default router;
