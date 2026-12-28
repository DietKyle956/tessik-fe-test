import { useEffect, useRef, type ReactNode, type RefObject } from "react";

import { useModalFocus } from "../a11y/modalFocus";
import type { SettingsSection } from "../cards/cardWire";
import { getMessage } from "../generated/messages";
import ParticleStage from "../particles/ParticleStage";
import type { ParticleState } from "../particles/types";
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
  sheetOpen?: boolean;
  onCloseSheet?: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

export default function ShellStage({
  view,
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
  sheetOpen = false,
  onCloseSheet,
  returnFocusRef,
}: ShellStageProps) {
  const headingLabel = getMessage(SHELL_VIEW_HEADING_IDS[view]);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const previousViewRef = useRef(view);

  useModalFocus(sheetRef, sheetOpen === true, {
    initialFocusRef: headingRef,
    onEscape: onCloseSheet,
    returnFocusRef,
  });

  useEffect(() => {
    if (previousViewRef.current === view) {
      return;
    }
    previousViewRef.current = view;
    headingRef.current?.focus({ preventScroll: true });
  }, [view]);

  useEffect(() => {
    if (!sheetOpen || typeof document === "undefined") {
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
  }, [sheetOpen]);

  let body: ReactNode = null;
  switch (view) {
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
    case "settings":
      body = settingsContent ?? null;
      break;
  }

  return (
    <>
      <div className="shell-stage" data-shell-view={view}>
        <div className="shell-particles">
          <ParticleStage state={particleState} />
        </div>
        {isComposerVisible(view) ? (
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
        className="shell-content-sheet"
        data-content-sheet=""
        onClick={(event) => {
          if (sheetOpen && event.target === event.currentTarget) {
            onCloseSheet?.();
          }
        }}
      >
        <main
          ref={sheetRef}
          className="shell-content-rail"
          id="shell-content-rail"
          data-shell-content-rail=""
          aria-labelledby="shell-stage-heading"
          role={sheetOpen ? "dialog" : undefined}
          aria-modal={sheetOpen ? true : undefined}
        >
          <section
            className="shell-stage-content"
            data-shell-destination={view}
            data-settings-section={
              view === "settings" && settingsSection !== undefined
                ? settingsSection
                : undefined
            }
            aria-label={headingLabel}
          >
            <header className="shell-stage-header">
              <h1
                className="shell-stage-heading"
                id="shell-stage-heading"
                tabIndex={-1}
                ref={headingRef}
              >
                {headingLabel}
              </h1>
              {sheetOpen ? (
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
    </>
  );
}
