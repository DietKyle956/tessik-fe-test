import type { SettingsSection } from "../cards/cardWire";
import type { ViewErrorInfo } from "../view/viewStore";

export const MODEL_ROLES = [
  "mind",
  "drone",
  "special_circumstances",
  "sub_mind",
] as const;

export type ModelRole = (typeof MODEL_ROLES)[number];

export const CHAT_PROVIDERS = ["deepseek", "zai"] as const;
export type ChatProviderId = (typeof CHAT_PROVIDERS)[number];

export const PROVIDERS = ["deepseek", "zai", "local_jev"] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export const THINKING_LEVELS = ["low", "medium", "high"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

export const VERIFICATION_STATES = [
  "verified",
  "rejected",
  "unverified",
] as const;
export type VerificationState = (typeof VERIFICATION_STATES)[number];

export const PROJECT_AUTONOMIES = ["ask", "local-merge", "open-pr"] as const;
export type ProjectAutonomy = (typeof PROJECT_AUTONOMIES)[number];

export const PROJECT_KINDS = ["personal", "standard"] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];

export const DEVICE_STATUSES = ["pending", "paired", "revoked"] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

export const RELAY_STATUSES = [
  "unconfigured",
  "connecting",
  "connected",
  "disconnected",
  "error",
] as const;
export type RelayStatusValue = (typeof RELAY_STATUSES)[number];

export const DEFAULT_MODEL_BY_PROVIDER: Record<ProviderId, string> = {
  deepseek: "deepseek-v4-flash",
  zai: "glm-5.3-flashx",
  local_jev: "jev-1.14",
};

export interface ModelRoleAssignment {
  role: ModelRole;
  provider: ProviderId;
  modelId: string;
  thinkingLevel: ThinkingLevel | null;
}

export const DEFAULT_MODEL_ROLES: readonly ModelRoleAssignment[] = [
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
];

export interface ProviderStatusRow {
  provider: ChatProviderId;
  configured: boolean;
  verification: VerificationState;
}

export interface DeviceRecord {
  id: string;
  name: string;
  model: string | null;
  status: DeviceStatus;
  pairedAt: string | null;
  lastSeenAt: string | null;
  revokedAt: string | null;
}

export interface RelayStatus {
  status: RelayStatusValue;
  url: string | null;
}

export interface SettingsOverview {
  modelRoles: ModelRoleAssignment[];
  providers: ProviderStatusRow[];
  devices: DeviceRecord[];
  relay: RelayStatus;
}

export interface DevicePairingInvite {
  link: string;
  expiresAt: string;
}

export interface ProviderSignInResult {
  provider: ChatProviderId;
  verification: VerificationState | null;
  authUrl: string | null;
}

export interface SettingsProjectRecord {
  id: string;
  key: string;
  name: string;
  kind: ProjectKind;
  autonomy: ProjectAutonomy;
  defaultRepoName: string | null;
  curvedProjectKey: string | null;
  personal: boolean;
}

export interface UpdateProjectInput {
  projectId: string;
  name: string;
  autonomy: ProjectAutonomy;
}

export type SettingsCommand =
  | {
      type: "set_model_role";
      content: ModelRoleAssignment;
    }
  | {
      type: "provider_sign_in";
      content: { provider: ChatProviderId };
    }
  | {
      type: "start_device_pairing";
      content: Record<string, never>;
    }
  | {
      type: "respond_device_pairing";
      content: { pairingId: string; approve: boolean };
    }
  | {
      type: "revoke_device";
      content: { deviceId: string };
    }
  | {
      type: "update_project";
      content: {
        projectId: string;
        name: string;
        autonomy: ProjectAutonomy;
      };
    }
  | {
      type: "erase_all_data";
      content: Record<string, never>;
    };

export type SettingsCommandResult =
  | {
      type: "model_role_set";
      content: ModelRoleAssignment;
    }
  | {
      type: "provider_sign_in_started";
      content: {
        provider: ChatProviderId;
        verification: VerificationState | null;
        authUrl: string | null;
      };
    }
  | {
      type: "device_pairing_started";
      content: DevicePairingInvite;
    }
  | {
      type: "device_pairing_resolved";
      content: { pairingId: string; approved: boolean };
    }
  | {
      type: "device_revoked";
      content: { deviceId: string };
    }
  | {
      type: "project_updated";
      content: { project: unknown };
    }
  | {
      type: "data_erased";
      content: Record<string, never>;
    };

export interface SettingsDataSource {
  fetchOverview(): Promise<SettingsOverview>;
  setHubName(hubName: string): Promise<string>;
  setModelRole(assignment: ModelRoleAssignment): Promise<ModelRoleAssignment>;
  startProviderSignIn(
    provider: ChatProviderId,
  ): Promise<ProviderSignInResult>;
  startDevicePairing(): Promise<DevicePairingInvite>;
  respondToPairing(pairingId: string, approve: boolean): Promise<void>;
  revokeDevice(deviceId: string): Promise<void>;
  updateProject(input: UpdateProjectInput): Promise<SettingsProjectRecord>;
  eraseAllData(): Promise<void>;
}

export interface SettingsStageProps {
  section: SettingsSection;
  hubName: string | null;
  projects: readonly SettingsProjectRecord[];
  dataSource: SettingsDataSource | null;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  onSectionChange?: (section: SettingsSection) => void;
  onOpenExternalLink?: (url: string) => void;
}

export type SettingsReadOutcome<T> =
  | { kind: "ok"; value: T }
  | { kind: "error"; error: ViewErrorInfo };
