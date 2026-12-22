import { useEffect, useRef, type RefObject } from "react";

export const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button",
  "input",
  "select",
  "textarea",
  "iframe",
  "summary",
  "[tabindex]",
  "[contenteditable='true']",
  "[contenteditable='']",
].join(",");

const INERT_SKIP_SELECTOR =
  "[data-live-announcer], script, style, link, meta, template";

function isDisabledControl(element: HTMLElement): boolean {
  const candidate = element as HTMLElement & { disabled?: unknown };
  return candidate.disabled === true;
}

function isFocusable(element: HTMLElement): boolean {
  if (element.hasAttribute("disabled") || isDisabledControl(element)) {
    return false;
  }
  if (element.getAttribute("aria-hidden") === "true") {
    return false;
  }
  if (element.closest("[inert]") !== null) {
    return false;
  }
  if (element.tabIndex < 0) {
    return false;
  }
  return true;
}

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  );
  return candidates.filter(isFocusable);
}

/**
 * Pure helpers for the LIFO stack of active modal owners.
 * Only the last id in the stack owns document keydown/focus handling.
 */
export function pushModalOwner(stack: number[], id: number): void {
  const existing = stack.indexOf(id);
  if (existing !== -1) {
    stack.splice(existing, 1);
  }
  stack.push(id);
}

export function removeModalOwner(stack: number[], id: number): void {
  const index = stack.lastIndexOf(id);
  if (index !== -1) {
    stack.splice(index, 1);
  }
}

export function isTopModalOwner(
  stack: readonly number[],
  id: number,
): boolean {
  if (stack.length === 0) {
    return false;
  }
  return stack[stack.length - 1] === id;
}

/**
 * Pure index arithmetic for a wrapping Tab focus trap.
 * `currentIndex` is -1 when focus is outside the tracked list.
 */
export function getTrapTargetIndex(
  count: number,
  currentIndex: number,
  shiftKey: boolean,
): number {
  if (count <= 0) {
    return -1;
  }
  if (shiftKey) {
    return currentIndex <= 0 ? count - 1 : currentIndex - 1;
  }
  if (currentIndex < 0 || currentIndex >= count - 1) {
    return 0;
  }
  return currentIndex + 1;
}

interface SavedInert {
  element: Element;
}

function applyInertSiblings(container: HTMLElement): () => void {
  if (typeof document === "undefined") {
    return () => {};
  }
  const saved: SavedInert[] = [];
  let node: Element | null = container;
  while (node !== null) {
    const parent: Element | null = node.parentElement;
    if (parent === null) {
      break;
    }
    const children = parent.children as unknown as Element[];
    for (const sibling of children) {
      if (sibling === node) {
        continue;
      }
      if (sibling.matches(INERT_SKIP_SELECTOR)) {
        continue;
      }
      if (sibling.hasAttribute("inert")) {
        continue;
      }
      saved.push({
        element: sibling,
      });
      sibling.setAttribute("inert", "");
    }
    node = parent;
  }
  return () => {
    for (let index = saved.length - 1; index >= 0; index -= 1) {
      const entry = saved[index];
      if (entry !== undefined) {
        entry.element.removeAttribute("inert");
      }
    }
  };
}

export interface ModalFocusOptions {
  initialFocusRef?: RefObject<HTMLElement | null>;
  onEscape?: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

let nextModalOwnerId = 1;
const activeModalOwners: number[] = [];

/**
 * Shared modal behavior: moves focus into the dialog, traps Tab/Shift+Tab,
 * marks outside content inert, optionally handles Escape, and restores focus
 * to the opener when the dialog closes or unmounts.
 */
export function useModalFocus(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  options: ModalFocusOptions = {},
): void {
  const onEscapeRef = useRef(options.onEscape);
  onEscapeRef.current = options.onEscape;
  const initialFocusRef = options.initialFocusRef;
  const returnFocusRef = options.returnFocusRef;
  const ownerIdRef = useRef<number | null>(null);
  if (ownerIdRef.current === null) {
    ownerIdRef.current = nextModalOwnerId;
    nextModalOwnerId += 1;
  }

  useEffect(() => {
    if (!active || typeof document === "undefined") {
      return;
    }
    const ownerId = ownerIdRef.current;
    if (ownerId === null) {
      return;
    }
    const container = containerRef.current;
    if (container === null) {
      return;
    }

    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    pushModalOwner(activeModalOwners, ownerId);
    const restoreInert = applyInertSiblings(container);

    const explicitInitial = initialFocusRef?.current ?? null;
    if (explicitInitial !== null && explicitInitial.isConnected) {
      explicitInitial.focus();
    } else {
      const focusables = getFocusableElements(container);
      const first = focusables[0];
      if (first !== undefined) {
        first.focus();
      } else {
        try {
          container.focus();
        } catch {
          // Focus fallback failure must not break dialog mounting.
        }
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isTopModalOwner(activeModalOwners, ownerId)) {
        return;
      }
      if (event.defaultPrevented) {
        return;
      }
      if (event.key === "Escape") {
        const handler = onEscapeRef.current;
        if (handler !== undefined) {
          event.preventDefault();
          event.stopPropagation();
          handler();
        }
        return;
      }
      if (
        event.key !== "Tab" ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      ) {
        return;
      }
      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        event.preventDefault();
        try {
          container.focus();
        } catch {
          // Ignore focus failures on non-focusable containers.
        }
        return;
      }
      const activeElement =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      const currentIndex =
        activeElement === null ? -1 : focusables.indexOf(activeElement);
      const targetIndex = getTrapTargetIndex(
        focusables.length,
        currentIndex,
        event.shiftKey,
      );
      const target = focusables[targetIndex];
      if (target !== undefined) {
        event.preventDefault();
        target.focus();
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      if (!isTopModalOwner(activeModalOwners, ownerId)) {
        return;
      }
      const current = containerRef.current;
      if (current === null) {
        return;
      }
      const target = event.target;
      if (target instanceof Node && current.contains(target)) {
        return;
      }
      const focusables = getFocusableElements(current);
      const nextTarget = focusables[0] ?? current;
      try {
        nextTarget.focus();
      } catch {
        // Ignore focus guard failures.
      }
    };

    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("focusin", handleFocusIn, true);

    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("focusin", handleFocusIn, true);
      removeModalOwner(activeModalOwners, ownerId);
      restoreInert();
      const explicitReturn = returnFocusRef?.current ?? null;
      const restoreTarget =
        explicitReturn !== null && explicitReturn.isConnected
          ? explicitReturn
          : previouslyFocused !== null && previouslyFocused.isConnected
            ? previouslyFocused
            : null;
      if (restoreTarget !== null) {
        try {
          restoreTarget.focus();
        } catch {
          // Ignore focus restoration failures when the opener is gone.
        }
      }
    };
  }, [active, containerRef, initialFocusRef, returnFocusRef]);
}
