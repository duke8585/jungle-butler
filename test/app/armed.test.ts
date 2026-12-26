import { describe, expect, it, vi } from "vitest";
import { ARMED_GUARD_MS, ARMED_TIMEOUT_MS, ignoreRepeat, isRepeatedActivation, stepArmed } from "../../src/lib/armed";

describe("two-tap armed confirmation", () => {
  it("uses the house-style 5000 ms timeout and 300 ms double-click guard", () => {
    expect(ARMED_TIMEOUT_MS).toBe(5000);
    expect(ARMED_GUARD_MS).toBe(300);
  });

  it("arms on first tap, ignores accidental double-clicks under 300 ms, and commits on a deliberate second tap", () => {
    const idle = { key: null as string | null, at: 0 };

    const first = stepArmed(idle, "task:1", 1000);
    expect(first.confirmed).toBe(false);
    expect(first.next).toEqual({ key: "task:1", at: 1000 });

    const tooFast = stepArmed(first.next, "task:1", 1299);
    expect(tooFast.confirmed).toBe(false);
    expect(tooFast.next).toEqual({ key: "task:1", at: 1000 });

    const deliberate = stepArmed(tooFast.next, "task:1", 1300);
    expect(deliberate.confirmed).toBe(true);
    expect(deliberate.next).toEqual({ key: null, at: 0 });
  });

  it("switches immediately when tapping another target so only one control is armed at a time", () => {
    const first = stepArmed({ key: null as string | null, at: 0 }, "task:1", 1000);
    const switched = stepArmed(first.next, "task:2", 1100);
    expect(switched.confirmed).toBe(false);
    expect(switched.next).toEqual({ key: "task:2", at: 1100 });
  });

  it("blocks repeated Enter and Space keydown events while allowing initial activation and other keys", () => {
    expect(isRepeatedActivation({ repeat: true, key: "Enter" })).toBe(true);
    expect(isRepeatedActivation({ repeat: true, key: " " })).toBe(true);
    expect(isRepeatedActivation({ repeat: false, key: "Enter" })).toBe(false);
    expect(isRepeatedActivation({ repeat: true, key: "Escape" })).toBe(false);

    const preventEnter = vi.fn();
    ignoreRepeat({ repeat: true, key: "Enter", preventDefault: preventEnter });
    expect(preventEnter).toHaveBeenCalledOnce();

    const preventInitial = vi.fn();
    ignoreRepeat({ repeat: false, key: "Enter", preventDefault: preventInitial });
    expect(preventInitial).not.toHaveBeenCalled();
  });
});
