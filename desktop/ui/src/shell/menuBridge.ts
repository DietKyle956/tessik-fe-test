import { isShellDestination, type ShellDestination } from "./shellState";

export const TESSIK_MENU_EVENT = "tessik:menu";

export type ShellMenuAction =
  | { type: "navigate"; destination: ShellDestination }
  | { type: "openConversation" };

export type ShellMenuEventHandler = (event: { payload: unknown }) => void;

export type ShellMenuListenOverride = (
  event: string,
  handler: ShellMenuEventHandler,
) => Promise<() => void> | (() => void);

type Unlisten = () => void;
type ListenResult = Promise<Unlisten> | Unlisten;

function safeUnlisten(unlisten: Unlisten): void {
  try {
    unlisten();
  } catch {
    // Listener teardown failures must not break shell unmount.
  }
}

function hasTauriRuntime(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const candidate = window as Window & { __TAURI_INTERNALS__?: unknown };
  return (
    "__TAURI_INTERNALS__" in window &&
    candidate.__TAURI_INTERNALS__ !== undefined &&
    candidate.__TAURI_INTERNALS__ !== null
  );
}

export function parseShellMenuPayload(raw: unknown): ShellMenuAction | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const keys = Object.keys(record);

  if (record.action === "conversation") {
    if (keys.length !== 1 || keys[0] !== "action") {
      return null;
    }
    return { type: "openConversation" };
  }

  if (record.action === "navigate") {
    if (
      keys.length !== 2 ||
      !keys.includes("action") ||
      !keys.includes("destination")
    ) {
      return null;
    }
    if (!isShellDestination(record.destination)) {
      return null;
    }
    return { type: "navigate", destination: record.destination };
  }

  return null;
}

export function subscribeShellMenu(
  onAction: (action: ShellMenuAction) => void,
  listenOverride?: ShellMenuListenOverride,
): () => void {
  if (!listenOverride && !hasTauriRuntime()) {
    return () => {};
  }

  let active = true;
  let cleanedUp = false;
  let unlisten: Unlisten | null = null;

  const unsubscribe = () => {
    if (cleanedUp) {
      return;
    }
    cleanedUp = true;
    active = false;
    if (unlisten !== null) {
      const current = unlisten;
      unlisten = null;
      safeUnlisten(current);
    }
  };

  const registerUnlisten = (fn: Unlisten) => {
    if (cleanedUp) {
      safeUnlisten(fn);
      return;
    }
    unlisten = fn;
  };

  const handleEvent = (event: { payload: unknown }) => {
    if (!active) {
      return;
    }
    const action = parseShellMenuPayload(event?.payload);
    if (action !== null) {
      onAction(action);
    }
  };

  const attach = (result: ListenResult) => {
    if (typeof result === "function") {
      registerUnlisten(result);
      return;
    }
    void Promise.resolve(result).then(registerUnlisten, () => {});
  };

  if (listenOverride) {
    try {
      attach(listenOverride(TESSIK_MENU_EVENT, handleEvent));
    } catch {
      // Listener setup failures leave the shell usable without menu events.
    }
    return unsubscribe;
  }

  // Tauri modules are imported lazily: static imports touch Tauri window
  // stubs at module evaluation and would break Bun/SSR.
  void import("@tauri-apps/api/event").then(
    ({ listen }) => {
      if (cleanedUp) {
        return;
      }
      try {
        const result: ListenResult = listen(TESSIK_MENU_EVENT, handleEvent);
        attach(result);
      } catch {
        // Listener setup failures leave the shell usable without menu events.
      }
    },
    () => {
      // Import failures leave the shell usable without menu events.
    },
  );

  return unsubscribe;
}
