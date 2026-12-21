import { describe, expect, test } from "bun:test";
import type {
  ArtifactPayload,
  CardDetail,
  CardMessage,
} from "../cards/cardWire";
import type { CardRevision, Command, Snapshot } from "../contract/generated";
import type { ActivityEventRecord } from "../activity/activityWire";
import type {
  ComposerStreamUpdate,
  SendMessageCommand,
} from "../composer/composerState";
import type {
  ConversationItem,
  SendMessageResult,
} from "../conversation/conversationWire";
import type {
  CardReadOutcome,
  CommandOutcome,
  HubTransport,
  TaskReadOutcome,
} from "../transport/hubTransport";
import {
  createViewStore,
  selectDroneRecords,
  selectTaskRecords,
} from "../view/viewStore";
import type { ViewErrorInfo, ViewStore } from "../view/viewStore";
import type {
  SettingsCommand,
  SettingsCommandResult,
  SettingsOverview,
  SettingsReadOutcome,
} from "../settings/settingsWire";
import { createTransportTaskDataSource } from "./taskDataSource";
import {
  TaskCommandError,
  type CancelDroneCommand,
  type CancelDroneResult,
  type DroneRecord,
  type DroneTranscriptEntry,
  type SettleTaskCommand,
  type SettleTaskResult,
  type SteerDroneCommand,
  type SteerDroneResult,
  type TaskRecord,
  type TaskTimelineEntry,
} from "./taskWire";

function transportError(
  code: string,
  message: string,
  options: { generic?: boolean; retryable?: boolean } = {},
): ViewErrorInfo {
  return {
    code,
    message,
    retryable: options.retryable ?? false,
    generic: options.generic ?? false,
  };
}

const TASK: TaskRecord = {
  id: "0190d8f0-0000-7000-8000-000000000501",
  projectId: "0190d8f0-0000-7000-8000-000000000101",
  key: "TEST-1",
  title: "Draft the plan",
  description: "Write the implementation plan.",
  status: "open",
  outcome: null,
  summary: null,
  parentId: null,
  repoId: null,
  repoName: null,
  links: [],
  held: false,
  curvedLinked: false,
  curvedStatus: null,
  createdAt: "2026-12-16T17:00:00.000Z",
  updatedAt: "2026-12-16T17:00:00.000Z",
  settledAt: null,
};

const DRONE: DroneRecord = {
  id: "0190d8f0-0000-7000-8000-000000000601",
  taskId: TASK.id,
  status: "pending",
  modelRole: "builder",
  report: null,
  evidence: null,
  createdAt: "2026-12-16T17:00:00.000Z",
  updatedAt: "2026-12-16T17:00:00.000Z",
};

const SETTLED_TASK: TaskRecord = {
  ...TASK,
  status: "done",
  outcome: "done",
  summary: "Shipped",
  settledAt: "2026-12-16T18:00:00.000Z",
  updatedAt: "2026-12-16T18:00:00.000Z",
};

const STEERED_DRONE: DroneRecord = {
  ...DRONE,
  status: "running",
  updatedAt: "2026-12-16T17:30:00.000Z",
};

const CANCELLED_DRONE: DroneRecord = {
  ...DRONE,
  status: "cancelled",
  report: "Cancelled by operator",
  updatedAt: "2026-12-16T18:30:00.000Z",
};

const TIMELINE: readonly TaskTimelineEntry[] = [
  {
    id: "0190d8f0-0000-7000-8000-000000000701",
    seq: 1,
    taskId: TASK.id,
    type: "task_created",
    actorKind: "human",
    createdAt: "2026-12-16T17:00:00.000Z",
    summary: "Task created",
    droneId: null,
    outcome: null,
    fromStatus: null,
    toStatus: "open",
  },
];

const TRANSCRIPT: readonly DroneTranscriptEntry[] = [
  {
    id: "0190d8f0-0000-7000-8000-000000000801",
    role: "builder",
    text: "Reading the task.",
    createdAt: "2026-12-16T17:05:00.000Z",
  },
];

const ARTIFACT: ArtifactPayload = {
  artifactId: "0190d8f0-0000-7000-8000-000000000901",
  contentType: "image/png",
  bytes: new Uint8Array([1, 2, 3, 4]),
};

const SNAPSHOT = {
  protocolVersion: "1.0",
  recordId: "0190d8f0-0000-7000-8000-000000001001",
  seq: 7,
  hubName: "Workshop",
  projects: [],
  tasks: [],
  drones: [],
  sessions: [],
  cards: [],
  settings: {},
  devices: [],
  standingDirections: [],
} as unknown as Snapshot;

