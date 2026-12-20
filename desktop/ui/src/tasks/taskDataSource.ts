import type { ArtifactPayload } from "../cards/cardWire";
import type { HubTransport, TaskReadOutcome } from "../transport/hubTransport";
import type { ViewStore } from "../view/viewStore";
import { createTaskCommandError } from "./taskModel";
import type {
  CancelDroneCommand,
  CancelDroneResult,
  DroneTranscriptEntry,
  SettleTaskCommand,
  SettleTaskResult,
  SteerDroneCommand,
  SteerDroneResult,
  TaskDataSource,
  TaskTimelineEntry,
} from "./taskWire";

function unwrapOutcome<T>(outcome: TaskReadOutcome<T>): T {
  if (outcome.kind === "error") {
    throw createTaskCommandError(outcome.error);
  }
  return outcome.value;
}

export function createTransportTaskDataSource(
  transport: HubTransport,
  store: ViewStore,
): TaskDataSource {
  return {
    async fetchTaskTimeline(
      taskId: string,
    ): Promise<readonly TaskTimelineEntry[]> {
      return unwrapOutcome(await transport.fetchTaskTimeline(taskId));
    },

    async fetchDroneTranscript(
      droneId: string,
    ): Promise<readonly DroneTranscriptEntry[]> {
      return unwrapOutcome(await transport.fetchDroneTranscript(droneId));
    },

    async fetchArtifact(artifactId: string): Promise<ArtifactPayload> {
      return unwrapOutcome(await transport.fetchArtifact(artifactId));
    },

    async settleTask(command: SettleTaskCommand): Promise<SettleTaskResult> {
      const result = unwrapOutcome(await transport.settleTask(command));
      store.getState().upsertTaskRecord(result.task);
      return result;
    },

    async steerDrone(command: SteerDroneCommand): Promise<SteerDroneResult> {
      const result = unwrapOutcome(await transport.steerDrone(command));
      store.getState().upsertDroneRecord(result.drone);
      return result;
    },

    async cancelDrone(command: CancelDroneCommand): Promise<CancelDroneResult> {
      const result = unwrapOutcome(await transport.cancelDrone(command));
      store.getState().upsertDroneRecord(result.drone);
      return result;
    },
  };
}
