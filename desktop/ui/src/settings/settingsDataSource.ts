import type { HubTransport } from "../transport/hubTransport";
import type { ViewStore } from "../view/viewStore";
import { parseSettingsProjectRecord } from "./settingsModel";
import type {
  ChatProviderId,
  DevicePairingInvite,
  ModelRoleAssignment,
  ProviderSignInResult,
  SettingsCommand,
  SettingsDataSource,
  SettingsOverview,
  SettingsProjectRecord,
  SettingsReadOutcome,
  UpdateProjectInput,
} from "./settingsWire";

function unwrapOutcome<T>(outcome: SettingsReadOutcome<T>): T {
  if (outcome.kind === "error") {
    throw new Error(outcome.error.message);
  }
  return outcome.value;
}

export function createTransportSettingsDataSource(
  transport: Pick<
    HubTransport,
    "fetchSettingsOverview" | "sendSettingsCommand" | "sendCommand"
  >,
  store: ViewStore,
): SettingsDataSource {
  return {
    async fetchOverview(): Promise<SettingsOverview> {
      return unwrapOutcome(await transport.fetchSettingsOverview());
    },

    async setHubName(hubName: string): Promise<string> {
      const trimmed = hubName.trim();
      if (trimmed.length === 0) {
        throw new Error("Hub name must not be empty");
      }
      const outcome = await transport.sendCommand({
        type: "set_hub_name",
        content: { hubName: trimmed },
      });
      if (outcome.kind === "error") {
        throw new Error(outcome.error.message);
      }
      const result = outcome.result;
      if (result.type !== "hub_name_set") {
        throw new Error("unexpected hub name command result");
      }
      const name = result.content.hubName;
      if (typeof name !== "string" || name.trim().length === 0) {
        throw new Error("hub name command result is empty");
      }
      store.getState().applyHubName(name);
      return name;
    },

    async setModelRole(
      assignment: ModelRoleAssignment,
    ): Promise<ModelRoleAssignment> {
      const result = unwrapOutcome(
        await transport.sendSettingsCommand({
          type: "set_model_role",
          content: assignment,
        }),
      );
      if (result.type !== "model_role_set") {
        throw new Error("unexpected model role command result");
      }
      return result.content;
    },

    async startProviderSignIn(
      provider: ChatProviderId,
    ): Promise<ProviderSignInResult> {
      const result = unwrapOutcome(
        await transport.sendSettingsCommand({
          type: "provider_sign_in",
          content: { provider },
        }),
      );
      if (result.type !== "provider_sign_in_started") {
        throw new Error("unexpected provider sign-in command result");
      }
      return {
        provider: result.content.provider,
        verification: result.content.verification,
        authUrl: result.content.authUrl,
      };
    },

    async startDevicePairing(): Promise<DevicePairingInvite> {
      const result = unwrapOutcome(
        await transport.sendSettingsCommand({
          type: "start_device_pairing",
          content: {},
        }),
      );
      if (result.type !== "device_pairing_started") {
        throw new Error("unexpected device pairing command result");
      }
      return {
        link: result.content.link,
        expiresAt: result.content.expiresAt,
      };
    },

    async respondToPairing(pairingId: string, approve: boolean): Promise<void> {
      const result = unwrapOutcome(
        await transport.sendSettingsCommand({
          type: "respond_device_pairing",
          content: { pairingId, approve },
        }),
      );
      if (result.type !== "device_pairing_resolved") {
        throw new Error("unexpected device pairing response result");
      }
    },

    async revokeDevice(deviceId: string): Promise<void> {
      const result = unwrapOutcome(
        await transport.sendSettingsCommand({
          type: "revoke_device",
          content: { deviceId },
        }),
      );
      if (result.type !== "device_revoked") {
        throw new Error("unexpected device revocation command result");
      }
    },

    async updateProject(
      input: UpdateProjectInput,
    ): Promise<SettingsProjectRecord> {
      const trimmedName = input.name.trim();
      if (trimmedName.length === 0) {
        throw new Error("Project name must not be empty");
      }
      const command: SettingsCommand = {
        type: "update_project",
        content: {
          projectId: input.projectId,
          name: trimmedName,
          autonomy: input.autonomy,
        },
      };
      const result = unwrapOutcome(
        await transport.sendSettingsCommand(command),
      );
      if (result.type !== "project_updated") {
        throw new Error("unexpected project update command result");
      }
      const project = parseSettingsProjectRecord(result.content.project);
      if (project === null) {
        throw new Error("updated project response is invalid");
      }
      store.getState().applyProjectSettings(project.id, {
        name: project.name,
        autonomy: project.autonomy,
      });
      return project;
    },

    async eraseAllData(): Promise<void> {
      const result = unwrapOutcome(
        await transport.sendSettingsCommand({
          type: "erase_all_data",
          content: {},
        }),
      );
      if (result.type !== "data_erased") {
        throw new Error("unexpected erase data command result");
      }
    },
  };
}
