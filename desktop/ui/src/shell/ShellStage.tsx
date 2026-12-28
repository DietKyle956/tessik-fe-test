import { useEffect, useRef, type ReactNode, type RefObject } from "react";

import { useModalFocus } from "../a11y/modalFocus";
import type { SettingsSection } from "../cards/cardWire";
import { getMessage } from "../generated/messages";
import ParticleStage from "../particles/ParticleStage";
import type { ParticleState } from "../particles/types";
import SettingsDialog from "../settings/SettingsDialog";
import { CloseIcon } from "./Icons";
import {
  filterActivityByProject,
  filterTasksByProject,
  type ShellActivityItem,
  type ShellTaskItem,
} from "./shellData";
import {
  isComposerVisible,
  SHELL_VIEW_HEADING_IDS,
  type ShellView,
} from "./shellState";

export interface ShellStageProps {
  view: ShellView;
  settingsReturnView?: Exclude<ShellView, "settings"> | null;
  projectFocus: string | null;
  tasks: readonly ShellTaskItem[];
  activity: readonly ShellActivityItem[];
  particleState: ParticleState;
  composer?: ReactNode;
  cardsContent?: ReactNode;
  tasksContent?: ReactNode;
  activityContent?: ReactNode;
  conversationContent?: ReactNode;
  settingsContent?: ReactNode;
  settingsSection?: SettingsSection;
  settingsHeadingRef?: RefObject<HTMLHeadingElement | null>;
  onCloseSettings?: () => void;
  sheetOpen?: boolean;
  onCloseSheet?: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
  restoreSettingsFocusRef?: RefObject<boolean>;
}

const SETTINGS_RAIL_TRIGGER_SELECTOR =
  '.shell-rail button[data-shell-destination="settings"]';

function findSettingsRailTrigger(): HTMLElement | null {
  if (typeof document === "undefined") {
    return null;
  }
  return document.querySelector<HTMLElement>(SETTINGS_RAIL_TRIGGER_SELECTOR);
}

function isVisibleFocusTarget(element: HTMLElement): boolean {
  if (!element.isConnected) {
    return false;
  }
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return false;
  }
  const style = window.getComputedStyle(element);
  if (style.visibility === "hidden" || style.display === "none") {
    return false;
  }
  return true;
}

function isUsableFocusTarget(element: HTMLElement): boolean {
  return (
    isVisibleFocusTarget(element) && element.closest("[inert]") === null
  );
}

function captureSettingsOpener(): HTMLElement | null {
  if (typeof document === "undefined" || typeof HTMLElement === "undefined") {
    return findSettingsRailTrigger();
  }
  const active = document.activeElement;
  if (
    active instanceof HTMLElement &&
    active !== document.body &&
    active !== document.documentElement &&
    active.closest("[data-settings-dialog]") === null &&
    isVisibleFocusTarget(active)
  ) {
    return active;
  }
  return findSettingsRailTrigger();
}

