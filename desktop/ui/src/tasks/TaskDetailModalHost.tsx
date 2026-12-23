import { useCallback, useMemo, useState } from "react";
import type { RefObject } from "react";

import type { CardSnapshot } from "../contract/generated";
import CardDetailModal from "../cards/CardDetailModal";
import type {
  CardDataSource,
  CardEffectIntent,
} from "../cards/cardWire";
import type { ProjectOption } from "../shell/shellData";
import { TaskDetailModal } from "./TasksStage";
import { useTaskDetailController } from "./taskDetailController";
import type {
  DroneRecord,
  TaskDataSource,
  TaskRecord,
  TaskTab,
} from "./taskWire";

export interface TaskDetailModalHostProps {
  task: TaskRecord;
  allTasks: readonly TaskRecord[];
  drones: readonly DroneRecord[];
  cards: readonly CardSnapshot[];
  projects: readonly ProjectOption[];
  dataSource?: TaskDataSource | null;
  cardDataSource?: CardDataSource | null;
  activeTab?: TaskTab;
  onTabChange?: (tab: TaskTab) => void;
  initialCardsHistoryOpen?: boolean;
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onAnnounce?: (message: string) => void;
  onCardDetail?: (card: CardSnapshot) => void;
  onCardEffect?: (intent: CardEffectIntent) => void;
  onInsertDraft?: (text: string) => void;
  onOpenExternalLink?: (url: string) => void;
  onOpenProject?: (projectId: string) => void;
  onOpenTask?: (taskId: string) => void;
  onOpenDrone?: (droneId: string) => void;
  onSelectTask?: (taskId: string) => void;
}

export function TaskDetailModalHost({
  task,
  allTasks,
  drones,
  cards,
  projects,
  dataSource = null,
  cardDataSource = null,
  activeTab,
  onTabChange,
  initialCardsHistoryOpen = false,
  onClose,
  returnFocusRef,
  onAnnounce,
  onCardDetail,
  onCardEffect,
  onInsertDraft,
  onOpenExternalLink,
  onOpenProject,
  onOpenTask,
  onOpenDrone,
  onSelectTask,
}: TaskDetailModalHostProps) {
  const [internalTab, setInternalTab] = useState<TaskTab>("overview");
  const effectiveTab = activeTab ?? internalTab;
  const handleTabChange = useCallback(
    (tab: TaskTab) => {
      if (activeTab === undefined) {
        setInternalTab(tab);
      }
      onTabChange?.(tab);
    },
    [activeTab, onTabChange],
  );

  const detail = useTaskDetailController({
    task,
    allTasks,
    drones,
    dataSource,
    activeTab: effectiveTab,
    initialCardsHistoryOpen,
    onAnnounce,
  });

  const selectedCard = useMemo(
    () =>
      detail.selectedCardId === null
        ? null
        : cards.find((card) => card.id === detail.selectedCardId) ?? null,
    [cards, detail.selectedCardId],
  );

  return (
    <>
      <TaskDetailModal
        task={task}
        allTasks={allTasks}
        drones={drones}
        cards={cards}
        projects={projects}
        activeTab={effectiveTab}
        timeline={detail.timelineEntries}
        timelineLoading={detail.timelineLoading}
        timelineError={detail.timelineError}
        cardsHistoryOpen={detail.cardsHistoryOpen}
        transcripts={detail.transcripts}
        artifactUrls={detail.artifactUrls}
        actionPending={detail.actionPending}
        actionError={detail.actionError}
        settleSummary={detail.settleSummary}
        dropReason={detail.dropReason}
        steerMessage={detail.steerMessage}
        dropConfirmOpen={detail.dropConfirmOpen}
        onClose={onClose}
        returnFocusRef={returnFocusRef}
        onTabChange={handleTabChange}
        onOpenCard={detail.handleOpenCard}
        onSelectTask={onSelectTask}
        onTimelineRetry={detail.handleTimelineRetry}
        onToggleCardsHistory={detail.handleToggleCardsHistory}
        onTranscriptToggle={detail.handleTranscriptToggle}
        onTranscriptRetry={detail.handleTranscriptRetry}
        onSettleSummaryChange={detail.setSettleSummary}
        onDropReasonChange={detail.setDropReason}
        onSteerMessageChange={detail.setSteerMessage}
        onSettleDone={detail.handleSettleDone}
        onSettleDropped={detail.handleSettleDropped}
        onDropCancel={detail.handleDropCancel}
        onDropConfirm={detail.handleDropConfirm}
        onSteerSubmit={detail.handleSteerSubmit}
        onCancelDrone={detail.handleCancelDrone}
      />
      {selectedCard !== null ? (
        <CardDetailModal
          card={selectedCard}
          historyMode={String(selectedCard.status) !== "open"}
          projects={projects}
          tasks={allTasks}
          drones={drones}
          dataSource={cardDataSource}
          onClose={detail.handleCloseCardModal}
          returnFocusRef={detail.cardModalReturnFocusRef}
          onCardDetail={onCardDetail}
          onCardEffect={onCardEffect}
          onInsertDraft={onInsertDraft}
          onAnnounce={onAnnounce}
          onOpenExternalLink={onOpenExternalLink}
          onOpenProject={onOpenProject}
          onOpenTask={onOpenTask}
          onOpenDrone={onOpenDrone}
          onActionComplete={detail.handleCardActionComplete}
        />
      ) : null}
    </>
  );
}

export default TaskDetailModalHost;
