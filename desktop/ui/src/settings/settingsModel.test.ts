import { describe, expect, test } from "bun:test";
import {
  isModelRoleDirty,
  normalizeModelRoleDraft,
  normalizePersistedModelRole,
  parseSettingsCommandResult,
  parseSettingsOverview,
  parseSettingsProjectRecord,
  parseSettingsProjectRecords,
} from "./settingsModel";
import {
  DEFAULT_MODEL_ROLES,
  type ModelRoleAssignment,
  type SettingsCommand,
  type SettingsProjectRecord,
} from "./settingsWire";

describe("parseSettingsOverview", () => {
  test("returns ordered defaults when fields are absent", () => {
    const overview = parseSettingsOverview({});

    expect(overview.modelRoles).toEqual(
      DEFAULT_MODEL_ROLES.map((assignment) => ({ ...assignment })),
    );
    expect(overview.modelRoles.map((assignment) => assignment.role)).toEqual([
      "mind",
      "drone",
      "special_circumstances",
      "sub_mind",
    ]);
    expect(overview.providers).toEqual([
      { provider: "deepseek", configured: false, verification: "unverified" },
      { provider: "zai", configured: false, verification: "unverified" },
    ]);
    expect(overview.devices).toEqual([]);
    expect(overview.relay).toEqual({ status: "unconfigured", url: null });
  });

  test("throws on non-object roots and non-array collections", () => {
    expect(() => parseSettingsOverview(null)).toThrow();
    expect(() => parseSettingsOverview([])).toThrow();
    expect(() => parseSettingsOverview({ modelRoles: {} })).toThrow();
    expect(() => parseSettingsOverview({ providers: "deepseek" })).toThrow();
    expect(() => parseSettingsOverview({ devices: {} })).toThrow();
  });

  test("orders roles, accepts aliases, and falls back on invalid role entries", () => {
    const overview = parseSettingsOverview({
      model_roles: [
        {
          role: "sub_mind",
          provider: "local_jev",
          model_id: "jev-2",
          thinking_level: null,
        },
        {
          role: "mind",
          provider: "deepseek",
          model_id: "deepseek-pro",
          thinking_level: "medium",
        },
        {
          role: "drone",
          provider: "local_jev",
          model_id: "jev-1",
          thinking_level: "low",
        },
        {
          role: "special_circumstances",
          provider: "zai",
          model_id: "glm-5",
          thinking_level: "extreme",
        },
        {
          role: "unknown_role",
          provider: "zai",
          model_id: "ignored",
          thinking_level: "low",
        },
      ],
    });

    expect(overview.modelRoles).toEqual([
      {
        role: "mind",
        provider: "deepseek",
        modelId: "deepseek-pro",
        thinkingLevel: "medium",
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
        modelId: "jev-2",
        thinkingLevel: null,
      },
    ]);
  });

  test("parses providers in order and ignores unknown or local providers", () => {
    const overview = parseSettingsOverview({
      providers: [
        { provider: "local_jev", configured: true, verification: "verified" },
        { provider: "zai", configured: true, verification: "rejected" },
        { provider: "unknown", configured: true, verification: "verified" },
        { provider: "deepseek", configured: "yes", verification: "verified" },
      ],
    });

    expect(overview.providers).toEqual([
      { provider: "deepseek", configured: false, verification: "unverified" },
      { provider: "zai", configured: true, verification: "rejected" },
    ]);
  });

  test("parses whitelisted devices and strips secrets", () => {
    const overview = parseSettingsOverview({
      devices: [
        {
          id: "device-1",
          name: "Laptop",
          device_model: "ThinkPad",
          status: "pending",
          paired_at: "2026-12-01T00:00:00.000Z",
          last_seen_at: "2026-12-02T00:00:00.000Z",
          secret: "device-secret",
          token: "device-token",
        },
        {
          id: "device-2",
          model: "Phone",
          revoked_at: "2026-12-03T00:00:00.000Z",
        },
        {
          id: "device-3",
          status: "bogus",
        },
        {
          name: "No id",
        },
        "not-an-object",
      ],
    });

    expect(overview.devices).toEqual([
      {
        id: "device-1",
        name: "Laptop",
        model: "ThinkPad",
        status: "pending",
        pairedAt: "2026-12-01T00:00:00.000Z",
        lastSeenAt: "2026-12-02T00:00:00.000Z",
        revokedAt: null,
      },
      {
        id: "device-2",
        name: "device-2",
        model: "Phone",
        status: "revoked",
        pairedAt: null,
        lastSeenAt: null,
        revokedAt: "2026-12-03T00:00:00.000Z",
      },
    ]);
    expect(JSON.stringify(overview)).not.toContain("device-secret");
    expect(JSON.stringify(overview)).not.toContain("device-token");
    expect(Object.keys(overview.devices[0] ?? {})).toEqual([
      "id",
      "name",
      "model",
      "status",
      "pairedAt",
      "lastSeenAt",
      "revokedAt",
    ]);
  });

  test("parses relay object and root aliases and strips unknown root secrets", () => {
    expect(
      parseSettingsOverview({
        relay: { status: "connected", url: "https://relay.example" },
      }).relay,
    ).toEqual({ status: "connected", url: "https://relay.example" });

    expect(
      parseSettingsOverview({
        relay_status: "connecting",
        relay_url: "https://relay.example/ws",
      }).relay,
    ).toEqual({ status: "connecting", url: "https://relay.example/ws" });

    const overview = parseSettingsOverview({
      relay: { status: "nonsense", url: 42 },
      secret: "top-secret",
    });
    expect(overview.relay).toEqual({ status: "unconfigured", url: null });
    expect(JSON.stringify(overview)).not.toContain("top-secret");
    expect(Object.keys(overview)).toEqual([
      "modelRoles",
      "providers",
      "devices",
      "relay",
    ]);
  });
});

