/**
 * Generated plant icons: a text model describes once what the plant looks like (stored as
 * `plants.appearance`), then an image model draws one sticker from the species and that description.
 * The JPEG is kept in R2 under icons/<plantId>/<version>.jpg. A failed generation never throws; it
 * returns a typed status and the plant keeps its previous icon or its fallback avatar.
 */
import { z } from "zod";
import type { Plant, PlantId } from "../shared/model";
import * as repo from "./repo";

export const ICON_MODEL = "@cf/black-forest-labs/flux-2-klein-9b";
export const DESCRIBE_MODEL = "@cf/openai/gpt-oss-120b";

export type IconEnv = { DB: D1Database; PHOTOS: R2Bucket; AI?: Ai };

export type IconResult =
  | { status: "generated"; key: string }
  | { status: "skipped"; reason: "not_found" | "has_icon" }
  | { status: "unavailable"; reason: "no_ai_binding" | "model_error" | "no_image" };

const DESCRIBE_INSTRUCTIONS =
  "You describe a houseplant for an illustrator who will draw it as a small sticker icon. " +
  "First recall what this species or cultivar looks like: leaf shape (splits, holes, lobes, spears, rosettes), leaf colours " +
  "and pattern or variegation, stems, growth habit. Then add what the owner's notes say about this particular plant's look " +
  "and container (pot colour, hanging pot, glass of water, stake). Ignore care, substrate, health history. " +
  "One sentence, at most 45 words, plain visual words, no preamble.";

/** "Pothos (Efeutute)" draws as "Pothos": the bracketed local name only adds noise to the image prompt. */
const commonName = (name: string): string => name.replace(/\s*\(.*\)\s*$/, "") || name;

export function iconPrompt({ name, species, appearance }: Pick<Plant, "name" | "species" | "appearance">): string {
  const subject = species ? `${commonName(name)} (${species})` : commonName(name);
  const look = appearance ? ` ${appearance.replace(/\.?$/, ".")}` : "";
  return `Cute flat vector sticker illustration of one ${subject} houseplant.${look} Clean thick outlines, the plant's true colours, centered, plain warm cream background, no text, no shadow`;
}

const ChatOutput = z.object({ choices: z.array(z.object({ message: z.object({ content: z.string().nullish() }) })).min(1) });

/** One sentence of what the plant looks like, or null when the model fails; the icon is then drawn from the species alone. */
export async function describePlant(ai: Ai, { name, species, notes }: Pick<Plant, "name" | "species" | "notes">): Promise<string | null> {
  try {
    const out = await ai.run(DESCRIBE_MODEL, {
      messages: [
        { role: "system", content: DESCRIBE_INSTRUCTIONS },
        { role: "user", content: `Name: ${name}\nSpecies: ${species ?? "unknown"}\nNotes: ${notes ?? ""}` },
      ],
      max_tokens: 2000,
    });
    const text = ChatOutput.safeParse(out).data?.choices[0]?.message.content?.trim();
    return text ? text.slice(0, 2000) : null;
  } catch (e) {
    console.warn("plant description failed", e);
    return null;
  }
}

/** The flux-2 models take their input as multipart form data. */
async function draw(ai: Ai, prompt: string): Promise<string | undefined> {
  const form = new FormData();
  form.append("prompt", prompt);
  form.append("width", "1024");
  form.append("height", "1024");
  const body = new Response(form);
  const { image } = await ai.run(ICON_MODEL, { multipart: { body: body.body!, contentType: body.headers.get("content-type")! } });
  return image;
}

/**
 * `missing` fills a plant that lacks an icon or an appearance (plants drawn before appearances
 * existed); `replace` always draws a new icon. Both describe the plant first when it has no
 * appearance, and keep an appearance it already has, so a redraw stays true to a hand-corrected one.
 */
export async function generateIcon(env: IconEnv, id: PlantId, mode: "missing" | "replace"): Promise<IconResult> {
  const plant = await repo.getPlant(env.DB, id);
  if (!plant) return { status: "skipped", reason: "not_found" };
  if (plant.iconKey && plant.appearance && mode === "missing") return { status: "skipped", reason: "has_icon" };
  if (!env.AI) {
    console.warn(`icon generation skipped for ${id}: no AI binding`);
    return { status: "unavailable", reason: "no_ai_binding" };
  }
  let appearance = plant.appearance;
  if (!appearance) {
    appearance = await describePlant(env.AI, plant);
    if (appearance) await repo.setPlantAppearance(env.DB, id, appearance);
  }
  let image: string | undefined;
  try {
    image = await draw(env.AI, iconPrompt({ ...plant, appearance }));
  } catch (e) {
    console.warn(`icon generation failed for ${id}`, e);
    return { status: "unavailable", reason: "model_error" };
  }
  if (!image) {
    console.warn(`icon generation for ${id} returned no image`);
    return { status: "unavailable", reason: "no_image" };
  }
  const key = `icons/${id}/${crypto.randomUUID().slice(0, 8)}.jpg`;
  const bytes = Uint8Array.from(atob(image), (ch) => ch.charCodeAt(0));
  await env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: "image/jpeg" } });
  await repo.setPlantIcon(env.DB, id, key);
  if (plant.iconKey) await env.PHOTOS.delete(plant.iconKey);
  return { status: "generated", key };
}

/** After a create: draw the icon once the response is out. Errors are logged, never thrown. */
export function generateIconLater(waitUntil: (p: Promise<unknown>) => void, env: IconEnv, id: PlantId): void {
  waitUntil(generateIcon(env, id, "missing").catch((e) => console.warn(`icon generation for ${id} failed`, e)));
}

export type BackfillCounts = { generated: number; unavailable: number; skipped: number };

/** One plant at a time, so a household never has several model calls in flight. */
export async function backfillIcons(env: IconEnv, plants: readonly Plant[]): Promise<BackfillCounts> {
  const counts: BackfillCounts = { generated: 0, unavailable: 0, skipped: 0 };
  for (const plant of plants) {
    const { status } = await generateIcon(env, plant.id, "missing");
    counts[status === "generated" ? "generated" : status === "skipped" ? "skipped" : "unavailable"]++;
  }
  return counts;
}
