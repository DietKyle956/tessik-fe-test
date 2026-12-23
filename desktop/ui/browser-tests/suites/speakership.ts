import type { Page } from "playwright";

import { createChecker } from "../lib/checks";
import { SEED_IDS, SEED_TEXT } from "../lib/seed";
import type {
  AppPageHandle,
  AppPageOptions,
  BrowserSuite,
  BrowserSuiteContext,
  Checker,
} from "../lib/types";

const POLL_INTERVAL_MS = 40;
const WAIT_TIMEOUT_MS = 5000;

const AXE_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const;

const EXPECTED_TIMELINE_LABELS = [
  "Tessik",
  "Mind",
  "Drone",
  "You",
  "Other",
] as const;
const TIMELINE_RAW_ACTOR_KINDS = [
  "host",
  "mind",
  "drone",
  "citizen",
  "mystery",
] as const;

const EXPECTED_TRANSCRIPT_LABELS = [
  "You",
  "Mind",
  "Drone",
  "Tool",
  "System",
  "Other",
] as const;
const TRANSCRIPT_RAW_ROLES = [
  "user",
  "assistant",
  "drone",
  "tool",
  "system",
  "weird",
] as const;

const EXPECTED_CONVERSATION_LABELS = ["You", "Mind"] as const;

function isoAt(minuteOffset: number): string {
  return new Date(Date.UTC(2026, 11, 16, 9, minuteOffset, 0)).toISOString();
}

const TIMELINE_TIMESTAMPS = [
  isoAt(0),
  isoAt(1),
  isoAt(2),
  isoAt(3),
  isoAt(4),
] as const;

const TRANSCRIPT_TIMESTAMPS = [
  isoAt(10),
  isoAt(11),
  isoAt(12),
  isoAt(13),
  isoAt(14),
] as const;

const CONVERSATION_TIMESTAMPS = [isoAt(20), isoAt(21)] as const;

const TASK_TIMELINE_SEED = [
  {
    id: "0190d8f0-0000-7000-8000-000000000601",
    seq: 1,
    taskId: SEED_IDS.taskBlocked,
    type: "task_created",
    actorKind: "host",
    createdAt: TIMELINE_TIMESTAMPS[0],
    summary: "Tessik created the task.",
    droneId: null,
    outcome: null,
    fromStatus: null,
    toStatus: null,
  },
  {
    id: "0190d8f0-0000-7000-8000-000000000602",
    seq: 2,
    taskId: SEED_IDS.taskBlocked,
    type: "task_status_changed",
    actorKind: "mind",
    createdAt: TIMELINE_TIMESTAMPS[1],
    summary: "Mind moved the task forward.",
    droneId: null,
    outcome: null,
    fromStatus: "open",
    toStatus: "active",
  },
  {
    id: "0190d8f0-0000-7000-8000-000000000603",
    seq: 3,
    taskId: SEED_IDS.taskBlocked,
    type: "drone_dispatched",
    actorKind: "drone",
    createdAt: TIMELINE_TIMESTAMPS[2],
    summary: "Drone started work.",
    droneId: SEED_IDS.droneRunning,
    outcome: null,
    fromStatus: null,
    toStatus: null,
  },
  {
    id: "0190d8f0-0000-7000-8000-000000000604",
    seq: 4,
    taskId: SEED_IDS.taskBlocked,
    type: "task_updated",
    actorKind: "citizen",
    createdAt: TIMELINE_TIMESTAMPS[3],
    summary: "You updated the task.",
    droneId: null,
    outcome: null,
    fromStatus: null,
    toStatus: null,
  },
  {
    id: "0190d8f0-0000-7000-8000-000000000605",
    seq: 5,
    taskId: SEED_IDS.taskBlocked,
    type: "mystery_event",
    actorKind: "mystery",
    createdAt: TIMELINE_TIMESTAMPS[4],
    summary: "Unknown actor activity.",
    droneId: null,
    outcome: null,
    fromStatus: null,
    toStatus: null,
  },
] as const;

