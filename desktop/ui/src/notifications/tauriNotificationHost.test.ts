import { describe, expect, mock, test } from "bun:test";

import type { NotificationPermissionState } from "./notificationHost";
import {
  createTauriNotificationHost,
  type TauriNotificationActionEvent,
  type TauriNotificationBindings,
} from "./tauriNotificationHost";

interface SentNotificationOptions {
  id: number;
  title: string;
  body?: string;
  extra?: Record<string, unknown>;
}

let pluginGranted = true;
let pluginPermission = "granted";
let pluginSent: SentNotificationOptions[] = [];
let pluginActionHandler:
  | ((event: TauriNotificationActionEvent) => void)
  | null = null;
let pluginOnActionCalls = 0;
let pluginOnActionWaiters: Array<() => void> = [];
let pluginUnregisterCalls = 0;
let pluginUnregisterShouldFail = false;

mock.module("@tauri-apps/plugin-notification", () => ({
  isPermissionGranted: async () => pluginGranted,
  requestPermission: async () => pluginPermission,
  sendNotification: (options: SentNotificationOptions) => {
    pluginSent.push(options);
  },
  onAction: async (
    listener: (event: TauriNotificationActionEvent) => void,
  ) => {
    pluginOnActionCalls += 1;
    pluginActionHandler = listener;
    const waiters = pluginOnActionWaiters;
    pluginOnActionWaiters = [];
    for (const resolve of waiters) {
      resolve();
    }
    return {
      unregister: async () => {
        pluginUnregisterCalls += 1;
        if (pluginUnregisterShouldFail) {
          throw new Error("unregister failed");
        }
      },
    };
  },
}));

let windowFocused = true;
let focusCalls: string[] = [];
let failingWindowCalls = new Set<string>();

const fakeCurrentWindow = {
  isFocused: async () => windowFocused,
  unminimize: async () => {
    focusCalls.push("unminimize");
    if (failingWindowCalls.has("unminimize")) {
      throw new Error("unminimize failed");
    }
  },
  show: async () => {
    focusCalls.push("show");
    if (failingWindowCalls.has("show")) {
      throw new Error("show failed");
    }
  },
  setFocus: async () => {
    focusCalls.push("setFocus");
    if (failingWindowCalls.has("setFocus")) {
      throw new Error("setFocus failed");
    }
  },
};

mock.module("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => fakeCurrentWindow,
}));

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 6; index += 1) {
    await Promise.resolve();
  }
}

function getPluginActionHandler():
  | ((event: TauriNotificationActionEvent) => void)
  | null {
  return pluginActionHandler;
}

function waitForPluginActionRegistration(): Promise<void> {
  if (pluginOnActionCalls > 0) {
    return Promise.resolve();
  }
  const { promise, resolve } = Promise.withResolvers<void>();
  pluginOnActionWaiters.push(resolve);
  return promise;
}

function createActionHarness(options?: { asyncRegistration?: boolean }) {
  const state: {
    handler: ((event: TauriNotificationActionEvent) => void) | null;
    onActionCalls: number;
    unregisterCalls: number;
    resolveRegistration: ((unlisten: () => void) => void) | null;
  } = {
    handler: null,
    onActionCalls: 0,
    unregisterCalls: 0,
    resolveRegistration: null,
  };
  const bindings: Partial<TauriNotificationBindings> = {
    onAction(listener) {
      state.onActionCalls += 1;
      state.handler = listener;
      if (options?.asyncRegistration) {
        const { promise, resolve } = Promise.withResolvers<() => void>();
        state.resolveRegistration = resolve;
        return promise;
      }
      return () => {
        state.unregisterCalls += 1;
      };
    },
  };
  return { state, bindings };
}

describe("createTauriNotificationHost module safety", () => {
  test("can be created without touching Tauri globals", async () => {
    const host = createTauriNotificationHost({
      sendNotification: () => {},
    });
    expect(typeof host.permissionState).toBe("function");
    expect(typeof host.requestPermission).toBe("function");
    expect(typeof host.show).toBe("function");
    expect(typeof host.onActivate).toBe("function");
    expect(typeof host.isWindowFocused).toBe("function");
    expect(typeof host.focusWindow).toBe("function");
    expect(pluginSent).toEqual([]);

    const defaultHost = createTauriNotificationHost();
    expect(typeof defaultHost.permissionState).toBe("function");
    expect(typeof defaultHost.requestPermission).toBe("function");
    expect(typeof defaultHost.show).toBe("function");
    expect(typeof defaultHost.onActivate).toBe("function");
    expect(typeof defaultHost.isWindowFocused).toBe("function");
    expect(typeof defaultHost.focusWindow).toBe("function");
    expect(pluginSent).toEqual([]);
  });
});

