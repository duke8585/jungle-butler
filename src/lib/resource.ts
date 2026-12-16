import { useCallback, useEffect, useReducer, useState } from "react";
import { api, errorText } from "./api";

const cache = new Map<string, unknown>();
const mounted = new Set<() => Promise<void>>();

/** Refetch everything on screen; resolves once the new data is in. */
export const refreshAll = async (): Promise<void> => {
  await Promise.all([...mounted].map((load) => load()));
};

// A phone app comes back from the background showing yesterday's agenda otherwise.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void refreshAll();
});

/** GET `path`. The last answer for the path shows at once while a fresh one loads. */
export function useResource<T>(path: string): { data: T | undefined; error: string | null } {
  const [error, setError] = useState<string | null>(null);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const load = useCallback(async () => {
    try {
      cache.set(path, await api<T>(path));
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
    rerender();
  }, [path]);
  useEffect(() => {
    mounted.add(load);
    void load();
    return () => {
      mounted.delete(load);
    };
  }, [load]);
  return { data: cache.get(path) as T | undefined, error };
}
