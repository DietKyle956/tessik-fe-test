import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";

import type {
  ArtifactPayload,
  CardDataSource,
} from "../cards/cardWire";
import { formatMessage } from "../generated/messages";
import {
  deriveSettleGate,
  deriveTaskReadiness,
  getActiveDroneForTask,
  planCancelDrone,
  planSettleTask,
  planSteerDrone,
} from "./taskModel";
import { TaskCommandError } from "./taskWire";
import type {
  DroneRecord,
  DroneTranscriptEntry,
  TaskDataSource,
  TaskRefusalReason,
  TaskTab,
  TaskTimelineEntry,
  TaskRecord,
} from "./taskWire";

export interface DroneTranscriptState {
  open: boolean;
  loading: boolean;
  error: boolean;
  entries: readonly DroneTranscriptEntry[];
  loaded?: boolean;
}

export interface TaskDetailControllerInputs {
  task: TaskRecord | null;
  allTasks: readonly TaskRecord[];
  drones: readonly DroneRecord[];
  dataSource?: TaskDataSource | null;
  activeTab: TaskTab;
  initialCardsHistoryOpen?: boolean;
  initialDropConfirmOpen?: boolean;
  onAnnounce?: (message: string) => void;
}

export interface TaskDetailController {
  timelineEntries: readonly TaskTimelineEntry[];
  timelineLoading: boolean;
  timelineError: boolean;
  transcripts: Readonly<Record<string, DroneTranscriptState>>;
  artifactUrls: Readonly<Record<string, string>>;
  actionPending: boolean;
  actionError: TaskRefusalReason | null;
  settleSummary: string;
  dropReason: string;
  steerMessage: string;
  dropConfirmOpen: boolean;
  cardsHistoryOpen: boolean;
  selectedCardId: string | null;
  cardModalReturnFocusRef: RefObject<HTMLElement | null>;
  clearSelectionState: () => void;
  handleOpenCard: (cardId: string, trigger: HTMLElement | null) => void;
  handleCloseCardModal: () => void;
  handleCardActionComplete: () => void;
  handleTimelineRetry: () => void;
  handleToggleCardsHistory: () => void;
  handleTranscriptToggle: (droneId: string) => void;
  handleTranscriptRetry: (droneId: string) => void;
  setSettleSummary: (value: string) => void;
  setDropReason: (value: string) => void;
  setSteerMessage: (value: string) => void;
  handleSettleDone: () => void;
  handleSettleDropped: () => void;
  handleDropCancel: () => void;
  handleDropConfirm: () => void;
  handleSteerSubmit: () => void;
  handleCancelDrone: () => void;
}

