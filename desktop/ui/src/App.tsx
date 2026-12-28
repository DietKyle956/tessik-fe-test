import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import ActivityStage from "./activity/ActivityStage";
import { createTransportActivityDataSource } from "./activity/activityDataSource";
import CardsStage from "./cards/CardsStage";
import { createTransportCardDataSource } from "./cards/cardDataSource";
import type { CardEffectIntent } from "./cards/cardWire";
import Composer from "./composer/Composer";
import { dispatchSendMessageCommand } from "./composer/commandDispatch";
import { parseConversationSessionId } from "./conversation/conversationModel";
import { createTransportConversationDataSource } from "./conversation/conversationDataSource";
import ConversationStage from "./conversation/ConversationStage";
import {
  beginComposerTurn,
  buildSendMessageCommand,
  createComposerTurnState,
  reduceComposerStreamUpdate,
  type ComposerStreamUpdate,
  type ComposerTurnState,
  type SendMessageCommand,
} from "./composer/composerState";
import { CardStatus } from "./contract/generated";
import { formatMessage, getMessage } from "./generated/messages";
import { isEditableTarget } from "./lib/keyboard";
import { createCardNotificationController } from "./notifications/notificationController";
import type { NotificationHost } from "./notifications/notificationHost";
import { TYPING_AFTERGLOW_MS } from "./particles/inputState";
import { createParticleStateController } from "./particles/stateController";
import PrototypeDriver from "./PrototypeDriver";
import SettingsStage from "./settings/SettingsStage";
import { createTransportSettingsDataSource } from "./settings/settingsDataSource";
import { parseSettingsProjectRecords } from "./settings/settingsModel";
import CommandPalette from "./shell/CommandPalette";
import ShellHeader from "./shell/ShellHeader";
import ShellRail from "./shell/ShellRail";
import ShellStage from "./shell/ShellStage";
import {
  subscribeShellMenu,
  type ShellMenuAction,
} from "./shell/menuBridge";
import {
  resolveNavigationTarget,
  type NavigationTarget,
} from "./shell/navigationTarget";
import {
  buildPaletteCommands,
  type PaletteCommand,
} from "./shell/paletteCommands";
import {
  applyCardNavigationToViewState,
  applyTaskNavigationToViewState,
} from "./shell/viewState";
import {
  resolveComposerScope,
  type ShellActivityItem,
} from "./shell/shellData";
import {
  SHELL_VIEW_HEADING_IDS,
  createShellState,
  detectMacPlatform,
  getPersistedDestination,
  getRailActiveDestination,
  getWorkspaceView,
  isComposerVisibleForState,
  readShellPreferences,
  reduceShellState,
  resolveShellShortcut,
  writeShellPreferences,
  type ShellAction,
  type ShellState,
} from "./shell/shellState";
import { createTransportTaskDataSource } from "./tasks/taskDataSource";
import { parseProjectRecord } from "./tasks/taskModel";
import type { ProjectRecord } from "./tasks/taskWire";
import {
  ZOOM_DEFAULT,
  applyZoomLevelToDocument,
  isTauriRuntime,
  nextZoomLevel,
} from "./shell/zoom";
import TasksStage from "./tasks/TasksStage";
import type { HubHost } from "./transport/hubHost";
import {
  createHubTransport,
  type HubTransport,
} from "./transport/hubTransport";
import {
  createViewStore,
  mapDroneSnapshotsToDroneRecords,
  mapProjectSnapshotsToOptions,
  mapTaskSnapshotsToShellItems,
  mapTaskSnapshotsToTaskRecords,
  useViewStore,
  type ViewStore,
} from "./view/viewStore";

const EMPTY_ACTIVITY: readonly ShellActivityItem[] = [];

const CONTENT_RAIL_MEDIA_QUERY = "(max-width: 860px)";

function isNarrowContentRail(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(CONTENT_RAIL_MEDIA_QUERY).matches
  );
}

export const CARD_EFFECT_EVENT_NAME = "tessik:card-effect";