describe("parseSettingsProjectRecord", () => {
  test("parses standard and personal projects with defaults and aliases", () => {
    const personal = parseSettingsProjectRecord({
      id: "proj-personal",
      key: "HOME",
      name: "Home",
      kind: "personal",
      autonomy: "open-pr",
      default_repo_name: "home-repo",
      curved_project_key: "HOME",
      secret: "hidden",
    });
    expect(personal).toEqual({
      id: "proj-personal",
      key: "HOME",
      name: "Home",
      kind: "personal",
      autonomy: "local-merge",
      defaultRepoName: "home-repo",
      curvedProjectKey: "HOME",
      personal: true,
    });
    expect(JSON.stringify(personal)).not.toContain("hidden");

    expect(
      parseSettingsProjectRecord({ id: "PERSONAL", name: "Mine" }),
    ).toEqual({
      id: "PERSONAL",
      key: "PERSONAL",
      name: "Mine",
      kind: "personal",
      autonomy: "local-merge",
      defaultRepoName: null,
      curvedProjectKey: null,
      personal: true,
    });

    expect(
      parseSettingsProjectRecord({
        id: "proj-2",
        key: "CORE",
        name: "Core",
        type: "standard",
        autonomy: "ask",
        defaultRepo: { name: "core-repo" },
        curved: { project_key: "COREKEY" },
      }),
    ).toEqual({
      id: "proj-2",
      key: "CORE",
      name: "Core",
      kind: "standard",
      autonomy: "ask",
      defaultRepoName: "core-repo",
      curvedProjectKey: "COREKEY",
      personal: false,
    });

    expect(parseSettingsProjectRecord({ id: "proj-3" })).toEqual({
      id: "proj-3",
      key: "proj-3",
      name: "proj-3",
      kind: "standard",
      autonomy: "open-pr",
      defaultRepoName: null,
      curvedProjectKey: null,
      personal: false,
    });
  });

  test("returns null for invalid records and skips them in lists", () => {
    expect(parseSettingsProjectRecord(null)).toBeNull();
    expect(parseSettingsProjectRecord({ id: "" })).toBeNull();
    expect(parseSettingsProjectRecord("project")).toBeNull();

    const records: SettingsProjectRecord[] = parseSettingsProjectRecords([
      { id: "one", name: "One" },
      null,
      { id: "" },
      { id: "two", key: "PERSONAL", name: "Two" },
    ]);
    expect(records.map((record) => record.id)).toEqual(["one", "two"]);
    expect(records[1]?.personal).toBe(true);
  });
});

