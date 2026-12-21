import { describe, expect, test } from "bun:test";
import type { Command, Snapshot } from "../contract/generated";
import type { CommandOutcome } from "../transport/hubTransport";
import { createViewStore } from "../view/viewStore";
import type { ViewErrorInfo, ViewStore } from "../view/viewStore";
import { createTransportSettingsDataSource } from "./settingsDataSource";
import {
  type DevicePairingInvite,
  type ModelRoleAssignment,
  type ProviderSignInResult,
  type SettingsCommand,
  type SettingsCommandResult,
  type SettingsOverview,
  type SettingsProjectRecord,
  type SettingsReadOutcome,
} from "./settingsWire";

const ERROR: ViewErrorInfo = {
  code: "forbidden",
  message: "settings request failed",
  retryable: false,
  generic: false,
};

const OVERVIEW: SettingsOverview = {
  modelRoles: [
    {
      role: "mind",
      provider: "deepseek",
      modelId: "deepseek-v4-flash",
      thinkingLevel: "high",
    },
    {
      role: "drone",
      provider: "deepseek",
      modelId: "deepseek-v4-flash",
      thinkingLevel: "high",
    },
    {
      role: "special_circumstances",
      provider: "zai",
      modelId: "glm-5.3-flashx",
      thinkingLevel: "high",
    },
    {
      role: "sub_mind",
      provider: "local_jev",
      modelId: "jev-1.14",
      thinkingLevel: null,
    },
  ],
  providers: [
    { provider: "deepseek", configured: true, verification: "verified" },
    { provider: "zai", configured: false, verification: "unverified" },
  ],
  devices: [],
  relay: { status: "connected", url: "https://relay.example" },
};

const ASSIGNMENT: ModelRoleAssignment = {
  role: "mind",
  provider: "deepseek",
  modelId: "deepseek-v4-flash",
  thinkingLevel: "high",
};

const INVITE: DevicePairingInvite = {
  link: "tessik://pair?code=abc",
  expiresAt: "2026-12-21T00:05:00.000Z",
};

const PROJECT: SettingsProjectRecord = {
  id: "proj-1",
  key: "CORE",
  name: "Updated",
  kind: "standard",
  autonomy: "ask",
  defaultRepoName: "core-repo",
  curvedProjectKey: "CORE",
  personal: false,
};

class FakeTransport {
  overviewOutcome: SettingsReadOutcome<SettingsOverview> = {
    kind: "ok",
    value: OVERVIEW,
  };
  settingsOutcome: SettingsReadOutcome<SettingsCommandResult> = {
    kind: "error",
    error: ERROR,
  };
  commandOutcome: CommandOutcome = {
    kind: "error",
    error: ERROR,
  };
  settingsCommands: SettingsCommand[] = [];
  commands: Command[] = [];

  async fetchSettingsOverview(): Promise<SettingsReadOutcome<SettingsOverview>> {
    return this.overviewOutcome;
  }

  async sendSettingsCommand(
    command: SettingsCommand,
  ): Promise<SettingsReadOutcome<SettingsCommandResult>> {
    this.settingsCommands.push(command);
    return this.settingsOutcome;
  }

  async sendCommand(command: Command): Promise<CommandOutcome> {
    this.commands.push(command);
    return this.commandOutcome;
  }
}

function seedStore(): ViewStore {
  const store = createViewStore();
  const snapshot = {
    protocolVersion: "1.0",
    recordId: "0190d8f0-0000-7000-8000-000000003001",
    seq: 3,
    hubName: "Old name",
    projects: [
      {
        id: "proj-1",
        key: "CORE",
        name: "Old",
        autonomy: "open-pr",
        defaultRepoName: "core-repo",
        extra: "keep",
      },
    ],
    tasks: [],
    drones: [],
    sessions: [],
    cards: [],
    settings: { hubName: "Old name" },
    devices: [],
    standingDirections: [],
  } as unknown as Snapshot;
  store.getState().applySnapshot(snapshot);
  return store;
}

describe("createTransportSettingsDataSource reads and hub name", () => {
  test("fetchOverview returns transport value and throws error outcomes", async () => {
    const transport = new FakeTransport();
    const store = seedStore();
    const dataSource = createTransportSettingsDataSource(transport, store);

    expect(await dataSource.fetchOverview()).toEqual(OVERVIEW);

    transport.overviewOutcome = { kind: "error", error: ERROR };
    await expect(dataSource.fetchOverview()).rejects.toThrow(ERROR.message);
  });

  test("setHubName trims, posts set_hub_name, and updates the store", async () => {
    const transport = new FakeTransport();
    const store = seedStore();
    const dataSource = createTransportSettingsDataSource(transport, store);
    transport.commandOutcome = {
      kind: "result",
      commandId: "cmd-1",
      result: {
        type: "hub_name_set",
        content: { hubName: "Workshop" },
      },
    };

    const name = await dataSource.setHubName("  Workshop  ");

    expect(name).toBe("Workshop");
    expect(transport.commands).toEqual([
      { type: "set_hub_name", content: { hubName: "Workshop" } },
    ]);
    expect(store.getState().hubName).toBe("Workshop");
    expect(store.getState().snapshot?.hubName).toBe("Workshop");
    expect(store.getState().snapshot?.settings.hubName).toBe("Workshop");
    expect(store.getState().seq).toBe(3);
  });

  test("setHubName rejects empty names, error outcomes, and malformed results", async () => {
    const transport = new FakeTransport();
    const store = seedStore();
    const dataSource = createTransportSettingsDataSource(transport, store);

    await expect(dataSource.setHubName("   ")).rejects.toThrow();
    expect(transport.commands).toHaveLength(0);

    await expect(dataSource.setHubName("Workshop")).rejects.toThrow(
      ERROR.message,
    );

    transport.commandOutcome = {
      kind: "result",
      commandId: "cmd-1",
      result: {
        type: "card_withdrawn",
        content: { cardId: "card-1" },
      },
    };
    await expect(dataSource.setHubName("Workshop")).rejects.toThrow();

    transport.commandOutcome = {
      kind: "result",
      commandId: "cmd-1",
      result: {
        type: "hub_name_set",
        content: { hubName: "" },
      },
    };
    await expect(dataSource.setHubName("Workshop")).rejects.toThrow();
    expect(store.getState().hubName).toBe("Old name");
  });
});

