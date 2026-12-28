import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { CardSnapshot } from "../contract/generated";
import { formatMessage, getMessage } from "../generated/messages";
import { isEditableTarget } from "../lib/keyboard";
import { RailRow } from "../shell/RailRow";
import {
  normalizeProjectFocus,
  type ProjectOption,
} from "../shell/shellData";
import {
  patchCardsViewState,
  type CardsViewState,
} from "../shell/viewState";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import {
  buildCardFindModel,
  cardKindLabel,
  cardStatusLabel,
} from "./cardFind";
import CardDetailModal from "./CardDetailModal";
import {
  deriveCardKind,
  orderHistoryCards,
  orderOpenCards,
  reconcileCardSelection,
  stepCardSelection,
} from "./cardModel";
import type {
  CardDataSource,
  CardEffectIntent,
  CardEvidence,
  CardMessage,
} from "./cardWire";

export {
  CardHostChrome,
  resolveActionRevisionId,
  type CardArtifactViewerState,
  type CardHostChromeProps,
} from "./CardDetailModal";

export interface CardsStageProps {
  cards: readonly CardSnapshot[];
  projects: readonly ProjectOption[];
  isMac: boolean;
  dataSource?: CardDataSource | null;
  initialCardId?: string | null;
  initialCardRequestId?: number;
  viewState?: CardsViewState;
  onViewStateChange?: (patch: Partial<CardsViewState>) => void;
  onOpenExternalLink?: (url: string) => void;
  onCardEffect?: (intent: CardEffectIntent) => void;
  onCardDetail?: (card: CardSnapshot) => void;
  onInsertDraft?: (text: string) => void;
  onAnnounce?: (message: string) => void;
  projectFocus?: string | null;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  tasks?: readonly TaskRecord[];
  drones?: readonly DroneRecord[];
  onOpenProject?: (projectId: string) => void;
  onOpenTask?: (taskId: string) => void;
  onOpenDrone?: (droneId: string) => void;
  keyboardSuspended?: boolean;
}

export function cardsHistoryTogglePatch(
  view: Pick<CardsViewState, "historyMode">,
): Partial<CardsViewState> {
  return { historyMode: !view.historyMode };
}

export function cardsSelectionPatch(
  historyMode: boolean,
  nextId: string | null,
): Partial<CardsViewState> {
  return historyMode
    ? { historySelectedId: nextId }
    : { openSelectedId: nextId };
}

export function cardsCloseSelectionPatch(
  historyMode: boolean,
): Partial<CardsViewState> {
  return historyMode
    ? { historySelectedId: null }
    : { openSelectedId: null };
}

export function cardsFindQueryPatch(value: string): Partial<CardsViewState> {
  return { findQuery: value, findIndex: 0 };
}

export function cardsFindStepIndex(
  currentIndex: number,
  total: number,
  direction: -1 | 1,
): number {
  if (total <= 0) {
    return 0;
  }
  const clamped = Math.min(Math.max(currentIndex, 0), total - 1);
  return (clamped + direction + total) % total;
}

export function cardsBracketKeySelection(
  queueIds: readonly string[],
  selectedId: string | null,
  direction: -1 | 1,
): string | null {
  if (queueIds.length === 0) {
    return null;
  }
  if (selectedId === null) {
    return direction === 1
      ? (queueIds[0] ?? null)
      : (queueIds[queueIds.length - 1] ?? null);
  }
  const nextId = stepCardSelection(queueIds, selectedId, direction);
  if (nextId === null || nextId === selectedId) {
    return null;
  }
  return nextId;
}

export function reconcileCardsViewSelectionPatch(
  selectedId: string | null,
  field: "openSelectedId" | "historySelectedId",
  previousIds: readonly string[],
  currentIds: readonly string[],
): Partial<CardsViewState> | null {
  const reconciled = reconcileCardSelection(
    previousIds,
    selectedId,
    currentIds,
  );
  if (reconciled === selectedId) {
    return null;
  }
  return field === "openSelectedId"
    ? { openSelectedId: reconciled }
    : { historySelectedId: reconciled };
}

interface CardFindData {
  revisionId: string;
  body: string;
  evidence: CardEvidence | null;
  messages: readonly CardMessage[];
}

const EMPTY_CARD_FIND_DATA: CardFindData = {
  revisionId: "",
  body: "",
  evidence: null,
  messages: [],
};