const DRONE_TRANSCRIPT_SEED = [
  {
    id: "0190d8f0-0000-7000-8000-000000000701",
    role: "user",
    text: "Please continue.",
    createdAt: TRANSCRIPT_TIMESTAMPS[0],
  },
  {
    id: "0190d8f0-0000-7000-8000-000000000702",
    role: "assistant",
    text: "Working on it.",
    createdAt: TRANSCRIPT_TIMESTAMPS[1],
  },
  {
    id: "0190d8f0-0000-7000-8000-000000000703",
    role: "drone",
    text: "Drone progress update.",
    createdAt: TRANSCRIPT_TIMESTAMPS[2],
  },
  {
    id: "0190d8f0-0000-7000-8000-000000000704",
    role: "tool",
    text: "Tool ran successfully.",
    createdAt: TRANSCRIPT_TIMESTAMPS[3],
  },
  {
    id: "0190d8f0-0000-7000-8000-000000000705",
    role: "system",
    text: "System resumed the attempt.",
    createdAt: TRANSCRIPT_TIMESTAMPS[4],
  },
  {
    id: "0190d8f0-0000-7000-8000-000000000706",
    role: "weird",
    text: "Unrecognized message role.",
  },
] as const;

const CONVERSATION_TRANSCRIPT_SEED = {
  entries: [
    {
      id: "0190d8f0-0000-7000-8000-000000000801",
      type: "user_message",
      content: {
        messageId: "0190d8f0-0000-7001-8000-000000000811",
        text: "Conversation message from You.",
      },
      createdAt: CONVERSATION_TIMESTAMPS[0],
    },
    {
      id: "0190d8f0-0000-7000-8000-000000000802",
      type: "assistant_message",
      content: {
        messageId: "0190d8f0-0000-7001-8000-000000000812",
        text: "Conversation message from Mind.",
      },
      createdAt: CONVERSATION_TIMESTAMPS[1],
    },
  ],
};

interface AxeViolationSummary {
  id: string;
  impact: string | null;
  help: string;
  nodes: Array<{ target: string; failureSummary: string }>;
}

interface TimelineSnapshot {
  role: string | null;
  ariaLabel: string | null;
  labels: string[];
  entryCount: number;
  statusChangeCount: number;
  statusChangeTexts: string[];
  times: Array<{ dateTime: string | null; text: string }>;
}

interface TranscriptSnapshot {
  role: string | null;
  ariaLabel: string | null;
  hasOrderedList: boolean;
  hasListItems: boolean;
  labels: string[];
  roles: string[];
  entryCount: number;
  times: Array<{ dateTime: string | null; text: string }>;
}

async function waitForCondition<T>(
  page: Page,
  condition: () => Promise<T | null | undefined | false>,
  timeoutMs = WAIT_TIMEOUT_MS,
  intervalMs = POLL_INTERVAL_MS,
): Promise<T | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const result = await condition();
      if (result !== null && result !== undefined && result !== false) {
        return result;
      }
    } catch {
      // Retry until the deadline; callers treat null as a timeout.
    }
    await page.waitForTimeout(intervalMs);
  }
  return null;
}

async function isVisible(page: Page, selector: string): Promise<boolean> {
  return await page.evaluate((target) => {
    const element = document.querySelector<HTMLElement>(target);
    if (element === null) {
      return false;
    }
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return (
      !element.hidden &&
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      rect.width > 0 &&
      rect.height > 0
    );
  }, selector);
}

async function waitForVisible(
  page: Page,
  selector: string,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<boolean> {
  const result = await waitForCondition(
    page,
    async () => await isVisible(page, selector),
    timeoutMs,
  );
  return result === true;
}

async function waitForShellView(page: Page, view: string): Promise<boolean> {
  return await waitForVisible(page, `[data-shell-view="${view}"]`);
}

async function waitForFilterPressed(
  page: Page,
  filter: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const button = page.locator(`[data-task-filter="${filter}"]`).first();
    if ((await button.count()) === 0) {
      return false;
    }
    return (await button.getAttribute("aria-pressed")) === "true";
  });
  return result === true;
}

