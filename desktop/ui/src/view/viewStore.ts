import { createStore, type StoreApi } from "zustand/vanilla";
import { useSyncExternalStore } from "react";
import {
  ActorKind,
  CardAuthor,
  CardStatus,
  type CardAnsweredEvent,
  type CardCreatedEvent,
  type CardRevisedEvent,
  type CardSnapshot,
  type CardWithdrawnEvent,
  type DeviceSnapshot,
  type DroneSnapshot,
  type HubNameSetEvent,
  type ProjectSnapshot,
  type SessionSnapshot,
  type Snapshot,
  type StandingDirectionSnapshot,
  type TaskSnapshot,
} from "../contract/generated";
import type {
  ProjectOption,
  ShellActivityItem,
  ShellCardItem,
  ShellTaskItem,
} from "../shell/shellData";
import {
  parseDroneRecord,
  parseProjectRecord,
  parseTaskRecord,
} from "../tasks/taskModel";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import { mergeActivityEvents } from "../activity/activityModel";
import {
  createEmptyActivityPayload,
  type ActivityActorKind,
  type ActivityEventRecord,
  type ActivityVisibleEventType,
} from "../activity/activityWire";
import { applyConversationUpdate as applyConversationModelUpdate } from "../conversation/conversationModel";
import type {
  ConversationItem,
  ConversationLiveUpdate,
  ConversationStatus,
} from "../conversation/conversationWire";

export type ViewConnectionStatus =
  | "idle"
  | "loading_snapshot"
  | "connecting"
  | "live"
  | "reconnecting"
  | "resyncing"
  | "error";

export interface ViewErrorInfo {
  code: string;
  message: string;
  retryable: boolean;
  requestId?: string;
  generic: boolean;
}

export type ViewEvent =
  | { eventType: "card_created"; event: CardCreatedEvent }
  | { eventType: "card_answered"; event: CardAnsweredEvent }
  | { eventType: "card_revised"; event: CardRevisedEvent }
  | { eventType: "card_withdrawn"; event: CardWithdrawnEvent }
  | { eventType: "hub_name_set"; event: HubNameSetEvent };

export type EventApplyResult =
  | { outcome: "applied"; seq: number }
  | { outcome: "duplicate"; seq: number }
  | { outcome: "gap"; expectedSeq: number; receivedSeq: number }
  | { outcome: "semantic_mismatch"; reason: string };

export interface SnapshotEntities {
  projects?: readonly unknown[];
  tasks?: readonly unknown[];
  drones?: readonly unknown[];
  sessions?: readonly unknown[];
  devices?: readonly unknown[];
}

export interface ViewStoreState {
  status: ViewConnectionStatus;
  hubName: string | null;
  protocolVersion: string | null;
  recordId: string | null;
  seq: number;
  snapshot: Snapshot | null;
  cards: readonly CardSnapshot[];
  projects: readonly ProjectSnapshot[];
  tasks: readonly TaskSnapshot[];
  drones: readonly DroneSnapshot[];
  sessions: readonly SessionSnapshot[];
  devices: readonly DeviceSnapshot[];
  standingDirections: readonly StandingDirectionSnapshot[];
  activityEvents: readonly ActivityEventRecord[];
  conversationItems: readonly ConversationItem[];
  conversationStatus: ConversationStatus;
  error: ViewErrorInfo | null;
  lastResyncReason: string | null;
  resyncCount: number;
  reconnectCount: number;
  setStatus(status: ViewConnectionStatus): void;
  applySnapshot(snapshot: Snapshot, entities?: SnapshotEntities): void;
  applyHubName(hubName: string): void;
  applyProjectSettings(
    projectId: string,
    patch: { name?: string; autonomy?: string },
  ): void;
  applyEvent(event: ViewEvent): EventApplyResult;
  subscribeNewCard(listener: (card: CardSnapshot) => void): () => void;
  applyActivityEvents(records: readonly ActivityEventRecord[]): void;
  applyActivityEvent(record: ActivityEventRecord): EventApplyResult;
  applyConversationHistory(items: readonly ConversationItem[]): void;
  applyConversationUpdate(update: ConversationLiveUpdate): void;
  applyCardDetail(card: CardSnapshot): void;
  markCardRead(cardId: string, readAt: string): void;
  upsertTaskRecord(record: TaskRecord): void;
  upsertDroneRecord(record: DroneRecord): void;
  setError(error: ViewErrorInfo | null): void;
  noteResync(reason: string): void;
  noteReconnect(): void;
  reset(): void;
}