class FakeTransport implements HubTransport {
  timelineCalls: string[] = [];
  transcriptCalls: string[] = [];
  artifactCalls: string[] = [];
  settleCalls: SettleTaskCommand[] = [];
  steerCalls: SteerDroneCommand[] = [];
  cancelCalls: CancelDroneCommand[] = [];

  timelineOutcome: TaskReadOutcome<readonly TaskTimelineEntry[]> = {
    kind: "ok",
    value: TIMELINE,
  };
  transcriptOutcome: TaskReadOutcome<readonly DroneTranscriptEntry[]> = {
    kind: "ok",
    value: TRANSCRIPT,
  };
  artifactOutcome: TaskReadOutcome<ArtifactPayload> = {
    kind: "ok",
    value: ARTIFACT,
  };
  settleOutcome: TaskReadOutcome<SettleTaskResult> = {
    kind: "ok",
    value: { task: SETTLED_TASK },
  };
  steerOutcome: TaskReadOutcome<SteerDroneResult> = {
    kind: "ok",
    value: { drone: STEERED_DRONE },
  };
  cancelOutcome: TaskReadOutcome<CancelDroneResult> = {
    kind: "ok",
    value: { drone: CANCELLED_DRONE },
  };

  start(): void {}

  retry(): void {}

  async stop(): Promise<void> {}

  async sendCommand(_command: Command): Promise<CommandOutcome> {
    throw new Error("card command stub is unused");
  }

  async fetchCardDetail(): Promise<CardReadOutcome<CardDetail>> {
    throw new Error("card detail stub is unused");
  }

  async fetchCardRevision(): Promise<CardReadOutcome<CardRevision>> {
    throw new Error("card revision stub is unused");
  }

  async fetchCardMessages(): Promise<CardReadOutcome<CardMessage[]>> {
    throw new Error("card messages stub is unused");
  }

  async markCardRead(): Promise<CardReadOutcome<{ readAt: string }>> {
    throw new Error("card read stub is unused");
  }

  async replyToCard(): Promise<CardReadOutcome<{ messageId: string }>> {
    throw new Error("card reply stub is unused");
  }

  async fetchActivityEvents(): Promise<
    CardReadOutcome<readonly ActivityEventRecord[]>
  > {
    throw new Error("activity events stub is unused");
  }

  subscribeTurnUpdates(
    _listener: (update: ComposerStreamUpdate) => void,
  ): () => void {
    return () => {};
  }

  async fetchConversationTranscript(
    _sessionId: string,
  ): Promise<CardReadOutcome<readonly ConversationItem[]>> {
    return { kind: "ok", value: [] };
  }

  setConversationSession(_sessionId: string | null): void {}

  async sendMessage(
    _command: SendMessageCommand,
  ): Promise<CardReadOutcome<SendMessageResult>> {
    return {
      kind: "error",
      error: {
        code: "unused",
        message: "unused",
        retryable: false,
        generic: false,
      },
    };
  }

  async fetchTaskTimeline(
    taskId: string,
  ): Promise<TaskReadOutcome<readonly TaskTimelineEntry[]>> {
    this.timelineCalls.push(taskId);
    return this.timelineOutcome;
  }

  async fetchDroneTranscript(
    droneId: string,
  ): Promise<TaskReadOutcome<readonly DroneTranscriptEntry[]>> {
    this.transcriptCalls.push(droneId);
    return this.transcriptOutcome;
  }

  async fetchArtifact(
    artifactId: string,
  ): Promise<TaskReadOutcome<ArtifactPayload>> {
    this.artifactCalls.push(artifactId);
    return this.artifactOutcome;
  }

  async settleTask(
    command: SettleTaskCommand,
  ): Promise<TaskReadOutcome<SettleTaskResult>> {
    this.settleCalls.push(command);
    return this.settleOutcome;
  }

  async steerDrone(
    command: SteerDroneCommand,
  ): Promise<TaskReadOutcome<SteerDroneResult>> {
    this.steerCalls.push(command);
    return this.steerOutcome;
  }

  async cancelDrone(
    command: CancelDroneCommand,
  ): Promise<TaskReadOutcome<CancelDroneResult>> {
    this.cancelCalls.push(command);
    return this.cancelOutcome;
  }

  async fetchSettingsOverview(): Promise<SettingsReadOutcome<SettingsOverview>> {
    return { kind: "error", error: transportError("unused", "unused") };
  }

  async sendSettingsCommand(
    _command: SettingsCommand,
  ): Promise<SettingsReadOutcome<SettingsCommandResult>> {
    return { kind: "error", error: transportError("unused", "unused") };
  }
}

function seedStore(): ViewStore {
  const store = createViewStore();
  store.getState().applySnapshot(SNAPSHOT, {
    tasks: [TASK],
    drones: [DRONE],
  });
  return store;
}