async function waitForRowSelected(
  page: Page,
  taskId: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const row = page.locator(`button[data-task-id="${taskId}"]`).first();
    if ((await row.count()) === 0 || !(await row.isVisible())) {
      return false;
    }
    return (await row.getAttribute("data-task-selected")) !== null;
  });
  return result === true;
}

async function waitForDetailTitle(
  page: Page,
  title: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const modal = page.locator('[data-detail-modal="task"]').first();
    if ((await modal.count()) === 0 || !(await modal.isVisible())) {
      return false;
    }
    if (
      (await modal.getAttribute("role")) !== "dialog" ||
      (await modal.getAttribute("aria-modal")) !== "true"
    ) {
      return false;
    }
    const labelledBy = await modal.getAttribute("aria-labelledby");
    if (labelledBy === null || labelledBy.length === 0) {
      return false;
    }
    const detail = modal.locator("[data-task-detail]").first();
    if ((await detail.count()) === 0 || !(await detail.isVisible())) {
      return false;
    }
    return (await detail.innerText()).includes(title);
  });
  return result === true;
}

async function closeTaskModal(page: Page): Promise<boolean> {
  const modal = page.locator('[data-detail-modal="task"]').first();
  if ((await modal.count()) === 0) {
    return true;
  }
  const closeButton = modal.locator("[data-detail-modal-close]").first();
  if ((await closeButton.count()) === 0 || !(await closeButton.isVisible())) {
    return false;
  }
  await closeButton.click();
  const closed = await waitForCondition(
    page,
    async () =>
      (await page.locator('[data-detail-modal="task"]').count()) === 0,
  );
  return closed === true;
}

async function waitForTaskTabSelected(
  page: Page,
  tab: string,
): Promise<boolean> {
  const result = await waitForCondition(page, async () => {
    const tabButton = page.locator(`[data-task-tab="${tab}"]`).first();
    const panel = page.locator(`[data-task-panel="${tab}"]`).first();
    if ((await tabButton.count()) === 0 || !(await tabButton.isVisible())) {
      return false;
    }
    if ((await panel.count()) === 0 || !(await panel.isVisible())) {
      return false;
    }
    return (await tabButton.getAttribute("aria-selected")) === "true";
  });
  return result === true;
}

async function openTasks(page: Page): Promise<boolean> {
  const destination = page
    .locator('button[data-shell-destination="tasks"]')
    .first();
  if ((await destination.count()) === 0) {
    return false;
  }
  await destination.click();
  return await waitForShellView(page, "tasks");
}

async function selectBlockedTask(page: Page): Promise<{
  filterPressed: boolean;
  rowVisible: boolean;
  rowSelected: boolean;
  detailVisible: boolean;
}> {
  const filter = page.locator('[data-task-filter="blocked"]').first();
  if ((await filter.count()) === 0) {
    return {
      filterPressed: false,
      rowVisible: false,
      rowSelected: false,
      detailVisible: false,
    };
  }
  await filter.click();
  const filterPressed = await waitForFilterPressed(page, "blocked");
  const rowSelector = `button[data-task-id="${SEED_IDS.taskBlocked}"]`;
  const rowVisible = await waitForVisible(page, rowSelector);
  if (!rowVisible) {
    return {
      filterPressed,
      rowVisible,
      rowSelected: false,
      detailVisible: false,
    };
  }
  await page.locator(rowSelector).first().click();
  const rowSelected = await waitForRowSelected(page, SEED_IDS.taskBlocked);
  const detailVisible = await waitForDetailTitle(
    page,
    SEED_TEXT.taskBlockedTitle,
  );
  return { filterPressed, rowVisible, rowSelected, detailVisible };
}