describe("default bindings", () => {
  test("maps permission state from the plugin and browser fallback", async () => {
    const host = createTauriNotificationHost();

    pluginGranted = true;
    expect(await host.permissionState()).toBe("granted");

    pluginGranted = false;
    const globalScope = globalThis as { window?: unknown };
    const previousWindow = globalScope.window;
    try {
      globalScope.window = { Notification: { permission: "denied" } };
      expect(await host.permissionState()).toBe("denied");

      globalScope.window = { Notification: { permission: "default" } };
      expect(await host.permissionState()).toBe("default");

      globalScope.window = {};
      expect(await host.permissionState()).toBe("default");
    } finally {
      if (previousWindow === undefined) {
        Reflect.deleteProperty(globalScope, "window");
      } else {
        globalScope.window = previousWindow;
      }
      pluginGranted = true;
    }
  });

  test("maps requested permission to the host states", async () => {
    const host = createTauriNotificationHost();
    const cases: Array<[string, NotificationPermissionState]> = [
      ["granted", "granted"],
      ["denied", "denied"],
      ["prompt", "default"],
      ["prompt-with-rationale", "default"],
    ];

    for (const [raw, expected] of cases) {
      pluginPermission = raw;
      expect(await host.requestPermission()).toBe(expected);
    }
    pluginPermission = "granted";
  });

  test("sends through the plugin with id and extra payload", async () => {
    pluginSent = [];
    const host = createTauriNotificationHost();

    await host.show({
      cardId: "card-plugin",
      title: "New decision Card",
      body: "Decision body",
    });

    expect(pluginSent).toEqual([
      {
        id: 1,
        title: "New decision Card",
        body: "Decision body",
        extra: { cardId: "card-plugin" },
      },
    ]);
  });

  test("registers plugin actions and swallows unregister failures", async () => {
    pluginActionHandler = null;
    pluginOnActionCalls = 0;
    pluginUnregisterCalls = 0;
    pluginUnregisterShouldFail = true;
    const host = createTauriNotificationHost();
    const received: string[] = [];

    const unsubscribe = host.onActivate((cardId) => {
      received.push(cardId);
    });
    await waitForPluginActionRegistration();
    await flushMicrotasks();

    expect(pluginOnActionCalls).toBe(1);
    const handler = getPluginActionHandler();
    if (handler === null) {
      throw new Error("expected plugin action handler");
    }
    handler({
      actionId: "tap",
      notification: { id: 1, extra: { cardId: "card-action" } },
    });
    expect(received).toEqual(["card-action"]);

    expect(() => unsubscribe()).not.toThrow();
    await flushMicrotasks();
    expect(pluginUnregisterCalls).toBe(1);
    pluginUnregisterShouldFail = false;
  });

  test("delegates window focus checks and best-effort focus sequence", async () => {
    windowFocused = false;
    const host = createTauriNotificationHost();
    expect(await host.isWindowFocused()).toBe(false);
    windowFocused = true;
    expect(await host.isWindowFocused()).toBe(true);

    for (const failing of ["unminimize", "show", "setFocus"]) {
      focusCalls = [];
      failingWindowCalls = new Set([failing]);
      await expect(host.focusWindow()).resolves.toBeUndefined();
      expect(focusCalls).toEqual(["unminimize", "show", "setFocus"]);
    }
    failingWindowCalls = new Set();
  });
});