async function expectTaskError(
  action: Promise<unknown>,
  reason: TaskCommandError["reason"],
  code?: string,
): Promise<TaskCommandError> {
  try {
    await action;
  } catch (error) {
    expect(error).toBeInstanceOf(TaskCommandError);
    const taskError = error as TaskCommandError;
    expect(taskError.reason).toBe(reason);
    if (code !== undefined) {
      expect(taskError.code).toBe(code);
    }
    return taskError;
  }
  throw new Error("expected TaskCommandError");
}

describe("createTransportTaskDataSource reads", () => {
  test("fetchTaskTimeline unwraps timeline entries", async () => {
    const transport = new FakeTransport();
    const store = createViewStore();
    const dataSource = createTransportTaskDataSource(transport, store);

    const timeline = await dataSource.fetchTaskTimeline(TASK.id);

    expect(timeline).toEqual(TIMELINE);
    expect(transport.timelineCalls).toEqual([TASK.id]);
  });

  test("fetchDroneTranscript unwraps transcript entries", async () => {
    const transport = new FakeTransport();
    const store = createViewStore();
    const dataSource = createTransportTaskDataSource(transport, store);

    const transcript = await dataSource.fetchDroneTranscript(DRONE.id);

    expect(transcript).toEqual(TRANSCRIPT);
    expect(transport.transcriptCalls).toEqual([DRONE.id]);
  });

  test("fetchArtifact unwraps artifact payload", async () => {
    const transport = new FakeTransport();
    const store = createViewStore();
    const dataSource = createTransportTaskDataSource(transport, store);

    const artifact = await dataSource.fetchArtifact(ARTIFACT.artifactId);

    expect(artifact).toEqual(ARTIFACT);
    expect(artifact.bytes).toBe(ARTIFACT.bytes);
    expect(transport.artifactCalls).toEqual([ARTIFACT.artifactId]);
  });

  test("read errors become typed TaskCommandErrors with preserved message", async () => {
    const transport = new FakeTransport();
    const store = createViewStore();
    const dataSource = createTransportTaskDataSource(transport, store);
    const timelineError = transportError(
      "network_error",
      "timeline socket closed",
      { generic: true, retryable: true },
    );
    const transcriptError = transportError(
      "conflict",
      "active_drone: transcript locked while drone runs",
    );
    const artifactError = transportError("internal_error", "artifact failed", {
      generic: true,
    });
    transport.timelineOutcome = { kind: "error", error: timelineError };
    transport.transcriptOutcome = { kind: "error", error: transcriptError };
    transport.artifactOutcome = { kind: "error", error: artifactError };

    const timelineTaskError = await expectTaskError(
      dataSource.fetchTaskTimeline(TASK.id),
      "generic",
      "network_error",
    );
    expect(timelineTaskError.message).toBe(timelineError.message);

    const transcriptTaskError = await expectTaskError(
      dataSource.fetchDroneTranscript(DRONE.id),
      "active_drone",
      "conflict",
    );
    expect(transcriptTaskError.message).toBe(transcriptError.message);

    const artifactTaskError = await expectTaskError(
      dataSource.fetchArtifact(ARTIFACT.artifactId),
      "generic",
      "internal_error",
    );
    expect(artifactTaskError.message).toBe(artifactError.message);
  });
});