async function readTimelineSnapshot(
  page: Page,
): Promise<TimelineSnapshot | null> {
  return await page.evaluate(() => {
    const region = document.querySelector("[data-task-timeline-region]");
    if (!(region instanceof HTMLElement)) {
      return null;
    }
    const labels = Array.from(
      region.querySelectorAll<HTMLElement>("[data-timeline-actor]"),
    ).map((node) => node.innerText.trim());
    const statusNodes = Array.from(
      region.querySelectorAll<HTMLElement>("[data-timeline-status-change]"),
    );
    const times = Array.from(
      region.querySelectorAll<HTMLElement>("time"),
    ).map((node) => ({
      dateTime: node.getAttribute("datetime"),
      text: node.innerText.trim(),
    }));
    return {
      role: region.getAttribute("role"),
      ariaLabel: region.getAttribute("aria-label"),
      labels,
      entryCount: region.querySelectorAll(".tasks-timeline-item").length,
      statusChangeCount: statusNodes.length,
      statusChangeTexts: statusNodes.map((node) => node.innerText.trim()),
      times,
    };
  });
}

async function waitForTimelineSnapshot(
  page: Page,
  expectedCount: number,
): Promise<TimelineSnapshot | null> {
  return await waitForCondition(page, async () => {
    const snapshot = await readTimelineSnapshot(page);
    if (snapshot === null || snapshot.labels.length < expectedCount) {
      return null;
    }
    return snapshot;
  });
}

async function readTranscriptSnapshot(
  page: Page,
): Promise<TranscriptSnapshot | null> {
  return await page.evaluate((droneId: string) => {
    const region = document.querySelector(
      `[data-drone-transcript="${droneId}"]`,
    );
    if (!(region instanceof HTMLElement)) {
      return null;
    }
    const entries = Array.from(
      region.querySelectorAll<HTMLElement>(".tasks-transcript-entry"),
    );
    const labels = entries.map((entry) => {
      const chip = entry.querySelector<HTMLElement>(".tasks-chip");
      return (chip?.innerText ?? "").trim();
    });
    const roles = entries.map(
      (entry) => entry.getAttribute("data-transcript-role") ?? "",
    );
    const times = Array.from(
      region.querySelectorAll<HTMLElement>(
        ".tasks-transcript-entry time",
      ),
    ).map((node) => ({
      dateTime: node.getAttribute("datetime"),
      text: node.innerText.trim(),
    }));
    return {
      role: region.getAttribute("role"),
      ariaLabel: region.getAttribute("aria-label"),
      hasOrderedList: region.querySelector(
        "ol[data-transcript-entries]",
      ) !== null,
      hasListItems: entries.every((entry) => entry.tagName === "LI"),
      labels,
      roles,
      entryCount: entries.length,
      times,
    };
  }, SEED_IDS.droneRunning);
}

async function waitForTranscriptSnapshot(
  page: Page,
  expectedCount: number,
): Promise<TranscriptSnapshot | null> {
  return await waitForCondition(page, async () => {
    const snapshot = await readTranscriptSnapshot(page);
    if (snapshot === null || snapshot.entryCount < expectedCount) {
      return null;
    }
    return snapshot;
  });
}

async function readConversationSpeakerLabels(page: Page): Promise<string[]> {
  return await page.evaluate(() => {
    const list = document.querySelector("[data-conversation-list]");
    if (!(list instanceof HTMLElement)) {
      return [];
    }
    return Array.from(
      list.querySelectorAll<HTMLElement>(
        '[data-conversation-item="message"] .conversation-speaker',
      ),
    ).map((node) => node.innerText.trim());
  });
}

async function waitForConversationLabels(
  page: Page,
  expectedCount: number,
): Promise<string[] | null> {
  return await waitForCondition(page, async () => {
    const labels = await readConversationSpeakerLabels(page);
    if (labels.length < expectedCount) {
      return null;
    }
    return labels;
  });
}

