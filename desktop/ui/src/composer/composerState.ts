export interface SendMessagePayload {
  text: string;
  projectId?: string;
  taskId?: string;
  cardId?: string;
}

export interface SendMessageCommand {
  type: "send_message";
  payload: SendMessagePayload;
}

export interface SteeringCounts {
  queuedSteering: number;
  queuedFollowUp: number;
  liveSteered: number;
}

export type ComposerStreamUpdate =
  | {
      type: "steering_updated";
      queuedSteering: number;
      queuedFollowUp: number;
      liveSteered: number;
    }
  | {
      type: "session_status";
      state: "idle" | "busy" | "compacting" | "exited";
    };

export type ComposerTurnStatus = "idle" | "busy";

export interface ComposerTurnState {
  status: ComposerTurnStatus;
  steering: SteeringCounts;
}

export const IDLE_STEERING_COUNTS: SteeringCounts = {
  queuedSteering: 0,
  queuedFollowUp: 0,
  liveSteered: 0,
};

export type ComposerSteeringKind =
  | "live_steered"
  | "queued_steering"
  | "queued_follow_up";

export interface ComposerSteeringEntry {
  kind: ComposerSteeringKind;
  count: number;
  messageId:
    | "composer.steering.liveSteered"
    | "composer.steering.queuedSteering"
    | "composer.steering.queuedFollowUp";
}

export function createComposerTurnState(): ComposerTurnState {
  return {
    status: "idle",
    steering: { ...IDLE_STEERING_COUNTS },
  };
}

function sanitizeCount(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const floored = Math.floor(value);
  return floored > 0 ? floored : 0;
}

function steeringEquals(a: SteeringCounts, b: SteeringCounts): boolean {
  return (
    a.queuedSteering === b.queuedSteering &&
    a.queuedFollowUp === b.queuedFollowUp &&
    a.liveSteered === b.liveSteered
  );
}

function isIdleSteering(counts: SteeringCounts): boolean {
  return (
    counts.queuedSteering === 0 &&
    counts.queuedFollowUp === 0 &&
    counts.liveSteered === 0
  );
}

export function reduceComposerStreamUpdate(
  state: ComposerTurnState,
  update: ComposerStreamUpdate,
): ComposerTurnState {
  switch (update.type) {
    case "steering_updated": {
      const steering: SteeringCounts = {
        queuedSteering: sanitizeCount(update.queuedSteering),
        queuedFollowUp: sanitizeCount(update.queuedFollowUp),
        liveSteered: sanitizeCount(update.liveSteered),
      };
      const hasPending = !isIdleSteering(steering);
      const status: ComposerTurnStatus = hasPending ? "busy" : state.status;
      if (status === state.status && steeringEquals(steering, state.steering)) {
        return state;
      }
      return { status, steering };
    }
    case "session_status": {
      if (update.state === "idle" || update.state === "exited") {
        if (state.status === "idle" && isIdleSteering(state.steering)) {
          return state;
        }
        return {
          status: "idle",
          steering: { ...IDLE_STEERING_COUNTS },
        };
      }
      if (state.status === "busy") {
        return state;
      }
      return {
        status: "busy",
        steering: { ...state.steering },
      };
    }
    default:
      return state;
  }
}

export function beginComposerTurn(state: ComposerTurnState): ComposerTurnState {
  if (state.status === "busy") {
    return state;
  }
  return {
    status: "busy",
    steering: { ...IDLE_STEERING_COUNTS },
  };
}

export function getComposerSteeringEntries(
  state: ComposerTurnState,
): readonly ComposerSteeringEntry[] {
  if (state.status !== "busy") {
    return [];
  }
  const entries: ComposerSteeringEntry[] = [];
  if (state.steering.liveSteered > 0) {
    entries.push({
      kind: "live_steered",
      count: state.steering.liveSteered,
      messageId: "composer.steering.liveSteered",
    });
  }
  if (state.steering.queuedSteering > 0) {
    entries.push({
      kind: "queued_steering",
      count: state.steering.queuedSteering,
      messageId: "composer.steering.queuedSteering",
    });
  }
  if (state.steering.queuedFollowUp > 0) {
    entries.push({
      kind: "queued_follow_up",
      count: state.steering.queuedFollowUp,
      messageId: "composer.steering.queuedFollowUp",
    });
  }
  return entries;
}

export interface ComposerScopeInput {
  projectId?: string | null;
  taskId?: string;
  cardId?: string;
}

function normalizeScopeValue(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function buildSendMessageCommand(
  text: string,
  scope?: ComposerScopeInput,
): SendMessageCommand | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const payload: SendMessagePayload = { text: trimmed };
  const projectId = normalizeScopeValue(scope?.projectId);
  if (projectId !== undefined) {
    payload.projectId = projectId;
  }
  const taskId = normalizeScopeValue(scope?.taskId);
  if (taskId !== undefined) {
    payload.taskId = taskId;
  }
  const cardId = normalizeScopeValue(scope?.cardId);
  if (cardId !== undefined) {
    payload.cardId = cardId;
  }
  return { type: "send_message", payload };
}

export interface ComposerKeyInput {
  key: string;
  shiftKey: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
}

export function isComposerSendKey(input: ComposerKeyInput): boolean {
  if (input.key !== "Enter") {
    return false;
  }
  if (input.shiftKey || input.altKey || input.isComposing) {
    return false;
  }
  return true;
}
