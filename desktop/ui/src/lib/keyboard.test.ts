import { describe, expect, test } from "bun:test";

import { isEditableTarget } from "./keyboard";

function fakeElement(tagName: string, attributes: Record<string, string> = {}) {
  return {
    tagName,
    isContentEditable: false,
    getAttribute(name: string) {
      return Object.prototype.hasOwnProperty.call(attributes, name)
        ? attributes[name]
        : null;
    },
  } as unknown as EventTarget;
}

describe("isEditableTarget", () => {
  test("treats text inputs, textareas, and selects as editable", () => {
    expect(isEditableTarget(fakeElement("INPUT"))).toBe(true);
    expect(isEditableTarget(fakeElement("INPUT", { type: "text" }))).toBe(true);
    expect(isEditableTarget(fakeElement("INPUT", { type: "search" }))).toBe(true);
    expect(isEditableTarget(fakeElement("INPUT", { type: "TEXT" }))).toBe(true);
    expect(isEditableTarget(fakeElement("INPUT", { type: "Text" }))).toBe(true);
    expect(isEditableTarget(fakeElement("INPUT", { type: "SEARCH" }))).toBe(true);
    expect(isEditableTarget(fakeElement("INPUT", { type: "Search" }))).toBe(true);
    expect(isEditableTarget(fakeElement("TEXTAREA"))).toBe(true);
    expect(isEditableTarget(fakeElement("SELECT"))).toBe(true);
  });

  test("treats buttons, checkboxes, and non-editable controls as not editable", () => {
    expect(isEditableTarget(fakeElement("BUTTON"))).toBe(false);
    expect(isEditableTarget(fakeElement("INPUT", { type: "checkbox" }))).toBe(false);
    expect(isEditableTarget(fakeElement("INPUT", { type: "radio" }))).toBe(false);
    expect(isEditableTarget(fakeElement("INPUT", { type: "range" }))).toBe(false);
    expect(isEditableTarget(fakeElement("INPUT", { type: "submit" }))).toBe(false);
    expect(isEditableTarget(fakeElement("INPUT", { type: "color" }))).toBe(false);
    expect(isEditableTarget(fakeElement("INPUT", { type: "file" }))).toBe(false);
    expect(isEditableTarget(fakeElement("INPUT", { type: "hidden" }))).toBe(false);
    expect(isEditableTarget(fakeElement("INPUT", { type: "image" }))).toBe(false);
    expect(isEditableTarget(fakeElement("INPUT", { type: "reset" }))).toBe(false);
    expect(isEditableTarget(fakeElement("DIV"))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  test("recognizes contenteditable targets", () => {
    expect(isEditableTarget(fakeElement("DIV", { contenteditable: "" }))).toBe(
      true,
    );
    expect(
      isEditableTarget(fakeElement("DIV", { contenteditable: "true" })),
    ).toBe(true);
    expect(
      isEditableTarget(fakeElement("DIV", { contenteditable: "false" })),
    ).toBe(false);
    const contentEditable = {
      tagName: "DIV",
      isContentEditable: true,
      getAttribute: () => null,
    } as unknown as EventTarget;
    expect(isEditableTarget(contentEditable)).toBe(true);
  });
});
