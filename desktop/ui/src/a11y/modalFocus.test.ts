import { describe, expect, test } from "bun:test";

import { getTrapTargetIndex } from "./modalFocus";

describe("getTrapTargetIndex", () => {
  test("returns -1 for empty focusable lists", () => {
    expect(getTrapTargetIndex(0, -1, false)).toBe(-1);
    expect(getTrapTargetIndex(0, 3, true)).toBe(-1);
  });

  test("wraps forward at the end and enters at the first item from outside", () => {
    expect(getTrapTargetIndex(4, 3, false)).toBe(0);
    expect(getTrapTargetIndex(4, -1, false)).toBe(0);
    expect(getTrapTargetIndex(4, 1, false)).toBe(2);
  });

  test("wraps backward at the start and enters at the last item from outside", () => {
    expect(getTrapTargetIndex(4, 0, true)).toBe(3);
    expect(getTrapTargetIndex(4, -1, true)).toBe(3);
    expect(getTrapTargetIndex(4, 2, true)).toBe(1);
  });
});