describe("createTransportSettingsDataSource settings commands", () => {
  test("setModelRole sends the assignment and returns the validated result", async () => {
    const transport = new FakeTransport();
    const store = seedStore();
    const dataSource = createTransportSettingsDataSource(transport, store);
    transport.settingsOutcome = {
      kind: "ok",
      value: { type: "model_role_set", content: ASSIGNMENT },
    };

    const result = await dataSource.setModelRole(ASSIGNMENT);

    expect(result).toEqual(ASSIGNMENT);
    expect(transport.settingsCommands).toEqual([
      { type: "set_model_role", content: ASSIGNMENT },
    ]);

    transport.settingsOutcome = {
      kind: "error",
      error: ERROR,
    };
    await expect(dataSource.setModelRole(ASSIGNMENT)).rejects.toThrow(
      ERROR.message,
    );

    transport.settingsOutcome = {
      kind: "ok",
      value: {
        type: "device_revoked",
        content: { deviceId: "device-1" },
      },
    };
    await expect(dataSource.setModelRole(ASSIGNMENT)).rejects.toThrow();
  });

  test("provider sign-in, device pairing, revocation, and erase send commands", async () => {
    const transport = new FakeTransport();
    const store = seedStore();
    const dataSource = createTransportSettingsDataSource(transport, store);

    const signIn: ProviderSignInResult = {
      provider: "zai",
      verification: "verified",
      authUrl: "https://auth.example/signin",
    };
    transport.settingsOutcome = {
      kind: "ok",
      value: {
        type: "provider_sign_in_started",
        content: signIn,
      },
    };
    expect(await dataSource.startProviderSignIn("zai")).toEqual(signIn);

    transport.settingsOutcome = {
      kind: "ok",
      value: {
        type: "device_pairing_started",
        content: INVITE,
      },
    };
    expect(await dataSource.startDevicePairing()).toEqual(INVITE);

    transport.settingsOutcome = {
      kind: "ok",
      value: {
        type: "device_pairing_resolved",
        content: { pairingId: "pair-1", approved: true },
      },
    };
    await expect(
      dataSource.respondToPairing("pair-1", true),
    ).resolves.toBeUndefined();

    transport.settingsOutcome = {
      kind: "ok",
      value: {
        type: "device_revoked",
        content: { deviceId: "device-1" },
      },
    };
    await expect(dataSource.revokeDevice("device-1")).resolves.toBeUndefined();

    transport.settingsOutcome = {
      kind: "ok",
      value: { type: "data_erased", content: {} },
    };
    await expect(dataSource.eraseAllData()).resolves.toBeUndefined();

    expect(transport.settingsCommands).toEqual([
      { type: "provider_sign_in", content: { provider: "zai" } },
      { type: "start_device_pairing", content: {} },
      {
        type: "respond_device_pairing",
        content: { pairingId: "pair-1", approve: true },
      },
      { type: "revoke_device", content: { deviceId: "device-1" } },
      { type: "erase_all_data", content: {} },
    ]);
  });

  test("updateProject trims the name, returns the parsed project, and updates the store", async () => {
    const transport = new FakeTransport();
    const store = seedStore();
    const dataSource = createTransportSettingsDataSource(transport, store);
    transport.settingsOutcome = {
      kind: "ok",
      value: {
        type: "project_updated",
        content: {
          project: {
            ...PROJECT,
            apiKey: "project-secret",
          },
        },
      },
    };

    const result = await dataSource.updateProject({
      projectId: "proj-1",
      name: "  Updated  ",
      autonomy: "ask",
    });

    expect(result).toEqual(PROJECT);
    expect(JSON.stringify(result)).not.toContain("project-secret");
    expect(transport.settingsCommands).toEqual([
      {
        type: "update_project",
        content: { projectId: "proj-1", name: "Updated", autonomy: "ask" },
      },
    ]);

    const state = store.getState();
    expect(state.projects[0]).toMatchObject({
      id: "proj-1",
      name: "Updated",
      autonomy: "ask",
      extra: "keep",
    });
    expect(state.snapshot?.projects[0]).toMatchObject({
      id: "proj-1",
      name: "Updated",
      autonomy: "ask",
      extra: "keep",
    });
    expect(state.seq).toBe(3);
  });

  test("updateProject rejects empty names, invalid projects, and error outcomes", async () => {
    const transport = new FakeTransport();
    const store = seedStore();
    const dataSource = createTransportSettingsDataSource(transport, store);

    await expect(
      dataSource.updateProject({
        projectId: "proj-1",
        name: "   ",
        autonomy: "ask",
      }),
    ).rejects.toThrow();
    expect(transport.settingsCommands).toHaveLength(0);

    await expect(
      dataSource.updateProject({
        projectId: "proj-1",
        name: "Updated",
        autonomy: "ask",
      }),
    ).rejects.toThrow("settings request failed");

    transport.settingsOutcome = {
      kind: "ok",
      value: {
        type: "project_updated",
        content: { project: { name: "No id" } },
      },
    };
    await expect(
      dataSource.updateProject({
        projectId: "proj-1",
        name: "Updated",
        autonomy: "ask",
      }),
    ).rejects.toThrow();
  });
});
