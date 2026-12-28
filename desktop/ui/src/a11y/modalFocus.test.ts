import { describe, expect, test } from "bun:test";

import {
  getTrapTargetIndex,
  isTopModalOwner,
  pushModalOwner,
  removeModalOwner,
} from "./modalFocus";

describe("modal ownership stack", () => {
  test("only the most recently pushed owner is on top", () => {
    const stack: number[] = [];
    expect(isTopModalOwner(stack, 1)).toBe(false);
    pushModalOwner(stack, 1);
    expect(isTopModalOwner(stack, 1)).toBe(true);
    pushModalOwner(stack, 2);
    expect(isTopModalOwner(stack, 1)).toBe(false);
    expect(isTopModalOwner(stack, 2)).toBe(true);
  });

  test("removing the top owner resumes the lower owner", () => {
    const stack: number[] = [];
    pushModalOwner(stack, 1);
    pushModalOwner(stack, 2);
    removeModalOwner(stack, 2);
    expect(stack).toEqual([1]);
    expect(isTopModalOwner(stack, 1)).toBe(true);
  });

  test("removing a lower owner leaves the top owner active", () => {
    const stack: number[] = [];
    pushModalOwner(stack, 1);
    pushModalOwner(stack, 2);
    pushModalOwner(stack, 3);
    removeModalOwner(stack, 2);
    expect(stack).toEqual([1, 3]);
    expect(isTopModalOwner(stack, 3)).toBe(true);
    expect(isTopModalOwner(stack, 1)).toBe(false);
  });

  test("pushing an existing owner moves it to the top without duplicating", () => {
    const stack: number[] = [];
    pushModalOwner(stack, 1);
    pushModalOwner(stack, 2);
    pushModalOwner(stack, 1);
    expect(stack).toEqual([2, 1]);
    expect(isTopModalOwner(stack, 1)).toBe(true);
  });

  test("removing an owner that is not active is a no-op", () => {
    const stack: number[] = [];
    pushModalOwner(stack, 1);
    removeModalOwner(stack, 99);
    expect(stack).toEqual([1]);
  });

  test("nested confirmations stay above a lower overlay and return ownership in order", () => {
    const stack: number[] = [];
    pushModalOwner(stack, 10);
    pushModalOwner(stack, 11);
    expect(isTopModalOwner(stack, 10)).toBe(false);
    expect(isTopModalOwner(stack, 11)).toBe(true);
    pushModalOwner(stack, 12);
    expect(isTopModalOwner(stack, 11)).toBe(false);
    expect(isTopModalOwner(stack, 12)).toBe(true);
    removeModalOwner(stack, 12);
    expect(isTopModalOwner(stack, 11)).toBe(true);
    removeModalOwner(stack, 11);
    expect(stack).toEqual([10]);
    expect(isTopModalOwner(stack, 10)).toBe(true);
  });
});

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
