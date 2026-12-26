import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ARMED_GUARD_MS,
  ARMED_TIMEOUT_MS,
  bindArmedDisarm,
  type DisarmHost,
  ignoreRepeat,
  isInsideArmedScope,
  isRepeatedActivation,
  stepArmed,
} from "../../src/lib/armed";

type Listener = (event: unknown) => void;

function createMockHost() {
  const docListeners = new Map<string, Set<Listener>>();
  const winListeners = new Map<string, Set<Listener>>();
  const add = (map: Map<string, Set<Listener>>) => (type: string, fn: Listener) => {
    let set = map.get(type);
    if (!set) {
      set = new Set();
      map.set(type, set);
    }
    set.add(fn);
  };
  const remove = (map: Map<string, Set<Listener>>) => (type: string, fn: Listener) => {
    map.get(type)?.delete(fn);
  };
  const host: DisarmHost = {
    doc: {
      addEventListener: add(docListeners) as DisarmHost["doc"]["addEventListener"],
      removeEventListener: remove(docListeners) as DisarmHost["doc"]["removeEventListener"],
    },
    win: {
      addEventListener: add(winListeners) as DisarmHost["win"]["addEventListener"],
      removeEventListener: remove(winListeners) as DisarmHost["win"]["removeEventListener"],
    },
  };
  const emitDoc = (type: string, event: unknown) => {
    for (const fn of docListeners.get(type) ?? []) fn(event);
  };
  const emitWin = (type: string, event: unknown) => {
    for (const fn of winListeners.get(type) ?? []) fn(event);
  };
  return { host, emitDoc, emitWin };
}

function fakeNode(scope: string | null) {
  return {
    closest: (selector: string) =>
      selector === "[data-armed]" && scope !== null ? { getAttribute: (name: string) => (name === "data-armed" ? scope : null) } : null,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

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

  it("disarms immediately on commit so a failed or in-flight action is never left armed", async () => {
    let state = { key: null as string | null, at: 0 };
    const inFlight = new Set<string>();
    const commits: string[] = [];

    const press = async (key: string, now: number, work: () => Promise<void>) => {
      if (inFlight.has(key)) return;
      const { next, confirmed } = stepArmed(state, key, now);
      state = next;
      if (!confirmed) return;
      inFlight.add(key);
      try {
        commits.push(key);
        await work();
      } catch {
        // Error handled by caller; state must remain disarmed.
      } finally {
        inFlight.delete(key);
      }
    };

    // Arm task:1
    await press("task:1", 1000, async () => {});
    expect(state.key).toBe("task:1");

    // Deliberate second tap starts an in-flight action that rejects
    let rejectWork!: (err: Error) => void;
    const pending = press(
      "task:1",
      1500,
      () =>
        new Promise<void>((_res, rej) => {
          rejectWork = rej;
        }),
    );

    // Immediately disarmed while in-flight, and extra taps during in-flight are ignored
    expect(state.key).toBeNull();
    await press("task:1", 1900, async () => {});
    expect(state.key).toBeNull();
    expect(commits).toEqual(["task:1"]);

    // Rejection leaves it disarmed, not re-armed
    rejectWork(new Error("network failed"));
    await pending;
    expect(state.key).toBeNull();
    expect(inFlight.has("task:1")).toBe(false);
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

  it("auto-disarms after 5000 ms and cancels the timer on cleanup", () => {
    vi.useFakeTimers();
    const { host } = createMockHost();
    const onDisarm = vi.fn();

    const cleanup = bindArmedDisarm("scope-1", ARMED_TIMEOUT_MS, onDisarm, host);
    vi.advanceTimersByTime(4999);
    expect(onDisarm).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onDisarm).toHaveBeenCalledOnce();

    // Cleanup prevents a newly bound timer from firing
    const onDisarm2 = vi.fn();
    const cleanup2 = bindArmedDisarm("scope-1", ARMED_TIMEOUT_MS, onDisarm2, host);
    cleanup2();
    vi.advanceTimersByTime(10000);
    expect(onDisarm2).not.toHaveBeenCalled();
    cleanup();
  });

  it("disarms on Escape, outside pointerdown, outside focusin, and window blur while ignoring inside events", () => {
    vi.useFakeTimers();
    const { host, emitDoc, emitWin } = createMockHost();
    const onDisarm = vi.fn();
    const cleanup = bindArmedDisarm("scope-a", ARMED_TIMEOUT_MS, onDisarm, host);

    // Inside armed element does not disarm
    expect(isInsideArmedScope(fakeNode("scope-a"), "scope-a")).toBe(true);
    expect(isInsideArmedScope(fakeNode("scope-b"), "scope-a")).toBe(false);
    expect(isInsideArmedScope(null, "scope-a")).toBe(false);

    emitDoc("keydown", { key: "Enter" });
    emitDoc("pointerdown", { target: fakeNode("scope-a") });
    emitDoc("focusin", { target: fakeNode("scope-a") });
    expect(onDisarm).not.toHaveBeenCalled();

    // Escape disarms
    emitDoc("keydown", { key: "Escape" });
    expect(onDisarm).toHaveBeenCalledTimes(1);

    // Outside pointerdown (no scope or a different scope) disarms
    emitDoc("pointerdown", { target: fakeNode(null) });
    emitDoc("pointerdown", { target: fakeNode("scope-b") });
    expect(onDisarm).toHaveBeenCalledTimes(3);

    // Outside focusin disarms
    emitDoc("focusin", { target: fakeNode(null) });
    expect(onDisarm).toHaveBeenCalledTimes(4);

    // Window blur disarms
    emitWin("blur", {});
    expect(onDisarm).toHaveBeenCalledTimes(5);

    // Cleanup detaches every listener
    cleanup();
    emitDoc("keydown", { key: "Escape" });
    emitDoc("pointerdown", { target: fakeNode(null) });
    emitDoc("focusin", { target: fakeNode(null) });
    emitWin("blur", {});
    expect(onDisarm).toHaveBeenCalledTimes(5);
  });
});
