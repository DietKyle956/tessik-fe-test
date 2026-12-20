import { describe, expect, test } from "bun:test";

import type { HubTransport } from "../transport/hubTransport";
import type { ViewStore } from "../view/viewStore";
import {
  ActivityReadError,
  type ActivityEventRecord,
} from "./activityWire";
import { createTransportActivityDataSource } from "./activityDataSource";
import { parseActivityEvent } from "./activityModel";

function makeEvent(seq: number): ActivityEventRecord {
  const outcome = parseActivityEvent({
    seq,
    type: "task_created",
    actor: { kind: "host" },
    createdAt: "2026-12-20T12:00:00.000Z",
    refs: { projectId: "proj-1", taskId: "task-1" },
    payload: {},
  });
  if (outcome.kind !== "ok") {
    throw new Error(`failed to build test event: ${outcome.reason}`);
  }
  return outcome.event;
}

describe("createTransportActivityDataSource", () => {
  test("returns fetched events and applies them to the view store", async () => {
    const events = [makeEvent(1), makeEvent(2)];
    const applied: Array<readonly ActivityEventRecord[]> = [];
    const transport = {
      async fetchActivityEvents() {
        return { kind: "ok" as const, value: events };
      },
    } as unknown as HubTransport;
    const store = {
      getState() {
        return {
          applyActivityEvents(value: readonly ActivityEventRecord[]) {
            applied.push(value);
          },
        };
      },
    } as unknown as ViewStore;

    const dataSource = createTransportActivityDataSource(transport, store);
    const result = await dataSource.fetchActivityEvents();

    expect(result).toBe(events);
    expect(applied).toEqual([events]);
  });

  test("throws ActivityReadError on error outcomes without applying events", async () => {
    let appliedCount = 0;
    const transport = {
      async fetchActivityEvents() {
        return {
          kind: "error" as const,
          error: {
            code: "hub_unavailable",
            message: "Hub is unavailable",
            retryable: true,
            generic: false,
          },
        };
      },
    } as unknown as HubTransport;
    const store = {
      getState() {
        return {
          applyActivityEvents() {
            appliedCount += 1;
          },
        };
      },
    } as unknown as ViewStore;

    const dataSource = createTransportActivityDataSource(transport, store);
    let caught: unknown;
    try {
      await dataSource.fetchActivityEvents();
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ActivityReadError);
    expect(caught).toBeInstanceOf(Error);
    const readError = caught as ActivityReadError;
    expect(readError.name).toBe("ActivityReadError");
    expect(readError.code).toBe("hub_unavailable");
    expect(readError.message).toBe("Hub is unavailable");
    expect(readError.retryable).toBe(true);
    expect(appliedCount).toBe(0);
  });

  test("propagates transport rejections", async () => {
    const transport = {
      async fetchActivityEvents(): Promise<never> {
        throw new Error("network down");
      },
    } as unknown as HubTransport;
    const store = {
      getState() {
        return { applyActivityEvents() {} };
      },
    } as unknown as ViewStore;

    const dataSource = createTransportActivityDataSource(transport, store);
    await expect(dataSource.fetchActivityEvents()).rejects.toThrow(
      "network down",
    );
  });
});
