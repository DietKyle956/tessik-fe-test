import { describe, expect, mock, test } from "bun:test";

import {
  TESSIK_MENU_EVENT,
  parseShellMenuPayload,
  subscribeShellMenu,
  type ShellMenuAction,
  type ShellMenuListenOverride,
} from "./menuBridge";
import type { ShellDestination } from "./shellState";

let listenCalls = 0;

mock.module("@tauri-apps/api/event", () => ({
  listen: () => {
    listenCalls += 1;
    return Promise.resolve(() => {});
  },
}));

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("parseShellMenuPayload", () => {
  test("accepts valid navigation payloads for every destination", () => {
    const destinations: readonly ShellDestination[] = [
      "cards",
      "tasks",
      "activity",
      "settings",
    ];
    for (const destination of destinations) {
      expect(
        parseShellMenuPayload({ action: "navigate", destination }),
      ).toEqual({ type: "navigate", destination });
    }
  });

  test("accepts the conversation payload", () => {
    expect(parseShellMenuPayload({ action: "conversation" })).toEqual({
      type: "openConversation",
    });
  });

  test("rejects malformed payloads and unknown shapes", () => {
    const invalid: unknown[] = [
      null,
      undefined,
      "navigate",
      42,
      true,
      [],
      {},
      { action: "navigate" },
      { action: "navigate", destination: "conversation" },
      { action: "navigate", destination: "unknown" },
      { action: "navigate", destination: "tasks", extra: true },
      { action: "conversation", destination: "tasks" },
      { action: "conversation", extra: true },
      { action: "quit" },
      { destination: "tasks" },
    ];

    for (const payload of invalid) {
      expect(parseShellMenuPayload(payload)).toBeNull();
    }
  });
});

describe("subscribeShellMenu", () => {
  test("is a no-op without a Tauri runtime and never calls listen", async () => {
    listenCalls = 0;
    const actions: ShellMenuAction[] = [];
    const unsubscribe = subscribeShellMenu((action) => {
      actions.push(action);
    });
    await flushMicrotasks();

    expect(listenCalls).toBe(0);
    expect(actions).toEqual([]);
    expect(() => unsubscribe()).not.toThrow();
  });

  test("uses the injected listen override without requiring Tauri", async () => {
    let registeredEvent: string | null = null;
    let registeredHandler: ((event: { payload: unknown }) => void) | null = null;
    let unlistenCalls = 0;
    let listenOverrideCalls = 0;

    const listenOverride: ShellMenuListenOverride = (event, handler) => {
      listenOverrideCalls += 1;
      registeredEvent = event;
      registeredHandler = handler;
      return () => {
        unlistenCalls += 1;
      };
    };

    const actions: ShellMenuAction[] = [];
    const unsubscribe = subscribeShellMenu(
      (action) => {
        actions.push(action);
      },
      listenOverride,
    );

    expect(listenOverrideCalls).toBe(1);
    expect(registeredEvent as string | null).toBe(TESSIK_MENU_EVENT);
    expect(registeredHandler).not.toBeNull();

    registeredHandler!({ payload: { action: "navigate", destination: "tasks" } });
    registeredHandler!({ payload: { action: "conversation" } });
    registeredHandler!({ payload: { action: "navigate", destination: "nope" } });
    registeredHandler!({ payload: "garbage" });

    expect(actions).toEqual([
      { type: "navigate", destination: "tasks" },
      { type: "openConversation" },
    ]);

    unsubscribe();
    unsubscribe();
    expect(unlistenCalls).toBe(1);

    registeredHandler!({ payload: { action: "conversation" } });
    expect(actions).toHaveLength(2);
  });

  test("calls an asynchronously resolved unlisten after unsubscribe", async () => {
    const { promise, resolve } = Promise.withResolvers<() => void>();
    let unlistenCalls = 0;

    const listenOverride: ShellMenuListenOverride = () => promise;

    const unsubscribe = subscribeShellMenu(() => {}, listenOverride);
    unsubscribe();
    resolve(() => {
      unlistenCalls += 1;
    });
    await flushMicrotasks();

    expect(unlistenCalls).toBe(1);
  });

  test("swallows listener setup failures", () => {
    const listenOverride: ShellMenuListenOverride = () => {
      throw new Error("listen failed");
    };

    let unsubscribe: (() => void) | null = null;
    expect(() => {
      unsubscribe = subscribeShellMenu(() => {}, listenOverride);
    }).not.toThrow();
    expect(() => unsubscribe?.()).not.toThrow();
  });
});