describe("createTransportTaskDataSource mutations", () => {
  test("settleTask sends exact command and upserts returned task", async () => {
    const transport = new FakeTransport();
    const store = seedStore();
    const dataSource = createTransportTaskDataSource(transport, store);
    const command: SettleTaskCommand = {
      type: "settle_task",
      content: { taskId: TASK.id, outcome: "done", summary: "Shipped" },
    };

    const result = await dataSource.settleTask(command);

    expect(result).toEqual({ task: SETTLED_TASK });
    expect(transport.settleCalls).toEqual([command]);
    const records = selectTaskRecords(store.getState());
    expect(records).toHaveLength(1);
    expect(records[0].status).toBe("done");
    expect(records[0].outcome).toBe("done");
    expect(records[0].summary).toBe("Shipped");
  });

  test("settleTask refusal keeps open_children reason and leaves store unchanged", async () => {
    const transport = new FakeTransport();
    const store = seedStore();
    const dataSource = createTransportTaskDataSource(transport, store);
    const before = store.getState();
    const error = transportError(
      "conflict",
      "open_children: task has unresolved children",
    );
    transport.settleOutcome = { kind: "error", error };
    const command: SettleTaskCommand = {
      type: "settle_task",
      content: { taskId: TASK.id, outcome: "dropped" },
    };

    const taskError = await expectTaskError(
      dataSource.settleTask(command),
      "open_children",
      "conflict",
    );

    expect(taskError.message).toBe(error.message);
    expect(store.getState()).toBe(before);
    expect(selectTaskRecords(store.getState())[0].status).toBe("open");
  });

  test("settleTask generic network error maps to generic", async () => {
    const transport = new FakeTransport();
    const store = seedStore();
    const dataSource = createTransportTaskDataSource(transport, store);
    const error = transportError("network_error", "hub unavailable", {
      generic: true,
      retryable: true,
    });
    transport.settleOutcome = { kind: "error", error };
    const command: SettleTaskCommand = {
      type: "settle_task",
      content: { taskId: TASK.id, outcome: "done" },
    };

    const taskError = await expectTaskError(
      dataSource.settleTask(command),
      "generic",
      "network_error",
    );
    expect(taskError.message).toBe(error.message);
    expect(selectTaskRecords(store.getState())[0].status).toBe("open");
  });

  test("steerDrone sends exact command and upserts returned drone", async () => {
    const transport = new FakeTransport();
    const store = seedStore();
    const dataSource = createTransportTaskDataSource(transport, store);
    const command: SteerDroneCommand = {
      type: "steer_drone",
      content: { droneId: DRONE.id, message: "Keep going" },
    };

    const result = await dataSource.steerDrone(command);

    expect(result).toEqual({ drone: STEERED_DRONE });
    expect(transport.steerCalls).toEqual([command]);
    const records = selectDroneRecords(store.getState());
    expect(records).toHaveLength(1);
    expect(records[0].status).toBe("running");
    expect(records[0].updatedAt).toBe(STEERED_DRONE.updatedAt);
  });

  test("steerDrone terminal refusal keeps drone_terminal reason", async () => {
    const transport = new FakeTransport();
    const store = seedStore();
    const dataSource = createTransportTaskDataSource(transport, store);
    const before = store.getState();
    const error = transportError("conflict", "drone_terminal: drone finished");
    transport.steerOutcome = { kind: "error", error };
    const command: SteerDroneCommand = {
      type: "steer_drone",
      content: { droneId: DRONE.id, message: "Hello?" },
    };

    const taskError = await expectTaskError(
      dataSource.steerDrone(command),
      "drone_terminal",
      "conflict",
    );

    expect(taskError.message).toBe(error.message);
    expect(store.getState()).toBe(before);
    expect(selectDroneRecords(store.getState())[0].status).toBe("pending");
  });

  test("cancelDrone sends exact command and upserts returned drone", async () => {
    const transport = new FakeTransport();
    const store = seedStore();
    const dataSource = createTransportTaskDataSource(transport, store);
    const command: CancelDroneCommand = {
      type: "cancel_drone",
      content: { droneId: DRONE.id },
    };

    const result = await dataSource.cancelDrone(command);

    expect(result).toEqual({ drone: CANCELLED_DRONE });
    expect(transport.cancelCalls).toEqual([command]);
    const records = selectDroneRecords(store.getState());
    expect(records).toHaveLength(1);
    expect(records[0].status).toBe("cancelled");
    expect(records[0].report).toBe("Cancelled by operator");
  });

  test("cancelDrone active_drone refusal surfaces typed reason", async () => {
    const transport = new FakeTransport();
    const store = seedStore();
    const dataSource = createTransportTaskDataSource(transport, store);
    const before = store.getState();
    const error = transportError(
      "conflict",
      "active_drone: task still has an active drone",
    );
    transport.cancelOutcome = { kind: "error", error };
    const command: CancelDroneCommand = {
      type: "cancel_drone",
      content: { droneId: DRONE.id },
    };

    const taskError = await expectTaskError(
      dataSource.cancelDrone(command),
      "active_drone",
      "conflict",
    );

    expect(taskError.message).toBe(error.message);
    expect(store.getState()).toBe(before);
    expect(selectDroneRecords(store.getState())[0].status).toBe("pending");
  });

  test("cancelDrone generic network error maps to generic", async () => {
    const transport = new FakeTransport();
    const store = seedStore();
    const dataSource = createTransportTaskDataSource(transport, store);
    const error = transportError("network_error", "connection dropped", {
      generic: true,
      retryable: true,
    });
    transport.cancelOutcome = { kind: "error", error };
    const command: CancelDroneCommand = {
      type: "cancel_drone",
      content: { droneId: DRONE.id },
    };

    const taskError = await expectTaskError(
      dataSource.cancelDrone(command),
      "generic",
      "network_error",
    );
    expect(taskError.message).toBe(error.message);
    expect(selectDroneRecords(store.getState())[0].status).toBe("pending");
  });
});
