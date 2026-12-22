import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";

import { useModalFocus } from "../a11y/modalFocus";
import { SETTINGS_SECTIONS, type SettingsSection } from "../cards/cardWire";
import {
  formatMessage,
  getMessage,
  type MessageId,
} from "../generated/messages";
import { formatDate, formatTime } from "../lib/format";
import {
  CHAT_PROVIDERS,
  DEFAULT_MODEL_BY_PROVIDER,
  DEFAULT_MODEL_ROLES,
  DEVICE_STATUSES,
  MODEL_ROLES,
  PROJECT_AUTONOMIES,
  PROVIDERS,
  RELAY_STATUSES,
  THINKING_LEVELS,
  VERIFICATION_STATES,
  type ChatProviderId,
  type DevicePairingInvite,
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
  type SettingsDataSource,
  type SettingsOverview,
  type SettingsProjectRecord,
  type SettingsStageProps,
  type ThinkingLevel,
  type UpdateProjectInput,
  type VerificationState,
} from "./settingsWire";
import { isModelRoleDirty } from "./settingsModel";

const SECTION_LABEL_IDS: Record<SettingsSection, MessageId> = {
  general: "settings.section.general",
  modelRoles: "settings.section.modelRoles",
  providers: "settings.section.providers",
  projects: "settings.section.projects",
  devices: "settings.section.devices",
  data: "settings.section.data",
};

const MODEL_ROLE_LABEL_IDS: Record<ModelRole, MessageId> = {
  mind: "settings.modelRoles.role.mind",
  drone: "settings.modelRoles.role.drone",
  special_circumstances: "settings.modelRoles.role.special_circumstances",
  sub_mind: "settings.modelRoles.role.sub_mind",
};

const MODEL_PROVIDER_LABEL_IDS: Record<ProviderId, MessageId> = {
  deepseek: "settings.modelRoles.provider.deepseek",
  zai: "settings.modelRoles.provider.zai",
  local_jev: "settings.modelRoles.provider.local_jev",
};

const PROVIDER_LABEL_IDS: Record<ChatProviderId, MessageId> = {
  deepseek: "settings.providers.provider.deepseek",
  zai: "settings.providers.provider.zai",
};

const THINKING_LABEL_IDS: Record<ThinkingLevel, MessageId> = {
  low: "settings.modelRoles.thinking.low",
  medium: "settings.modelRoles.thinking.medium",
  high: "settings.modelRoles.thinking.high",
};

const VERIFICATION_LABEL_IDS: Record<VerificationState, MessageId> = {
  verified: "settings.providers.verification.verified",
  rejected: "settings.providers.verification.rejected",
  unverified: "settings.providers.verification.unverified",
};

const AUTONOMY_LABEL_IDS: Record<ProjectAutonomy, MessageId> = {
  ask: "settings.projects.autonomy.ask",
  "local-merge": "settings.projects.autonomy.local-merge",
  "open-pr": "settings.projects.autonomy.open-pr",
};

const RELAY_STATUS_LABEL_IDS: Record<RelayStatusValue, MessageId> = {
  unconfigured: "settings.devices.relay.status.unconfigured",
  connecting: "settings.devices.relay.status.connecting",
  connected: "settings.devices.relay.status.connected",
  disconnected: "settings.devices.relay.status.disconnected",
  error: "settings.devices.relay.status.error",
};

const DEVICE_STATUS_LABEL_IDS: Record<DeviceStatus, MessageId> = {
  pending: "settings.devices.status.pending",
  paired: "settings.devices.status.paired",
  revoked: "settings.devices.status.revoked",
};

type FeedbackTone = "status" | "alert";

interface Feedback {
  tone: FeedbackTone;
  messageId: MessageId;
}

function isVerificationState(value: unknown): value is VerificationState {
  return (
    typeof value === "string" &&
    (VERIFICATION_STATES as readonly string[]).includes(value)
  );
}

function isRelayStatusValue(value: unknown): value is RelayStatusValue {
  return (
    typeof value === "string" &&
    (RELAY_STATUSES as readonly string[]).includes(value)
  );
}

function isDeviceStatus(value: unknown): value is DeviceStatus {
  return (
    typeof value === "string" &&
    (DEVICE_STATUSES as readonly string[]).includes(value)
  );
}

function isProviderId(value: unknown): value is ProviderId {
  return (
    typeof value === "string" &&
    (PROVIDERS as readonly string[]).includes(value)
  );
}

function isThinkingLevel(value: unknown): value is ThinkingLevel {
  return (
    typeof value === "string" &&
    (THINKING_LEVELS as readonly string[]).includes(value)
  );
}

function isProjectAutonomy(value: unknown): value is ProjectAutonomy {
  return (
    typeof value === "string" &&
    (PROJECT_AUTONOMIES as readonly string[]).includes(value)
  );
}

