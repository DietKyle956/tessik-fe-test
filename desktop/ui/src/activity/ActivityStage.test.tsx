import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import {
  CardAuthor,
  CardStatus,
  type CardSnapshot,
} from "../contract/generated";
import { getMessage } from "../generated/messages";
import { formatDate, formatTime } from "../lib/format";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import ActivityStage, {
  type ActivityStageProps,
} from "./ActivityStage";
import {
  createEmptyActivityPayload,
  type ActivityActorKind,
  type ActivityEventPayload,
  type ActivityEventRecord,
} from "./activityWire";

function localIso(
  year: number,
  monthIndex: number,
  day: number,
  hour: number,
  minute = 0,
): string {
  return new Date(year, monthIndex, day, hour, minute, 0, 0).toISOString();
}

const NOW = new Date(2026, 11, 20, 12, 0, 0);

function makeTask(id: string, title: string): TaskRecord {
  return {
    id,
    projectId: "p1",
    key: id.toUpperCase(),
    title,
    description: "",
    status: "open",
    outcome: null,
    summary: null,
    parentId: null,
    repoId: null,
    repoName: null,
    links: [],
    held: false,
    curvedLinked: false,
    curvedStatus: null,
    createdAt: "2026-12-20T09:00:00.000Z",
    updatedAt: "2026-12-20T09:00:00.000Z",
    settledAt: null,
  };
}

function makeCard(id: string, title: string): CardSnapshot {
  return {
    id,
    projectId: "p1",
    author: CardAuthor.Mind,
    title,
    status: CardStatus.Open,
    currentRevisionId: "rev-1",
    actions: [],
    createdAt: "2026-12-20T09:00:00.000Z",
    updatedAt: "2026-12-20T09:00:00.000Z",
  };
}

interface EventInput {
  seq: number;
  type: ActivityEventRecord["type"];
  createdAt: string;
  actorKind?: ActivityActorKind;
  projectId?: string | null;
  taskId?: string | null;
  droneId?: string | null;
  cardId?: string | null;
  payload?: Partial<ActivityEventPayload>;
  visible?: boolean;
}

function makeEvent(input: EventInput): ActivityEventRecord {
  const projectId = input.projectId ?? null;
  const taskId = input.taskId ?? null;
  const droneId = input.droneId ?? null;
  const cardId = input.cardId ?? null;
  return {
    seq: input.seq,
    type: input.type,
    createdAt: input.createdAt,
    actorKind: input.actorKind ?? "host",
    refs: {
      projectId,
      taskId,
      droneId,
      cardId,
      sessionId: null,
    },
    payload: {
      ...createEmptyActivityPayload(),
      projectId,
      taskId,
      droneId,
      cardId,
      ...input.payload,
    },
    visible: input.visible ?? true,
  };
}

function stageProps(
  events: readonly ActivityEventRecord[],
): ActivityStageProps {
  return {
    events,
    cards: [],
    tasks: [],
    drones: [],
    projectFocus: null,
  };
}

function rowMarkup(html: string, id: string): string {
  const match = html.match(
    new RegExp(
      `<button[^>]*data-activity-id="${id}"[^>]*>[\\s\\S]*?<\\/button>`,
    ),
  );
  expect(match).not.toBeNull();
  return match![0];
}

function modalMarkup(html: string): string {
  const match = html.match(
    /<div[^>]*data-detail-modal="activity"[\s\S]*$/,
  );
  expect(match).not.toBeNull();
  return match![0];
}