export type ViewStore = StoreApi<ViewStoreState>;

interface ViewStoreData {
  status: ViewConnectionStatus;
  hubName: string | null;
  protocolVersion: string | null;
  recordId: string | null;
  seq: number;
  snapshot: Snapshot | null;
  cards: readonly CardSnapshot[];
  projects: readonly ProjectSnapshot[];
  tasks: readonly TaskSnapshot[];
  drones: readonly DroneSnapshot[];
  sessions: readonly SessionSnapshot[];
  devices: readonly DeviceSnapshot[];
  standingDirections: readonly StandingDirectionSnapshot[];
  activityEvents: readonly ActivityEventRecord[];
  conversationItems: readonly ConversationItem[];
  conversationStatus: ConversationStatus;
  error: ViewErrorInfo | null;
  lastResyncReason: string | null;
  resyncCount: number;
  reconnectCount: number;
}

function createInitialData(): ViewStoreData {
  return {
    status: "idle",
    hubName: null,
    protocolVersion: null,
    recordId: null,
    seq: 0,
    snapshot: null,
    cards: [],
    projects: [],
    tasks: [],
    drones: [],
    sessions: [],
    devices: [],
    standingDirections: [],
    activityEvents: [],
    conversationItems: [],
    conversationStatus: "idle",
    error: null,
    lastResyncReason: null,
    resyncCount: 0,
    reconnectCount: 0,
  };
}

function mapActorKindToCardAuthor(kind: ActorKind): CardAuthor {
  switch (kind) {
    case ActorKind.Host:
      return CardAuthor.Host;
    case ActorKind.Mind:
      return CardAuthor.Mind;
    case ActorKind.Drone:
      return CardAuthor.Drone;
  }
}

function mapActorKindToActivityActor(kind: ActorKind): ActivityActorKind {
  switch (kind) {
    case ActorKind.Host:
      return "host";
    case ActorKind.Mind:
      return "mind";
    case ActorKind.Drone:
      return "drone";
  }
}

interface CardActivityEventSource {
  seq: number;
  createdAt: string;
  actor: { kind: ActorKind };
  refs: {
    projectId?: string;
    taskId?: string;
    droneId?: string;
    cardId?: string;
    sessionId?: string;
  };
  payload: { cardId: string; status: string };
}

function buildCardActivityRecord(
  type: ActivityVisibleEventType,
  event: CardActivityEventSource,
  cardTitle: string,
): ActivityEventRecord {
  const refs = {
    projectId: event.refs.projectId ?? null,
    taskId: event.refs.taskId ?? null,
    droneId: event.refs.droneId ?? null,
    cardId: event.refs.cardId ?? null,
    sessionId: event.refs.sessionId ?? null,
  };
  const payload = createEmptyActivityPayload();
  payload.projectId = refs.projectId;
  payload.cardId = event.payload.cardId;
  payload.cardTitle = cardTitle;
  payload.cardStatus = String(event.payload.status);
  return {
    seq: event.seq,
    type,
    createdAt: event.createdAt,
    actorKind: mapActorKindToActivityActor(event.actor.kind),
    refs,
    payload,
    visible: true,
  };
}