describe("parseSettingsCommandResult", () => {
  test("validates set_model_role results including role and field aliases", () => {
    const command: SettingsCommand = {
      type: "set_model_role",
      content: {
        role: "mind",
        provider: "deepseek",
        modelId: "deepseek-v4-flash",
        thinkingLevel: "high",
      },
    };
    const result = parseSettingsCommandResult(command, {
      type: "model_role_set",
      content: {
        role: "mind",
        provider: "deepseek",
        model_id: "deepseek-pro",
        thinking_level: "low",
        secret: "model-secret",
      },
    });
    expect(result).toEqual({
      type: "model_role_set",
      content: {
        role: "mind",
        provider: "deepseek",
        modelId: "deepseek-pro",
        thinkingLevel: "low",
      },
    });
    expect(JSON.stringify(result)).not.toContain("model-secret");

    expect(() =>
      parseSettingsCommandResult(command, {
        type: "model_role_set",
        content: {
          role: "drone",
          provider: "deepseek",
          modelId: "deepseek-v4-flash",
          thinkingLevel: "high",
        },
      }),
    ).toThrow();
    expect(() =>
      parseSettingsCommandResult(command, {
        type: "model_role_set",
        content: {
          role: "mind",
          provider: "local_jev",
          modelId: "jev-1",
          thinkingLevel: "high",
        },
      }),
    ).toThrow();
  });

  test("validates provider_sign_in results and strips secrets", () => {
    const command: SettingsCommand = {
      type: "provider_sign_in",
      content: { provider: "zai" },
    };
    const result = parseSettingsCommandResult(command, {
      type: "provider_sign_in_started",
      content: {
        provider: "zai",
        verification: "verified",
        authUrl: "https://auth.example/signin",
        apiKey: "provider-secret",
      },
    });
    expect(result).toEqual({
      type: "provider_sign_in_started",
      content: {
        provider: "zai",
        verification: "verified",
        authUrl: "https://auth.example/signin",
      },
    });
    expect(JSON.stringify(result)).not.toContain("provider-secret");

    expect(
      parseSettingsCommandResult(command, {
        type: "provider_sign_in_started",
        content: { provider: "zai" },
      }),
    ).toEqual({
      type: "provider_sign_in_started",
      content: { provider: "zai", verification: null, authUrl: null },
    });

    expect(() =>
      parseSettingsCommandResult(command, {
        type: "provider_sign_in_started",
        content: { provider: "deepseek" },
      }),
    ).toThrow();
    expect(() =>
      parseSettingsCommandResult(command, {
        type: "provider_sign_in_started",
        content: { provider: "zai", authUrl: "javascript:alert(1)" },
      }),
    ).toThrow();
    expect(() =>
      parseSettingsCommandResult(command, {
        type: "provider_sign_in_started",
        content: { provider: "zai", verification: "bogus" },
      }),
    ).toThrow();
  });

  test("validates device pairing start and response results", () => {
    const start: SettingsCommand = {
      type: "start_device_pairing",
      content: {},
    };
    expect(
      parseSettingsCommandResult(start, {
        type: "device_pairing_started",
        content: {
          link: "tessik://pair?code=abc",
          expiresAt: "2026-12-21T00:05:00.000Z",
        },
      }),
    ).toEqual({
      type: "device_pairing_started",
      content: {
        link: "tessik://pair?code=abc",
        expiresAt: "2026-12-21T00:05:00.000Z",
      },
    });
    expect(() =>
      parseSettingsCommandResult(start, {
        type: "device_pairing_started",
        content: { link: "https://not-pair", expiresAt: "soon" },
      }),
    ).toThrow();
    expect(() =>
      parseSettingsCommandResult(start, {
        type: "device_pairing_started",
        content: { link: "tessik://pair?code=abc" },
      }),
    ).toThrow();

    const respond: SettingsCommand = {
      type: "respond_device_pairing",
      content: { pairingId: "pair-1", approve: true },
    };
    expect(
      parseSettingsCommandResult(respond, {
        type: "device_pairing_resolved",
        content: { pairingId: "pair-1", approved: true },
      }),
    ).toEqual({
      type: "device_pairing_resolved",
      content: { pairingId: "pair-1", approved: true },
    });
    expect(() =>
      parseSettingsCommandResult(respond, {
        type: "device_pairing_resolved",
        content: { pairingId: "pair-2", approved: true },
      }),
    ).toThrow();
    expect(() =>
      parseSettingsCommandResult(respond, {
        type: "device_pairing_resolved",
        content: { pairingId: "pair-1", approved: false },
      }),
    ).toThrow();
  });

  test("validates device revocation and project update results", () => {
    const revoke: SettingsCommand = {
      type: "revoke_device",
      content: { deviceId: "device-1" },
    };
    expect(
      parseSettingsCommandResult(revoke, {
        type: "device_revoked",
        content: { deviceId: "device-1" },
      }),
    ).toEqual({ type: "device_revoked", content: { deviceId: "device-1" } });
    expect(() =>
      parseSettingsCommandResult(revoke, {
        type: "device_revoked",
        content: { deviceId: "device-2" },
      }),
    ).toThrow();

    const update: SettingsCommand = {
      type: "update_project",
      content: { projectId: "proj-1", name: "New name", autonomy: "ask" },
    };
    const updated = parseSettingsCommandResult(update, {
      type: "project_updated",
      content: {
        project: {
          id: "proj-1",
          key: "CORE",
          name: "New name",
          autonomy: "ask",
          apiKey: "project-secret",
        },
      },
    });
    expect(updated).toEqual({
      type: "project_updated",
      content: {
        project: {
          id: "proj-1",
          key: "CORE",
          name: "New name",
          kind: "standard",
          autonomy: "ask",
          defaultRepoName: null,
          curvedProjectKey: null,
          personal: false,
        },
      },
    });
    expect(JSON.stringify(updated)).not.toContain("project-secret");
    expect(() =>
      parseSettingsCommandResult(update, {
        type: "project_updated",
        content: { project: { id: "proj-2", name: "Other" } },
      }),
    ).toThrow();
    expect(() =>
      parseSettingsCommandResult(update, {
        type: "project_updated",
        content: { project: { name: "No id" } },
      }),
    ).toThrow();
  });

  test("validates erase results and rejects malformed result envelopes", () => {
    const erase: SettingsCommand = {
      type: "erase_all_data",
      content: {},
    };
    expect(
      parseSettingsCommandResult(erase, {
        type: "data_erased",
        content: { extra: "discarded" },
      }),
    ).toEqual({ type: "data_erased", content: {} });

    expect(() => parseSettingsCommandResult(erase, null)).toThrow();
    expect(() =>
      parseSettingsCommandResult(erase, { type: "data_erased", content: null }),
    ).toThrow();
    expect(() =>
      parseSettingsCommandResult(erase, {
        type: "model_role_set",
        content: {},
      }),
    ).toThrow();
    expect(() =>
      parseSettingsCommandResult(erase, {
        type: "data_erased",
        content: [],
      }),
    ).toThrow();
  });
});