function visibleText(markup: string): string {
  return markup.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

describe("ActivityStage", () => {
  test("renders the loading state inside the labeled region", () => {
    const html = renderToStaticMarkup(
      <ActivityStage {...stageProps([])} loading />,
    );

    expect(html).toContain('class="activity-stage"');
    expect(html).toContain('data-activity-stage=""');
    expect(html).toContain('role="region"');
    expect(html).toContain(`aria-label="${getMessage("activity.region")}"`);
    expect(html).toContain("data-activity-loading");
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain(getMessage("activity.loading"));
    expect(html).not.toContain("data-activity-retry");
    expect(html).not.toContain("data-activity-empty");
    expect(html).not.toContain(getMessage("activity.empty"));
    expect(html).not.toContain("data-activity-day");
  });

  test("renders the error state with a retry button", () => {
    const html = renderToStaticMarkup(
      <ActivityStage
        {...stageProps([])}
        error
        onRetry={() => {}}
      />,
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain(getMessage("activity.error"));
    expect(html).toMatch(/<button[^>]*data-activity-retry=""[^>]*>/);
    expect(html).toContain(getMessage("activity.retry"));
    expect(html).toContain('type="button"');
    expect(html).not.toContain("data-activity-loading");
    expect(html).not.toContain("data-activity-empty");
    expect(html).not.toContain(getMessage("activity.empty"));
  });

  test("prefers the error state over loading when both are set", () => {
    const html = renderToStaticMarkup(
      <ActivityStage
        {...stageProps([])}
        loading
        error
        onRetry={() => {}}
      />,
    );

    expect(html).toContain("data-activity-error");
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("data-activity-loading");
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain(getMessage("activity.loading"));
    expect(html).not.toContain("data-activity-empty");
    expect(html).not.toContain(getMessage("activity.empty"));
  });

  test("renders the empty state when there are no visible items", () => {
    const html = renderToStaticMarkup(
      <ActivityStage {...stageProps([])} now={NOW} />,
    );

    expect(html).toContain(getMessage("activity.empty"));
    expect(html).toContain("data-stage-empty");
    expect(html).toContain("data-activity-empty");
    expect(html).not.toContain("data-activity-day");
    expect(html).not.toContain("data-activity-list");
  });

  test("groups visible events into Today, Yesterday, and older days", () => {
    const events: readonly ActivityEventRecord[] = [
      makeEvent({
        seq: 1,
        type: "task_created",
        createdAt: localIso(2026, 11, 17, 9),
        payload: { taskKey: "OLD-1", taskTitle: "Older task" },
      }),
      makeEvent({
        seq: 2,
        type: "task_created",
        createdAt: localIso(2026, 11, 19, 9),
        payload: { taskKey: "YES-1", taskTitle: "Yesterday task" },
      }),
      makeEvent({
        seq: 3,
        type: "task_created",
        createdAt: localIso(2026, 11, 20, 9),
        payload: { taskKey: "NOW-1", taskTitle: "Today task" },
      }),
      makeEvent({
        seq: 4,
        type: "card_answered",
        createdAt: localIso(2026, 11, 20, 10),
        payload: { cardTitle: "Today card" },
      }),
      makeEvent({
        seq: 9,
        type: "card_read",
        createdAt: localIso(2026, 11, 20, 10, 30),
        payload: { cardTitle: "Quiet card" },
      }),
      makeEvent({
        seq: 10,
        type: "mystery_event" as unknown as ActivityEventRecord["type"],
        createdAt: localIso(2026, 11, 20, 10, 45),
      }),
    ];

    const html = renderToStaticMarkup(
      <ActivityStage {...stageProps(events)} now={NOW} />,
    );

    expect((html.match(/data-activity-day="/g) ?? []).length).toBe(3);
    const headings = [
      ...html.matchAll(/<h2 class="activity-day-label">([^<]*)<\/h2>/g),
    ].map((match) => match[1]);
    expect(headings.length).toBe(3);
    expect(headings[0]).toBe(getMessage("activity.day.today"));
    expect(headings[1]).toBe(getMessage("activity.day.yesterday"));
    expect(headings[2]).toBeTruthy();
    expect(headings[2]).not.toBe(getMessage("activity.day.today"));
    expect(headings[2]).not.toBe(getMessage("activity.day.yesterday"));

    for (const seq of [1, 2, 3, 4]) {
      expect(html).toContain(`data-activity-seq="${seq}"`);
    }
    expect(html).not.toContain('data-activity-seq="9"');
    expect(html).not.toContain('data-activity-seq="10"');
    expect(html).not.toContain("Quiet card");

    expect((html.match(/data-activity-line=""/g) ?? []).length).toBe(4);
    expect((html.match(/<ul class="activity-list"/g) ?? []).length).toBe(3);
    expect(
      (html.match(/<li class="rail-row-item" data-rail-row-item="">/g) ?? [])
        .length,
    ).toBe(4);
  });

  test("filters rendered activity by project focus", () => {
    const events: readonly ActivityEventRecord[] = [
      makeEvent({
        seq: 1,
        type: "task_created",
        createdAt: localIso(2026, 11, 20, 9),
        projectId: "p1",
        payload: { taskKey: "ALPHA-1", taskTitle: "Alpha task" },
      }),
      makeEvent({
        seq: 2,
        type: "task_created",
        createdAt: localIso(2026, 11, 20, 9),
        projectId: "p2",
        payload: { taskKey: "BETA-1", taskTitle: "Beta task" },
      }),
    ];

    const alphaHtml = renderToStaticMarkup(
      <ActivityStage
        {...stageProps(events)}
        projectFocus="p1"
        now={NOW}
      />,
    );
    expect(alphaHtml).toContain('data-activity-seq="1"');
    expect(alphaHtml).not.toContain('data-activity-seq="2"');

    const betaHtml = renderToStaticMarkup(
      <ActivityStage
        {...stageProps(events)}
        projectFocus="p2"
        now={NOW}
      />,
    );
    expect(betaHtml).toContain('data-activity-seq="2"');
    expect(betaHtml).not.toContain('data-activity-seq="1"');
  });

  test("renders every row as an activatable RailRow with label and category", () => {
    const task = makeTask("t1", "Target task");
    const card = makeCard("c1", "Target card");
    const events: readonly ActivityEventRecord[] = [
      makeEvent({
        seq: 1,
        type: "task_created",
        createdAt: localIso(2026, 11, 20, 9),
        taskId: "t1",
        payload: { taskKey: "T-1", taskTitle: "Target task" },
      }),
      makeEvent({
        seq: 2,
        type: "card_created",
        createdAt: localIso(2026, 11, 20, 9, 10),
        cardId: "c1",
        payload: {
          cardId: "c1",
          cardTitle: "Target card",
          cardStatus: "open",
        },
      }),
      makeEvent({
        seq: 3,
        type: "drone_dispatched",
        createdAt: localIso(2026, 11, 20, 9, 20),
        droneId: "d1",
        payload: { droneId: "d1", summary: "Drone report" },
      }),
    ];
    const drones: readonly DroneRecord[] = [];

    const html = renderToStaticMarkup(
      <ActivityStage
        {...stageProps(events)}
        cards={[card]}
        tasks={[task]}
        drones={drones}
        now={NOW}
      />,
    );

    const taskRow = rowMarkup(html, "activity-seq-1");
    expect(taskRow).toContain('data-rail-row=""');
    expect(taskRow).toContain('type="button"');
    expect(taskRow).toContain('data-activity-line=""');
    expect(taskRow).toContain('data-activity-seq="1"');
    expect(taskRow).toContain('data-activity-category="task"');
    expect(taskRow).toContain('data-activity-target="task:t1"');
    expect(taskRow).toContain('<span class="rail-row-title">');
    expect(taskRow).toContain("T1 Target task");
    expect(taskRow).toContain('<span class="rail-row-type">');
    expect(taskRow).toContain(getMessage("activity.category.task"));
    expect(taskRow).not.toContain("activity-time");
    expect(taskRow).not.toContain("<time");

    const cardRow = rowMarkup(html, "activity-seq-2");
    expect(cardRow).toContain('data-rail-row=""');
    expect(cardRow).toContain("Target card");
    expect(cardRow).toContain('data-activity-category="card"');
    expect(cardRow).toContain('data-activity-target="card:c1"');
    expect(cardRow).toContain(getMessage("activity.category.card"));

    const targetlessRow = rowMarkup(html, "activity-seq-3");
    expect(targetlessRow).toContain('data-rail-row=""');
    expect(targetlessRow).toContain('type="button"');
    expect(targetlessRow).toContain('data-activity-line=""');
    expect(targetlessRow).toContain('data-activity-category="drone"');
    expect(targetlessRow).not.toContain("data-activity-target");
    expect(targetlessRow).toContain(getMessage("activity.category.drone"));
    expect(targetlessRow).not.toContain("<time");

    expect((html.match(/<button[^>]*data-activity-line=""/g) ?? []).length).toBe(
      3,
    );
    expect(html).not.toContain("activity-time");
    expect(html).not.toContain("activity-open-indicator");
    expect(html).not.toContain("<time");
  });

  test("marks the selected row and renders the Activity modal fields", () => {
    const task = makeTask("t1", "Target task");
    const createdAt = localIso(2026, 11, 20, 10, 15);
    const events: readonly ActivityEventRecord[] = [
      makeEvent({
        seq: 1,
        type: "task_created",
        createdAt,
        actorKind: "mind",
        projectId: "p1",
        taskId: "t1",
        payload: {
          taskKey: "T-1",
          taskTitle: "Target task",
          cardStatus: "open",
        },
      }),
    ];

    const html = renderToStaticMarkup(
      <ActivityStage
        {...stageProps(events)}
        tasks={[task]}
        projects={[{ id: "p1", name: "Alpha Project" }]}
        now={NOW}
        viewState={{ selectedEventId: "activity-seq-1" }}
      />,
    );

    const row = rowMarkup(html, "activity-seq-1");
    expect(row).toContain('data-activity-selected=""');
    expect(row).toContain('aria-current="true"');

    const modal = modalMarkup(html);
    expect(modal).toContain('role="dialog"');
    expect(modal).toContain('data-detail-modal="activity"');
    expect(modal).toContain('aria-labelledby="activity-title-1"');
    expect(modal).toContain(getMessage("activity.modal.close"));
    expect(modal).toContain(
      '<h2 id="activity-title-1" class="activity-detail-title" data-activity-modal-title="">Task created: T1 Target task</h2>',
    );

    expect(modal).toContain('data-activity-modal-field="timestamp"');
    expect(modal).toContain('data-activity-modal-field="actor"');
    expect(modal).toContain('data-activity-modal-field="project"');
    expect(modal).toContain('data-activity-modal-field="target"');

    const expectedTimestamp = `${formatDate(createdAt)} ${formatTime(createdAt)}`;
    expect(modal).toMatch(
      new RegExp(
        `<time data-activity-modal-timestamp="" dateTime="${createdAt}">${expectedTimestamp.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</time>`,
      ),
    );

    const text = visibleText(modal);
    expect(text).toContain(getMessage("activity.modal.timestamp"));
    expect(text).toContain(getMessage("activity.modal.actor"));
    expect(text).toContain(getMessage("activity.modal.project"));
    expect(text).toContain(getMessage("activity.modal.target"));
    expect(text).toContain(getMessage("activity.actor.mind"));
    expect(text).toContain("Alpha Project");
    expect(text).toContain("T1 Target task");
    expect(text).not.toContain("task_created");
    expect(text).not.toContain("cardStatus");
    expect(text).not.toContain("card_status");
    expect(text).not.toContain("activity-seq-1");
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    expect(text).not.toMatch(/\bt1\b/);

    expect(modal).toMatch(
      /<button[^>]*data-activity-open-target="task:t1"[^>]*>Open Task<\/button>/,
    );
    expect(modal).toContain(getMessage("activity.modal.openTask"));
  });

  test("renders Open Card for card targets above the Activity modal", () => {
    const card = makeCard("c1", "Target card");
    const events: readonly ActivityEventRecord[] = [
      makeEvent({
        seq: 2,
        type: "card_created",
        createdAt: localIso(2026, 11, 20, 9, 10),
        cardId: "c1",
        projectId: "p1",
        payload: {
          cardId: "c1",
          cardTitle: "Target card",
          cardStatus: "open",
        },
      }),
    ];

    const html = renderToStaticMarkup(
      <ActivityStage
        {...stageProps(events)}
        cards={[card]}
        projects={[{ id: "p1", name: "Alpha Project" }]}
        now={NOW}
        viewState={{ selectedEventId: "activity-seq-2" }}
      />,
    );

    const modal = modalMarkup(html);
    expect(modal).toMatch(
      /<button[^>]*data-activity-open-target="card:c1"[^>]*>Open Card<\/button>/,
    );
    expect(visibleText(modal)).toContain("Target card");
    expect(visibleText(modal)).toContain("Alpha Project");
  });

  test("omits the Open action for targetless events and labels absent project/target", () => {
    const events: readonly ActivityEventRecord[] = [
      makeEvent({
        seq: 3,
        type: "drone_dispatched",
        createdAt: localIso(2026, 11, 20, 9, 20),
        droneId: "d1",
        payload: { droneId: "d1", summary: "Drone report" },
      }),
    ];

    const html = renderToStaticMarkup(
      <ActivityStage
        {...stageProps(events)}
        now={NOW}
        viewState={{ selectedEventId: "activity-seq-3" }}
      />,
    );

    const modal = modalMarkup(html);
    expect(modal).not.toContain("data-activity-open-target");
    expect(modal).not.toContain(getMessage("activity.modal.openTask"));
    expect(modal).not.toContain(getMessage("activity.modal.openCard"));
    expect(modal).not.toContain("activity-detail-action");
    expect(visibleText(modal)).toContain(getMessage("activity.modal.noProject"));
    expect(visibleText(modal)).toContain(getMessage("activity.modal.noTarget"));
  });

  test("labels an unresolved project as unknown", () => {
    const events: readonly ActivityEventRecord[] = [
      makeEvent({
        seq: 4,
        type: "task_created",
        createdAt: localIso(2026, 11, 20, 9),
        projectId: "missing-project",
        payload: { taskKey: "T-1", taskTitle: "Orphan task" },
      }),
    ];

    const html = renderToStaticMarkup(
      <ActivityStage
        {...stageProps(events)}
        projects={[{ id: "p1", name: "Alpha Project" }]}
        now={NOW}
        viewState={{ selectedEventId: "activity-seq-4" }}
      />,
    );

    expect(visibleText(modalMarkup(html))).toContain(
      getMessage("activity.modal.unknownProject"),
    );
  });

  test("renders no inline editing controls", () => {
    const events: readonly ActivityEventRecord[] = [
      makeEvent({
        seq: 1,
        type: "task_created",
        createdAt: localIso(2026, 11, 20, 9),
        payload: { taskKey: "T-1", taskTitle: "Target task" },
      }),
    ];

    const html = renderToStaticMarkup(
      <ActivityStage
        {...stageProps(events)}
        now={NOW}
        viewState={{ selectedEventId: "activity-seq-1" }}
      />,
    );

    expect(html).not.toMatch(/<(input|textarea|form)\b/i);
    expect(html).not.toMatch(/contenteditable/i);
  });
});