function applyCardCreated(
  state: ViewStoreState,
  event: CardCreatedEvent,
): { data: Partial<ViewStoreData> } | { mismatch: string } {
  const cardId = event.payload.cardId;
  if (state.cards.some((card) => card.id === cardId)) {
    return { mismatch: `card_created_duplicate:${cardId}` };
  }

  const refs = event.refs;
  const card = {
    id: cardId,
    projectId: refs.projectId ?? null,
    taskId: refs.taskId ?? null,
    droneId: refs.droneId ?? null,
    sessionId: refs.sessionId ?? null,
    author: mapActorKindToCardAuthor(event.actor.kind),
    title: event.payload.title,
    status: event.payload.status,
    currentRevisionId: event.payload.revisionId,
    actions: [],
    readAt: null,
    answeredAt: null,
    withdrawnAt: null,
    createdAt: event.createdAt,
    updatedAt: event.createdAt,
  } as unknown as CardSnapshot;

  const cards = [...state.cards, card];
  const snapshot =
    state.snapshot === null
      ? null
      : { ...state.snapshot, cards: [...state.snapshot.cards, card], seq: event.seq };

  return {
    data: {
      cards,
      seq: event.seq,
      snapshot,
    },
  };
}

function applyCardAnswered(
  state: ViewStoreState,
  event: CardAnsweredEvent,
): { data: Partial<ViewStoreData> } | { mismatch: string } {
  const cardId = event.payload.cardId;
  const index = state.cards.findIndex((card) => card.id === cardId);
  if (index === -1) {
    return { mismatch: `card_answered_missing_card:${cardId}` };
  }

  const existing = state.cards[index];
  const updated = {
    ...existing,
    status: event.payload.status,
    currentRevisionId: event.payload.revisionId,
    updatedAt: event.createdAt,
    ...(event.payload.status === CardStatus.Answered
      ? { answeredAt: event.createdAt }
      : {}),
    ...(event.payload.status === CardStatus.Withdrawn
      ? { withdrawnAt: event.createdAt }
      : {}),
  } as CardSnapshot;

  const cards = state.cards.map((card, cardIndex) =>
    cardIndex === index ? updated : card,
  );
  const snapshot =
    state.snapshot === null
      ? null
      : {
          ...state.snapshot,
          cards: state.snapshot.cards.map((card) =>
            card.id === cardId ? updated : card,
          ),
          seq: event.seq,
        };

  return {
    data: {
      cards,
      seq: event.seq,
      snapshot,
    },
  };
}

function applyCardRevised(
  state: ViewStoreState,
  event: CardRevisedEvent,
): { data: Partial<ViewStoreData> } | { mismatch: string } {
  const cardId = event.payload.cardId;
  const existing = state.cards.find((card) => card.id === cardId);
  if (existing === undefined) {
    return { mismatch: `card_revised_missing_card:${cardId}` };
  }

  const updated = {
    ...existing,
    title: event.payload.title,
    status: event.payload.status,
    currentRevisionId: event.payload.revisionId,
    updatedAt: event.createdAt,
  } as CardSnapshot;

  const cards = state.cards.map((card) =>
    card.id === cardId ? updated : card,
  );
  const snapshot =
    state.snapshot === null
      ? null
      : {
          ...state.snapshot,
          cards: state.snapshot.cards.map((card) =>
            card.id === cardId ? updated : card,
          ),
          seq: event.seq,
        };

  return {
    data: {
      cards,
      snapshot,
      seq: event.seq,
    },
  };
}

function applyCardWithdrawn(
  state: ViewStoreState,
  event: CardWithdrawnEvent,
): { data: Partial<ViewStoreData> } | { mismatch: string } {
  const cardId = event.payload.cardId;
  const existing = state.cards.find((card) => card.id === cardId);
  if (existing === undefined) {
    return { mismatch: `card_withdrawn_missing_card:${cardId}` };
  }

  const updated = {
    ...existing,
    title: event.payload.title,
    status: event.payload.status,
    currentRevisionId: event.payload.revisionId,
    withdrawnAt: event.createdAt,
    updatedAt: event.createdAt,
  } as CardSnapshot;

  const cards = state.cards.map((card) =>
    card.id === cardId ? updated : card,
  );
  const snapshot =
    state.snapshot === null
      ? null
      : {
          ...state.snapshot,
          cards: state.snapshot.cards.map((card) =>
            card.id === cardId ? updated : card,
          ),
          seq: event.seq,
        };

  return {
    data: {
      cards,
      snapshot,
      seq: event.seq,
    },
  };
}

