import type {
  DecisionNotification,
  NotificationHost,
  NotificationPermissionState,
} from "./notificationHost";

export interface TauriNotificationActionEvent {
  actionId: string;
  notification?: { id?: number; extra?: Record<string, unknown> } | null;
}

export interface TauriNotificationBindings {
  permissionState(): Promise<NotificationPermissionState>;
  requestPermission(): Promise<NotificationPermissionState>;
  sendNotification(options: {
    id: number;
    title: string;
    body?: string;
    extra?: Record<string, unknown>;
  }): void | Promise<void>;
  onAction(
    listener: (event: TauriNotificationActionEvent) => void,
  ): Promise<() => void> | (() => void);
  isWindowFocused(): Promise<boolean>;
  focusWindow(): Promise<void>;
}

const MAX_NOTIFICATION_ID = 0x7fffffff;

function browserPermissionState(): NotificationPermissionState {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "default";
  }
  const permission: unknown = window.Notification?.permission;
  return permission === "denied" ? "denied" : "default";
}

async function settle(action: () => Promise<void> | void): Promise<void> {
  try {
    await action();
  } catch {
    // Best-effort window activation: later calls must still run.
  }
}

// Tauri modules are loaded lazily inside each binding: static imports touch
// Tauri globals at module evaluation and would break Bun/SSR.
const defaultBindings: TauriNotificationBindings = {
  async permissionState(): Promise<NotificationPermissionState> {
    const { isPermissionGranted } = await import(
      "@tauri-apps/plugin-notification"
    );
    if (await isPermissionGranted()) {
      return "granted";
    }
    return browserPermissionState();
  },

  async requestPermission(): Promise<NotificationPermissionState> {
    const { requestPermission } = await import(
      "@tauri-apps/plugin-notification"
    );
    const permission = await requestPermission();
    if (permission === "granted") {
      return "granted";
    }
    if (permission === "denied") {
      return "denied";
    }
    return "default";
  },

  async sendNotification(options: {
    id: number;
    title: string;
    body?: string;
    extra?: Record<string, unknown>;
  }): Promise<void> {
    const { sendNotification } = await import(
      "@tauri-apps/plugin-notification"
    );
    sendNotification(options);
  },

  async onAction(
    listener: (event: TauriNotificationActionEvent) => void,
  ): Promise<() => void> {
    const { onAction } = await import("@tauri-apps/plugin-notification");
    const pluginListener = await onAction(listener);
    return () => {
      try {
        void Promise.resolve(pluginListener.unregister()).catch(() => {});
      } catch {
        // Listener teardown failures must not break notification cleanup.
      }
    };
  },

  async isWindowFocused(): Promise<boolean> {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    return getCurrentWindow().isFocused();
  },

  async focusWindow(): Promise<void> {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const currentWindow = getCurrentWindow();
    await settle(() => currentWindow.unminimize());
    await settle(() => currentWindow.show());
    await settle(() => currentWindow.setFocus());
  },
};

function safeUnlisten(unlisten: () => void): void {
  try {
    unlisten();
  } catch {
    // Listener teardown failures must not break notification cleanup.
  }
}

export function createTauriNotificationHost(
  bindings: Partial<TauriNotificationBindings> = {},
): NotificationHost {
  const permissionStateBinding =
    bindings.permissionState ?? defaultBindings.permissionState;
  const requestPermissionBinding =
    bindings.requestPermission ?? defaultBindings.requestPermission;
  const sendNotificationBinding =
    bindings.sendNotification ?? defaultBindings.sendNotification;
  const onActionBinding = bindings.onAction ?? defaultBindings.onAction;
  const isWindowFocusedBinding =
    bindings.isWindowFocused ?? defaultBindings.isWindowFocused;
  const focusWindowBinding =
    bindings.focusWindow ?? defaultBindings.focusWindow;

  const trackedCards = new Map<number, string>();
  const listeners = new Set<(cardId: string) => void>();
  let nextNotificationId = 1;
  let actionUnlisten: (() => void) | null = null;
  let actionRegistrationPending = false;

  function dispatchAction(event: TauriNotificationActionEvent): void {
    try {
      if (event === null || typeof event !== "object") {
        return;
      }
      if (event.actionId !== "tap") {
        return;
      }

      let cardId: string | null = null;
      const extra = event.notification?.extra;
      if (extra !== undefined && extra !== null && typeof extra === "object") {
        const candidate: unknown = extra.cardId;
        if (typeof candidate === "string") {
          cardId = candidate;
        }
      }

      if (cardId === null) {
        const id = event.notification?.id;
        if (typeof id === "number") {
          cardId = trackedCards.get(id) ?? null;
        }
      }

      if (cardId === null) {
        return;
      }

      for (const listener of [...listeners]) {
        try {
          listener(cardId);
        } catch {
          // Listener failures must not break other listeners or the host.
        }
      }
    } catch {
      // Action dispatch must never throw.
    }
  }

  function teardownAction(): void {
    if (actionUnlisten !== null) {
      const unlisten = actionUnlisten;
      actionUnlisten = null;
      safeUnlisten(unlisten);
    }
  }

  function finishRegistration(unlisten: () => void): void {
    actionRegistrationPending = false;
    if (listeners.size === 0) {
      safeUnlisten(unlisten);
      return;
    }
    if (actionUnlisten === null) {
      actionUnlisten = unlisten;
      return;
    }
    safeUnlisten(unlisten);
  }

  function ensureActionRegistration(): void {
    if (actionUnlisten !== null || actionRegistrationPending) {
      return;
    }
    actionRegistrationPending = true;

    let registration: Promise<() => void> | (() => void);
    try {
      registration = onActionBinding((event) => {
        dispatchAction(event);
      });
    } catch {
      actionRegistrationPending = false;
      return;
    }

    if (typeof registration === "function") {
      finishRegistration(registration);
      return;
    }

    void Promise.resolve(registration).then(
      (unlisten) => {
        finishRegistration(unlisten);
      },
      () => {
        actionRegistrationPending = false;
      },
    );
  }

  async function show(notification: DecisionNotification): Promise<void> {
    const id = nextNotificationId;
    nextNotificationId = id >= MAX_NOTIFICATION_ID ? 1 : id + 1;
    trackedCards.set(id, notification.cardId);
    try {
      await sendNotificationBinding({
        id,
        title: notification.title,
        body: notification.body,
        extra: { cardId: notification.cardId },
      });
    } catch (error) {
      trackedCards.delete(id);
      throw error;
    }
  }

  return {
    permissionState(): Promise<NotificationPermissionState> {
      return permissionStateBinding();
    },

    requestPermission(): Promise<NotificationPermissionState> {
      return requestPermissionBinding();
    },

    show,

    onActivate(listener: (cardId: string) => void): () => void {
      let active = true;
      listeners.add(listener);
      ensureActionRegistration();

      return () => {
        if (!active) {
          return;
        }
        active = false;
        const removed = listeners.delete(listener);
        if (removed && listeners.size === 0) {
          teardownAction();
        }
      };
    },

    isWindowFocused(): Promise<boolean> {
      return isWindowFocusedBinding();
    },

    focusWindow(): Promise<void> {
      return focusWindowBinding();
    },
  };
}