function isHttpUrl(value: string | null): value is string {
  if (value === null) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function nonEmpty(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function formatDateTime(value: string): string {
  try {
    return `${formatDate(value)} ${formatTime(value)}`;
  } catch {
    return value;
  }
}

function defaultModelRole(role: ModelRole): ModelRoleAssignment {
  const found = DEFAULT_MODEL_ROLES.find((entry) => entry.role === role);
  if (found !== undefined) {
    return { ...found };
  }
  if (role === "sub_mind") {
    return {
      role,
      provider: "local_jev",
      modelId: DEFAULT_MODEL_BY_PROVIDER.local_jev,
      thinkingLevel: null,
    };
  }
  return {
    role,
    provider: "deepseek",
    modelId: DEFAULT_MODEL_BY_PROVIDER.deepseek,
    thinkingLevel: "high",
  };
}

function resolveModelRoleAssignment(
  input: ModelRoleAssignment,
  role: ModelRole,
): ModelRoleAssignment | null {
  if (input.role !== role || !isProviderId(input.provider)) {
    return null;
  }
  if (role === "sub_mind" && input.provider !== "local_jev") {
    return null;
  }
  if (role !== "sub_mind" && input.provider === "local_jev") {
    return null;
  }
  if (typeof input.modelId !== "string" || input.modelId.trim().length === 0) {
    return null;
  }
  const thinkingLevel =
    role === "sub_mind"
      ? null
      : isThinkingLevel(input.thinkingLevel)
        ? input.thinkingLevel
        : null;
  return {
    role,
    provider: input.provider,
    modelId: input.modelId,
    thinkingLevel,
  };
}

function resolveModelRoles(
  rows: readonly ModelRoleAssignment[] | undefined,
): ModelRoleAssignment[] {
  const entries = Array.isArray(rows) ? rows : [];
  return MODEL_ROLES.map((role) => {
    for (const entry of entries) {
      if (entry === null || entry.role !== role) {
        continue;
      }
      const resolved = resolveModelRoleAssignment(entry, role);
      if (resolved !== null) {
        return resolved;
      }
    }
    return defaultModelRole(role);
  });
}

function resolveProviderRows(
  rows: readonly ProviderStatusRow[] | undefined,
): ProviderStatusRow[] {
  const entries = Array.isArray(rows) ? rows : [];
  return CHAT_PROVIDERS.map((provider) => {
    const found = entries.find(
      (entry) => entry !== null && entry.provider === provider,
    );
    if (found === undefined) {
      return { provider, configured: false, verification: "unverified" };
    }
    return {
      provider,
      configured: found.configured === true,
      verification: isVerificationState(found.verification)
        ? found.verification
        : "unverified",
    };
  });
}

function resolveDevices(
  rows: readonly DeviceRecord[] | undefined,
): DeviceRecord[] {
  const entries = Array.isArray(rows) ? rows : [];
  const result: DeviceRecord[] = [];
  for (const entry of entries) {
    if (
      entry === null ||
      typeof entry.id !== "string" ||
      entry.id.length === 0 ||
      !isDeviceStatus(entry.status)
    ) {
      continue;
    }
    result.push({
      id: entry.id,
      name: typeof entry.name === "string" ? entry.name : "",
      model: nonEmpty(entry.model),
      status: entry.status,
      pairedAt: nonEmpty(entry.pairedAt),
      lastSeenAt: nonEmpty(entry.lastSeenAt),
      revokedAt: nonEmpty(entry.revokedAt),
    });
  }
  return result;
}

function resolveRelay(relay: RelayStatus | undefined | null): RelayStatus {
  const status =
    relay !== null &&
    relay !== undefined &&
    isRelayStatusValue(relay.status)
      ? relay.status
      : "unconfigured";
  const url =
    relay !== null && relay !== undefined ? nonEmpty(relay.url) : null;
  return { status, url };
}

function createDefaultOverview(): SettingsOverview {
  return {
    modelRoles: MODEL_ROLES.map(defaultModelRole),
    providers: CHAT_PROVIDERS.map((provider) => ({
      provider,
      configured: false,
      verification: "unverified",
    })),
    devices: [],
    relay: { status: "unconfigured", url: null },
  };
}

function normalizeOverview(
  overview: SettingsOverview | null,
): SettingsOverview {
  if (overview === null) {
    return createDefaultOverview();
  }
  return {
    modelRoles: resolveModelRoles(overview.modelRoles),
    providers: resolveProviderRows(overview.providers),
    devices: resolveDevices(overview.devices),
    relay: resolveRelay(overview.relay),
  };
}

function projectKindMessageId(project: ProjectSettingsProject): MessageId {
  return project.kind === "personal" || project.personal
    ? "settings.projects.kind.personal"
    : "settings.projects.kind.standard";
}

type ProjectSettingsProject = Pick<SettingsProjectRecord, "kind" | "personal">;

function useMountedRef() {
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  return mountedRef;
}

function FeedbackMessage({ feedback }: { feedback: Feedback | null }) {
  if (feedback === null) {
    return null;
  }
  if (feedback.tone === "alert") {
    return (
      <p className="settings-feedback settings-feedback-error" role="alert">
        {getMessage(feedback.messageId)}
      </p>
    );
  }
  return (
    <p
      className="settings-feedback settings-feedback-status"
      role="status"
      aria-live="polite"
    >
      {getMessage(feedback.messageId)}
    </p>
  );
}

function GeneralSection({
  hubName,
  dataSource,
}: {
  hubName: string | null;
  dataSource: SettingsDataSource | null;
}) {
  const [draft, setDraft] = useState(hubName ?? "");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const mountedRef = useMountedRef();

  useEffect(() => {
    setDraft(hubName ?? "");
  }, [hubName]);

  const trimmed = draft.trim();
  const unchanged = trimmed === (hubName ?? "");

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) {
      return;
    }
    if (trimmed.length === 0) {
      setFeedback({ tone: "alert", messageId: "settings.general.empty" });
      return;
    }
    if (unchanged) {
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await dataSource?.setHubName(trimmed);
      if (!mountedRef.current) {
        return;
      }
      setFeedback({ tone: "status", messageId: "settings.general.saved" });
    } catch {
      if (!mountedRef.current) {
        return;
      }
      setFeedback({ tone: "alert", messageId: "settings.general.error" });
    } finally {
      if (mountedRef.current) {
        setSaving(false);
      }
    }
  };

  return (
    <div className="settings-section" data-settings-section-content="general">
      <p className="settings-description">
        {getMessage("settings.general.description")}
      </p>
      <form
        className="settings-form"
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
      >
        <div className="settings-field">
          <label
            className="settings-field-label"
            htmlFor="settings-hub-name-input"
          >
            {getMessage("settings.general.hubName.label")}
          </label>
          <input
            id="settings-hub-name-input"
            className="settings-input"
            type="text"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
            aria-describedby="settings-hub-name-help"
            data-settings-hub-name-input=""
          />
          <p id="settings-hub-name-help" className="settings-help">
            {getMessage("settings.general.hubName.help")}
          </p>
        </div>
        <div className="settings-action-row">
          <button
            type="submit"
            className="settings-button settings-button-primary"
            data-settings-hub-name-save=""
            disabled={saving || trimmed.length === 0 || unchanged}
          >
            {getMessage(
              saving ? "settings.general.saving" : "settings.general.save",
            )}
          </button>
        </div>
        <FeedbackMessage feedback={feedback} />
      </form>
    </div>
  );
}