function safeStorage(): Storage | null {
  try {
    if (typeof window === "undefined") {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

function createInitialShellState(): ShellState {
  const preferences = readShellPreferences(safeStorage());
  return createShellState({
    view: preferences.destination,
    projectFocus: preferences.projectFocus,
  });
}

export type ShellMenuSubscriber = (
  handler: (action: ShellMenuAction) => void,
) => () => void;

export function wireShellMenu(
  menuSubscriber: ShellMenuSubscriber,
  dispatch: (action: ShellAction) => void,
): () => void {
  return menuSubscriber((action) => {
    switch (action.type) {
      case "navigate":
        dispatch({ type: "navigate", destination: action.destination });
        break;
      case "openConversation":
        dispatch({ type: "openConversation" });
        break;
    }
  });
}

export interface AppProps {
  onSendMessage?: (command: SendMessageCommand) => void;
  subscribeStream?: (
    listener: (update: ComposerStreamUpdate) => void,
  ) => () => void;
  hubHost?: HubHost;
  notificationHost?: NotificationHost;
  viewStore?: ViewStore;
  menuSubscriber?: ShellMenuSubscriber;
  onCardEffect?: (intent: CardEffectIntent) => void;
  openExternalLink?: (url: string) => void;
}

export default function App({
  onSendMessage,
  subscribeStream,
  hubHost,
  notificationHost,
  viewStore,
  menuSubscriber = subscribeShellMenu,
  onCardEffect,
  openExternalLink,
}: AppProps = {}) {
  const [store] = useState(() => viewStore ?? createViewStore());
  const hubName = useViewStore(store, (state) => state.hubName);
  const connectionStatus = useViewStore(store, (state) => state.status);
  const viewError = useViewStore(store, (state) => state.error);
  const activityEvents = useViewStore(store, (state) => state.activityEvents);
  const cards = useViewStore(store, (state) => state.cards);
  const openCardCount = useMemo(
    () => cards.filter((card) => card.status === CardStatus.Open).length,
    [cards],
  );
  const projects = useViewStore(store, (state) => state.projects);
  const tasksRaw = useViewStore(store, (state) => state.tasks);
  const dronesRaw = useViewStore(store, (state) => state.drones);
  const sessions = useViewStore(store, (state) => state.sessions);
  const conversationItems = useViewStore(
    store,
    (state) => state.conversationItems,
  );
  const conversationStatus = useViewStore(
    store,
    (state) => state.conversationStatus,
  );
  const mindSessionId = useMemo(
    () => parseConversationSessionId(sessions),
    [sessions],
  );
  const projectOptions = useMemo(
    () => mapProjectSnapshotsToOptions(projects),
    [projects],
  );
  const settingsProjects = useMemo(
    () => parseSettingsProjectRecords(projects as readonly unknown[]),
    [projects],
  );
  const shellTasks = useMemo(
    () => mapTaskSnapshotsToShellItems(tasksRaw),
    [tasksRaw],
  );
  const taskRecords = useMemo(
    () => mapTaskSnapshotsToTaskRecords(tasksRaw),
    [tasksRaw],
  );
  const paletteProjects = useMemo(() => {
    const records: ProjectRecord[] = [];
    for (const project of projects) {
      const record = parseProjectRecord(project);
      if (record !== null) {
        records.push(record);
      }
    }
    return records;
  }, [projects]);
  const paletteCommands = useMemo(
    () =>
      buildPaletteCommands({
        projects: paletteProjects,
        tasks: taskRecords,
        cards,
      }),
    [paletteProjects, taskRecords, cards],
  );
  const droneRecords = useMemo(
    () => mapDroneSnapshotsToDroneRecords(dronesRaw),
    [dronesRaw],
  );
  const [controller] = useState(() => createParticleStateController());
  const [transport, setTransport] = useState<HubTransport | null>(null);
  const hasSnapshot = useViewStore(
    store,
    (state) => state.snapshot !== null,
  );
  const stageError = viewError !== null || connectionStatus === "error";
  const stageLoading =
    !stageError &&
    !hasSnapshot &&
    (connectionStatus === "loading_snapshot" ||
      connectionStatus === "connecting" ||
      connectionStatus === "resyncing" ||
      connectionStatus === "reconnecting" ||
      (connectionStatus === "idle" &&
        (hubHost !== undefined || transport !== null)));
  const handleRetryConnection = useCallback(() => {
    if (transport !== null) {
      transport.retry();
    }
  }, [transport]);

  useEffect(() => {
    if (!hubHost) {
      return;
    }
    const nextTransport = createHubTransport({ host: hubHost, store });
    setTransport(nextTransport);
    nextTransport.start();
    return () => {
      setTransport((previous) =>
        previous === nextTransport ? null : previous,
      );
      void nextTransport.stop();
    };
  }, [hubHost, store]);

  const cardDataSource = useMemo(
    () =>
      transport === null
        ? null
        : createTransportCardDataSource(transport, store),
    [transport, store],
  );
  const taskDataSource = useMemo(
    () =>
      transport === null
        ? null
        : createTransportTaskDataSource(transport, store),
    [transport, store],
  );
  const activityDataSource = useMemo(
    () =>
      transport === null
        ? null
        : createTransportActivityDataSource(transport, store),
    [transport, store],
  );
  const conversationDataSource = useMemo(
    () =>
      transport === null
        ? null
        : createTransportConversationDataSource(transport, store),
    [transport, store],
  );
  const settingsDataSource = useMemo(
    () =>
      transport === null
        ? null
        : createTransportSettingsDataSource(transport, store),
    [transport, store],
  );
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState(false);
  const activityRequestRef = useRef(0);
  const loadActivity = useCallback(async () => {
    if (activityDataSource === null) {
      return;
    }
    const requestId = activityRequestRef.current + 1;
    activityRequestRef.current = requestId;
    setActivityLoading(true);
    setActivityError(false);
    try {
      await activityDataSource.fetchActivityEvents();
      if (activityRequestRef.current !== requestId) {
        return;
      }
      setActivityLoading(false);
    } catch {
      if (activityRequestRef.current !== requestId) {
        return;
      }
      setActivityLoading(false);
      setActivityError(true);
    }
  }, [activityDataSource]);
  useEffect(() => {
    if (activityDataSource === null || connectionStatus !== "live") {
      return;
    }
    void loadActivity();
  }, [activityDataSource, connectionStatus, loadActivity]);
  useEffect(
    () => () => {
      activityRequestRef.current += 1;
    },
    [],
  );
  const [conversationLoading, setConversationLoading] = useState(false);
  const [conversationError, setConversationError] = useState(false);
  const conversationRequestRef = useRef(0);
  const loadConversation = useCallback(async () => {
    if (conversationDataSource === null || mindSessionId === null) {
      return;
    }
    const requestId = conversationRequestRef.current + 1;
    conversationRequestRef.current = requestId;
    setConversationLoading(true);
    setConversationError(false);
    try {
      await conversationDataSource.fetchTranscript(mindSessionId);
      if (conversationRequestRef.current !== requestId) {
        return;
      }
      setConversationLoading(false);
    } catch {
      if (conversationRequestRef.current !== requestId) {
        return;
      }
      setConversationLoading(false);
      setConversationError(true);
    }
  }, [conversationDataSource, mindSessionId]);
  useEffect(() => {
    if (
      conversationDataSource === null ||
      connectionStatus !== "live" ||
      mindSessionId === null
    ) {
      conversationRequestRef.current += 1;
      setConversationLoading(false);
      setConversationError(false);
      return;
    }
    void loadConversation();
  }, [conversationDataSource, connectionStatus, mindSessionId, loadConversation]);
  useEffect(
    () => () => {
      conversationRequestRef.current += 1;
    },
    [],
  );
  useEffect(() => {
    if (transport === null) {
      return;
    }
    transport.setConversationSession(mindSessionId);
  }, [transport, mindSessionId]);
  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const taskRecordsRef = useRef(taskRecords);
  taskRecordsRef.current = taskRecords;
  const droneRecordsRef = useRef(droneRecords);
  droneRecordsRef.current = droneRecords;
  const projectOptionsRef = useRef(projectOptions);
  projectOptionsRef.current = projectOptions;
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const [shellState, dispatchShell] = useReducer(
    reduceShellState,
    undefined,
    createInitialShellState,
  );
  const [isNarrow, setIsNarrow] = useState(() => isNarrowContentRail());
  const isNarrowRef = useRef(isNarrow);
  isNarrowRef.current = isNarrow;
  const [contentRailOpen, setContentRailOpen] = useState(() =>
    isNarrowContentRail(),
  );
  const contentRailOpenRef = useRef(contentRailOpen);
  contentRailOpenRef.current = contentRailOpen;
  const contentRailDismissedRef = useRef(false);
  const contentToggleRef = useRef<HTMLButtonElement | null>(null);
  const restoreSettingsFocusRef = useRef(false);
  const openContentRail = useCallback(() => {
    contentRailDismissedRef.current = false;
    setContentRailOpen(true);
  }, []);
  const closeContentRail = useCallback(() => {
    contentRailDismissedRef.current = true;
    setContentRailOpen(false);
  }, []);
  const toggleContentRail = useCallback(() => {
    if (contentRailOpenRef.current) {
      closeContentRail();
    } else {
      openContentRail();
    }
  }, [openContentRail, closeContentRail]);
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }
    const mediaQuery = window.matchMedia(CONTENT_RAIL_MEDIA_QUERY);
    const handleChange = (event: MediaQueryListEvent) => {
      const matches = event.matches;
      setIsNarrow(matches);
      if (matches) {
        if (!contentRailDismissedRef.current) {
          setContentRailOpen(true);
        }
      } else {
        setContentRailOpen(false);
      }
    };
    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", handleChange);
      return () => mediaQuery.removeEventListener("change", handleChange);
    }
    mediaQuery.addListener(handleChange);
    return () => mediaQuery.removeListener(handleChange);
  }, []);
  const dispatchShellWithRail = useCallback(
    (action: ShellAction) => {
      restoreSettingsFocusRef.current =
        action.type === "navigate" &&
        action.destination === "settings" &&
        action.settingsSection === undefined &&
        stateRef.current.view === "settings";
      if (isNarrowRef.current) {
        if (
          action.type === "navigate" &&
          action.destination === "settings"
        ) {
          closeContentRail();
        } else if (
          action.type === "navigate" ||
          action.type === "openConversation"
        ) {
          openContentRail();
        }
      }
      dispatchShell(action);
    },
    [closeContentRail, openContentRail],
  );
  const navigateToTarget = useCallback(
    (target: NavigationTarget) => {
      const resolved = resolveNavigationTarget(target, {
        tasks: taskRecordsRef.current,
        drones: droneRecordsRef.current,
        availableProjectIds: projectOptionsRef.current.map((p) => p.id),
      });
      switch (resolved.kind) {
        case "task": {
          const nextTasks = applyTaskNavigationToViewState(
            stateRef.current.viewState.tasks,
            resolved.taskView,
          );
          dispatchShellWithRail({ type: "navigate", destination: "tasks" });
          dispatchShell({
            type: "setProjectFocus",
            projectId: resolved.projectFocus,
          });
          dispatchShell({ type: "patchTasksView", patch: nextTasks });
          break;
        }
        case "project": {
          dispatchShellWithRail({ type: "navigate", destination: "tasks" });
          dispatchShell({
            type: "setProjectFocus",
            projectId: resolved.projectFocus,
          });
          break;
        }
        case "card": {
          const nextCards = applyCardNavigationToViewState(
            stateRef.current.viewState.cards,
            cardsRef.current,
            resolved.cardId,
          );
          dispatchShellWithRail({ type: "navigate", destination: "cards" });
          dispatchShell({ type: "patchCardsView", patch: nextCards });
          break;
        }
        case "conversation": {
          dispatchShellWithRail({ type: "openConversation" });
          break;
        }
        case "settings": {
          dispatchShellWithRail(
            resolved.section === undefined
              ? { type: "navigate", destination: "settings" }
              : {
                  type: "navigate",
                  destination: "settings",
                  settingsSection: resolved.section,
                },
          );
          break;
        }
      }
    },
    [dispatchShellWithRail],
  );
  const openCard = useCallback(
    (cardId: string) => {
      navigateToTarget({ kind: "card", cardId });
    },
    [navigateToTarget],
  );
  useEffect(() => {
    if (notificationHost === undefined || cardDataSource === null) {
      return;
    }
    const notificationController = createCardNotificationController({
      host: notificationHost,
      fetchCardDetail: (cardId) => cardDataSource.fetchCardDetail(cardId),
    });
    const unsubscribeNewCard = store
      .getState()
      .subscribeNewCard((card) => {
        void notificationController.handleNewCard(card);
      });
    const unsubscribeActivate = notificationHost.onActivate((cardId) => {
      void notificationHost.focusWindow().catch(() => {});
      openCard(cardId);
    });
    return () => {
      unsubscribeNewCard();
      unsubscribeActivate();
      notificationController.dispose();
    };
  }, [notificationHost, cardDataSource, store, openCard]);
  useEffect(() => {
    dispatchShell({
      type: "reconcileViewState",
      cards,
      tasks: taskRecords,
      drones: droneRecords,
      events: activityEvents,
    });
  }, [cards, taskRecords, droneRecords, activityEvents, shellState.projectFocus]);
  const [isMac] = useState(() => detectMacPlatform());
  const [draft, setDraft] = useState("");
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [turnState, setTurnState] = useState<ComposerTurnState>(() =>
    createComposerTurnState(),
  );
  const turnStateRef = useRef(turnState);
  turnStateRef.current = turnState;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const typingTimerRef = useRef<number | null>(null);
  const stateRef = useRef(shellState);
  stateRef.current = shellState;
  const zoomLevelRef = useRef(ZOOM_DEFAULT);

  const [announcement, setAnnouncement] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const announceCounterRef = useRef(0);
  const lastAnnounceRef = useRef<{ text: string; at: number } | null>(null);
  const announce = useCallback((text: string) => {
    const now = Date.now();
    const last = lastAnnounceRef.current;
    if (last !== null && last.text === text && now - last.at < 1000) {
      return;
    }
    lastAnnounceRef.current = { text, at: now };
    announceCounterRef.current += 1;
    setAnnouncement({ id: announceCounterRef.current, text });
  }, []);

  useEffect(() => {
    return store
      .getState()
      .subscribeNewCard((card) =>
        announce(formatMessage("a11y.announce.newCard", { title: card.title })),
      );
  }, [store, announce]);

  const previousCardStatusesRef = useRef<Map<string, CardStatus> | null>(null);
  useEffect(() => {
    const previous = previousCardStatusesRef.current;
    const next = new Map<string, CardStatus>();
    for (const card of cards) {
      next.set(card.id, card.status);
    }
    previousCardStatusesRef.current = next;
    if (previous === null) {
      return;
    }
    for (const card of cards) {
      const previousStatus = previous.get(card.id);
      if (previousStatus === undefined || previousStatus === card.status) {
        continue;
      }
      if (card.status === CardStatus.Answered) {
        announce(
          formatMessage("a11y.announce.cardAnswered", { title: card.title }),
        );
      } else if (card.status === CardStatus.Withdrawn) {
        announce(
          formatMessage("a11y.announce.cardWithdrawn", { title: card.title }),
        );
      }
    }
  }, [cards, announce]);

  const previousViewRef = useRef(shellState.view);
  useEffect(() => {
    const previousView = previousViewRef.current;
    previousViewRef.current = shellState.view;
    if (previousView === shellState.view) {
      return;
    }
    announce(
      formatMessage("a11y.announce.view", {
        view: getMessage(SHELL_VIEW_HEADING_IDS[shellState.view]),
      }),
    );
  }, [shellState.view, announce]);

  const applyStreamUpdate = useCallback(
    (update: ComposerStreamUpdate) => {
      const current = turnStateRef.current;
      const next = reduceComposerStreamUpdate(current, update);
      if (next === current) {
        return;
      }
      turnStateRef.current = next;
      setTurnState(next);
      controller.updateSignals({ turnActive: next.status === "busy" });
    },
    [controller],
  );

  useEffect(() => {
    if (!subscribeStream) {
      return;
    }
    return subscribeStream(applyStreamUpdate);
  }, [subscribeStream, applyStreamUpdate]);

  useEffect(() => {
    if (!transport) {
      return;
    }
    return transport.subscribeTurnUpdates(applyStreamUpdate);
  }, [transport, applyStreamUpdate]);

  useEffect(() => {
    return wireShellMenu(menuSubscriber, dispatchShellWithRail);
  }, [menuSubscriber, dispatchShellWithRail]);

  function clearTypingTimer() {
    if (typingTimerRef.current !== null) {
      window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
  }

  function scheduleKeystrokeExpiry() {
    clearTypingTimer();
    typingTimerRef.current = window.setTimeout(() => {
      typingTimerRef.current = null;
      controller.updateSignals({ hasRecentKeystroke: false });
    }, TYPING_AFTERGLOW_MS);
  }

  useEffect(() => {
    return () => {
      if (typingTimerRef.current !== null) {
        window.clearTimeout(typingTimerRef.current);
        typingTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    writeShellPreferences(safeStorage(), {
      destination: getPersistedDestination(shellState),
      projectFocus: shellState.projectFocus,
    });
  }, [
    shellState.view,
    shellState.settingsReturnView,
    shellState.returnDestination,
    shellState.projectFocus,
  ]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const shortcut = resolveShellShortcut({
        key: event.key,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        isMac,
      });
      if (shortcut === null) {
        return;
      }
      if (
        shortcut.type !== "escape" &&
        shortcut.type !== "zoom" &&
        isEditableTarget(event.target)
      ) {
        return;
      }
      switch (shortcut.type) {
        case "zoom":
          event.preventDefault();
          if (!isTauriRuntime()) {
            const next = nextZoomLevel(zoomLevelRef.current, shortcut.action);
            zoomLevelRef.current = next;
            applyZoomLevelToDocument(document, next);
          }
          break;
        case "navigate":
          event.preventDefault();
          dispatchShellWithRail({
            type: "navigate",
            destination: shortcut.destination,
          });
          break;
        case "openConversation":
          event.preventDefault();
          dispatchShellWithRail({ type: "openConversation" });
          break;
        case "togglePalette":
          event.preventDefault();
          dispatchShell({ type: "togglePalette" });
          break;
        case "escape":
          if (
            stateRef.current.paletteOpen ||
            stateRef.current.view === "conversation" ||
            stateRef.current.view === "settings"
          ) {
            event.preventDefault();
            restoreSettingsFocusRef.current =
              !stateRef.current.paletteOpen &&
              stateRef.current.view === "settings";
            dispatchShell({ type: "escape" });
          } else if (
            contentRailOpenRef.current &&
            isNarrowRef.current
          ) {
            event.preventDefault();
            closeContentRail();
          }
          break;
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dispatchShellWithRail, isMac, closeContentRail]);

  const composerVisible = isComposerVisibleForState(shellState);
  useEffect(() => {
    if (composerVisible) {
      return;
    }
    if (typingTimerRef.current !== null) {
      window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    controller.updateSignals({
      inputFocused: false,
      hasRecentKeystroke: false,
    });
  }, [composerVisible, controller]);

  function handleDraftChange(value: string) {
    draftRef.current = value;
    setDraft(value);
    controller.updateSignals({ draft: value, hasRecentKeystroke: true });
    scheduleKeystrokeExpiry();
  }

  function handleInsertDraft(text: string) {
    if (text.length === 0) {
      return;
    }
    const current = draftRef.current;
    const next = current.length > 0 ? `${current} ${text}` : text;
    draftRef.current = next;
    setDraft(next);
    controller.updateSignals({ draft: next });
  }

  function handleInputFocus() {
    controller.updateSignals({ inputFocused: true });
  }

  function handleInputBlur() {
    clearTypingTimer();
    controller.updateSignals({
      inputFocused: false,
      hasRecentKeystroke: false,
    });
  }

  function handleSubmit() {
    const command = buildSendMessageCommand(draft, {
      projectId: composerScope.projectId,
    });
    if (command === null) {
      return;
    }
    clearTypingTimer();
    const nextTurn = beginComposerTurn(turnStateRef.current);
    turnStateRef.current = nextTurn;
    setTurnState(nextTurn);
    draftRef.current = "";
    setDraft("");
    const input = inputRef.current;
    input?.focus();
    controller.updateSignals({
      turnActive: true,
      draft: "",
      hasRecentKeystroke: false,
      inputFocused: input !== null,
    });
    if (onSendMessage) {
      onSendMessage(command);
    } else if (conversationDataSource) {
      void conversationDataSource
        .sendMessage(command)
        .catch(() =>
          applyStreamUpdate({ type: "session_status", state: "idle" }),
        );
    } else {
      dispatchSendMessageCommand(command);
    }
  }

  function handlePaletteSelect(command: PaletteCommand) {
    switch (command.kind) {
      case "destination":
        dispatchShellWithRail({
          type: "navigate",
          destination: command.destination,
        });
        return;
      case "conversation":
        dispatchShellWithRail({ type: "openConversation" });
        return;
      case "project":
        navigateToTarget({ kind: "project", projectId: command.projectId });
        return;
      case "task":
        navigateToTarget({ kind: "task", taskId: command.taskId });
        return;
      case "card":
        navigateToTarget({ kind: "card", cardId: command.cardId });
        return;
      case "settings-section":
        dispatchShellWithRail({
          type: "navigate",
          destination: "settings",
          settingsSection: command.section,
        });
        return;
    }
  }

  function handleCardEffect(intent: CardEffectIntent) {
    if (intent.kind === "navigate_settings") {
      dispatchShellWithRail({
        type: "navigate",
        destination: "settings",
        settingsSection: intent.section,
      });
    }
    if (onCardEffect) {
      onCardEffect(intent);
      return;
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(CARD_EFFECT_EVENT_NAME, { detail: intent }),
      );
    }
  }

  function handleOpenTask(taskId: string) {
    navigateToTarget({ kind: "task", taskId });
  }

  function handleOpenDrone(droneId: string) {
    const drone = droneRecords.find((record) => record.id === droneId);
    const task =
      drone === undefined
        ? undefined
        : taskRecords.find((record) => record.id === drone.taskId);
    if (drone !== undefined && task !== undefined) {
      navigateToTarget({
        kind: "task",
        taskId: drone.taskId,
        tab: "drones",
      });
      return;
    }
    const nextTasks = applyTaskNavigationToViewState(
      stateRef.current.viewState.tasks,
      { filter: null, selectedTaskId: null, activeTab: "overview" },
    );
    dispatchShellWithRail({ type: "navigate", destination: "tasks" });
    dispatchShell({ type: "setProjectFocus", projectId: null });
    dispatchShell({ type: "patchTasksView", patch: nextTasks });
  }

  function handleOpenProject(projectId: string) {
    navigateToTarget({ kind: "project", projectId });
  }

  function handleOpenExternalLink(url: string) {
    if (openExternalLink) {
      openExternalLink(url);
      return;
    }
    if (typeof window !== "undefined") {
      try {
        window.open(url, "_blank", "noopener,noreferrer");
      } catch {
        // Ignore opener failures; external navigation is best-effort.
      }
    }
  }

  const composerScope = resolveComposerScope(
    projectOptions,
    shellState.projectFocus,
  );
  const scopeLabel =
    composerScope.projectId === null
      ? getMessage("shell.composer.scopeAll")
      : formatMessage("shell.composer.scope", {
          project: composerScope.projectName ?? composerScope.projectId,
        });

  const composerNode = (
    <>
      <Composer
        draft={draft}
        scopeLabel={scopeLabel}
        projectFocus={shellState.projectFocus}
        turnState={turnState}
        onDraftChange={handleDraftChange}
        onFocus={handleInputFocus}
        onBlur={handleInputBlur}
        onSubmit={handleSubmit}
        inputRef={inputRef}
      />
      {import.meta.env.DEV ? (
        <PrototypeDriver
          prototypeState={snapshot.prototypeState}
          signals={snapshot.signals}
          onPrototypeStateChange={(state) =>
            controller.setPrototypeState(state)
          }
          onSignalsChange={(patch) => controller.updateSignals(patch)}
          onStreamUpdate={applyStreamUpdate}
        />
      ) : null}
    </>
  );

  return (
    <>
    <div
      className="app"
      data-active-destination={shellState.view}
      data-workspace-view={getWorkspaceView(shellState)}
      data-content-rail={contentRailOpen ? "open" : "closed"}
    >
      <ShellHeader
        projects={projectOptions}
        projectFocus={shellState.projectFocus}
        conversationActive={shellState.view === "conversation"}
        hubName={hubName}
        connectionStatus={connectionStatus}
        error={viewError}
        contentRailOpen={contentRailOpen}
        onToggleContentRail={toggleContentRail}
        openCardCount={openCardCount}
        contentToggleRef={contentToggleRef}
        onRetryConnection={() => {
          if (stateRef.current.view === "settings") {
            dispatchShell({ type: "dismissSettings" });
          }
          handleRetryConnection();
        }}
        onProjectFocusChange={(focus) =>
          dispatchShell({ type: "setProjectFocus", projectId: focus })
        }
        onOpenConversation={() =>
          dispatchShellWithRail({ type: "openConversation" })
        }
      />
      <ShellRail
        activeDestination={getRailActiveDestination(shellState)}
        openCardCount={openCardCount}
        onNavigate={(destination) =>
          dispatchShellWithRail({ type: "navigate", destination })
        }
      />
      <ShellStage
        view={shellState.view}
        projectFocus={shellState.projectFocus}
        tasks={shellTasks}
        activity={EMPTY_ACTIVITY}
        activityContent={
          <ActivityStage
            events={activityEvents}
            cards={cards}
            tasks={taskRecords}
            drones={droneRecords}
            projects={projectOptions}
            projectFocus={shellState.projectFocus}
            viewState={shellState.viewState.activity}
            onViewStateChange={(patch) =>
              dispatchShell({ type: "patchActivityView", patch })
            }
            loading={stageLoading || activityLoading}
            error={stageError || activityError}
            onRetry={() => {
              if (stageError) {
                handleRetryConnection();
              } else {
                void loadActivity();
              }
            }}
            taskDataSource={taskDataSource}
            cardDataSource={cardDataSource}
            onAnnounce={announce}
            onCardDetail={(card) => store.getState().applyCardDetail(card)}
            onCardEffect={handleCardEffect}
            onInsertDraft={handleInsertDraft}
            onOpenExternalLink={handleOpenExternalLink}
            onOpenProject={handleOpenProject}
            onOpenTask={handleOpenTask}
            onOpenDrone={handleOpenDrone}
          />
        }
        particleState={snapshot.state}
        composer={composerNode}
        cardsContent={
          <CardsStage
            cards={cards}
            projects={projectOptions}
            isMac={isMac}
            keyboardSuspended={shellState.view === "settings"}
            dataSource={cardDataSource}
            viewState={shellState.viewState.cards}
            onViewStateChange={(patch) =>
              dispatchShell({ type: "patchCardsView", patch })
            }
            projectFocus={shellState.projectFocus}
            loading={stageLoading}
            error={stageError}
            onRetry={handleRetryConnection}
            tasks={taskRecords}
            drones={droneRecords}
            onOpenProject={handleOpenProject}
            onOpenTask={handleOpenTask}
            onOpenDrone={handleOpenDrone}
            onCardDetail={(card) => store.getState().applyCardDetail(card)}
            onCardEffect={handleCardEffect}
            onOpenExternalLink={handleOpenExternalLink}
            onInsertDraft={handleInsertDraft}
            onAnnounce={announce}
          />
        }
        tasksContent={
          <TasksStage
            tasks={taskRecords}
            drones={droneRecords}
            cards={cards}
            projects={projectOptions}
            projectFocus={shellState.projectFocus}
            dataSource={taskDataSource}
            loading={stageLoading}
            error={stageError}
            onRetry={handleRetryConnection}
            viewState={shellState.viewState.tasks}
            onViewStateChange={(patch) =>
              dispatchShell({ type: "patchTasksView", patch })
            }
            onAnnounce={announce}
            cardDataSource={cardDataSource}
            onCardDetail={(card) => store.getState().applyCardDetail(card)}
            onCardEffect={handleCardEffect}
            onOpenExternalLink={handleOpenExternalLink}
            onInsertDraft={handleInsertDraft}
            onOpenProject={handleOpenProject}
            onOpenTask={handleOpenTask}
            onOpenDrone={handleOpenDrone}
          />
        }
        conversationContent={
          <ConversationStage
            items={conversationItems}
            status={conversationStatus}
            loading={stageLoading || conversationLoading}
            error={stageError || conversationError}
            viewState={shellState.viewState.conversation}
            onViewStateChange={(patch) =>
              dispatchShell({ type: "patchConversationView", patch })
            }
            onRetry={() => {
              if (stageError) {
                handleRetryConnection();
              } else {
                void loadConversation();
              }
            }}
          />
        }
        settingsContent={
          <SettingsStage
            section={shellState.settingsSection}
            hubName={hubName}
            projects={settingsProjects}
            dataSource={settingsDataSource}
            loading={stageLoading}
            error={stageError}
            onRetry={handleRetryConnection}
            onSectionChange={(section) =>
              dispatchShell({
                type: "navigate",
                destination: "settings",
                settingsSection: section,
              })
            }
            onOpenExternalLink={handleOpenExternalLink}
          />
        }
        settingsSection={shellState.settingsSection}
        settingsReturnView={shellState.settingsReturnView}
        onCloseSettings={() => {
          restoreSettingsFocusRef.current =
            stateRef.current.view === "settings";
          dispatchShell({ type: "dismissSettings" });
        }}
        sheetOpen={isNarrow && contentRailOpen}
        onCloseSheet={closeContentRail}
        returnFocusRef={contentToggleRef}
        restoreSettingsFocusRef={restoreSettingsFocusRef}
      />
      {shellState.paletteOpen ? (
        <CommandPalette
          isMac={isMac}
          commands={paletteCommands}
          onSelect={handlePaletteSelect}
          onClose={() => dispatchShell({ type: "closePalette" })}
        />
      ) : null}
    </div>
    <div
      className="sr-only"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-live-announcer=""
    >
      {announcement !== null ? (
        <span key={announcement.id}>{announcement.text}</span>
      ) : null}
    </div>
    </>
  );
}