async function installAxe(
  context: BrowserSuiteContext,
  page: Page,
  checker: Checker,
): Promise<boolean> {
  try {
    await page.addScriptTag({ content: context.axeSource });
  } catch (error) {
    checker.fail("axe injection", `addScriptTag failed: ${String(error)}`);
    return false;
  }
  const available = await waitForCondition(
    page,
    async () =>
      await page.evaluate(() => {
        if (!("axe" in window)) {
          return false;
        }
        const candidate: unknown = window.axe;
        return (
          typeof candidate === "object" &&
          candidate !== null &&
          "run" in candidate &&
          typeof candidate.run === "function"
        );
      }),
    2000,
  );
  if (available !== true) {
    checker.fail(
      "axe injection",
      "window.axe.run was not available after injecting axeSource",
    );
    return false;
  }
  checker.check("axe-core is injected and runnable", true);
  return true;
}

async function runAxeScan(
  context: BrowserSuiteContext,
  page: Page,
  checker: Checker,
  label: string,
): Promise<void> {
  await page.waitForTimeout(100);
  let violations: AxeViolationSummary[];
  try {
    violations = await page.evaluate(async (tags: string[]) => {
      function targetToString(target: unknown): string {
        if (typeof target === "string") {
          return target;
        }
        if (Array.isArray(target)) {
          return target
            .map((part: unknown) => targetToString(part))
            .join(" ");
        }
        return String(target);
      }
      if (!("axe" in window)) {
        throw new Error("axe-core is not loaded on the page");
      }
      const candidate: unknown = window.axe;
      if (
        typeof candidate !== "object" ||
        candidate === null ||
        !("run" in candidate) ||
        typeof candidate.run !== "function"
      ) {
        throw new Error("axe-core is not loaded on the page");
      }
      interface AxeRunner {
        run: (
          root: Document,
          options: Record<string, unknown>,
        ) => Promise<{
          violations: Array<{
            id: string;
            impact: string | null;
            help: string;
            nodes: Array<{
              target: unknown;
              failureSummary?: string;
            }>;
          }>;
        }>;
      }
      const axe = candidate as AxeRunner;
      const results = await axe.run(document, {
        runOnly: { type: "tag", values: tags },
        iframes: false,
      });
      return results.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact ?? null,
        help: violation.help,
        nodes: violation.nodes.map((node) => ({
          target: targetToString(node.target),
          failureSummary: node.failureSummary ?? "",
        })),
      }));
    }, [...AXE_TAGS]);
  } catch (error) {
    checker.fail(`axe scan ${label}`, `axe run failed: ${String(error)}`);
    return;
  }
  if (violations.length === 0) {
    checker.check(`axe ${label}: no violations`, true);
    context.log(`speakership axe ${label}: clean`);
    return;
  }
  const detail = violations
    .map((violation) => {
      const nodes = violation.nodes
        .slice(0, 4)
        .map((node) => {
          const summary = node.failureSummary.replace(/\s+/g, " ").trim();
          return summary.length > 0
            ? `${node.target} => ${summary}`
            : node.target;
        })
        .join(" | ");
      const more =
        violation.nodes.length > 4
          ? ` | +${violation.nodes.length - 4} more node(s)`
          : "";
      return `${violation.id} (${violation.impact ?? "unknown"}): ${
        violation.help
      } :: ${nodes}${more}`;
    })
    .join(" ;; ");
  checker.check(`axe ${label}: no violations`, false, detail);
  context.log(
    `speakership axe ${label}: ${violations.length} failing violation(s): ${detail}`,
  );
}

function isToleratedSandboxError(message: string): boolean {
  return (
    /SecurityError/i.test(message) &&
    /(sandbox|iframe|frame|cross-origin|opaque origin)/i.test(message)
  );
}