describe("injected bindings", () => {
  test("delegates permission, focus, and activation-free methods", async () => {
    const calls: string[] = [];
    const host = createTauriNotificationHost({
      permissionState: async () => {
        calls.push("permissionState");
        return "granted";
      },
      requestPermission: async () => {
        calls.push("requestPermission");
        return "denied";
      },
      isWindowFocused: async () => {
        calls.push("isWindowFocused");
        return true;
      },
      focusWindow: async () => {
        calls.push("focusWindow");
      },
    });

    expect(await host.permissionState()).toBe("granted");
    expect(await host.requestPermission()).toBe("denied");
    expect(await host.isWindowFocused()).toBe(true);
    await host.focusWindow();
    expect(calls).toEqual([
      "permissionState",
      "requestPermission",
      "isWindowFocused",
      "focusWindow",
    ]);
  });

  test("show allocates incrementing positive 32-bit ids and includes cardId extra", async () => {
    const sent: SentNotificationOptions[] = [];
    const host = createTauriNotificationHost({
      sendNotification: (options) => {
        sent.push(options);
      },
    });

    await host.show({ cardId: "card-1", title: "First", body: "One" });
    await host.show({ cardId: "card-2", title: "Second", body: "Two" });

    expect(sent).toEqual([
      {
        id: 1,
        title: "First",
        body: "One",
        extra: { cardId: "card-1" },
      },
      {
        id: 2,
        title: "Second",
        body: "Two",
        extra: { cardId: "card-2" },
      },
    ]);
    for (const options of sent) {
      expect(Number.isInteger(options.id)).toBe(true);
      expect(options.id).toBeGreaterThan(0);
      expect(options.id).toBeLessThanOrEqual(0x7fffffff);
    }
  });

  test("show failure removes tracking and rethrows", async () => {
    let shouldFail = true;
    const sent: SentNotificationOptions[] = [];
    const harness = createActionHarness();
    const host = createTauriNotificationHost({
      ...harness.bindings,
      sendNotification: (options) => {
        sent.push(options);
        if (shouldFail) {
          shouldFail = false;
          throw new Error("send failed");
        }
      },
    });

    await expect(
      host.show({ cardId: "card-failed", title: "Failed", body: "Nope" }),
    ).rejects.toThrow("send failed");
    const failedId = sent[0]?.id;
    if (failedId === undefined) {
      throw new Error("expected failed send options");
    }

    await host.show({ cardId: "card-ok", title: "Ok", body: "Yes" });
    const succeeded = sent[1];
    if (succeeded === undefined) {
      throw new Error("expected successful send options");
    }

    const received: string[] = [];
    const unsubscribe = host.onActivate((cardId) => {
      received.push(cardId);
    });
    const handler = harness.state.handler;
    if (handler === null) {
      throw new Error("expected action handler");
    }

    handler({
      actionId: "tap",
      notification: { id: failedId, extra: {} },
    });
    expect(received).toEqual([]);

    handler({
      actionId: "tap",
      notification: { id: succeeded.id },
    });
    expect(received).toEqual(["card-ok"]);

    unsubscribe();
    expect(harness.state.unregisterCalls).toBe(1);
  });

  test("tap activation resolves cardId from extra and ignores unusable events", async () => {
    const harness = createActionHarness();
    const host = createTauriNotificationHost(harness.bindings);
    const received: string[] = [];
    const unsubscribe = host.onActivate((cardId) => {
      received.push(cardId);
    });
    const handler = harness.state.handler;
    if (handler === null) {
      throw new Error("expected action handler");
    }

    handler({
      actionId: "tap",
      notification: { id: 77, extra: { cardId: "card-extra" } },
    });
    handler({
      actionId: "dismiss",
      notification: { id: 77, extra: { cardId: "card-ignored" } },
    });
    handler(null as unknown as TauriNotificationActionEvent);
    handler({ actionId: "tap", notification: null });
    handler({ actionId: "tap", notification: { id: 77, extra: {} } });
    handler({
      actionId: "tap",
      notification: { id: 77, extra: { cardId: 42 } },
    });
    handler({ actionId: "tap", notification: { extra: { cardId: "card-no-id" } } });

    expect(received).toEqual(["card-extra", "card-no-id"]);
    unsubscribe();
  });

  test("tap activation falls back to tracked notification id", async () => {
    const sent: SentNotificationOptions[] = [];
    const harness = createActionHarness();
    const host = createTauriNotificationHost({
      ...harness.bindings,
      sendNotification: (options) => {
        sent.push(options);
      },
    });

    await host.show({ cardId: "card-tracked", title: "Title", body: "Body" });
    const id = sent[0]?.id;
    if (id === undefined) {
      throw new Error("expected sent notification id");
    }

    const received: string[] = [];
    const unsubscribe = host.onActivate((cardId) => {
      received.push(cardId);
    });
    const handler = harness.state.handler;
    if (handler === null) {
      throw new Error("expected action handler");
    }

    handler({ actionId: "tap", notification: { id, extra: {} } });
    handler({
      actionId: "tap",
      notification: { id, extra: { cardId: 123 } },
    });
    handler({
      actionId: "tap",
      notification: { id, extra: { cardId: "card-extra-wins" } },
    });
    handler({ actionId: "tap", notification: { id: id + 100 } });

    expect(received).toEqual([
      "card-tracked",
      "card-tracked",
      "card-extra-wins",
    ]);
    unsubscribe();
  });

  test("shares one listener, supports many listeners, and tears down once", async () => {
    const harness = createActionHarness();
    const host = createTauriNotificationHost(harness.bindings);
    const first: string[] = [];
    const second: string[] = [];

    const firstOff = host.onActivate((cardId) => {
      first.push(cardId);
    });
    const secondOff = host.onActivate((cardId) => {
      second.push(cardId);
    });
    expect(harness.state.onActionCalls).toBe(1);

    const handler = harness.state.handler;
    if (handler === null) {
      throw new Error("expected action handler");
    }
    handler({ actionId: "tap", notification: { extra: { cardId: "c1" } } });
    expect(first).toEqual(["c1"]);
    expect(second).toEqual(["c1"]);

    firstOff();
    firstOff();
    expect(harness.state.unregisterCalls).toBe(0);
    handler({ actionId: "tap", notification: { extra: { cardId: "c2" } } });
    expect(first).toEqual(["c1"]);
    expect(second).toEqual(["c1", "c2"]);

    secondOff();
    secondOff();
    expect(harness.state.unregisterCalls).toBe(1);

    const thirdOff = host.onActivate(() => {});
    expect(harness.state.onActionCalls).toBe(2);
    thirdOff();
    expect(harness.state.unregisterCalls).toBe(2);
  });

  test("listener errors never escape action dispatch", async () => {
    const harness = createActionHarness();
    const host = createTauriNotificationHost(harness.bindings);
    const received: string[] = [];

    host.onActivate(() => {
      throw new Error("listener failed");
    });
    const unsubscribe = host.onActivate((cardId) => {
      received.push(cardId);
    });
    const handler = harness.state.handler;
    if (handler === null) {
      throw new Error("expected action handler");
    }

    expect(() =>
      handler({
        actionId: "tap",
        notification: { extra: { cardId: "card-safe" } },
      }),
    ).not.toThrow();
    expect(received).toEqual(["card-safe"]);
    unsubscribe();
  });

  test("cleans up an async registration when the last listener leaves early", async () => {
    const harness = createActionHarness({ asyncRegistration: true });
    const host = createTauriNotificationHost(harness.bindings);

    const unsubscribe = host.onActivate(() => {});
    expect(harness.state.onActionCalls).toBe(1);
    unsubscribe();
    expect(harness.state.unregisterCalls).toBe(0);

    const resolve = harness.state.resolveRegistration;
    if (resolve === null) {
      throw new Error("expected pending registration");
    }
    resolve(() => {
      harness.state.unregisterCalls += 1;
    });
    await flushMicrotasks();
    expect(harness.state.unregisterCalls).toBe(1);

    const secondOff = host.onActivate(() => {});
    expect(harness.state.onActionCalls).toBe(2);
    secondOff();
    harness.state.resolveRegistration?.(() => {
      harness.state.unregisterCalls += 1;
    });
    await flushMicrotasks();
    expect(harness.state.unregisterCalls).toBe(2);
  });

  test("keeps a pending registration when another listener remains", async () => {
    const harness = createActionHarness({ asyncRegistration: true });
    const host = createTauriNotificationHost(harness.bindings);
    const received: string[] = [];

    const firstOff = host.onActivate(() => {});
    const secondOff = host.onActivate((cardId) => {
      received.push(cardId);
    });
    expect(harness.state.onActionCalls).toBe(1);

    firstOff();
    const resolve = harness.state.resolveRegistration;
    if (resolve === null) {
      throw new Error("expected pending registration");
    }
    resolve(() => {
      harness.state.unregisterCalls += 1;
    });
    await flushMicrotasks();
    expect(harness.state.unregisterCalls).toBe(0);

    const handler = harness.state.handler;
    if (handler === null) {
      throw new Error("expected action handler");
    }
    handler({ actionId: "tap", notification: { extra: { cardId: "late" } } });
    expect(received).toEqual(["late"]);

    secondOff();
    expect(harness.state.unregisterCalls).toBe(1);
  });
});
