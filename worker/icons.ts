/**
 * Generated plant icons: Workers AI draws one sticker per plant and the JPEG is kept in R2 under
 * icons/<plantId>/<version>.jpg. A failed generation never throws; it returns a typed status and
 * the plant keeps its fallback avatar.
 */
import type { Plant, PlantId } from "../shared/model";
import * as repo from "./repo";

export const ICON_MODEL = "@cf/black-forest-labs/flux-1-schnell";

export type IconEnv = { DB: D1Database; PHOTOS: R2Bucket; AI?: Ai };

export type IconResult =
  | { status: "generated"; key: string }
  | { status: "skipped"; reason: "not_found" | "has_icon" }
  | { status: "unavailable"; reason: "no_ai_binding" | "model_error" | "no_image" };

export const iconPrompt = ({ name, species }: Pick<Plant, "name" | "species">): string =>
  `A single ${species ?? name} houseplant in a small round terracotta pot, cute flat vector sticker illustration, soft muted greens, clean thick outlines, centered, plain warm cream background, no text, no shadow`;

/**
 * `missing` only fills a plant that has no icon; `replace` draws a new one and deletes the old object.
 * The model rejects a `seed` property, so a retry draws a different picture.
 */
export async function generateIcon(env: IconEnv, id: PlantId, mode: "missing" | "replace"): Promise<IconResult> {
  const plant = await repo.getPlant(env.DB, id);
  if (!plant) return { status: "skipped", reason: "not_found" };
  if (plant.iconKey && mode === "missing") return { status: "skipped", reason: "has_icon" };
  if (!env.AI) {
    console.warn(`icon generation skipped for ${id}: no AI binding`);
    return { status: "unavailable", reason: "no_ai_binding" };
  }
  let image: string | undefined;
  try {
    ({ image } = await env.AI.run(ICON_MODEL, { prompt: iconPrompt(plant), steps: 6 }));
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
    if (plant.iconKey) {
      counts.skipped++;
      continue;
    }
    const { status } = await generateIcon(env, plant.id, "missing");
    counts[status === "generated" ? "generated" : status === "skipped" ? "skipped" : "unavailable"]++;
  }
  return counts;
}