function isSameCardDetail(
  existing: CardSnapshot,
  updated: CardSnapshot,
): boolean {
  if (
    existing.author !== updated.author ||
    existing.title !== updated.title ||
    existing.status !== updated.status ||
    existing.currentRevisionId !== updated.currentRevisionId ||
    (existing.projectId ?? null) !== (updated.projectId ?? null) ||
    (existing.taskId ?? null) !== (updated.taskId ?? null) ||
    (existing.droneId ?? null) !== (updated.droneId ?? null) ||
    (existing.sessionId ?? null) !== (updated.sessionId ?? null) ||
    (existing.readAt ?? null) !== (updated.readAt ?? null) ||
    (existing.answeredAt ?? null) !== (updated.answeredAt ?? null) ||
    (existing.withdrawnAt ?? null) !== (updated.withdrawnAt ?? null) ||
    (existing.createdAt ?? null) !== (updated.createdAt ?? null) ||
    (existing.updatedAt ?? null) !== (updated.updatedAt ?? null)
  ) {
    return false;
  }
  if (existing.actions.length !== updated.actions.length) {
    return false;
  }
  for (let index = 0; index < existing.actions.length; index += 1) {
    if (
      JSON.stringify(existing.actions[index]) !==
      JSON.stringify(updated.actions[index])
    ) {
      return false;
    }
  }
  return true;
}

interface ProjectSettingsPatch {
  name?: string;
  autonomy?: string;
}

function applyProjectPatchToEntry(
  entry: unknown,
  projectId: string,
  patch: ProjectSettingsPatch,
): { matched: boolean; changed: boolean; value: unknown } {
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
    return { matched: false, changed: false, value: entry };
  }
  const parsed = parseProjectRecord(entry);
  if (parsed === null || parsed.id !== projectId) {
    return { matched: false, changed: false, value: entry };
  }
  const record = entry as Record<string, unknown>;
  let changed = false;
  const next: Record<string, unknown> = { ...record };
  if (patch.name !== undefined && record.name !== patch.name) {
    next.name = patch.name;
    changed = true;
  }
  if (patch.autonomy !== undefined && record.autonomy !== patch.autonomy) {
    next.autonomy = patch.autonomy;
    changed = true;
  }
  return { matched: true, changed, value: changed ? next : entry };
}

