import { type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useId, useRef, useState } from "react";

export const ARMED_TIMEOUT_MS = 5000;
export const ARMED_GUARD_MS = 300;

export type ArmedState<K> = { key: K | null; at: number };

/** Pure state transition for two-tap confirmation: arms on first tap, ignores `< guardMs` double-clicks, commits on deliberate second tap. */
export function stepArmed<K>(state: ArmedState<K>, key: K, now: number, guardMs = ARMED_GUARD_MS): { next: ArmedState<K>; confirmed: boolean } {
  if (state.key === key) {
    if (now - state.at < guardMs) return { next: state, confirmed: false };
    return { next: { key: null, at: 0 }, confirmed: true };
  }
  return { next: { key, at: now }, confirmed: false };
}

/** True when a held Enter/Space key is auto-repeating. */
export function isRepeatedActivation(e: { repeat: boolean; key: string }): boolean {
  return e.repeat && (e.key === "Enter" || e.key === " ");
}

/** Prevents held Enter/Space key-repeat from arming and immediately committing a button. */
export function ignoreRepeat(e: Pick<ReactKeyboardEvent, "repeat" | "key" | "preventDefault">): void {
  if (isRepeatedActivation(e)) e.preventDefault();
}

export type ArmedButtonProps = {
  "data-armed"?: string;
  onKeyDown: (e: ReactKeyboardEvent) => void;
  onBlur: () => void;
};

export type ArmedTarget = {
  closest?: (selector: string) => { getAttribute: (name: string) => string | null } | null;
};

/** True when `target` is inside the currently armed element for `scopeId`. */
export function isInsideArmedScope(target: unknown, scopeId: string): boolean {
  if (!target || typeof target !== "object" || typeof (target as ArmedTarget).closest !== "function") return false;
  return (target as ArmedTarget).closest?.("[data-armed]")?.getAttribute("data-armed") === scopeId;
}

export type DisarmHost = {
  doc: Pick<Document, "addEventListener" | "removeEventListener">;
  win: Pick<Window, "addEventListener" | "removeEventListener">;
};

/**
 * Attaches auto-disarm timeout and Escape / outside-pointerdown / outside-focusin / window-blur listeners.
 * Returns a cleanup function that cancels the timer and removes every listener.
 */
export function bindArmedDisarm(scopeId: string, ms: number, onDisarm: () => void, host: DisarmHost = { doc: document, win: window }): () => void {
  const timer = setTimeout(onDisarm, ms);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") onDisarm();
  };
  const onPointerDown = (e: PointerEvent) => {
    if (!isInsideArmedScope(e.target, scopeId)) onDisarm();
  };
  const onFocusIn = (e: FocusEvent) => {
    if (!isInsideArmedScope(e.target, scopeId)) onDisarm();
  };
  host.doc.addEventListener("keydown", onKeyDown);
  host.doc.addEventListener("pointerdown", onPointerDown, true);
  host.doc.addEventListener("focusin", onFocusIn);
  host.win.addEventListener("blur", onDisarm);
  return () => {
    clearTimeout(timer);
    host.doc.removeEventListener("keydown", onKeyDown);
    host.doc.removeEventListener("pointerdown", onPointerDown, true);
    host.doc.removeEventListener("focusin", onFocusIn);
    host.win.removeEventListener("blur", onDisarm);
  };
}

/**
 * Two-tap confirmation: `tap(key)` arms `key` on the first tap and returns true on a deliberate second tap
 * (>= 300 ms later). Disarms automatically after `ms` (default `ARMED_TIMEOUT_MS`), on Escape, outside
 * pointerdown, focus leaving, window blur, or when another key is tapped.
 */
export function useArmed<K>(ms = ARMED_TIMEOUT_MS): {
  armed: K | null;
  tap: (key: K) => boolean;
  disarm: () => void;
  armedProps: (key: K) => ArmedButtonProps;
} {
  const scopeId = useId();
  const [armed, setArmed] = useState<K | null>(null);
  const stateRef = useRef<ArmedState<K>>({ key: null, at: 0 });

  const disarm = useCallback(() => {
    stateRef.current = { key: null, at: 0 };
    setArmed(null);
  }, []);

  useEffect(() => {
    if (armed === null) return;
    return bindArmedDisarm(scopeId, ms, disarm);
  }, [armed, ms, disarm, scopeId]);

  const tap = useCallback((key: K): boolean => {
    const { next, confirmed } = stepArmed(stateRef.current, key, Date.now());
    stateRef.current = next;
    setArmed(next.key);
    return confirmed;
  }, []);

  const armedProps = useCallback(
    (key: K): ArmedButtonProps => ({
      "data-armed": armed === key ? scopeId : undefined,
      onKeyDown: ignoreRepeat,
      onBlur: () => {
        if (stateRef.current.key === key) disarm();
      },
    }),
    [armed, scopeId, disarm],
  );

  return { armed, tap, disarm, armedProps };
}
