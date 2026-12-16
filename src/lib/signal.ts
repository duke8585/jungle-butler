import { useSyncExternalStore } from "react";

/** Minimal observable value; React reads it through useSyncExternalStore. */
export type Signal<T> = {
  get: () => T;
  set: (next: T) => void;
  subscribe: (fn: () => void) => () => void;
};

export function signal<T>(initial: T): Signal<T> {
  let value = initial;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      if (Object.is(next, value)) return;
      value = next;
      for (const fn of subs) fn();
    },
    subscribe: (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

export const useSignal = <T>(s: Signal<T>): T => useSyncExternalStore(s.subscribe, s.get, s.get);
