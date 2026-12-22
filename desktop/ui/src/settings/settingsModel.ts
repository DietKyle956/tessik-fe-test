import {
  CHAT_PROVIDERS,
  DEFAULT_MODEL_ROLES,
  DEVICE_STATUSES,
  MODEL_ROLES,
  PROJECT_AUTONOMIES,
  PROVIDERS,
  RELAY_STATUSES,
  THINKING_LEVELS,
  VERIFICATION_STATES,
  type ChatProviderId,
  type DeviceRecord,
  type DeviceStatus,
  type ModelRole,
  type ModelRoleAssignment,
  type ProjectAutonomy,
  type ProjectKind,
  type ProviderId,
  type ProviderStatusRow,
  type RelayStatus,
  type RelayStatusValue,
  type SettingsCommand,
  type SettingsCommandResult,
  type SettingsOverview,
  type SettingsProjectRecord,
  type ThinkingLevel,
  type VerificationState,
} from "./settingsWire";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pickField(
  raw: Record<string, unknown>,
  camel: string,
  snake: string,
): unknown {
  const camelValue = raw[camel];
  if (camelValue !== undefined) {
    return camelValue;
  }
  return raw[snake];
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function isModelRole(value: unknown): value is ModelRole {
  return (
    typeof value === "string" &&
    (MODEL_ROLES as readonly string[]).includes(value)
  );
}

function isChatProviderId(value: unknown): value is ChatProviderId {
  return (
    typeof value === "string" &&
    (CHAT_PROVIDERS as readonly string[]).includes(value)
  );
}

function isProviderId(value: unknown): value is ProviderId {
  return (
    typeof value === "string" &&
    (PROVIDERS as readonly string[]).includes(value)
  );
}

function isProviderAllowedForRole(
  role: ModelRole,
  provider: ProviderId,
): boolean {
  if (role === "sub_mind") {
    return provider === "local_jev";
  }
  return provider === "deepseek" || provider === "zai";
}

function isThinkingLevel(value: unknown): value is ThinkingLevel {
  return (
    typeof value === "string" &&
    (THINKING_LEVELS as readonly string[]).includes(value)
  );
}

function isVerificationState(value: unknown): value is VerificationState {
  return (
    typeof value === "string" &&
    (VERIFICATION_STATES as readonly string[]).includes(value)
  );
}

function isProjectAutonomy(value: unknown): value is ProjectAutonomy {
  return (
    typeof value === "string" &&
    (PROJECT_AUTONOMIES as readonly string[]).includes(value)
  );
}

function isDeviceStatus(value: unknown): value is DeviceStatus {
  return (
    typeof value === "string" &&
    (DEVICE_STATUSES as readonly string[]).includes(value)
  );
}

function isRelayStatusValue(value: unknown): value is RelayStatusValue {
  return (
    typeof value === "string" &&
    (RELAY_STATUSES as readonly string[]).includes(value)
  );
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function defaultModelRole(role: ModelRole): ModelRoleAssignment {
  const found = DEFAULT_MODEL_ROLES.find((entry) => entry.role === role);
  if (found === undefined) {
    throw new Error(`missing default model role: ${role}`);
  }
  return { ...found };
}

function parseModelRoleAssignment(
  input: unknown,
  expectedRole?: ModelRole,
): ModelRoleAssignment | null {
  if (!isPlainObject(input)) {
    return null;
  }
  const rawRole = input.role;
  if (!isModelRole(rawRole)) {
    return null;
  }
  if (expectedRole !== undefined && rawRole !== expectedRole) {
    return null;
  }
  const rawProvider = input.provider;
  if (!isProviderId(rawProvider)) {
    return null;
  }
  if (!isProviderAllowedForRole(rawRole, rawProvider)) {
    return null;
  }
  const rawModelId = pickField(input, "modelId", "model_id");
  const modelId = nonEmptyString(rawModelId);
  if (modelId === null) {
    return null;
  }
  const rawThinking = pickField(input, "thinkingLevel", "thinking_level");
  let thinkingLevel: ThinkingLevel | null;
  if (rawThinking === null) {
    thinkingLevel = null;
  } else if (isThinkingLevel(rawThinking)) {
    thinkingLevel = rawThinking;
  } else {
    return null;
  }
  return {
    role: rawRole,
    provider: rawProvider,
    modelId,
    thinkingLevel,
  };
}

export interface NormalizedModelRoleDraft {
  provider: ProviderId;
  modelId: string;
  thinkingLevel: ThinkingLevel | null;
}

export interface ModelRoleDraft {
  role: ModelRole;
  provider: ProviderId;
  modelId: string;
  thinkingLevel: ThinkingLevel | null;
}

export function normalizeModelRoleDraft(
  role: ModelRole,
  provider: ProviderId,
  modelId: string,
  thinkingLevel: ThinkingLevel | null,
): NormalizedModelRoleDraft {
  if (role === "sub_mind") {
    return {
      provider: "local_jev",
      modelId: modelId.trim(),
      thinkingLevel: null,
    };
  }
  return {
    provider,
    modelId: modelId.trim(),
    thinkingLevel: thinkingLevel ?? "high",
  };
}

export function normalizePersistedModelRole(
  assignment: ModelRoleAssignment,
): NormalizedModelRoleDraft {
  return normalizeModelRoleDraft(
    assignment.role,
    assignment.provider,
    assignment.modelId,
    assignment.thinkingLevel,
  );
}

export function isModelRoleDirty(
  draft: ModelRoleDraft,
  assignment: ModelRoleAssignment,
): boolean {
  const current = normalizeModelRoleDraft(
    draft.role,
    draft.provider,
    draft.modelId,
    draft.thinkingLevel,
  );
  const baseline = normalizePersistedModelRole(assignment);
  return (
    current.provider !== baseline.provider ||
    current.modelId !== baseline.modelId ||
    current.thinkingLevel !== baseline.thinkingLevel
  );
}

function parseOverviewModelRoles(value: unknown): ModelRoleAssignment[] {
  if (value === undefined) {
    return MODEL_ROLES.map((role) => defaultModelRole(role));
  }
  const entries = value as readonly unknown[];
  return MODEL_ROLES.map((role) => {
    for (const entry of entries) {
      if (!isPlainObject(entry)) {
        continue;
      }
      if (entry.role !== role) {
        continue;
      }
      const parsed = parseModelRoleAssignment(entry, role);
      if (parsed !== null) {
        return parsed;
      }
    }
    return defaultModelRole(role);
  });
}

function parseProviderStatusRow(input: unknown): ProviderStatusRow | null {
  if (!isPlainObject(input)) {
    return null;
  }
  const provider = input.provider;
  if (!isChatProviderId(provider)) {
    return null;
  }
  let configured = false;
  if (input.configured !== undefined) {
    if (typeof input.configured !== "boolean") {
      return null;
    }
    configured = input.configured;
  }
  let verification: VerificationState = "unverified";
  if (input.verification !== undefined && input.verification !== null) {
    if (!isVerificationState(input.verification)) {
      return null;
    }
    verification = input.verification;
  }
  return { provider, configured, verification };
}

function defaultProviderRow(provider: ChatProviderId): ProviderStatusRow {
  return { provider, configured: false, verification: "unverified" };
}

function parseOverviewProviders(value: unknown): ProviderStatusRow[] {
  if (value === undefined) {
    return CHAT_PROVIDERS.map((provider) => defaultProviderRow(provider));
  }
  const entries = value as readonly unknown[];
  return CHAT_PROVIDERS.map((provider) => {
    for (const entry of entries) {
      if (!isPlainObject(entry)) {
        continue;
      }
      if (entry.provider !== provider) {
        continue;
      }
      const parsed = parseProviderStatusRow(entry);
      if (parsed !== null) {
        return parsed;
      }
    }
    return defaultProviderRow(provider);
  });
}

function parseDeviceRecord(input: unknown): DeviceRecord | null {
  if (!isPlainObject(input)) {
    return null;
  }
  const id = nonEmptyString(input.id);
  if (id === null) {
    return null;
  }
  const name = nonEmptyString(input.name) ?? id;
  const model =
    nonEmptyString(input.model) ??
    nonEmptyString(pickField(input, "deviceModel", "device_model"));
  const pairedAt = nonEmptyString(pickField(input, "pairedAt", "paired_at"));
  const lastSeenAt = nonEmptyString(
    pickField(input, "lastSeenAt", "last_seen_at"),
  );
  const revokedAt = nonEmptyString(pickField(input, "revokedAt", "revoked_at"));
  let status: DeviceStatus;
  if (revokedAt !== null) {
    status = "revoked";
  } else if (input.status === undefined || input.status === null) {
    status = "paired";
  } else if (isDeviceStatus(input.status)) {
    status = input.status;
  } else {
    return null;
  }
  return {
    id,
    name,
    model,
    status,
    pairedAt,
    lastSeenAt,
    revokedAt,
  };
}

function parseOverviewDevices(value: unknown): DeviceRecord[] {
  if (value === undefined) {
    return [];
  }
  const devices: DeviceRecord[] = [];
  for (const entry of value as readonly unknown[]) {
    const parsed = parseDeviceRecord(entry);
    if (parsed !== null) {
      devices.push(parsed);
    }
  }
  return devices;
}

function parseOverviewRelay(root: Record<string, unknown>): RelayStatus {
  const relayObject = isPlainObject(root.relay) ? root.relay : null;
  const rawStatus =
    relayObject !== null && relayObject.status !== undefined
      ? relayObject.status
      : pickField(root, "relayStatus", "relay_status");
  const status: RelayStatusValue = isRelayStatusValue(rawStatus)
    ? rawStatus
    : "unconfigured";
  const rawUrl =
    relayObject !== null && relayObject.url !== undefined
      ? relayObject.url
      : pickField(root, "relayUrl", "relay_url");
  return { status, url: nonEmptyString(rawUrl) };
}

export function parseSettingsProjectRecord(
  input: unknown,
): SettingsProjectRecord | null {
  if (!isPlainObject(input)) {
    return null;
  }
  const id = nonEmptyString(input.id);
  if (id === null) {
    return null;
  }
  const key = nonEmptyString(input.key) ?? id;
  const name = nonEmptyString(input.name) ?? key;
  const rawKind =
    input.kind !== undefined
      ? input.kind
      : input.type !== undefined
        ? input.type
        : pickField(input, "projectKind", "project_kind");
  const isPersonal =
    rawKind === "personal" || key === "PERSONAL" || id === "PERSONAL";
  const kind: ProjectKind = isPersonal ? "personal" : "standard";
  let autonomy: ProjectAutonomy;
  if (isPersonal) {
    autonomy = "local-merge";
  } else {
    const rawAutonomy =
      input.autonomy !== undefined
        ? input.autonomy
        : pickField(input, "projectAutonomy", "project_autonomy");
    autonomy = isProjectAutonomy(rawAutonomy) ? rawAutonomy : "open-pr";
  }
  const defaultRepo = isPlainObject(input.defaultRepo)
    ? input.defaultRepo
    : null;
  const defaultRepoSnake = isPlainObject(input.default_repo)
    ? input.default_repo
    : null;
  const repo = isPlainObject(input.repo) ? input.repo : null;
  const defaultRepoName =
    nonEmptyString(pickField(input, "defaultRepoName", "default_repo_name")) ??
    nonEmptyString(defaultRepo?.name) ??
    nonEmptyString(defaultRepoSnake?.name) ??
    nonEmptyString(repo?.name);
  const curved = isPlainObject(input.curved) ? input.curved : null;
  const curvedProjectKey =
    nonEmptyString(pickField(input, "curvedProjectKey", "curved_project_key")) ??
    (curved !== null
      ? nonEmptyString(pickField(curved, "projectKey", "project_key"))
      : null);
  return {
    id,
    key,
    name,
    kind,
    autonomy,
    defaultRepoName,
    curvedProjectKey,
    personal: kind === "personal",
  };
}

export function parseSettingsProjectRecords(
  projects: readonly unknown[],
): SettingsProjectRecord[] {
  const records: SettingsProjectRecord[] = [];
  for (const project of projects) {
    const parsed = parseSettingsProjectRecord(project);
    if (parsed !== null) {
      records.push(parsed);
    }
  }
  return records;
}

export function parseSettingsOverview(input: unknown): SettingsOverview {
  if (!isPlainObject(input)) {
    throw new Error("settings overview must be an object");
  }
  const rawModelRoles = pickField(input, "modelRoles", "model_roles");
  if (rawModelRoles !== undefined && !Array.isArray(rawModelRoles)) {
    throw new Error("model roles must be an array");
  }
  const providersValue = input.providers;
  if (providersValue !== undefined && !Array.isArray(providersValue)) {
    throw new Error("providers must be an array");
  }
  const rawDevices = input.devices;
  if (rawDevices !== undefined && !Array.isArray(rawDevices)) {
    throw new Error("devices must be an array");
  }
  return {
    modelRoles: parseOverviewModelRoles(rawModelRoles),
    providers: parseOverviewProviders(providersValue),
    devices: parseOverviewDevices(rawDevices),
    relay: parseOverviewRelay(input),
  };
}

export function parseSettingsCommandResult(
  command: SettingsCommand,
  input: unknown,
): SettingsCommandResult {
  if (!isPlainObject(input)) {
    throw new Error("command result must be an object");
  }
  const type = input.type;
  const content = input.content;
  if (typeof type !== "string" || type.length === 0) {
    throw new Error("command result type is missing");
  }
  if (!isPlainObject(content)) {
    throw new Error("command result content is not an object");
  }

  switch (command.type) {
    case "set_model_role": {
      if (type !== "model_role_set") {
        throw new Error(`expected model_role_set result, got ${type}`);
      }
      const assignment = parseModelRoleAssignment(
        content,
        command.content.role,
      );
      if (assignment === null) {
        throw new Error("model role assignment is invalid");
      }
      return { type: "model_role_set", content: assignment };
    }
    case "provider_sign_in": {
      if (type !== "provider_sign_in_started") {
        throw new Error(`expected provider_sign_in_started result, got ${type}`);
      }
      const provider = content.provider;
      if (!isChatProviderId(provider)) {
        throw new Error("provider sign-in provider is invalid");
      }
      if (provider !== command.content.provider) {
        throw new Error("provider sign-in provider mismatch");
      }
      let verification: VerificationState | null = null;
      if (content.verification !== undefined && content.verification !== null) {
        if (!isVerificationState(content.verification)) {
          throw new Error("provider sign-in verification is invalid");
        }
        verification = content.verification;
      }
      const rawAuthUrl =
        content.authUrl !== undefined ? content.authUrl : content.auth_url;
      let authUrl: string | null = null;
      if (rawAuthUrl !== undefined && rawAuthUrl !== null) {
        if (typeof rawAuthUrl !== "string" || !isHttpUrl(rawAuthUrl)) {
          throw new Error("provider sign-in auth URL is invalid");
        }
        authUrl = rawAuthUrl;
      }
      return {
        type: "provider_sign_in_started",
        content: { provider, verification, authUrl },
      };
    }
    case "start_device_pairing": {
      if (type !== "device_pairing_started") {
        throw new Error(`expected device_pairing_started result, got ${type}`);
      }
      const link = nonEmptyString(content.link);
      if (link === null || !link.startsWith("tessik://pair?")) {
        throw new Error("device pairing link is invalid");
      }
      const expiresAt = nonEmptyString(
        pickField(content, "expiresAt", "expires_at"),
      );
      if (expiresAt === null) {
        throw new Error("device pairing expiry is missing");
      }
      return {
        type: "device_pairing_started",
        content: { link, expiresAt },
      };
    }
    case "respond_device_pairing": {
      if (type !== "device_pairing_resolved") {
        throw new Error(`expected device_pairing_resolved result, got ${type}`);
      }
      const pairingId = nonEmptyString(content.pairingId);
      if (pairingId === null || pairingId !== command.content.pairingId) {
        throw new Error("device pairing id mismatch");
      }
      const approved = content.approved;
      if (typeof approved !== "boolean") {
        throw new Error("device pairing approval is invalid");
      }
      if (approved !== command.content.approve) {
        throw new Error("device pairing approval mismatch");
      }
      return {
        type: "device_pairing_resolved",
        content: { pairingId, approved },
      };
    }
    case "revoke_device": {
      if (type !== "device_revoked") {
        throw new Error(`expected device_revoked result, got ${type}`);
      }
      const deviceId = nonEmptyString(content.deviceId);
      if (deviceId === null || deviceId !== command.content.deviceId) {
        throw new Error("device id mismatch");
      }
      return { type: "device_revoked", content: { deviceId } };
    }
    case "update_project": {
      if (type !== "project_updated") {
        throw new Error(`expected project_updated result, got ${type}`);
      }
      const project = parseSettingsProjectRecord(content.project);
      if (project === null) {
        throw new Error("updated project is invalid");
      }
      if (project.id !== command.content.projectId) {
        throw new Error("updated project id mismatch");
      }
      return { type: "project_updated", content: { project } };
    }
    case "erase_all_data": {
      if (type !== "data_erased") {
        throw new Error(`expected data_erased result, got ${type}`);
      }
      return { type: "data_erased", content: {} };
    }
    default: {
      throw new Error("unsupported settings command");
    }
  }
}
