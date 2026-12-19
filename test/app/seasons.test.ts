import { describe, expect, it } from "vitest";
import { asRange, describeWinter, monthRange } from "../../src/lib/seasons";

describe("winter month range", () => {
  it.each([
    [11, 2, [1, 2, 11, 12]],
    [10, 3, [1, 2, 3, 10, 11, 12]],
    [1, 3, [1, 2, 3]],
    [12, 12, [12]],
  ])("%s to %s is %j", (start, end, months) => {
    expect(monthRange(start, end)).toEqual(months);
    expect(asRange(months)).toEqual({ start, end });
  });

  it.each([[[]], [[1, 3]], [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]]])("%j is not one run", (months) => {
    expect(asRange(months)).toBeNull();
  });

  it("describes winter for the Settings summary", () => {
    expect(describeWinter([1, 2, 11, 12])).toBe("November - February");
    expect(describeWinter([1, 3])).toBe("Jan, Mar");
    expect(describeWinter([])).toBe("no winter");
  });
});