describe("model role normalization and dirty state", () => {
  const mind: ModelRoleAssignment = {
    role: "mind",
    provider: "deepseek",
    modelId: "deepseek-v4-flash",
    thinkingLevel: "high",
  };
  const drone: ModelRoleAssignment = {
    role: "drone",
    provider: "deepseek",
    modelId: "deepseek-v4-flash",
    thinkingLevel: "medium",
  };
  const special: ModelRoleAssignment = {
    role: "special_circumstances",
    provider: "zai",
    modelId: "glm-5.3-flashx",
    thinkingLevel: "high",
  };
  const subMind: ModelRoleAssignment = {
    role: "sub_mind",
    provider: "local_jev",
    modelId: "jev-1.14",
    thinkingLevel: null,
  };

  test("normalizes persisted assignments for every role", () => {
    expect(normalizePersistedModelRole(mind)).toEqual({
      provider: "deepseek",
      modelId: "deepseek-v4-flash",
      thinkingLevel: "high",
    });
    expect(normalizePersistedModelRole(drone)).toEqual({
      provider: "deepseek",
      modelId: "deepseek-v4-flash",
      thinkingLevel: "medium",
    });
    expect(normalizePersistedModelRole(special)).toEqual({
      provider: "zai",
      modelId: "glm-5.3-flashx",
      thinkingLevel: "high",
    });
    expect(normalizePersistedModelRole(subMind)).toEqual({
      provider: "local_jev",
      modelId: "jev-1.14",
      thinkingLevel: null,
    });
  });

  test("trims model ids and defaults absent thinking to high", () => {
    expect(
      normalizeModelRoleDraft("mind", "deepseek", "  deepseek-v4-flash  ", null),
    ).toEqual({
      provider: "deepseek",
      modelId: "deepseek-v4-flash",
      thinkingLevel: "high",
    });
    expect(
      normalizeModelRoleDraft("sub_mind", "deepseek", "  jev-1.14  ", "low"),
    ).toEqual({
      provider: "local_jev",
      modelId: "jev-1.14",
      thinkingLevel: null,
    });
  });

  test("dirty helper returns false for normalized-equal values", () => {
    expect(
      isModelRoleDirty(
        {
          role: "mind",
          provider: "deepseek",
          modelId: "  deepseek-v4-flash  ",
          thinkingLevel: "high",
        },
        mind,
      ),
    ).toBe(false);
    expect(
      isModelRoleDirty(
        {
          role: "mind",
          provider: "deepseek",
          modelId: "deepseek-v4-flash",
          thinkingLevel: null,
        },
        mind,
      ),
    ).toBe(false);
    expect(
      isModelRoleDirty(
        {
          role: "special_circumstances",
          provider: "zai",
          modelId: "glm-5.3-flashx",
          thinkingLevel: "high",
        },
        special,
      ),
    ).toBe(false);
  });

  test("dirty helper returns true for provider, model, and thinking deltas", () => {
    expect(
      isModelRoleDirty(
        {
          role: "mind",
          provider: "zai",
          modelId: "deepseek-v4-flash",
          thinkingLevel: "high",
        },
        mind,
      ),
    ).toBe(true);
    expect(
      isModelRoleDirty(
        {
          role: "drone",
          provider: "deepseek",
          modelId: "deepseek-v4",
          thinkingLevel: "medium",
        },
        drone,
      ),
    ).toBe(true);
    expect(
      isModelRoleDirty(
        {
          role: "mind",
          provider: "deepseek",
          modelId: "deepseek-v4-flash",
          thinkingLevel: "low",
        },
        mind,
      ),
    ).toBe(true);
  });

  test("Sub-Mind ignores draft provider and thinking but not model changes", () => {
    expect(
      isModelRoleDirty(
        {
          role: "sub_mind",
          provider: "deepseek",
          modelId: "  jev-1.14  ",
          thinkingLevel: "high",
        },
        subMind,
      ),
    ).toBe(false);
    expect(
      isModelRoleDirty(
        {
          role: "sub_mind",
          provider: "local_jev",
          modelId: "jev-2",
          thinkingLevel: null,
        },
        subMind,
      ),
    ).toBe(true);
  });
});
