const NON_TEXT_INPUT_TYPES: Record<string, true> = {
  button: true,
  checkbox: true,
  color: true,
  file: true,
  hidden: true,
  image: true,
  radio: true,
  range: true,
  reset: true,
  submit: true,
};

/**
 * True when keyboard input belongs to a text-editing control, so global
 * single-key and destructive shortcuts should not hijack the keystroke.
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (target === null || typeof target !== "object") {
    return false;
  }
  const element = target as {
    tagName?: unknown;
    isContentEditable?: unknown;
    getAttribute?: (name: string) => string | null;
  };
  const tagName =
    typeof element.tagName === "string"
      ? element.tagName.toUpperCase()
      : "";
  if (tagName === "TEXTAREA" || tagName === "SELECT") {
    return true;
  }
  if (tagName === "INPUT") {
    const type =
      typeof element.getAttribute === "function"
        ? (element.getAttribute("type") ?? "text").toLowerCase()
        : "text";
    return NON_TEXT_INPUT_TYPES[type] !== true;
  }
  if (element.isContentEditable === true) {
    return true;
  }
  return (
    typeof element.getAttribute === "function" &&
    element.getAttribute("contenteditable") !== null &&
    element.getAttribute("contenteditable") !== "false"
  );
}