export function createViewStore(): ViewStore {
  const newCardListeners = new Set<(card: CardSnapshot) => void>();
  return createStore<ViewStoreState>((set, get) => ({
    ...createInitialData(),

    setStatus(status) {
      if (get().status === status) {
        return;
      }
      set({ status });
    },

    applySnapshot(snapshot, entities) {
      const projects = entities?.projects ?? snapshot.projects;
      const tasks = entities?.tasks ?? snapshot.tasks;
      const drones = entities?.drones ?? snapshot.drones;
      const sessions = entities?.sessions ?? snapshot.sessions;
      const devices = entities?.devices ?? snapshot.devices;
      set({
        hubName: snapshot.hubName,
        protocolVersion: snapshot.protocolVersion,
        recordId: snapshot.recordId,
        seq: snapshot.seq,
        snapshot,
        cards: [...snapshot.cards],
        projects: [...projects] as unknown as ProjectSnapshot[],
        tasks: [...tasks] as unknown as TaskSnapshot[],
        drones: [...drones] as unknown as DroneSnapshot[],
        sessions: [...sessions] as unknown as SessionSnapshot[],
        devices: [...devices] as unknown as DeviceSnapshot[],
        standingDirections: [...snapshot.standingDirections],
        activityEvents: [],
        conversationItems: [],
        conversationStatus: "idle",
        error: null,
      });
    },

    applyHubName(hubName) {
      const state = get();
      if (state.hubName === hubName) {
        return;
      }
      const snapshot =
        state.snapshot === null
          ? null
          : {
              ...state.snapshot,
              hubName,
              settings: { ...state.snapshot.settings, hubName },
            };
      set({ hubName, snapshot });
    },

    applyProjectSettings(projectId, patch) {
      if (patch.name === undefined && patch.autonomy === undefined) {
        return;
      }
      const state = get();
      let found = false;
      let projectsChanged = false;
      const projects = state.projects.map((entry) => {
        const result = applyProjectPatchToEntry(entry, projectId, patch);
        if (!result.matched) {
          return entry;
        }
        found = true;
        if (result.changed) {
          projectsChanged = true;
        }
        return result.value as ProjectSnapshot;
      });
      if (!found) {
        return;
      }
      let snapshot = state.snapshot;
      let snapshotChanged = false;
      if (snapshot !== null) {
        const snapshotProjects = snapshot.projects.map((entry) => {
          const result = applyProjectPatchToEntry(entry, projectId, patch);
          if (!result.matched) {
            return entry;
          }
          if (result.changed) {
            snapshotChanged = true;
          }
          return result.value as ProjectSnapshot;
        });
        if (snapshotChanged) {
          snapshot = { ...snapshot, projects: snapshotProjects };
        }
      }
      if (!projectsChanged && !snapshotChanged) {
        return;
      }
      set({
        ...(projectsChanged ? { projects } : {}),
        ...(snapshotChanged ? { snapshot } : {}),
      });
    },

    applyEvent(event) {
      const state = get();
      const seq = event.event.seq;
      if (seq <= state.seq) {
        return { outcome: "duplicate", seq };
      }
      if (seq !== state.seq + 1) {
        return {
          outcome: "gap",
          expectedSeq: state.seq + 1,
          receivedSeq: seq,
        };
      }

      if (event.eventType === "hub_name_set") {
        const hubName = event.event.payload.hubName;
        const snapshot =
          state.snapshot === null
            ? null
            : { ...state.snapshot, hubName, seq };
        set({ hubName, seq, snapshot });
        return { outcome: "applied", seq };
      }

      if (event.eventType === "card_created") {
        const result = applyCardCreated(state, event.event);
        if ("mismatch" in result) {
          return { outcome: "semantic_mismatch", reason: result.mismatch };
        }
        const activityRecord = buildCardActivityRecord(
          "card_created",
          event.event,
          event.event.payload.title,
        );
        set({
          ...result.data,
          activityEvents: mergeActivityEvents(state.activityEvents, [
            activityRecord,
          ]),
        });
        const createdCard = result.data.cards?.find(
          (card) => card.id === event.event.payload.cardId,
        );
        if (createdCard !== undefined) {
          for (const listener of [...newCardListeners]) {
            try {
              listener(createdCard);
            } catch {
              // Isolate listener failures from event application.
            }
          }
        }
        return { outcome: "applied", seq };
      }

      if (event.eventType === "card_answered") {
        const result = applyCardAnswered(state, event.event);
        if ("mismatch" in result) {
          return { outcome: "semantic_mismatch", reason: result.mismatch };
        }
        const existingCard = state.cards.find(
          (card) => card.id === event.event.payload.cardId,
        );
        const activityRecord = buildCardActivityRecord(
          "card_answered",
          event.event,
          existingCard?.title ?? "",
        );
        set({
          ...result.data,
          activityEvents: mergeActivityEvents(state.activityEvents, [
            activityRecord,
          ]),
        });
        return { outcome: "applied", seq };
      }

      if (event.eventType === "card_revised") {
        const result = applyCardRevised(state, event.event);
        if ("mismatch" in result) {
          return { outcome: "semantic_mismatch", reason: result.mismatch };
        }
        set(result.data);
        return { outcome: "applied", seq };
      }

      if (event.eventType === "card_withdrawn") {
        const result = applyCardWithdrawn(state, event.event);
        if ("mismatch" in result) {
          return { outcome: "semantic_mismatch", reason: result.mismatch };
        }
        const activityRecord = buildCardActivityRecord(
          "card_withdrawn",
          event.event,
          event.event.payload.title,
        );
        set({
          ...result.data,
          activityEvents: mergeActivityEvents(state.activityEvents, [
            activityRecord,
          ]),
        });
        return { outcome: "applied", seq };
      }

      return { outcome: "semantic_mismatch", reason: "unknown_event" };
    },

    subscribeNewCard(listener) {
      newCardListeners.add(listener);
      return () => {
        newCardListeners.delete(listener);
      };
    },

    applyActivityEvents(records) {
      const visible = records.filter((record) => record.visible);
      if (visible.length === 0) {
        return;
      }
      const state = get();
      set({
        activityEvents: mergeActivityEvents(state.activityEvents, visible),
      });
    },

    applyActivityEvent(record) {
      const state = get();
      const seq = record.seq;
      if (seq <= state.seq) {
        return { outcome: "duplicate", seq };
      }
      if (seq !== state.seq + 1) {
        return {
          outcome: "gap",
          expectedSeq: state.seq + 1,
          receivedSeq: seq,
        };
      }
      const activityEvents = record.visible
        ? mergeActivityEvents(state.activityEvents, [record])
        : state.activityEvents;
      const snapshot =
        state.snapshot === null
          ? null
          : { ...state.snapshot, seq };
      set({ activityEvents, seq, snapshot });
      return { outcome: "applied", seq };
    },

    applyConversationHistory(items) {
      set({ conversationItems: [...items] });
    },

    applyConversationUpdate(update) {
      const state = get();
      const next = applyConversationModelUpdate(
        {
          status: state.conversationStatus,
          items: state.conversationItems,
        },
        update,
      );
      if (
        next.status === state.conversationStatus &&
        next.items === state.conversationItems
      ) {
        return;
      }
      set({
        conversationStatus: next.status,
        conversationItems: next.items,
      });
    },

    applyCardDetail(card) {
      const state = get();
      const existing = state.cards.find((entry) => entry.id === card.id);
      if (existing === undefined) {
        return;
      }
      if (existing.currentRevisionId !== card.currentRevisionId) {
        return;
      }

      const readAt =
        typeof existing.readAt === "string" && existing.readAt.length > 0
          ? existing.readAt
          : (card.readAt ?? null);
      const updated = {
        ...existing,
        projectId: card.projectId ?? null,
        taskId: card.taskId ?? null,
        droneId: card.droneId ?? null,
        sessionId: card.sessionId ?? null,
        title: card.title,
        status: card.status,
        currentRevisionId: card.currentRevisionId,
        actions: [...card.actions],
        readAt,
        answeredAt: card.answeredAt ?? null,
        withdrawnAt: card.withdrawnAt ?? null,
        createdAt: card.createdAt,
        updatedAt: card.updatedAt,
      } as unknown as CardSnapshot;

      if (isSameCardDetail(existing, updated)) {
        return;
      }

      const cards = state.cards.map((entry) =>
        entry.id === card.id ? updated : entry,
      );
      const snapshot =
        state.snapshot === null
          ? null
          : {
              ...state.snapshot,
              cards: state.snapshot.cards.map((entry) =>
                entry.id === card.id ? updated : entry,
              ),
            };
      set({ cards, snapshot });
    },

    markCardRead(cardId, readAt) {
      const state = get();
      const existing = state.cards.find((card) => card.id === cardId);
      if (existing === undefined) {
        return;
      }
      if (typeof existing.readAt === "string" && existing.readAt.length > 0) {
        return;
      }
      if (existing.readAt === readAt) {
        return;
      }

      const updated = { ...existing, readAt };
      const cards = state.cards.map((card) =>
        card.id === cardId ? updated : card,
      );
      const snapshot =
        state.snapshot === null
          ? null
          : {
              ...state.snapshot,
              cards: state.snapshot.cards.map((card) =>
                card.id === cardId ? updated : card,
              ),
            };
      set({ cards, snapshot });
    },

    upsertTaskRecord(record) {
      const state = get();
      const snapshotRecord = record as unknown as TaskSnapshot;
      const index = state.tasks.findIndex(
        (entry) => parseTaskRecord(entry)?.id === record.id,
      );
      const tasks =
        index === -1
          ? [...state.tasks, snapshotRecord]
          : state.tasks.map((entry, entryIndex) =>
              entryIndex === index ? snapshotRecord : entry,
            );
      set({ tasks });
    },

    upsertDroneRecord(record) {
      const state = get();
      const snapshotRecord = record as unknown as DroneSnapshot;
      const index = state.drones.findIndex(
        (entry) => parseDroneRecord(entry)?.id === record.id,
      );
      const drones =
        index === -1
          ? [...state.drones, snapshotRecord]
          : state.drones.map((entry, entryIndex) =>
              entryIndex === index ? snapshotRecord : entry,
            );
      set({ drones });
    },

    setError(error) {
      set({ error });
    },

    noteResync(reason) {
      set({
        lastResyncReason: reason,
        resyncCount: get().resyncCount + 1,
      });
    },

    noteReconnect() {
      set({ reconnectCount: get().reconnectCount + 1 });
    },

    reset() {
      set(createInitialData());
    },
  }));
}