function ModelRoleEditor({
  assignment,
  dataSource,
  onSaved,
}: {
  assignment: ModelRoleAssignment;
  dataSource: SettingsDataSource | null;
  onSaved: (assignment: ModelRoleAssignment) => void;
}) {
  const role = assignment.role;
  const isSubMind = role === "sub_mind";
  const [provider, setProvider] = useState<ProviderId>(
    isSubMind ? "local_jev" : assignment.provider,
  );
  const [modelId, setModelId] = useState(assignment.modelId);
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>(
    assignment.thinkingLevel ?? "high",
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const mountedRef = useMountedRef();

  useEffect(() => {
    setProvider(isSubMind ? "local_jev" : assignment.provider);
    setModelId(assignment.modelId);
    setThinkingLevel(assignment.thinkingLevel ?? "high");
  }, [
    isSubMind,
    assignment.provider,
    assignment.modelId,
    assignment.thinkingLevel,
  ]);

  const providerOptions: readonly ProviderId[] = isSubMind
    ? (["local_jev"] as const)
    : CHAT_PROVIDERS;

  const dirty = isModelRoleDirty(
    { role, provider, modelId, thinkingLevel },
    assignment,
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) {
      return;
    }
    const trimmed = modelId.trim();
    if (trimmed.length === 0) {
      setFeedback({ tone: "alert", messageId: "settings.modelRoles.invalid" });
      return;
    }
    if (!dirty) {
      return;
    }
    const next: ModelRoleAssignment = {
      role,
      provider: isSubMind ? "local_jev" : provider,
      modelId: trimmed,
      thinkingLevel: isSubMind ? null : thinkingLevel,
    };
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await dataSource?.setModelRole(next);
      if (!mountedRef.current) {
        return;
      }
      const resolved = saved ?? next;
      onSaved({
        role: resolved.role,
        provider: resolved.provider,
        modelId: resolved.modelId,
        thinkingLevel:
          role === "sub_mind" ? null : resolved.thinkingLevel,
      });
      setFeedback({ tone: "status", messageId: "settings.modelRoles.saved" });
    } catch {
      if (!mountedRef.current) {
        return;
      }
      setFeedback({ tone: "alert", messageId: "settings.modelRoles.error" });
    } finally {
      if (mountedRef.current) {
        setSaving(false);
      }
    }
  };

  const providerId = `settings-model-${role}-provider`;
  const modelFieldId = `settings-model-${role}-model`;
  const thinkingId = `settings-model-${role}-thinking`;

  return (
    <form
      className="settings-model-role"
      data-settings-model-role={role}
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
    >
      <fieldset className="settings-model-role-fieldset">
        <legend className="settings-model-role-legend">
          {getMessage(MODEL_ROLE_LABEL_IDS[role])}
        </legend>
        <div className="settings-model-role-fields">
          <div className="settings-field">
            <label className="settings-field-label" htmlFor={providerId}>
              {getMessage("settings.modelRoles.field.provider")}
            </label>
            <select
              id={providerId}
              className="settings-select"
              value={provider}
              onChange={(event) => {
                const nextProvider = event.target.value;
                if (isProviderId(nextProvider)) {
                  setProvider(nextProvider);
                  setModelId(DEFAULT_MODEL_BY_PROVIDER[nextProvider]);
                  setFeedback(null);
                }
              }}
              disabled={isSubMind || saving}
              data-settings-model-provider=""
            >
              {providerOptions.map((option) => (
                <option key={option} value={option}>
                  {getMessage(MODEL_PROVIDER_LABEL_IDS[option])}
                </option>
              ))}
            </select>
          </div>
          <div className="settings-field">
            <label className="settings-field-label" htmlFor={modelFieldId}>
              {getMessage("settings.modelRoles.field.model")}
            </label>
            <input
              id={modelFieldId}
              className="settings-input"
              type="text"
              value={modelId}
              onChange={(event) => {
                setModelId(event.target.value);
                setFeedback(null);
              }}
              disabled={saving}
              data-settings-model-id=""
            />
          </div>
          {!isSubMind ? (
            <div className="settings-field">
              <label className="settings-field-label" htmlFor={thinkingId}>
                {getMessage("settings.modelRoles.field.thinking")}
              </label>
              <select
                id={thinkingId}
                className="settings-select"
                value={thinkingLevel}
                onChange={(event) => {
                  const nextLevel = event.target.value;
                  if (isThinkingLevel(nextLevel)) {
                    setThinkingLevel(nextLevel);
                    setFeedback(null);
                  }
                }}
                disabled={saving}
                data-settings-model-thinking=""
              >
                {THINKING_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {getMessage(THINKING_LABEL_IDS[level])}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
        <div className="settings-action-row">
          <button
            type="submit"
            className="settings-button settings-button-primary"
            data-settings-model-save=""
            disabled={saving || !dirty}
          >
            {getMessage(
              saving ? "settings.modelRoles.saving" : "settings.modelRoles.save",
            )}
          </button>
        </div>
        <FeedbackMessage feedback={feedback} />
      </fieldset>
    </form>
  );
}

function ModelRolesSection({
  overview,
  dataSource,
  onModelRoleSaved,
}: {
  overview: SettingsOverview;
  dataSource: SettingsDataSource | null;
  onModelRoleSaved: (assignment: ModelRoleAssignment) => void;
}) {
  const roles = useMemo(
    () => resolveModelRoles(overview.modelRoles),
    [overview.modelRoles],
  );
  const [selectedRole, setSelectedRole] = useState<ModelRole>("mind");
  const selectedAssignment =
    roles.find((assignment) => assignment.role === selectedRole) ??
    defaultModelRole(selectedRole);
  return (
    <div className="settings-section" data-settings-section-content="modelRoles">
      <p className="settings-description">
        {getMessage("settings.modelRoles.description")}
      </p>
      <div className="settings-model-roles">
        <div
          className="settings-model-role-rows"
          role="group"
          aria-label={getMessage("settings.section.modelRoles")}
        >
          {roles.map((assignment) => {
            const role = assignment.role;
            const selected = role === selectedRole;
            return (
              <button
                key={role}
                type="button"
                className="settings-model-role-row"
                data-settings-model-role-row={role}
                aria-pressed={selected}
                onClick={() => {
                  setSelectedRole(role);
                }}
              >
                <span className="settings-model-role-row-name">
                  {getMessage(MODEL_ROLE_LABEL_IDS[role])}
                </span>
                <span className="settings-model-role-row-summary">
                  <span data-settings-model-summary="provider">
                    {getMessage(MODEL_PROVIDER_LABEL_IDS[assignment.provider])}
                  </span>
                  <span data-settings-model-summary="model">
                    {assignment.modelId}
                  </span>
                  {assignment.thinkingLevel !== null ? (
                    <span data-settings-model-summary="thinking">
                      {getMessage(THINKING_LABEL_IDS[assignment.thinkingLevel])}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
        <ModelRoleEditor
          key={selectedAssignment.role}
          assignment={selectedAssignment}
          dataSource={dataSource}
          onSaved={onModelRoleSaved}
        />
      </div>
    </div>
  );
}

export function SettingsProvidersSection({
  overview,
  dataSource,
  onOpenExternalLink,
  onUpdateOverview,
}: {
  overview: SettingsOverview;
  dataSource: SettingsDataSource | null;
  onOpenExternalLink?: (url: string) => void;
  onUpdateOverview: (
    updater: (previous: SettingsOverview) => SettingsOverview,
  ) => void;
}) {
  const providers = useMemo(
    () => resolveProviderRows(overview.providers),
    [overview.providers],
  );
  const [pendingProviders, setPendingProviders] = useState<
    Partial<Record<ChatProviderId, boolean>>
  >({});
  const [feedbackByProvider, setFeedbackByProvider] = useState<
    Partial<Record<ChatProviderId, Feedback | null>>
  >({});
  const mountedRef = useMountedRef();

  const refreshOverview = async () => {
    if (dataSource === null) {
      return;
    }
    try {
      const latest = await dataSource.fetchOverview();
      if (!mountedRef.current) {
        return;
      }
      const normalized = normalizeOverview(latest);
      onUpdateOverview(() => normalized);
    } catch {
      // Best-effort refresh only.
    }
  };

  const handleSignIn = async (provider: ChatProviderId) => {
    if (pendingProviders[provider] === true) {
      return;
    }
    setPendingProviders((previous) => ({ ...previous, [provider]: true }));
    setFeedbackByProvider((previous) => ({ ...previous, [provider]: null }));
    try {
      const result = await dataSource?.startProviderSignIn(provider);
      if (!mountedRef.current) {
        return;
      }
      setFeedbackByProvider((previous) => ({
        ...previous,
        [provider]: {
          tone: "status",
          messageId: "settings.providers.signInStarted",
        },
      }));
      if (result !== undefined) {
        if (isHttpUrl(result.authUrl)) {
          onOpenExternalLink?.(result.authUrl);
        }
        if (result.verification !== null) {
          const verification = result.verification;
          if (isVerificationState(verification)) {
            onUpdateOverview((previous) => ({
              ...previous,
              providers: resolveProviderRows(previous.providers).map((row) =>
                row.provider === provider ? { ...row, verification } : row,
              ),
            }));
          } else {
            void refreshOverview();
          }
        } else {
          void refreshOverview();
        }
      }
    } catch {
      if (!mountedRef.current) {
        return;
      }
      setFeedbackByProvider((previous) => ({
        ...previous,
        [provider]: {
          tone: "alert",
          messageId: "settings.providers.signInError",
        },
      }));
    } finally {
      if (mountedRef.current) {
        setPendingProviders((previous) => ({
          ...previous,
          [provider]: false,
        }));
      }
    }
  };

  return (
    <div className="settings-section" data-settings-section-content="providers">
      <p className="settings-description">
        {getMessage("settings.providers.description")}
      </p>
      <p className="settings-note">
        {getMessage("settings.providers.secretNote")}
      </p>
      <div className="settings-provider-list">
        {providers.map((row) => {
          const pending = pendingProviders[row.provider] === true;
          return (
            <div
              key={row.provider}
              className="settings-provider-row"
              data-settings-provider={row.provider}
            >
              <div className="settings-provider-identity">
                <h3 className="settings-item-title">
                  {getMessage(PROVIDER_LABEL_IDS[row.provider])}
                </h3>
                <span
                  className="settings-chip"
                  data-settings-provider-configured={
                    row.configured ? "true" : "false"
                  }
                >
                  {getMessage(
                    row.configured
                      ? "settings.providers.configured"
                      : "settings.providers.notConfigured",
                  )}
                </span>
                <span
                  className="settings-chip"
                  data-settings-provider-verification={row.verification}
                >
                  {getMessage(VERIFICATION_LABEL_IDS[row.verification])}
                </span>
              </div>
              <button
                type="button"
                className="settings-button"
                data-settings-provider-sign-in=""
                onClick={() => {
                  void handleSignIn(row.provider);
                }}
                disabled={pending}
              >
                {getMessage(
                  pending
                    ? "settings.providers.signingIn"
                    : "settings.providers.signIn",
                )}
              </button>
              <FeedbackMessage
                feedback={feedbackByProvider[row.provider] ?? null}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ProjectEditor({
  project,
  dataSource,
}: {
  project: SettingsProjectRecord;
  dataSource: SettingsDataSource | null;
}) {
  const initialAutonomy: ProjectAutonomy = project.personal
    ? "local-merge"
    : isProjectAutonomy(project.autonomy)
      ? project.autonomy
      : "ask";
  const [name, setName] = useState(project.name);
  const [autonomy, setAutonomy] =
    useState<ProjectAutonomy>(initialAutonomy);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const mountedRef = useMountedRef();

  useEffect(() => {
    setName(project.name);
    setAutonomy(
      project.personal
        ? "local-merge"
        : isProjectAutonomy(project.autonomy)
          ? project.autonomy
          : "ask",
    );
  }, [project.name, project.personal, project.autonomy]);

  const baselineAutonomy: ProjectAutonomy = project.personal
    ? "local-merge"
    : isProjectAutonomy(project.autonomy)
      ? project.autonomy
      : "ask";
  const effectiveAutonomy: ProjectAutonomy = project.personal
    ? "local-merge"
    : autonomy;
  const trimmed = name.trim();
  const unchanged =
    trimmed === project.name && effectiveAutonomy === baselineAutonomy;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) {
      return;
    }
    if (trimmed.length === 0) {
      setFeedback({ tone: "alert", messageId: "settings.projects.invalid" });
      return;
    }
    if (unchanged) {
      return;
    }
    const input: UpdateProjectInput = {
      projectId: project.id,
      name: trimmed,
      autonomy: effectiveAutonomy,
    };
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await dataSource?.updateProject(input);
      if (!mountedRef.current) {
        return;
      }
      if (saved !== undefined) {
        setName(saved.name);
        setAutonomy(
          project.personal
            ? "local-merge"
            : isProjectAutonomy(saved.autonomy)
              ? saved.autonomy
              : effectiveAutonomy,
        );
      } else {
        setName(trimmed);
      }
      setFeedback({ tone: "status", messageId: "settings.projects.saved" });
    } catch {
      if (!mountedRef.current) {
        return;
      }
      setFeedback({ tone: "alert", messageId: "settings.projects.error" });
    } finally {
      if (mountedRef.current) {
        setSaving(false);
      }
    }
  };

  const nameId = `settings-project-${project.id}-name`;
  const autonomyId = `settings-project-${project.id}-autonomy`;
  const curvedKey = nonEmpty(project.curvedProjectKey);
  const defaultRepo = nonEmpty(project.defaultRepoName);

  return (
    <section
      className="settings-project"
      data-settings-project={project.id}
    >
      <dl className="settings-project-facts">
        <div className="settings-project-fact">
          <dt className="settings-field-label">
            {getMessage("settings.projects.field.key")}
          </dt>
          <dd className="settings-fact-value">{project.key}</dd>
        </div>
        <div className="settings-project-fact">
          <dt className="settings-field-label">
            {getMessage("settings.projects.field.kind")}
          </dt>
          <dd className="settings-fact-value">
            {getMessage(projectKindMessageId(project))}
          </dd>
        </div>
        <div className="settings-project-fact">
          <dt className="settings-field-label">
            {getMessage("settings.projects.field.curved")}
          </dt>
          <dd className="settings-fact-value">
            {curvedKey ?? getMessage("settings.projects.noCurved")}
          </dd>
        </div>
        <div className="settings-project-fact">
          <dt className="settings-field-label">
            {getMessage("settings.projects.field.defaultRepo")}
          </dt>
          <dd className="settings-fact-value">
            {defaultRepo ?? getMessage("settings.projects.noRepo")}
          </dd>
        </div>
      </dl>
      <form
        className="settings-project-form"
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
      >
        <div className="settings-field">
          <label className="settings-field-label" htmlFor={nameId}>
            {getMessage("settings.projects.field.name")}
          </label>
          <input
            id={nameId}
            className="settings-input"
            type="text"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setFeedback(null);
            }}
            disabled={saving}
            data-settings-project-name=""
          />
        </div>
        <div className="settings-field">
          <label className="settings-field-label" htmlFor={autonomyId}>
            {getMessage("settings.projects.field.autonomy")}
          </label>
          <select
            id={autonomyId}
            className="settings-select"
            value={effectiveAutonomy}
            onChange={(event) => {
              const nextAutonomy = event.target.value;
              if (!project.personal && isProjectAutonomy(nextAutonomy)) {
                setAutonomy(nextAutonomy);
                setFeedback(null);
              }
            }}
            disabled={project.personal || saving}
            data-settings-project-autonomy=""
          >
            {PROJECT_AUTONOMIES.map((option) => (
              <option key={option} value={option}>
                {getMessage(AUTONOMY_LABEL_IDS[option])}
              </option>
            ))}
          </select>
          {project.personal ? (
            <p className="settings-help">
              {getMessage("settings.projects.personalLocked")}
            </p>
          ) : null}
        </div>
        <div className="settings-action-row">
          <button
            type="submit"
            className="settings-button settings-button-primary"
            data-settings-project-save=""
            disabled={saving || trimmed.length === 0 || unchanged}
          >
            {getMessage(
              saving ? "settings.projects.saving" : "settings.projects.save",
            )}
          </button>
        </div>
        <FeedbackMessage feedback={feedback} />
      </form>
    </section>
  );
}

function ProjectsSection({
  projects,
  dataSource,
}: {
  projects: readonly SettingsProjectRecord[];
  dataSource: SettingsDataSource | null;
}) {
  return (
    <div className="settings-section" data-settings-section-content="projects">
      <p className="settings-description">
        {getMessage("settings.projects.description")}
      </p>
      {projects.length === 0 ? (
        <p className="settings-empty">
          {getMessage("settings.projects.empty")}
        </p>
      ) : (
        <div className="settings-project-list">
          {projects.map((project) => (
            <ProjectEditor
              key={project.id}
              project={project}
              dataSource={dataSource}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function SettingsDevicesSection({
  overview,
  dataSource,
  onUpdateOverview,
}: {
  overview: SettingsOverview;
  dataSource: SettingsDataSource | null;
  onUpdateOverview: (
    updater: (previous: SettingsOverview) => SettingsOverview,
  ) => void;
}) {
  const relay = useMemo(() => resolveRelay(overview.relay), [overview.relay]);
  const devices = useMemo(
    () => resolveDevices(overview.devices),
    [overview.devices],
  );
  const [pairingPending, setPairingPending] = useState(false);
  const [pairingInvite, setPairingInvite] =
    useState<DevicePairingInvite | null>(null);
  const [pairingFeedback, setPairingFeedback] = useState<Feedback | null>(null);
  const [copying, setCopying] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<Feedback | null>(null);
  const [devicePending, setDevicePending] = useState<Record<string, boolean>>(
    {},
  );
  const [deviceFeedback, setDeviceFeedback] = useState<Feedback | null>(null);
  const [revokeTargetId, setRevokeTargetId] = useState<string | null>(null);
  const [revokePending, setRevokePending] = useState(false);
  const [revokeError, setRevokeError] = useState<Feedback | null>(null);
  const mountedRef = useMountedRef();
  const revokeDialogRef = useRef<HTMLDivElement | null>(null);

  const revokeTarget =
    revokeTargetId === null
      ? null
      : devices.find((device) => device.id === revokeTargetId) ?? null;
  const revokeDialogOpen = revokeTarget !== null;

  useModalFocus(revokeDialogRef, revokeDialogOpen, {
    onEscape: () => {
      if (!revokePending) {
        setRevokeTargetId(null);
        setRevokeError(null);
      }
    },
  });

  const handleStartPairing = async () => {
    if (pairingPending) {
      return;
    }
    setPairingPending(true);
    setPairingFeedback(null);
    try {
      const invite = await dataSource?.startDevicePairing();
      if (!mountedRef.current) {
        return;
      }
      if (invite !== undefined) {
        setPairingInvite({
          link: invite.link,
          expiresAt: invite.expiresAt,
        });
        setCopyFeedback(null);
      }
    } catch {
      if (!mountedRef.current) {
        return;
      }
      setPairingFeedback({
        tone: "alert",
        messageId: "settings.devices.pairError",
      });
    } finally {
      if (mountedRef.current) {
        setPairingPending(false);
      }
    }
  };

  const handleCopyLink = async () => {
    if (pairingInvite === null || copying) {
      return;
    }
    setCopying(true);
    setCopyFeedback(null);
    try {
      if (
        typeof navigator === "undefined" ||
        navigator.clipboard === undefined ||
        typeof navigator.clipboard.writeText !== "function"
      ) {
        throw new Error("clipboard unavailable");
      }
      await navigator.clipboard.writeText(pairingInvite.link);
      if (!mountedRef.current) {
        return;
      }
      setCopyFeedback({ tone: "status", messageId: "settings.devices.copied" });
    } catch {
      if (!mountedRef.current) {
        return;
      }
      setCopyFeedback({
        tone: "alert",
        messageId: "settings.devices.copyError",
      });
    } finally {
      if (mountedRef.current) {
        setCopying(false);
      }
    }
  };

  const handleRespond = async (deviceId: string, approve: boolean) => {
    if (devicePending[deviceId] === true) {
      return;
    }
    setDevicePending((previous) => ({ ...previous, [deviceId]: true }));
    setDeviceFeedback(null);
    try {
      await dataSource?.respondToPairing(deviceId, approve);
      if (!mountedRef.current) {
        return;
      }
      onUpdateOverview((previous) => {
        const current = resolveDevices(previous.devices);
        return {
          ...previous,
          devices: approve
            ? current.map((device) =>
                device.id === deviceId && device.status === "pending"
                  ? { ...device, status: "paired" as const }
                  : device,
              )
            : current.filter((device) => device.id !== deviceId),
        };
      });
      setDeviceFeedback({
        tone: "status",
        messageId: approve
          ? "settings.devices.pairingAllowed"
          : "settings.devices.pairingDenied",
      });
    } catch {
      if (!mountedRef.current) {
        return;
      }
      setDeviceFeedback({
        tone: "alert",
        messageId: "settings.devices.pairingResolveError",
      });
    } finally {
      if (mountedRef.current) {
        setDevicePending((previous) => ({
          ...previous,
          [deviceId]: false,
        }));
      }
    }
  };

  const openRevokeDialog = (deviceId: string) => {
    setRevokeError(null);
    setRevokeTargetId(deviceId);
  };

  const closeRevokeDialog = () => {
    if (revokePending) {
      return;
    }
    setRevokeTargetId(null);
    setRevokeError(null);
  };

  const handleRevokeConfirm = async () => {
    if (revokeTarget === null || revokePending) {
      return;
    }
    const deviceId = revokeTarget.id;
    setRevokePending(true);
    setRevokeError(null);
    try {
      await dataSource?.revokeDevice(deviceId);
      if (!mountedRef.current) {
        return;
      }
      onUpdateOverview((previous) => ({
        ...previous,
        devices: resolveDevices(previous.devices).map((device) =>
          device.id === deviceId
            ? { ...device, status: "revoked" as const }
            : device,
        ),
      }));
      setRevokeTargetId(null);
      setDeviceFeedback({
        tone: "status",
        messageId: "settings.devices.revoked",
      });
    } catch {
      if (!mountedRef.current) {
        return;
      }
      setRevokeError({
        tone: "alert",
        messageId: "settings.devices.revokeError",
      });
    } finally {
      if (mountedRef.current) {
        setRevokePending(false);
      }
    }
  };

  return (
    <div className="settings-section" data-settings-section-content="devices">
      <p className="settings-description">
        {getMessage("settings.devices.description")}
      </p>
      <section
        className="settings-relay"
        data-settings-relay-status={relay.status}
      >
        <h3 className="settings-subheading">
          {getMessage("settings.devices.relayHeading")}
        </h3>
        <p className="settings-relay-status">
          {getMessage(RELAY_STATUS_LABEL_IDS[relay.status])}
        </p>
        <p className="settings-field-label">
          {getMessage("settings.devices.relay.address")}
        </p>
        <p className="settings-relay-address">
          {relay.url ?? getMessage("settings.devices.relay.unconfigured")}
        </p>
      </section>
      <section className="settings-pairing">
        <div className="settings-action-row">
          <button
            type="button"
            className="settings-button settings-button-primary"
            data-settings-start-pairing=""
            onClick={() => {
              void handleStartPairing();
            }}
            disabled={pairingPending}
          >
            {getMessage(
              pairingPending
                ? "settings.devices.pairing"
                : "settings.devices.pair",
            )}
          </button>
        </div>
        <FeedbackMessage feedback={pairingFeedback} />
        {pairingInvite !== null ? (
          <div className="settings-pairing-invite">
            <p className="settings-field-label">
              {getMessage("settings.devices.pairingLinkLabel")}
            </p>
            <p className="settings-note">
              {formatMessage("settings.devices.pairingLinkDescription", {
                time: formatDateTime(pairingInvite.expiresAt),
              })}
            </p>
            <input
              className="settings-input settings-pairing-link-input"
              type="text"
              readOnly
              value={pairingInvite.link}
              aria-label={getMessage("settings.devices.pairingLinkLabel")}
              data-settings-pairing-link=""
            />
            <div className="settings-action-row">
              <button
                type="button"
                className="settings-button"
                data-settings-copy-link=""
                onClick={() => {
                  void handleCopyLink();
                }}
                disabled={copying}
              >
                {getMessage("settings.devices.copyLink")}
              </button>
            </div>
            <FeedbackMessage feedback={copyFeedback} />
          </div>
        ) : null}
      </section>
      {devices.length === 0 ? (
        <p className="settings-empty">
          {getMessage("settings.devices.empty")}
        </p>
      ) : (
        <ul className="settings-device-list">
          {devices.map((device) => {
            const deviceName =
              nonEmpty(device.name) ?? getMessage("settings.devices.unnamed");
            const model = nonEmpty(device.model);
            const pairedAt = nonEmpty(device.pairedAt);
            const pending = devicePending[device.id] === true;
            return (
              <li
                key={device.id}
                className="settings-device"
                data-settings-device={device.id}
                data-settings-device-status={device.status}
              >
                {device.status === "pending" ? (
                  <>
                    <div className="settings-device-header">
                      <span className="settings-device-name">
                        {deviceName}
                      </span>
                      <span className="settings-chip">
                        {getMessage(DEVICE_STATUS_LABEL_IDS[device.status])}
                      </span>
                    </div>
                    <p className="settings-device-meta">
                      {formatMessage("settings.devices.pendingDescription", {
                        name: deviceName,
                      })}
                    </p>
                    <div className="settings-action-row">
                      <button
                        type="button"
                        className="settings-button settings-button-primary"
                        data-settings-device-allow=""
                        onClick={() => {
                          void handleRespond(device.id, true);
                        }}
                        disabled={pending}
                      >
                        {getMessage("settings.devices.allow")}
                      </button>
                      <button
                        type="button"
                        className="settings-button"
                        data-settings-device-deny=""
                        onClick={() => {
                          void handleRespond(device.id, false);
                        }}
                        disabled={pending}
                      >
                        {getMessage("settings.devices.deny")}
                      </button>
                    </div>
                  </>
                ) : device.status === "paired" ? (
                  <>
                    <div className="settings-device-header">
                      <span className="settings-device-name">
                        {deviceName}
                      </span>
                      <span className="settings-chip">
                        {getMessage(DEVICE_STATUS_LABEL_IDS[device.status])}
                      </span>
                    </div>
                    <p className="settings-device-meta">
                      {model !== null
                        ? formatMessage("settings.devices.model", { model })
                        : getMessage("settings.devices.modelUnknown")}
                    </p>
                    {pairedAt !== null ? (
                      <p className="settings-device-meta">
                        {formatMessage("settings.devices.pairedAt", {
                          time: formatDateTime(pairedAt),
                        })}
                      </p>
                    ) : null}
                    <div className="settings-action-row">
                      <button
                        type="button"
                        className="settings-button settings-button-danger"
                        data-settings-device-revoke=""
                        onClick={() => {
                          openRevokeDialog(device.id);
                        }}
                      >
                        {getMessage("settings.devices.revoke")}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="settings-device-header">
                    <span className="settings-device-name">{deviceName}</span>
                    <span className="settings-chip">
                      {getMessage(DEVICE_STATUS_LABEL_IDS[device.status])}
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <FeedbackMessage feedback={deviceFeedback} />
      {revokeDialogOpen ? (
        <div className="settings-dialog-backdrop">
          <div
            className="settings-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-revoke-dialog-title"
            aria-describedby="settings-revoke-dialog-body"
            ref={revokeDialogRef}
            tabIndex={-1}
            data-settings-revoke-dialog=""
          >
            <h2
              id="settings-revoke-dialog-title"
              className="settings-dialog-title"
            >
              {getMessage("settings.devices.revokeConfirmTitle")}
            </h2>
            <p
              id="settings-revoke-dialog-body"
              className="settings-dialog-text"
            >
              {getMessage("settings.devices.revokeConfirmBody")}
            </p>
            <FeedbackMessage feedback={revokeError} />
            <div className="settings-dialog-buttons">
              <button
                type="button"
                className="settings-button"
                data-settings-revoke-cancel=""
                onClick={closeRevokeDialog}
                disabled={revokePending}
              >
                {getMessage("settings.devices.revokeCancel")}
              </button>
              <button
                type="button"
                className="settings-button settings-button-danger"
                data-settings-revoke-confirm=""
                onClick={() => {
                  void handleRevokeConfirm();
                }}
                disabled={revokePending}
              >
                {getMessage("settings.devices.revokeConfirmAction")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function DataSection({
  dataSource,
}: {
  dataSource: SettingsDataSource | null;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const mountedRef = useMountedRef();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useModalFocus(dialogRef, dialogOpen, {
    onEscape: () => {
      if (!erasing) {
        setDialogOpen(false);
        setFeedback(null);
      }
    },
  });

  const closeDialog = () => {
    if (erasing) {
      return;
    }
    setDialogOpen(false);
    setFeedback(null);
  };

  const handleConfirm = async () => {
    if (erasing) {
      return;
    }
    setErasing(true);
    setFeedback(null);
    try {
      await dataSource?.eraseAllData();
      if (!mountedRef.current) {
        return;
      }
      setDialogOpen(false);
      setFeedback({ tone: "status", messageId: "settings.data.erased" });
    } catch {
      if (!mountedRef.current) {
        return;
      }
      setFeedback({ tone: "alert", messageId: "settings.data.error" });
    } finally {
      if (mountedRef.current) {
        setErasing(false);
      }
    }
  };

  return (
    <div className="settings-section" data-settings-section-content="data">
      <p className="settings-description">
        {getMessage("settings.data.description")}
      </p>
      <div className="settings-action-row">
        <button
          type="button"
          className="settings-button settings-button-danger"
          data-settings-erase=""
          onClick={() => {
            setFeedback(null);
            setDialogOpen(true);
          }}
        >
          {getMessage("settings.data.erase")}
        </button>
      </div>
      {!dialogOpen ? <FeedbackMessage feedback={feedback} /> : null}
      {dialogOpen ? (
        <div className="settings-dialog-backdrop">
          <div
            className="settings-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-erase-dialog-title"
            aria-describedby="settings-erase-dialog-body"
            ref={dialogRef}
            tabIndex={-1}
            data-settings-erase-dialog=""
          >
            <h2
              id="settings-erase-dialog-title"
              className="settings-dialog-title"
            >
              {getMessage("settings.data.confirmTitle")}
            </h2>
            <p
              id="settings-erase-dialog-body"
              className="settings-dialog-text"
            >
              {getMessage("settings.data.confirmBody")}
            </p>
            {feedback?.tone === "alert" ? (
              <FeedbackMessage feedback={feedback} />
            ) : null}
            <div className="settings-dialog-buttons">
              <button
                type="button"
                className="settings-button"
                data-settings-confirm-cancel=""
                onClick={closeDialog}
                disabled={erasing}
              >
                {getMessage("settings.data.confirmCancel")}
              </button>
              <button
                type="button"
                className="settings-button settings-button-danger"
                data-settings-confirm-action=""
                onClick={() => {
                  void handleConfirm();
                }}
                disabled={erasing}
              >
                {getMessage(
                  erasing ? "settings.data.erasing" : "settings.data.confirmAction",
                )}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function SettingsStage({
  section,
  hubName,
  projects,
  dataSource,
  loading = false,
  error = false,
  onRetry,
  onSectionChange,
  onOpenExternalLink,
}: SettingsStageProps) {
  const [overview, setOverview] = useState<SettingsOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState<boolean>(
    dataSource !== null,
  );
  const [overviewError, setOverviewError] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    if (dataSource === null) {
      setOverviewLoading(false);
      return;
    }
    let cancelled = false;
    setOverviewLoading(true);
    setOverviewError(false);
    dataSource
      .fetchOverview()
      .then((result) => {
        if (cancelled) {
          return;
        }
        setOverview(normalizeOverview(result));
        setOverviewLoading(false);
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setOverviewError(true);
        setOverviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dataSource, retryToken]);

  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const updateOverview = useCallback(
    (updater: (previous: SettingsOverview) => SettingsOverview) => {
      setOverview((previous) => updater(previous ?? createDefaultOverview()));
    },
    [],
  );

  const handleModelRoleSaved = useCallback(
    (saved: ModelRoleAssignment) => {
      updateOverview((previous) => ({
        ...previous,
        modelRoles: resolveModelRoles(previous.modelRoles).map((entry) =>
          entry.role === saved.role ? saved : entry,
        ),
      }));
    },
    [updateOverview],
  );

  const handleRetry = () => {
    onRetry?.();
    setRetryToken((value) => value + 1);
  };

  const handleTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
  ) => {
    const currentIndex = SETTINGS_SECTIONS.indexOf(section);
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % SETTINGS_SECTIONS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex =
        (currentIndex - 1 + SETTINGS_SECTIONS.length) %
        SETTINGS_SECTIONS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = SETTINGS_SECTIONS.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    const nextSection = SETTINGS_SECTIONS[nextIndex];
    if (nextSection === undefined) {
      return;
    }
    onSectionChange?.(nextSection);
    tabRefs.current[nextSection]?.focus();
  };

  if (error || overviewError) {
    return (
      <div
        className="settings-stage"
        data-settings-stage=""
        data-settings-error=""
      >
        <div
          className="settings-status settings-status-error"
          role="alert"
        >
          <p className="settings-status-text">
            {getMessage("settings.error.load")}
          </p>
          <button
            type="button"
            className="settings-button"
            data-settings-retry=""
            onClick={handleRetry}
          >
            {getMessage("settings.retry")}
          </button>
        </div>
      </div>
    );
  }

  if (
    loading ||
    (dataSource !== null && overviewLoading && overview === null)
  ) {
    return (
      <div
        className="settings-stage"
        data-settings-stage=""
        data-settings-loading=""
      >
        <p
          className="settings-status"
          role="status"
          aria-live="polite"
        >
          {getMessage("settings.loading")}
        </p>
      </div>
    );
  }

  const effectiveOverview = overview ?? createDefaultOverview();

  let panelContent: ReactNode = null;
  switch (section) {
    case "general":
      panelContent = <GeneralSection hubName={hubName} dataSource={dataSource} />;
      break;
    case "modelRoles":
      panelContent = (
        <ModelRolesSection
          overview={effectiveOverview}
          dataSource={dataSource}
          onModelRoleSaved={handleModelRoleSaved}
        />
      );
      break;
    case "providers":
      panelContent = (
        <SettingsProvidersSection
          overview={effectiveOverview}
          dataSource={dataSource}
          onOpenExternalLink={onOpenExternalLink}
          onUpdateOverview={updateOverview}
        />
      );
      break;
    case "projects":
      panelContent = (
        <ProjectsSection projects={projects} dataSource={dataSource} />
      );
      break;
    case "devices":
      panelContent = (
        <SettingsDevicesSection
          overview={effectiveOverview}
          dataSource={dataSource}
          onUpdateOverview={updateOverview}
        />
      );
      break;
    case "data":
      panelContent = <DataSection dataSource={dataSource} />;
      break;
  }

  return (
    <div className="settings-stage" data-settings-stage="">
      <div
        className="settings-subnav"
        role="tablist"
        aria-label={getMessage("settings.subnav.label")}
        aria-orientation="horizontal"
      >
        {SETTINGS_SECTIONS.map((entry) => {
          const active = entry === section;
          return (
            <button
              key={entry}
              ref={(element) => {
                tabRefs.current[entry] = element;
              }}
              type="button"
              className="settings-subnav-tab"
              id={`settings-tab-${entry}`}
              role="tab"
              aria-selected={active}
              aria-controls={`settings-panel-${entry}`}
              tabIndex={active ? 0 : -1}
              data-settings-tab={entry}
              onClick={() => {
                onSectionChange?.(entry);
              }}
              onKeyDown={handleTabKeyDown}
            >
              {getMessage(SECTION_LABEL_IDS[entry])}
            </button>
          );
        })}
      </div>
      <div
        className="settings-panel"
        id={`settings-panel-${section}`}
        role="tabpanel"
        aria-labelledby={`settings-tab-${section}`}
        data-settings-panel={section}
      >
        <h2 className="sr-only">{getMessage(SECTION_LABEL_IDS[section])}</h2>
        {panelContent}
      </div>
    </div>
  );
}
