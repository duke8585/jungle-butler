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

/**
 * Two-tap confirmation: `tap(key)` arms `key` on the first tap and returns true on a deliberate second tap
 * (>= 300 ms later). Disarms automatically after `ms` (default 5000 ms), on Escape, outside pointerdown,
 * focus leaving, window blur, or when another key is tapped.
 */
export function useArmed<K>(ms = 5000): {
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
    const timer = setTimeout(disarm, ms);
    const isInsideArmed = (target: EventTarget | null): boolean =>
      target instanceof Element && target.closest("[data-armed]")?.getAttribute("data-armed") === scopeId;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") disarm();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!isInsideArmed(e.target)) disarm();
    };
    const onFocusIn = (e: FocusEvent) => {
      if (!isInsideArmed(e.target)) disarm();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("focusin", onFocusIn);
    window.addEventListener("blur", disarm);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("focusin", onFocusIn);
      window.removeEventListener("blur", disarm);
    };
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