export default function ShellStage({
  view,
  settingsReturnView = null,
  projectFocus,
  tasks,
  activity,
  particleState,
  composer,
  cardsContent,
  tasksContent,
  activityContent,
  conversationContent,
  settingsContent,
  settingsSection,
  settingsHeadingRef,
  onCloseSettings,
  sheetOpen = false,
  onCloseSheet,
  returnFocusRef,
  restoreSettingsFocusRef,
}: ShellStageProps) {
  const isSettings = view === "settings";
  const workspaceView: Exclude<ShellView, "settings"> = isSettings
    ? (settingsReturnView ?? "cards")
    : view;
  const headingLabel = getMessage(SHELL_VIEW_HEADING_IDS[workspaceView]);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const fallbackSettingsHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const settingsHeadingTargetRef =
    settingsHeadingRef ?? fallbackSettingsHeadingRef;
  const sheetRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const contentSheetRef = useRef<HTMLDivElement | null>(null);
  const previousViewRef = useRef(view);
  const previousSheetOpenRef = useRef(sheetOpen);
  const settingsOpenerRef = useRef<HTMLElement | null>(null);
  const sheetModalActive = sheetOpen && !isSettings;

  useModalFocus(sheetRef, sheetModalActive, {
    initialFocusRef: headingRef,
    onEscape: onCloseSheet,
    returnFocusRef,
  });

  useEffect(() => {
    const previousView = previousViewRef.current;
    if (previousView === view) {
      return;
    }
    previousViewRef.current = view;

    if (previousView !== "settings" && view === "settings") {
      settingsOpenerRef.current = previousSheetOpenRef.current
        ? findSettingsRailTrigger()
        : captureSettingsOpener();
      if (restoreSettingsFocusRef !== undefined) {
        restoreSettingsFocusRef.current = false;
      }
      settingsHeadingTargetRef.current?.focus({ preventScroll: true });
      return;
    }

    if (previousView === "settings" && view !== "settings") {
      const restoreFocus = restoreSettingsFocusRef?.current === true;
      if (restoreSettingsFocusRef !== undefined) {
        restoreSettingsFocusRef.current = false;
      }
      const opener = settingsOpenerRef.current;
      settingsOpenerRef.current = null;
      if (restoreFocus) {
        const target =
          opener !== null &&
          opener.closest("[data-settings-dialog]") === null &&
          isUsableFocusTarget(opener)
            ? opener
            : findSettingsRailTrigger();
        target?.focus({ preventScroll: true });
        return;
      }
    }

    if (restoreSettingsFocusRef !== undefined) {
      restoreSettingsFocusRef.current = false;
    }
    const target = isSettings
      ? settingsHeadingTargetRef.current
      : headingRef.current;
    target?.focus({ preventScroll: true });
  }, [view, isSettings, settingsHeadingTargetRef, restoreSettingsFocusRef]);

  useEffect(() => {
    previousSheetOpenRef.current = sheetOpen;
  }, [sheetOpen]);

  useEffect(() => {
    if (!isSettings) {
      return;
    }
    stageRef.current?.setAttribute("inert", "");
    contentSheetRef.current?.setAttribute("inert", "");
  }, [view, isSettings]);

  useEffect(() => {
    if (!sheetModalActive || typeof document === "undefined") {
      return;
    }
    if (sheetRef.current === null) {
      return;
    }
    let attempts = 0;
    let frame = 0;
    let cancelled = false;

    function focusInsideSheet(): void {
      if (cancelled) {
        return;
      }
      const currentSheet = sheetRef.current;
      if (currentSheet === null) {
        return;
      }
      const active = document.activeElement;
      if (active instanceof Node && currentSheet.contains(active)) {
        return;
      }
      const heading = headingRef.current;
      const target =
        heading !== null && heading.isConnected
          ? heading
          : (currentSheet.querySelector<HTMLElement>("[data-sheet-close]") ??
            currentSheet);
      try {
        target.focus({ preventScroll: true });
      } catch {
        // Ignore focus failures while the sheet transition is settling.
      }
      const nextActive = document.activeElement;
      if (nextActive instanceof Node && currentSheet.contains(nextActive)) {
        return;
      }
      attempts += 1;
      if (attempts < 16) {
        schedule();
      }
    }

    function schedule(): void {
      if (cancelled) {
        return;
      }
      if (typeof window.requestAnimationFrame === "function") {
        frame = window.requestAnimationFrame(focusInsideSheet);
      } else {
        focusInsideSheet();
      }
    }

    schedule();

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
  }, [sheetModalActive]);

  let body: ReactNode = null;
  switch (workspaceView) {
    case "cards": {
      body = cardsContent ?? (
        <p className="shell-stage-empty" data-stage-empty="">
          {getMessage("shell.stage.cards.empty")}
        </p>
      );
      break;
    }
    case "tasks": {
      if (tasksContent !== undefined) {
        body = tasksContent;
        break;
      }
      const visibleTasks = filterTasksByProject(tasks, projectFocus);
      body =
        visibleTasks.length === 0 ? (
          <p className="shell-stage-empty" data-stage-empty="">
            {getMessage("shell.stage.tasks.empty")}
          </p>
        ) : (
          <ul className="shell-list" data-tasks-list="">
            {visibleTasks.map((task) => (
              <li key={task.id} data-task-id={task.id}>
                {task.title}
              </li>
            ))}
          </ul>
        );
      break;
    }
    case "activity": {
      if (activityContent !== undefined) {
        body = activityContent;
        break;
      }
      const visibleActivity = filterActivityByProject(activity, projectFocus);
      body =
        visibleActivity.length === 0 ? (
          <p className="shell-stage-empty" data-stage-empty="">
            {getMessage("shell.stage.activity.empty")}
          </p>
        ) : (
          <ul className="shell-list" data-activity-list="">
            {visibleActivity.map((item) => (
              <li key={item.id} data-activity-id={item.id}>
                {item.text}
              </li>
            ))}
          </ul>
        );
      break;
    }
    case "conversation":
      body =
        conversationContent ?? (
          <p className="shell-stage-empty" data-stage-empty="">
            {getMessage("shell.stage.conversation.empty")}
          </p>
        );
      break;
  }

  const underlyingHeadingId = isSettings
    ? "shell-underlying-heading"
    : "shell-stage-heading";

  return (
    <>
      <div
        ref={stageRef}
        className="shell-stage"
        data-shell-view={view}
        inert={isSettings ? true : undefined}
      >
        <div className="shell-particles">
          <ParticleStage state={particleState} />
        </div>
        {isComposerVisible(workspaceView) ? (
          <div
            className="shell-composer-region"
            data-composer-region=""
            role="region"
            aria-label={getMessage("shell.composer.region")}
          >
            {composer}
          </div>
        ) : null}
      </div>
      <div
        ref={contentSheetRef}
        className="shell-content-sheet"
        data-content-sheet=""
        inert={isSettings ? true : undefined}
        onClick={(event) => {
          if (sheetModalActive && event.target === event.currentTarget) {
            onCloseSheet?.();
          }
        }}
      >
        <main
          ref={sheetRef}
          className="shell-content-rail"
          id="shell-content-rail"
          data-shell-content-rail=""
          aria-labelledby={underlyingHeadingId}
          role={sheetModalActive ? "dialog" : undefined}
          aria-modal={sheetModalActive ? true : undefined}
        >
          <section
            className="shell-stage-content"
            data-shell-destination={workspaceView}
            aria-label={headingLabel}
          >
            <header className="shell-stage-header">
              <h1
                className="shell-stage-heading"
                id={underlyingHeadingId}
                tabIndex={-1}
                ref={headingRef}
              >
                {headingLabel}
              </h1>
              {sheetModalActive ? (
                <button
                  className="shell-sheet-close"
                  type="button"
                  data-sheet-close=""
                  aria-label={getMessage("shell.content.sheetClose")}
                  onClick={onCloseSheet}
                >
                  <CloseIcon className="shell-sheet-close-icon" />
                </button>
              ) : null}
            </header>
            <div className="shell-stage-body">{body}</div>
          </section>
        </main>
      </div>
      {isSettings ? (
        <SettingsDialog
          section={settingsSection ?? "general"}
          onClose={onCloseSettings}
          headingRef={settingsHeadingTargetRef}
        >
          {settingsContent ?? null}
        </SettingsDialog>
      ) : null}
    </>
  );
}