function checkHandleErrors(
  handle: AppPageHandle,
  checker: Checker,
  context: BrowserSuiteContext,
  label: string,
): void {
  const pageErrors = handle.pageErrors.filter(
    (message) => !isToleratedSandboxError(message),
  );
  const consoleErrors = handle.consoleErrors.filter(
    (message) => !isToleratedSandboxError(message),
  );
  const tolerated =
    handle.pageErrors.length -
    pageErrors.length +
    (handle.consoleErrors.length - consoleErrors.length);
  if (tolerated > 0) {
    context.log(
      `speakership ${label}: tolerated ${tolerated} sandbox noise error(s)`,
    );
  }
  checker.check(
    `${label}: zero page errors`,
    pageErrors.length === 0,
    pageErrors.slice(0, 5).join(" | "),
  );
  checker.check(
    `${label}: zero console errors`,
    consoleErrors.length === 0,
    consoleErrors.slice(0, 5).join(" | "),
  );
}

async function runSpeakershipChecks(
  context: BrowserSuiteContext,
  checker: Checker,
  handle: AppPageHandle,
): Promise<void> {
  const { page } = handle;

  // 1. Open Tasks, select the seeded blocked task, and inspect its timeline.
  checker.check(
    "speakership: rail opens Tasks",
    await openTasks(page),
    "data-shell-view=tasks never became visible",
  );
  const selection = await selectBlockedTask(page);
  checker.check(
    "speakership: blocked filter active",
    selection.filterPressed,
    "blocked filter aria-pressed never became true",
  );
  checker.check(
    "speakership: taskBlocked row visible in blocked filter",
    selection.rowVisible,
    `row button[data-task-id="${SEED_IDS.taskBlocked}"] missing`,
  );
  checker.check(
    "speakership: taskBlocked selected",
    selection.rowSelected,
    "task row never gained data-task-selected",
  );
  checker.check(
    "speakership: taskBlocked detail visible",
    selection.detailVisible,
    `task detail never showed ${SEED_TEXT.taskBlockedTitle}`,
  );
  if (!selection.detailVisible) {
    return;
  }

  const timelineTab = page.locator('[data-task-tab="timeline"]').first();
  if ((await timelineTab.count()) === 0) {
    checker.fail(
      "speakership: timeline tab present",
      'missing [data-task-tab="timeline"]',
    );
    return;
  }
  await timelineTab.click();
  checker.check(
    "speakership: timeline tab selected",
    await waitForTaskTabSelected(page, "timeline"),
    "timeline tab or panel did not become selected and visible",
  );

  const timeline = await waitForTimelineSnapshot(
    page,
    EXPECTED_TIMELINE_LABELS.length,
  );
  checker.check(
    "speakership: timeline entries render",
    timeline !== null,
    `timed out waiting for ${EXPECTED_TIMELINE_LABELS.length} [data-timeline-actor] labels`,
  );
  if (timeline === null) {
    return;
  }
  const timelineLabels = timeline.labels;
  checker.check(
    "speakership: timeline actor labels match shared table in seq order",
    timelineLabels.length === EXPECTED_TIMELINE_LABELS.length &&
      EXPECTED_TIMELINE_LABELS.every(
        (label, index) => timelineLabels[index] === label,
      ),
    `expected=${JSON.stringify(EXPECTED_TIMELINE_LABELS)} actual=${JSON.stringify(timelineLabels)}`,
  );
  const leakedTimelineKinds = timelineLabels.filter((label) =>
    TIMELINE_RAW_ACTOR_KINDS.some((kind) => kind === label),
  );
  checker.check(
    "speakership: timeline actor labels hide raw actor kinds",
    leakedTimelineKinds.length === 0,
    `raw kinds leaked as labels: ${JSON.stringify(leakedTimelineKinds)}`,
  );
  checker.check(
    "speakership: timeline region has role and accessible name",
    timeline.role === "region" && timeline.ariaLabel === "Task timeline",
    `role=${JSON.stringify(timeline.role)} aria-label=${JSON.stringify(timeline.ariaLabel)}`,
  );
  checker.check(
    "speakership: timeline entries render time elements for seeded timestamps",
    TIMELINE_TIMESTAMPS.every((timestamp) =>
      timeline.times.some(
        (time) => time.dateTime === timestamp && time.text.length > 0,
      ),
    ),
    `times=${JSON.stringify(timeline.times)}`,
  );
  checker.check(
    "speakership: timeline renders seeded status change",
    timeline.statusChangeCount >= 1 &&
      timeline.statusChangeTexts.every((text) => text.length > 0),
    `statusChanges=${JSON.stringify(timeline.statusChangeTexts)}`,
  );

  // 2. Open Drones, expand the seeded drone transcript, and inspect labels.
  const dronesTab = page.locator('[data-task-tab="drones"]').first();
  if ((await dronesTab.count()) === 0) {
    checker.fail(
      "speakership: drones tab present",
      'missing [data-task-tab="drones"]',
    );
    return;
  }
  await dronesTab.click();
  checker.check(
    "speakership: drones tab selected",
    await waitForTaskTabSelected(page, "drones"),
    "drones tab or panel did not become selected and visible",
  );

  const toggleSelector = `[data-drone-transcript-toggle="${SEED_IDS.droneRunning}"]`;
  const toggleVisible = await waitForVisible(page, toggleSelector);
  checker.check(
    "speakership: drone transcript toggle visible",
    toggleVisible,
    `missing or hidden ${toggleSelector}`,
  );
  if (!toggleVisible) {
    return;
  }
  await page.locator(toggleSelector).first().click();
  const transcript = await waitForTranscriptSnapshot(
    page,
    EXPECTED_TRANSCRIPT_LABELS.length,
  );
  checker.check(
    "speakership: drone transcript entries render",
    transcript !== null,
    `timed out waiting for ${EXPECTED_TRANSCRIPT_LABELS.length} transcript entries`,
  );
  if (transcript === null) {
    return;
  }
  const transcriptLabels = transcript.labels;
  checker.check(
    "speakership: transcript role labels match shared table in order",
    transcriptLabels.length === EXPECTED_TRANSCRIPT_LABELS.length &&
      EXPECTED_TRANSCRIPT_LABELS.every(
        (label, index) => transcriptLabels[index] === label,
      ),
    `expected=${JSON.stringify(EXPECTED_TRANSCRIPT_LABELS)} actual=${JSON.stringify(transcriptLabels)}`,
  );
  checker.check(
    "speakership: transcript role attributes preserve seeded order",
    transcript.roles.length === TRANSCRIPT_RAW_ROLES.length &&
      TRANSCRIPT_RAW_ROLES.every(
        (role, index) => transcript.roles[index] === role,
      ),
    `roles=${JSON.stringify(transcript.roles)}`,
  );
  const leakedTranscriptRoles = transcriptLabels.filter((label) =>
    TRANSCRIPT_RAW_ROLES.some((role) => role === label),
  );
  checker.check(
    "speakership: transcript chip labels hide raw role names",
    leakedTranscriptRoles.length === 0,
    `raw roles leaked as labels: ${JSON.stringify(leakedTranscriptRoles)}`,
  );
  checker.check(
    "speakership: transcript region has role and accessible name",
    transcript.role === "region" &&
      transcript.ariaLabel !== null &&
      transcript.ariaLabel.length > 0,
    `role=${JSON.stringify(transcript.role)} aria-label=${JSON.stringify(transcript.ariaLabel)}`,
  );
  checker.check(
    "speakership: transcript uses ordered list and list items",
    transcript.hasOrderedList && transcript.hasListItems,
    `hasOrderedList=${transcript.hasOrderedList} hasListItems=${transcript.hasListItems}`,
  );
  checker.check(
    "speakership: transcript renders time elements for timestamped entries only",
    transcript.times.length === TRANSCRIPT_TIMESTAMPS.length &&
      TRANSCRIPT_TIMESTAMPS.every((timestamp) =>
        transcript.times.some(
          (time) => time.dateTime === timestamp && time.text.length > 0,
        ),
      ),
    `times=${JSON.stringify(transcript.times)}`,
  );

  // 3. Axe scan while timeline and transcript surfaces are rendered.
  const axeReady = await installAxe(context, page, checker);
  if (axeReady) {
    await runAxeScan(
      context,
      page,
      checker,
      "tasks timeline and transcript",
    );
  }

  // 4. Open Conversation and verify speaker label parity with the transcript.
  const taskModalClosed = await closeTaskModal(page);
  checker.check(
    "speakership: task modal closes before opening Conversation",
    taskModalClosed,
    "task modal did not close before background navigation",
  );
  if (!taskModalClosed) {
    return;
  }
  const conversationButton = page
    .locator("button[data-open-conversation]")
    .first();
  if ((await conversationButton.count()) === 0) {
    checker.fail(
      "speakership: conversation button present",
      "missing button[data-open-conversation]",
    );
    return;
  }
  await conversationButton.click();
  checker.check(
    "speakership: header button opens Conversation",
    await waitForShellView(page, "conversation"),
    "data-shell-view=conversation never became visible",
  );
  const conversationListVisible = await waitForVisible(
    page,
    "[data-conversation-list]",
  );
  checker.check(
    "speakership: conversation list renders",
    conversationListVisible,
    "missing or hidden [data-conversation-list]",
  );
  if (!conversationListVisible) {
    return;
  }
  const conversationLabels = await waitForConversationLabels(
    page,
    EXPECTED_CONVERSATION_LABELS.length,
  );
  checker.check(
    "speakership: conversation messages render",
    conversationLabels !== null,
    `timed out waiting for ${EXPECTED_CONVERSATION_LABELS.length} conversation speaker labels`,
  );
  if (conversationLabels === null) {
    return;
  }
  checker.check(
    "speakership: conversation speaker labels use shared You and Mind vocabulary",
    EXPECTED_CONVERSATION_LABELS.every(
      (label, index) => conversationLabels[index] === label,
    ),
    `expected=${JSON.stringify(EXPECTED_CONVERSATION_LABELS)} actual=${JSON.stringify(conversationLabels)}`,
  );
  checker.check(
    "speakership: conversation labels match transcript user and mind labels",
    conversationLabels[0] === transcriptLabels[0] &&
      conversationLabels[1] === transcriptLabels[1],
    `conversation=${JSON.stringify(conversationLabels)} transcript=${JSON.stringify(transcriptLabels)}`,
  );

  if (axeReady) {
    await runAxeScan(context, page, checker, "conversation");
  }
}

