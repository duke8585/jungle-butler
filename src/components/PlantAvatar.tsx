import type { CSSProperties } from "react";
import type { Plant } from "../../shared/model";
import { avatarHue } from "../lib/avatar";
import { kindIcon } from "../lib/kinds";

/** The plant's picture: a pastel tile with the task kind's emoji. `size` is "lg" on cards and "sm" in lists. */
export function PlantAvatar({ plant, kind, size }: { plant: Plant; kind: string | null; size: "lg" | "sm" }) {
  return (
    <span className={`avatar ${size}`} style={{ "--hue": avatarHue(plant.id) } as CSSProperties} aria-hidden="true">
      {kind ? kindIcon(kind) : "🪴"}
    </span>
  );
}
