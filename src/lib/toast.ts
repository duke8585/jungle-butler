import { signal } from "./signal";

export type Toast = { id: number; text: string; tone: "info" | "error"; undo?: () => Promise<void> };

export const toast = signal<Toast | null>(null);

let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const SHOW_MS = { info: 5000, error: 7000 };

export function showToast(text: string, opts: { tone?: Toast["tone"]; undo?: () => Promise<void> } = {}): void {
  const tone = opts.tone ?? "info";
  clearTimeout(timer);
  toast.set({ id: ++seq, text, tone, undo: opts.undo });
  timer = setTimeout(dismissToast, SHOW_MS[tone]);
}

export function dismissToast(): void {
  clearTimeout(timer);
  toast.set(null);
}
