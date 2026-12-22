import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import {
  CardAuthor,
  CardStatus,
  type CardSnapshot,
} from "../contract/generated";
import { getMessage } from "../generated/messages";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import ActivityStage, {
  type ActivityStageProps,
} from "./ActivityStage";
import {
  createEmptyActivityPayload,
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
    actorKind: "host",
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

function itemMarkup(html: string, seq: number): string {
  const match = html.match(
    new RegExp(
      `<li[^>]*data-activity-seq="${seq}"[^>]*>[\\s\\S]*?<\\/li>`,
    ),
  );
  expect(match).not.toBeNull();
  return match![0];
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

    expect((html.match(/class="activity-item"/g) ?? []).length).toBe(4);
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

  test("renders targeted lines as buttons and targetless lines as spans", () => {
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

    const taskItem = itemMarkup(html, 1);
    expect(taskItem).toContain("<button");
    expect(taskItem).toContain('type="button"');
    expect(taskItem).toContain('class="activity-line"');
    expect(taskItem).toContain('data-activity-line=""');
    expect(taskItem).toContain('data-activity-target="task:t1"');
    expect(taskItem).toContain('class="activity-time"');
    expect(taskItem).toContain('<span class="activity-line-label">');
    expect(taskItem).toContain("T1 Target task");
    expect(taskItem).toMatch(
      /<span class="activity-open-indicator" data-activity-open-indicator="" aria-hidden="true"><svg[^>]*aria-hidden="true"[^>]*focusable="false"[^>]*>[\s\S]*?<\/svg><\/span>/,
    );

    const cardItem = itemMarkup(html, 2);
    expect(cardItem).toContain("<button");
    expect(cardItem).toContain('type="button"');
    expect(cardItem).toContain('class="activity-line"');
    expect(cardItem).toContain('data-activity-target="card:c1"');
    expect(cardItem).toContain('class="activity-time"');
    expect(cardItem).toContain('<span class="activity-line-label">');
    expect(cardItem).toContain("Target card");
    expect(cardItem).toMatch(
      /<span class="activity-open-indicator" data-activity-open-indicator="" aria-hidden="true"><svg[^>]*>[\s\S]*?<\/svg><\/span>/,
    );

    const targetlessItem = itemMarkup(html, 3);
    expect(targetlessItem).toContain('<span class="activity-line">');
    expect(targetlessItem).not.toContain("<button");
    expect(targetlessItem).not.toContain("data-activity-target");
    expect(targetlessItem).not.toContain("data-activity-open-indicator");
    expect(targetlessItem).not.toContain("activity-line-label");
    expect(targetlessItem).not.toContain("activity-open-indicator");
    expect(targetlessItem).toContain('class="activity-line"');
    expect(targetlessItem).toContain('class="activity-time"');

    expect((html.match(/class="activity-line"/g) ?? []).length).toBe(3);
    const clickableButtons = html.match(
      /<button[^>]*class="activity-line"/g,
    ) ?? [];
    expect(clickableButtons.length).toBe(2);
    expect(
      (html.match(/<span class="activity-line">/g) ?? []).length,
    ).toBe(1);
    expect(
      (html.match(/<span class="activity-line-label">/g) ?? []).length,
    ).toBe(clickableButtons.length);
    expect(
      (html.match(/data-activity-open-indicator=""/g) ?? []).length,
    ).toBe(clickableButtons.length);
    expect(
      (html.match(/aria-hidden="true"><svg/g) ?? []).length,
    ).toBe(clickableButtons.length);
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
      <ActivityStage {...stageProps(events)} now={NOW} />,
    );

    expect(html).not.toMatch(/<(input|textarea|form)\b/i);
    expect(html).not.toMatch(/contenteditable/i);
  });
});
