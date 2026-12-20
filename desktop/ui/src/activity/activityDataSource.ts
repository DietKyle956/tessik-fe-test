import type { HubTransport } from "../transport/hubTransport";
import type { ViewStore } from "../view/viewStore";
import {
  ActivityReadError,
  type ActivityDataSource,
  type ActivityEventRecord,
} from "./activityWire";

export function createTransportActivityDataSource(
  transport: HubTransport,
  store: ViewStore,
): ActivityDataSource {
  return {
    async fetchActivityEvents(): Promise<readonly ActivityEventRecord[]> {
      const outcome = await transport.fetchActivityEvents();
      if (outcome.kind === "error") {
        throw new ActivityReadError(outcome.error);
      }
      store.getState().applyActivityEvents(outcome.value);
      return outcome.value;
    },
  };
}
