import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("swap-stack CSS specificity", () => {
  it("keeps .task-state.swap-stack as display: grid so armed copy never overlaps action buttons", () => {
    const css = readFileSync(resolve(import.meta.dirname, "../../src/styles.css"), "utf8");
    const taskStateIdx = css.lastIndexOf("\n.task-state {");
    expect(taskStateIdx).toBeGreaterThan(-1);
    const overrideIdx = css.indexOf("\n.task-state.swap-stack {", taskStateIdx);
    expect(overrideIdx).toBeGreaterThan(taskStateIdx);
    const block = css.slice(overrideIdx, css.indexOf("}", overrideIdx));
    expect(block).toContain("display: grid");
  });
});
