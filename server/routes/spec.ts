// POST /api/spec  { brief, parts } -> { spec, model, ms, warning? }
// Brief + the sketch's part names -> a valid contract Spec, via OpenAI strict structured outputs.
// Validated with zod; one retry on failure; then the last good spec (or the defaults) with a warning.
import { Router } from "express";
import OpenAI from "openai";
import type { Sketch, Spec } from "../../src/contract.ts";
import { ModelSpecSchema, PART_NAMES, SpecSchema, defaultSpec, modelJsonSchema, toSpec } from "../../src/spec/schema.ts";

// Picked by timing on 28 Nov 2026 (see docs in the subchat report). Override with SPEC_MODEL in .env.
const MODEL = process.env.SPEC_MODEL ?? "gpt-5.4-mini";
const TIMEOUT_MS = 8000;

let client: OpenAI | null = null;
const openai = () => (client ??= new OpenAI({ timeout: TIMEOUT_MS, maxRetries: 0 }));

export const SYSTEM_PROMPT = `You are a menswear technical designer. Turn the client's brief for a shirt into a design spec.
Rules:
- Choose only the allowed values in the schema.
- Colours are hex #rrggbb. Translate colour words into a realistic fabric shade (light blue oxford ~ #9dbdeb, white ~ #f5f5f2, navy ~ #1f2a44).
- Give every part the garment has a colour. Usually all parts share the body colour unless the brief says otherwise.
- A print (stripes, check, dots) goes on the parts the brief puts it on; "striped shirt" means a stripes print on the body, and usually on the sleeves, collar, cuffs and placket too unless the brief says those are plain. Print colours are hex (with no stripe colour named, use the shirt colour plus a classic mid blue #3b5ba5); widthCm is the repeat width (pinstripe ~0.3, classic stripe ~1, gingham check ~0.6).
- PARTS: you get the parts present in the sketch. When the brief and the parts disagree, the parts win: no "pocket" in parts means pocket "none" even if the brief asks for one; a "pocket" in parts means a pocket even if the brief does not mention it (use "chest").
- Short sleeves have cuff "none".
- Defaults for anything the brief does not say: fit "regular", cuff "barrel-2", sleeve "long", collar "button-down", fabric "oxford", colour white #f5f5f2.`;

function userMessage(brief: string, parts: Sketch["parts"]) {
  const names = Object.keys(parts ?? {}).filter((p) => (PART_NAMES as readonly string[]).includes(p));
  return `Brief: ${brief}\nParts in the sketch: ${names.length ? names.join(", ") : "(unknown, follow the brief)"}`;
}

// Reasoning models take reasoning_effort, not temperature. gpt-5 / gpt-5-mini / gpt-5-nano accept "minimal";
// gpt-5.1 and later (gpt-5.4-*, gpt-6-*) accept "none" instead.
function samplingFor(model: string): { temperature: number } | { reasoning_effort: "minimal" | "none" } {
  if (/^gpt-5(-|$)/.test(model)) return { reasoning_effort: "minimal" };
  if (/^(gpt-5\.|gpt-6|o\d)/.test(model)) return { reasoning_effort: "none" };
  return { temperature: 0 };
}

async function askModel(brief: string, parts: Sketch["parts"], model = MODEL): Promise<Spec> {
  const res = await openai().chat.completions.create({
    model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userMessage(brief, parts) },
    ],
    response_format: { type: "json_schema", json_schema: { name: "shirt_spec", strict: true, schema: modelJsonSchema() } },
    ...samplingFor(model),
  });
  const content = res.choices[0]?.message?.content;
  if (!content) throw new Error(`empty answer (${res.choices[0]?.finish_reason ?? "no choice"})`);
  return parseModelAnswer(brief, content, parts);
}

/** Raw model text -> valid Spec, or throws. Anything invalid never leaves this function. */
export function parseModelAnswer(brief: string, content: string, parts: Sketch["parts"]): Spec {
  const m = ModelSpecSchema.parse(JSON.parse(content));
  return SpecSchema.parse(toSpec(brief, m, parts));
}

let lastGood: Spec | null = null;

export async function generateSpecServer(brief: string, parts: Sketch["parts"], model?: string) {
  const t0 = Date.now();
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const spec = await askModel(brief, parts, model);
      lastGood = spec;
      return { spec, model: model ?? MODEL, ms: Date.now() - t0, attempts: attempt };
    } catch (e) {
      lastErr = e;
      console.warn(`[spec] attempt ${attempt} failed:`, e instanceof Error ? e.message : e);
    }
  }
  const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
  return {
    spec: lastGood ?? defaultSpec(brief),
    model: model ?? MODEL, ms: Date.now() - t0, attempts: 2,
    warning: `Couldn't read the design (${msg.slice(0, 200)}). Kept the ${lastGood ? "last good spec" : "default spec"}.`,
  };
}

const router = Router();

router.post("/spec", async (req, res) => {
  const { brief, parts } = (req.body ?? {}) as { brief?: unknown; parts?: unknown };
  if (typeof brief !== "string" || !brief.trim()) {
    res.status(400).json({ error: "brief (non-empty string) is required" });
    return;
  }
  const p = parts && typeof parts === "object" && !Array.isArray(parts) ? (parts as Sketch["parts"]) : {};
  res.json(await generateSpecServer(brief.trim(), p));
});

export default router;