export function useViewStore<T>(
  store: ViewStore,
  selector: (state: ViewStoreState) => T,
): T {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getState()),
    () => selector(store.getState()),
  );
}

export function mapCardSnapshotToShellItem(card: CardSnapshot): ShellCardItem {
  return {
    id: card.id,
    title: card.title,
    projectId: card.projectId ?? null,
  };
}

export function mapProjectSnapshotsToOptions(
  projects: readonly ProjectSnapshot[],
): readonly ProjectOption[] {
  const options: ProjectOption[] = [];
  for (const project of projects) {
    const record = parseProjectRecord(project);
    if (record !== null) {
      options.push({ id: record.id, name: record.name });
    }
  }
  return options;
}

export function mapTaskSnapshotsToShellItems(
  tasks: readonly TaskSnapshot[],
): readonly ShellTaskItem[] {
  const items: ShellTaskItem[] = [];
  for (const task of tasks) {
    const record = parseTaskRecord(task);
    if (record !== null) {
      items.push({
        id: record.id,
        title: record.title,
        projectId: record.projectId,
      });
    }
  }
  return items;
}

export function mapTaskSnapshotsToTaskRecords(
  tasks: readonly TaskSnapshot[],
): readonly TaskRecord[] {
  const records: TaskRecord[] = [];
  for (const task of tasks) {
    const record = parseTaskRecord(task);
    if (record !== null) {
      records.push(record);
    }
  }
  return records;
}