function createObjectUrlFromPayload(payload: ArtifactPayload): string | null {
  if (
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function" ||
    typeof Blob === "undefined"
  ) {
    return null;
  }
  try {
    const bytes = new Uint8Array(payload.bytes);
    const blob = new Blob([bytes], { type: payload.contentType });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

function revokeObjectUrl(url: string | null): void {
  if (url === null) {
    return;
  }
  if (
    typeof URL === "undefined" ||
    typeof URL.revokeObjectURL !== "function"
  ) {
    return;
  }
  try {
    URL.revokeObjectURL(url);
  } catch {
    // Ignore revoke failures.
  }
}

function collectDroneArtifactIds(
  taskId: string,
  drones: readonly DroneRecord[],
): string[] {
  const ids = new Set<string>();
  for (const drone of drones) {
    if (drone.taskId !== taskId || drone.evidence === null) {
      continue;
    }
    for (const picture of [
      ...drone.evidence.pictures.before,
      ...drone.evidence.pictures.after,
    ]) {
      if (picture.artifactId.length > 0) {
        ids.add(picture.artifactId);
      }
    }
  }
  return Array.from(ids);
}

export function useTaskDetailController({
  task,
  allTasks,
  drones,
  dataSource = null,
  activeTab,
  initialCardsHistoryOpen = false,
  initialDropConfirmOpen = false,
  onAnnounce,
}: TaskDetailControllerInputs): TaskDetailController {
  const taskId = task?.id ?? null;
  const [cardsHistoryOpen, setCardsHistoryOpen] = useState(
    initialCardsHistoryOpen,
  );
  const [dropConfirmOpen, setDropConfirmOpen] = useState(
    initialDropConfirmOpen,
  );
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const cardModalReturnFocusRef = useRef<HTMLElement | null>(null);
  const [timelineEntries, setTimelineEntries] = useState<
    readonly TaskTimelineEntry[]
  >([]);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [timelineError, setTimelineError] = useState(false);
  const [timelineRetryToken, setTimelineRetryToken] = useState(0);
  const [transcripts, setTranscripts] = useState<
    Readonly<Record<string, DroneTranscriptState>>
  >({});
  const [artifactUrls, setArtifactUrls] = useState<
    Readonly<Record<string, string>>
  >({});
  const [actionPending, setActionPending] = useState(false);
  const actionPendingRef = useRef(false);
  const [actionError, setActionError] = useState<TaskRefusalReason | null>(
    null,
  );
  const [settleSummary, setSettleSummary] = useState("");
  const [dropReason, setDropReason] = useState("");
  const [steerMessage, setSteerMessage] = useState("");
  const mountedRef = useRef(true);
  const timelineRequestRef = useRef(0);
  const transcriptTokensRef = useRef<Record<string, number>>({});
  const previousTaskIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const selectedSettleGate = useMemo(
    () =>
      task === null
        ? null
        : deriveSettleGate(deriveTaskReadiness(task, allTasks, drones)),
    [task, allTasks, drones],
  );

  const clearSelectionState = useCallback(() => {
    timelineRequestRef.current += 1;
    setSelectedCardId(null);
    setActionError(null);
    setSettleSummary("");
    setDropReason("");
    setSteerMessage("");
    setDropConfirmOpen(false);
    setTimelineEntries([]);
    setTimelineLoading(false);
    setTimelineError(false);
    setTranscripts({});
  }, []);

  useEffect(() => {
    const previous = previousTaskIdRef.current;
    previousTaskIdRef.current = taskId;
    if (previous === undefined || previous === taskId) {
      return;
    }
    clearSelectionState();
  }, [taskId, clearSelectionState]);

  const handleOpenCard = useCallback(
    (cardId: string, trigger: HTMLElement | null) => {
      cardModalReturnFocusRef.current = trigger;
      setSelectedCardId(cardId);
    },
    [],
  );

  const handleCloseCardModal = useCallback(() => {
    setSelectedCardId(null);
  }, []);

  const handleCardActionComplete = useCallback(() => {
    setSelectedCardId(null);
  }, []);

  useEffect(() => {
    if (taskId === null || activeTab !== "timeline") {
      return;
    }
    if (dataSource === null) {
      setTimelineEntries([]);
      setTimelineLoading(false);
      setTimelineError(true);
      return;
    }
    let cancelled = false;
    const requestId = timelineRequestRef.current + 1;
    timelineRequestRef.current = requestId;
    setTimelineLoading(true);
    setTimelineError(false);
    void (async () => {
      try {
        const entries = await dataSource.fetchTaskTimeline(taskId);
        if (cancelled || timelineRequestRef.current !== requestId) {
          return;
        }
        setTimelineEntries(entries);
        setTimelineLoading(false);
      } catch {
        if (cancelled || timelineRequestRef.current !== requestId) {
          return;
        }
        setTimelineEntries([]);
        setTimelineError(true);
        setTimelineLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [taskId, activeTab, dataSource, timelineRetryToken]);

  useEffect(() => {
    if (taskId === null || dataSource === null) {
      setArtifactUrls({});
      return;
    }
    const artifactIds = collectDroneArtifactIds(taskId, drones);
    if (artifactIds.length === 0) {
      setArtifactUrls({});
      return;
    }
    let cancelled = false;
    const createdUrls: string[] = [];
    setArtifactUrls({});
    void (async () => {
      const nextUrls: Record<string, string> = {};
      await Promise.all(
        artifactIds.map(async (artifactId) => {
          try {
            const payload = await dataSource.fetchArtifact(artifactId);
            if (cancelled) {
              return;
            }
            const url = createObjectUrlFromPayload(payload);
            if (url === null) {
              return;
            }
            if (cancelled) {
              revokeObjectUrl(url);
              return;
            }
            createdUrls.push(url);
            nextUrls[artifactId] = url;
          } catch {
            // Ignore artifact failures; pictures remain unavailable.
          }
        }),
      );
      if (cancelled) {
        return;
      }
      setArtifactUrls(nextUrls);
    })();
    return () => {
      cancelled = true;
      for (const url of createdUrls) {
        revokeObjectUrl(url);
      }
    };
  }, [taskId, drones, dataSource]);

  const fetchDroneTranscript = useCallback(
    (droneId: string) => {
      const source = dataSource;
      if (source === null) {
        setTranscripts((previous) => {
          const current = previous[droneId];
          return {
            ...previous,
            [droneId]: {
              open: true,
              loading: false,
              error: true,
              entries: current?.entries ?? [],
              loaded: false,
            },
          };
        });
        return;
      }
      const token = (transcriptTokensRef.current[droneId] ?? 0) + 1;
      transcriptTokensRef.current[droneId] = token;
      setTranscripts((previous) => {
        const current = previous[droneId];
        return {
          ...previous,
          [droneId]: {
            open: true,
            loading: true,
            error: false,
            entries: current?.entries ?? [],
            loaded: current?.loaded ?? false,
          },
        };
      });
      void (async () => {
        try {
          const entries = await source.fetchDroneTranscript(droneId);
          if (
            !mountedRef.current ||
            transcriptTokensRef.current[droneId] !== token
          ) {
            return;
          }
          setTranscripts((previous) => ({
            ...previous,
            [droneId]: {
              open: previous[droneId]?.open ?? true,
              loading: false,
              error: false,
              entries,
              loaded: true,
            },
          }));
        } catch {
          if (
            !mountedRef.current ||
            transcriptTokensRef.current[droneId] !== token
          ) {
            return;
          }
          setTranscripts((previous) => ({
            ...previous,
            [droneId]: {
              open: previous[droneId]?.open ?? true,
              loading: false,
              error: true,
              entries: previous[droneId]?.entries ?? [],
              loaded: false,
            },
          }));
        }
      })();
    },
    [dataSource],
  );

  const handleTranscriptToggle = useCallback(
    (droneId: string) => {
      const current = transcripts[droneId];
      if (current?.open === true) {
        setTranscripts((previous) => {
          const state = previous[droneId] ?? current;
          return {
            ...previous,
            [droneId]: {
              ...state,
              open: false,
            },
          };
        });
        return;
      }
      if (current?.loaded === true) {
        setTranscripts((previous) => {
          const state = previous[droneId] ?? current;
          return {
            ...previous,
            [droneId]: {
              ...state,
              open: true,
              error: false,
              loading: false,
            },
          };
        });
        return;
      }
      fetchDroneTranscript(droneId);
    },
    [transcripts, fetchDroneTranscript],
  );

  const handleTranscriptRetry = useCallback(
    (droneId: string) => {
      fetchDroneTranscript(droneId);
    },
    [fetchDroneTranscript],
  );

  const handleTimelineRetry = useCallback(() => {
    setTimelineRetryToken((value) => value + 1);
  }, []);

  const handleToggleCardsHistory = useCallback(() => {
    setCardsHistoryOpen((open) => !open);
  }, []);

  const finishActionSuccess = useCallback(() => {
    if (!mountedRef.current) {
      return;
    }
    setActionError(null);
    setSettleSummary("");
    setDropReason("");
    setSteerMessage("");
    setDropConfirmOpen(false);
  }, []);

  const handleSettleDone = useCallback(() => {
    if (
      actionPendingRef.current ||
      task === null ||
      selectedSettleGate === null ||
      !selectedSettleGate.allowed
    ) {
      return;
    }
    const title = task.title;
    const plan = planSettleTask({
      task,
      outcome: "done",
      summary: settleSummary,
    });
    if (plan.kind === "refused") {
      setActionError(plan.reason);
      return;
    }
    const command = plan.command;
    if (command.type !== "settle_task") {
      setActionError("generic");
      return;
    }
    const source = dataSource;
    if (source === null) {
      setActionError("generic");
      return;
    }
    actionPendingRef.current = true;
    setActionPending(true);
    setActionError(null);
    void (async () => {
      try {
        await source.settleTask(command);
        finishActionSuccess();
        if (mountedRef.current) {
          onAnnounce?.(
            formatMessage("tasks.announce.settledDone", { title }),
          );
        }
      } catch (error) {
        if (mountedRef.current) {
          setActionError(
            error instanceof TaskCommandError ? error.reason : "generic",
          );
        }
      } finally {
        actionPendingRef.current = false;
        if (mountedRef.current) {
          setActionPending(false);
        }
      }
    })();
  }, [
    task,
    selectedSettleGate,
    settleSummary,
    dataSource,
    finishActionSuccess,
    onAnnounce,
  ]);

  const handleSettleDropped = useCallback(() => {
    if (
      actionPendingRef.current ||
      selectedSettleGate === null ||
      !selectedSettleGate.allowed
    ) {
      return;
    }
    setActionError(null);
    setDropConfirmOpen(true);
  }, [selectedSettleGate]);

  const handleDropCancel = useCallback(() => {
    if (actionPendingRef.current) {
      return;
    }
    setDropConfirmOpen(false);
  }, []);

  const handleDropConfirm = useCallback(() => {
    if (actionPendingRef.current || task === null) {
      return;
    }
    if (selectedSettleGate === null || !selectedSettleGate.allowed) {
      setDropConfirmOpen(false);
      return;
    }
    const title = task.title;
    const plan = planSettleTask({
      task,
      outcome: "dropped",
      summary: dropReason,
    });
    if (plan.kind === "refused") {
      setDropConfirmOpen(false);
      setActionError(plan.reason);
      return;
    }
    const command = plan.command;
    if (command.type !== "settle_task") {
      setDropConfirmOpen(false);
      setActionError("generic");
      return;
    }
    const source = dataSource;
    if (source === null) {
      setDropConfirmOpen(false);
      setActionError("generic");
      return;
    }
    actionPendingRef.current = true;
    setActionPending(true);
    setActionError(null);
    void (async () => {
      try {
        await source.settleTask(command);
        finishActionSuccess();
        if (mountedRef.current) {
          onAnnounce?.(
            formatMessage("tasks.announce.settledDropped", { title }),
          );
        }
      } catch (error) {
        if (mountedRef.current) {
          setDropConfirmOpen(false);
          setActionError(
            error instanceof TaskCommandError ? error.reason : "generic",
          );
        }
      } finally {
        actionPendingRef.current = false;
        if (mountedRef.current) {
          setActionPending(false);
        }
      }
    })();
  }, [
    task,
    selectedSettleGate,
    dropReason,
    dataSource,
    finishActionSuccess,
    onAnnounce,
  ]);

  const activeDrone =
    task === null
      ? null
      : getActiveDroneForTask(task.id, drones);

  const handleSteerSubmit = useCallback(() => {
    if (actionPendingRef.current) {
      return;
    }
    const title = task?.title ?? "";
    const plan = planSteerDrone({
      drone: activeDrone,
      message: steerMessage,
    });
    if (plan.kind === "refused") {
      setActionError(plan.reason);
      return;
    }
    const command = plan.command;
    if (command.type !== "steer_drone") {
      setActionError("generic");
      return;
    }
    const source = dataSource;
    if (source === null) {
      setActionError("generic");
      return;
    }
    actionPendingRef.current = true;
    setActionPending(true);
    setActionError(null);
    void (async () => {
      try {
        await source.steerDrone(command);
        finishActionSuccess();
        if (mountedRef.current) {
          onAnnounce?.(
            formatMessage("tasks.announce.droneSteered", { title }),
          );
        }
      } catch (error) {
        if (mountedRef.current) {
          setActionError(
            error instanceof TaskCommandError ? error.reason : "generic",
          );
        }
      } finally {
        actionPendingRef.current = false;
        if (mountedRef.current) {
          setActionPending(false);
        }
      }
    })();
  }, [
    activeDrone,
    task,
    steerMessage,
    dataSource,
    finishActionSuccess,
    onAnnounce,
  ]);

  const handleCancelDrone = useCallback(() => {
    if (actionPendingRef.current) {
      return;
    }
    const title = task?.title ?? "";
    const plan = planCancelDrone({ drone: activeDrone });
    if (plan.kind === "refused") {
      setActionError(plan.reason);
      return;
    }
    const command = plan.command;
    if (command.type !== "cancel_drone") {
      setActionError("generic");
      return;
    }
    const source = dataSource;
    if (source === null) {
      setActionError("generic");
      return;
    }
    actionPendingRef.current = true;
    setActionPending(true);
    setActionError(null);
    void (async () => {
      try {
        await source.cancelDrone(command);
        finishActionSuccess();
        if (mountedRef.current) {
          onAnnounce?.(
            formatMessage("tasks.announce.droneCancelled", { title }),
          );
        }
      } catch (error) {
        if (mountedRef.current) {
          setActionError(
            error instanceof TaskCommandError ? error.reason : "generic",
          );
        }
      } finally {
        actionPendingRef.current = false;
        if (mountedRef.current) {
          setActionPending(false);
        }
      }
    })();
  }, [
    activeDrone,
    task,
    dataSource,
    finishActionSuccess,
    onAnnounce,
  ]);

  return {
    timelineEntries,
    timelineLoading,
    timelineError,
    transcripts,
    artifactUrls,
    actionPending,
    actionError,
    settleSummary,
    dropReason,
    steerMessage,
    dropConfirmOpen,
    cardsHistoryOpen,
    selectedCardId,
    cardModalReturnFocusRef,
    clearSelectionState,
    handleOpenCard,
    handleCloseCardModal,
    handleCardActionComplete,
    handleTimelineRetry,
    handleToggleCardsHistory,
    handleTranscriptToggle,
    handleTranscriptRetry,
    setSettleSummary,
    setDropReason,
    setSteerMessage,
    handleSettleDone,
    handleSettleDropped,
    handleDropCancel,
    handleDropConfirm,
    handleSteerSubmit,
    handleCancelDrone,
  };
}
