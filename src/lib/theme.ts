/**
 * Four plant-inspired journal tints, named consistently as `<Surface> & <Accent>`
 * (first word = main background surface, second word = accent). All light + dark aware.
 */
import { useEffect, useState } from "react";

export const THEMES = [
  { id: "beige", name: "Linen & Leaf", hint: "Beige surface · green", lightBg: "#f7f1e6", darkBg: "#231f18" },
  { id: "leaf", name: "Leaf & Linen", hint: "Olive surface · linen", lightBg: "#dce7d7", darkBg: "#1b2019" },
  { id: "green", name: "Sage & Moss", hint: "Sage surface · moss", lightBg: "#ebf2e8", darkBg: "#131d16" },
  { id: "brown", name: "Clay & Terracotta", hint: "Clay surface · terracotta", lightBg: "#f3e9e0", darkBg: "#201915" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

const STORAGE_KEY = "jb-theme";
const listeners = new Set<() => void>();

export const isThemeId = (value: unknown): value is ThemeId => THEMES.some((t) => t.id === value);

export function readTheme(): ThemeId {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return isThemeId(raw) ? raw : "beige";
  } catch {
    return "beige";
  }
}

export function applyTheme(id: ThemeId): void {
  const theme = THEMES.find((t) => t.id === id) ?? THEMES[0];
  document.documentElement.dataset.theme = theme.id;
  document.querySelector('meta[name="theme-color"][media="(prefers-color-scheme: light)"]')?.setAttribute("content", theme.lightBg);
  document.querySelector('meta[name="theme-color"][media="(prefers-color-scheme: dark)"]')?.setAttribute("content", theme.darkBg);
}

export function setTheme(id: ThemeId): void {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Storage unavailable (private browsing); still apply in memory.
  }
  applyTheme(id);
  for (const fn of listeners) fn();
}

export function useTheme(): [ThemeId, (id: ThemeId) => void] {
  const [theme, setLocal] = useState<ThemeId>(readTheme);
  useEffect(() => {
    const sync = () => setLocal(readTheme());
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, []);
  return [theme, setTheme];
}