async function withApp(
  context: BrowserSuiteContext,
  checker: Checker,
  label: string,
  body: (handle: AppPageHandle) => Promise<void>,
): Promise<void> {
  let handle: AppPageHandle | null = null;
  const options: AppPageOptions = {
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
    taskTimelines: {
      [SEED_IDS.taskBlocked]: TASK_TIMELINE_SEED,
    },
    droneTranscripts: {
      [SEED_IDS.droneRunning]: DRONE_TRANSCRIPT_SEED,
    },
    conversationTranscripts: {
      [SEED_IDS.sessionMind]: CONVERSATION_TRANSCRIPT_SEED,
    },
  };
  try {
    handle = await context.openApp(options);
    handle.page.setDefaultTimeout(WAIT_TIMEOUT_MS);
    try {
      await body(handle);
    } catch (error) {
      checker.fail(
        `${label}: scenario threw`,
        error instanceof Error ? error.message : String(error),
      );
    }
    checkHandleErrors(handle, checker, context, label);
  } finally {
    if (handle !== null) {
      try {
        await handle.close();
      } catch {
        // Best-effort cleanup.
      }
    }
  }
}

export const speakershipSuite: BrowserSuite = {
  name: "speakership",
  async run(context: BrowserSuiteContext) {
    const checker = createChecker("speakership");
    await withApp(context, checker, "speakership", async (handle) => {
      await runSpeakershipChecks(context, checker, handle);
    });
    return checker.report;
  },
};