export function mapDroneSnapshotsToDroneRecords(
  drones: readonly DroneSnapshot[],
): readonly DroneRecord[] {
  const records: DroneRecord[] = [];
  for (const drone of drones) {
    const record = parseDroneRecord(drone);
    if (record !== null) {
      records.push(record);
    }
  }
  return records;
}

export function selectShellCards(
  state: ViewStoreState,
): readonly ShellCardItem[] {
  return state.cards.map(mapCardSnapshotToShellItem);
}

export function selectShellProjects(
  state: ViewStoreState,
): readonly ProjectOption[] {
  return mapProjectSnapshotsToOptions(state.projects);
}

export function selectShellTasks(
  state: ViewStoreState,
): readonly ShellTaskItem[] {
  return mapTaskSnapshotsToShellItems(state.tasks);
}

export function selectTaskRecords(
  state: ViewStoreState,
): readonly TaskRecord[] {
  return mapTaskSnapshotsToTaskRecords(state.tasks);
}

export function selectDroneRecords(
  state: ViewStoreState,
): readonly DroneRecord[] {
  return mapDroneSnapshotsToDroneRecords(state.drones);
}

export function selectActivityEvents(
  state: ViewStoreState,
): readonly ActivityEventRecord[] {
  return state.activityEvents;
}

export function selectConversationItems(
  state: ViewStoreState,
): readonly ConversationItem[] {
  return state.conversationItems;
}

export function selectConversationStatus(
  state: ViewStoreState,
): ConversationStatus {
  return state.conversationStatus;
}

export function selectShellActivity(
  _state: ViewStoreState,
): readonly ShellActivityItem[] {
  return [];
}