function restoreFindTriggerFocus(): void {
  if (typeof document === "undefined") {
    return;
  }
  const focusTrigger = () => {
    const trigger = document.querySelector<HTMLElement>(
      "[data-card-find-open]",
    );
    if (trigger !== null && trigger.isConnected) {
      trigger.focus();
    }
  };
  if (
    typeof window !== "undefined" &&
    typeof window.requestAnimationFrame === "function"
  ) {
    window.requestAnimationFrame(focusTrigger);
  } else {
    setTimeout(focusTrigger, 0);
  }
}













export default function CardsStage({
  cards,
  projects,
  isMac,
  dataSource = null,
  initialCardId = null,
  initialCardRequestId,
  viewState,
  onViewStateChange,
  onOpenExternalLink,
  onCardEffect,
  onCardDetail,
  onInsertDraft,
  onAnnounce,
  projectFocus = null,
  loading = false,
  error = false,
  onRetry,
  tasks = [],
  drones = [],
  onOpenProject,
  onOpenTask,
  onOpenDrone,
  keyboardSuspended = false,
}: CardsStageProps) {
  const openCards = useMemo(() => orderOpenCards(cards), [cards]);
  const historyCards = useMemo(() => orderHistoryCards(cards), [cards]);
  const openIds = useMemo(() => openCards.map((card) => card.id), [openCards]);
  const historyIds = useMemo(
    () => historyCards.map((card) => card.id),
    [historyCards],
  );
  const initialCardIsOpen =
    initialCardId !== null &&
    openCards.some((card) => card.id === initialCardId);
  const initialCardIsHistory =
    initialCardId !== null &&
    !initialCardIsOpen &&
    historyCards.some((card) => card.id === initialCardId);

  const [localViewState, setLocalViewState] = useState<CardsViewState>(() => ({
    historyMode: initialCardIsHistory,
    openSelectedId: initialCardIsOpen ? initialCardId : null,
    historySelectedId: initialCardIsHistory ? initialCardId : null,
    findOpen: false,
    findQuery: "",
    findIndex: 0,
  }));
  const controlled = viewState !== undefined;
  const resolvedViewState = viewState ?? localViewState;
  const controlledRef = useRef(controlled);
  controlledRef.current = controlled;
  const viewStateRef = useRef(resolvedViewState);
  viewStateRef.current = resolvedViewState;
  const onViewStateChangeRef = useRef(onViewStateChange);
  onViewStateChangeRef.current = onViewStateChange;
  const applyViewStatePatch = useCallback(
    (patch: Partial<CardsViewState>) => {
      if (controlledRef.current) {
        onViewStateChangeRef.current?.(patch);
        return;
      }
      setLocalViewState((current) => patchCardsViewState(current, patch));
    },
    [],
  );
  const {
    historyMode,
    openSelectedId,
    historySelectedId,
    findOpen,
    findQuery,
    findIndex,
  } = resolvedViewState;
  const prevOpenIdsRef = useRef<readonly string[]>(openIds);
  const prevHistoryIdsRef = useRef<readonly string[]>(historyIds);

  useEffect(() => {
    const previousIds = prevOpenIdsRef.current;
    prevOpenIdsRef.current = openIds;
    const patch = reconcileCardsViewSelectionPatch(
      openSelectedId,
      "openSelectedId",
      previousIds,
      openIds,
    );
    if (patch !== null) {
      applyViewStatePatch(patch);
    }
  }, [openIds, openSelectedId, applyViewStatePatch]);

  useEffect(() => {
    const previousIds = prevHistoryIdsRef.current;
    prevHistoryIdsRef.current = historyIds;
    const patch = reconcileCardsViewSelectionPatch(
      historySelectedId,
      "historySelectedId",
      previousIds,
      historyIds,
    );
    if (patch !== null) {
      applyViewStatePatch(patch);
    }
  }, [historyIds, historySelectedId, applyViewStatePatch]);

  const initialCardTokenRef = useRef<string | null>(null);
  useEffect(() => {
    if (controlledRef.current) {
      return;
    }
    if (initialCardId === null) {
      initialCardTokenRef.current = null;
      return;
    }
    const token = `${initialCardId}::${initialCardRequestId ?? ""}`;
    if (initialCardTokenRef.current === token) {
      return;
    }
    if (openIds.includes(initialCardId)) {
      applyViewStatePatch({
        historyMode: false,
        openSelectedId: initialCardId,
      });
      initialCardTokenRef.current = token;
    } else if (historyIds.includes(initialCardId)) {
      applyViewStatePatch({
        historyMode: true,
        historySelectedId: initialCardId,
      });
      initialCardTokenRef.current = token;
    }
  }, [
    initialCardId,
    initialCardRequestId,
    openIds,
    historyIds,
    applyViewStatePatch,
  ]);

  const queue = historyMode ? historyCards : openCards;
  const queueIds = historyMode ? historyIds : openIds;
  const selectedId = historyMode ? historySelectedId : openSelectedId;
  const selectedCard =
    selectedId === null
      ? null
      : (queue.find((card) => card.id === selectedId) ?? null);
  const rowRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const modalReturnFocusRef = useRef<HTMLElement | null>(null);
  const previousSelectedIdRef = useRef<string | null>(null);

  const findInputRef = useRef<HTMLInputElement | null>(null);
  const findDataRef = useRef<Record<string, CardFindData>>({});
  const [findData, setFindData] = useState<Record<string, CardFindData>>({});

  useEffect(() => {
    if (findOpen) {
      findInputRef.current?.focus();
    }
  }, [findOpen]);

  useEffect(() => {
    if (!findOpen || dataSource === null) {
      return;
    }
    const source = dataSource;
    let cancelled = false;
    const missing = queue.filter((card) => {
      const cached = findDataRef.current[card.id];
      return (
        cached === undefined ||
        cached.revisionId !== card.currentRevisionId
      );
    });
    if (missing.length === 0) {
      return;
    }
    for (const card of missing) {
      void (async () => {
        try {
          const [detail, fetchedRevision, fetchedMessages] =
            await Promise.all([
              source.fetchCardDetail(card.id),
              source.fetchCardRevision(card.id, card.currentRevisionId),
              source.fetchCardMessages(card.id),
            ]);
          if (cancelled) {
            return;
          }
          const nextEntry: CardFindData = {
            revisionId: card.currentRevisionId,
            body: fetchedRevision.body,
            evidence: detail.evidence,
            messages: fetchedMessages,
          };
          findDataRef.current = {
            ...findDataRef.current,
            [card.id]: nextEntry,
          };
          setFindData(findDataRef.current);
        } catch {
          // Leave missing so title and metadata matching still work.
        }
      })();
    }
    return () => {
      cancelled = true;
    };
  }, [findOpen, dataSource, queue]);

  const findDataForCard = useCallback(
    (card: CardSnapshot): CardFindData => {
      if (dataSource !== null) {
        const cached = findData[card.id];
        if (
          cached !== undefined &&
          cached.revisionId === card.currentRevisionId
        ) {
          return cached;
        }
      }
      return EMPTY_CARD_FIND_DATA;
    },
    [findData, dataSource],
  );

  const trimmedFindQuery = findQuery.trim();
  const findFilterActive = findOpen && trimmedFindQuery.length > 0;
  const visibleCards = useMemo(() => {
    if (!findFilterActive) {
      return queue;
    }
    return queue.filter((card) => {
      const data = findDataForCard(card);
      return (
        buildCardFindModel({
          card,
          kind: deriveCardKind(card),
          body: data.body,
          evidence: data.evidence,
          messages: data.messages,
          projects,
          tasks,
          drones,
          query: findQuery,
        }).matches.length > 0
      );
    });
  }, [
    queue,
    findFilterActive,
    findDataForCard,
    projects,
    tasks,
    drones,
    findQuery,
  ]);

  const clampedFindIndex =
    visibleCards.length === 0
      ? 0
      : Math.min(Math.max(findIndex, 0), visibleCards.length - 1);
  const currentFindCardId =
    findFilterActive && visibleCards.length > 0
      ? (visibleCards[clampedFindIndex]?.id ?? null)
      : null;
  const findCountText =
    trimmedFindQuery.length === 0
      ? formatMessage("cards.find.count", { current: 0, total: 0 })
      : visibleCards.length === 0
        ? getMessage("cards.find.none")
        : formatMessage("cards.find.count", {
            current: clampedFindIndex + 1,
            total: visibleCards.length,
          });

  useEffect(() => {
    if (visibleCards.length === 0) {
      if (findIndex !== 0) {
        applyViewStatePatch({ findIndex: 0 });
      }
      return;
    }
    if (findIndex >= 0 && findIndex < visibleCards.length) {
      return;
    }
    const clamped = Math.min(
      Math.max(findIndex, 0),
      visibleCards.length - 1,
    );
    applyViewStatePatch({ findIndex: clamped });
  }, [visibleCards.length, findIndex, applyViewStatePatch]);

  useEffect(() => {
    if (!findFilterActive || currentFindCardId === null) {
      return;
    }
    const row = rowRefs.current.get(currentFindCardId);
    if (row && typeof row.scrollIntoView === "function") {
      row.scrollIntoView({ block: "nearest" });
    }
  }, [findFilterActive, clampedFindIndex, currentFindCardId, visibleCards]);

  function handleSelectCard(cardId: string) {
    modalReturnFocusRef.current = rowRefs.current.get(cardId) ?? null;
    applyViewStatePatch(cardsSelectionPatch(historyMode, cardId));
  }

  function handleCloseCard() {
    applyViewStatePatch(cardsCloseSelectionPatch(historyMode));
  }

  function handleFindClose() {
    applyViewStatePatch({ findOpen: false });
    restoreFindTriggerFocus();
  }

  function advanceOpenAfterClose(closedId: string) {
    const nextId = stepCardSelection(openIds, closedId, 1);
    if (nextId !== null && nextId !== closedId) {
      applyViewStatePatch({ openSelectedId: nextId });
    }
  }

  function handleToggleHistory() {
    applyViewStatePatch(cardsHistoryTogglePatch(viewStateRef.current));
  }

  function handleFindPrev() {
    applyViewStatePatch({
      findIndex: cardsFindStepIndex(
        viewStateRef.current.findIndex,
        visibleCards.length,
        -1,
      ),
    });
  }

  function handleFindNext() {
    applyViewStatePatch({
      findIndex: cardsFindStepIndex(
        viewStateRef.current.findIndex,
        visibleCards.length,
        1,
      ),
    });
  }

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.isComposing) {
        return;
      }
      if (keyboardSuspended) {
        return;
      }
      const key = event.key;
      const modPressed = isMac
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey;
      if (
        key.toLowerCase() === "f" &&
        modPressed &&
        !event.altKey &&
        !event.shiftKey
      ) {
        if (isEditableTarget(event.target)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        applyViewStatePatch({ findOpen: true });
        return;
      }
      if (key === "Escape") {
        if (findOpen && selectedCard === null) {
          event.preventDefault();
          event.stopPropagation();
          applyViewStatePatch({ findOpen: false });
          restoreFindTriggerFocus();
        }
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }
      if (key !== "[" && key !== "]") {
        return;
      }
      const direction = key === "[" ? -1 : 1;
      const nextId = cardsBracketKeySelection(
        queueIds,
        selectedCard?.id ?? null,
        direction,
      );
      if (nextId === null) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      modalReturnFocusRef.current = rowRefs.current.get(nextId) ?? null;
      applyViewStatePatch(cardsSelectionPatch(historyMode, nextId));
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    isMac,
    keyboardSuspended,
    findOpen,
    selectedCard,
    queueIds,
    historyMode,
    applyViewStatePatch,
  ]);

  useEffect(() => {
    const previousSelectedId = previousSelectedIdRef.current;
    previousSelectedIdRef.current = selectedId;
    if (selectedId === null) {
      return;
    }
    const row = rowRefs.current.get(selectedId);
    if (row === undefined) {
      return;
    }
    const currentReturnFocus = modalReturnFocusRef.current;
    const shouldUpdateReturnFocus =
      previousSelectedId === null ||
      currentReturnFocus === null ||
      !currentReturnFocus.isConnected;
    if (shouldUpdateReturnFocus && currentReturnFocus !== row) {
      modalReturnFocusRef.current = row;
    }
  }, [selectedId, visibleCards]);

  if (error) {
    return (
      <div
        className="cards-stage"
        data-cards-stage=""
      >
        <div
          className="cards-status-error"
          data-cards-error=""
          role="alert"
        >
          <p className="cards-status-message">
            {getMessage("cards.error")}
          </p>
          {onRetry ? (
            <button
              type="button"
              className="card-secondary-button"
              data-cards-retry=""
              onClick={onRetry}
            >
              {getMessage("cards.retry")}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div
        className="cards-stage"
        data-cards-stage=""
      >
        <p
          className="cards-status-message"
          data-cards-loading=""
          role="status"
          aria-live="polite"
        >
          {getMessage("cards.loading")}
        </p>
      </div>
    );
  }

  const normalizedFocus = normalizeProjectFocus(projectFocus);
  const globalCue =
    normalizedFocus === null ? null : getMessage("cards.globalCue");

  if (queue.length === 0) {
    const showHistoryToggle = historyMode || historyCards.length > 0;
    return (
      <div className="cards-stage" data-cards-stage="">
        {globalCue !== null ? (
          <p className="cards-global-cue" data-cards-global-cue="">
            {globalCue}
          </p>
        ) : null}
        {showHistoryToggle ? (
          <div className="cards-stage-empty-bar">
            <button
              type="button"
              className="cards-history-toggle"
              data-history-toggle=""
              aria-pressed={historyMode}
              onClick={handleToggleHistory}
            >
              {historyMode
                ? getMessage("cards.history.hide")
                : getMessage("cards.history.show")}
            </button>
          </div>
        ) : null}
        <p className="shell-stage-empty" data-stage-empty="">
          {historyMode
            ? getMessage("cards.history.empty")
            : getMessage("shell.stage.cards.empty")}
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="cards-stage" data-cards-stage="">
        <div className="cards-stage-toolbar">
          <button
            type="button"
            className="cards-history-toggle"
            data-history-toggle=""
            aria-pressed={historyMode}
            onClick={handleToggleHistory}
          >
            {historyMode
              ? getMessage("cards.history.hide")
              : getMessage("cards.history.show")}
          </button>
          <button
            type="button"
            className="card-secondary-button"
            data-card-find-open=""
            aria-pressed={findOpen}
            onClick={() => applyViewStatePatch({ findOpen: true })}
          >
            {getMessage("cards.find.open")}
          </button>
        </div>

        {globalCue !== null ? (
          <p className="cards-global-cue" data-cards-global-cue="">
            {globalCue}
          </p>
        ) : null}

        {findOpen ? (
          <div
            className="cards-find"
            data-card-find=""
            role="search"
            aria-label={getMessage("cards.find.label")}
          >
            <input
              ref={findInputRef}
              className="cards-find-input"
              data-card-find-input=""
              type="text"
              value={findQuery}
              aria-label={getMessage("cards.find.label")}
              placeholder={getMessage("cards.find.placeholder")}
              onChange={(event) =>
                applyViewStatePatch(
                  cardsFindQueryPatch(event.currentTarget.value),
                )
              }
            />
            <span
              className="cards-find-count"
              data-find-count=""
              role="status"
              aria-live="polite"
            >
              {findCountText}
            </span>
            <button
              type="button"
              className="cards-find-button"
              data-find-prev=""
              aria-label={getMessage("cards.find.previous")}
              disabled={!findFilterActive || visibleCards.length === 0}
              onClick={handleFindPrev}
            >
              {"\u2039"}
            </button>
            <button
              type="button"
              className="cards-find-button"
              data-find-next=""
              aria-label={getMessage("cards.find.next")}
              disabled={!findFilterActive || visibleCards.length === 0}
              onClick={handleFindNext}
            >
              {"\u203a"}
            </button>
            <button
              type="button"
              className="cards-find-button"
              data-find-close=""
              aria-label={getMessage("cards.find.close")}
              onClick={handleFindClose}
            >
              {"\u00d7"}
            </button>
          </div>
        ) : null}

        <ul
          className="cards-rail-list"
          data-cards-list=""
          aria-label={getMessage("cards.list.label")}
        >
          {visibleCards.map((card) => {
            const unread =
              !historyMode &&
              (card.readAt === undefined || card.readAt === null);
            const statusLabel = historyMode
              ? cardStatusLabel(card.status)
              : unread
                ? getMessage("cards.row.unread")
                : getMessage("cards.status.open");
            const statusKind = historyMode
              ? String(card.status)
              : unread
                ? "unread"
                : "open";
            return (
              <RailRow
                key={card.id}
                title={card.title}
                typeLabel={cardKindLabel(deriveCardKind(card))}
                statusLabel={statusLabel}
                statusKind={statusKind}
                current={selectedId === card.id}
                unread={unread}
                onSelect={() => handleSelectCard(card.id)}
                rowRef={(node) => {
                  if (node === null) {
                    rowRefs.current.delete(card.id);
                  } else {
                    rowRefs.current.set(card.id, node);
                  }
                }}
                dataAttributes={{
                  "data-card-row": "",
                  "data-card-id": card.id,
                  "data-card-kind": deriveCardKind(card),
                  "data-card-history": historyMode ? "true" : undefined,
                  "data-find-current":
                    currentFindCardId === card.id ? "" : undefined,
                }}
              />
            );
          })}
        </ul>
      </div>

      {selectedCard !== null ? (
        <CardDetailModal
          card={selectedCard}
          historyMode={historyMode}
          projects={projects}
          tasks={tasks}
          drones={drones}
          dataSource={dataSource}
          onClose={handleCloseCard}
          returnFocusRef={modalReturnFocusRef}
          onCardDetail={onCardDetail}
          onCardEffect={onCardEffect}
          onInsertDraft={onInsertDraft}
          onAnnounce={onAnnounce}
          onOpenExternalLink={onOpenExternalLink}
          onOpenProject={onOpenProject}
          onOpenTask={onOpenTask}
          onOpenDrone={onOpenDrone}
          onActionComplete={(cardId) => advanceOpenAfterClose(cardId)}
        />
      ) : null}
    </>
  );
}
