import type { Page } from "playwright";

import { createChecker } from "../lib/checks";
import { SEED_IDS } from "../lib/seed";
import type {
  AppPageHandle,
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

const CONVERSATION_ENTRY_COUNT = 48;
const CITIZEN_MESSAGE_ID = "0190d8f0-0000-7001-8000-000000000001";
const CITIZEN_CREATED_AT = new Date(
  Date.UTC(2026, 11, 16, 17, 0, 0),
).toISOString();
const STREAM_CREATED_AT = new Date(
  Date.UTC(2026, 11, 16, 18, 0, 0),
).toISOString();
const UNSEEN_CREATED_AT = new Date(
  Date.UTC(2026, 11, 16, 18, 1, 0),
).toISOString();

const KEYBOARD_SEND_TEXT = "Keyboard send line";
const BUTTON_SEND_TEXT = "Button send line";

const STREAM_DELTAS = Array.from(
  { length: 4 },
  (_, index) =>
    `Delta ${index + 1} ` +
    "streaming content wraps across multiple lines to grow the transcript ".repeat(
      6,
    ),
);

const POST_JUMP_DELTA =
  "Post-jump delta " +
  "still following the bottom of the transcript ".repeat(10);

interface StageMetrics {
  scrollTop: number;
  maxScroll: number;
  clientHeight: number;
  scrollHeight: number;
  pinned: boolean;
}

interface JumpButtonState {
  count: string;
  ariaLabel: string;
  text: string;
  unseenLabel: string;
  statusRole: string | null;
  statusLive: string | null;
  statusText: string;
}

interface AxeViolationSummary {
  id: string;
  impact: string | null;
  help: string;
  nodes: Array<{ target: string; failureSummary: string }>;
}

function buildLongConversationTranscript(count: number) {
  return {
    entries: Array.from({ length: count }, (_, index) => {
      const suffix = String(index + 1).padStart(12, "0");
      const isUser = index % 2 === 0;
      return {
        id: `0190d8f0-0000-7000-8000-${suffix}`,
        type: isUser ? "user_message" : "assistant_message",
        content: {
          messageId: `0190d8f0-0000-7001-8000-${suffix}`,
          text: `${isUser ? "Citizen" : "Mind"} message ${
            index + 1
          }: this is a deliberately long conversation line so the transcript overflows the stage viewport and exercises follow, unseen, and jump-to-latest behavior.`,
        },
        createdAt: new Date(
          Date.UTC(2026, 11, 16, 17, 0, index),
        ).toISOString(),
      };
    }),
  };
}

function buildStreamFrame(
  streamId: string,
  streamSeq: number,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  return { kind: "stream", streamId, streamSeq, payload };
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

async function waitForVisible(
  page: Page,
  selector: string,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<boolean> {
  try {
    await page
      .locator(selector)
      .first()
      .waitFor({ state: "visible", timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

async function readStageMetrics(page: Page): Promise<StageMetrics | null> {
  const metrics = await page.evaluate(() => {
    const stage = document.querySelector("[data-conversation-stage]");
    if (!(stage instanceof HTMLElement)) {
      return null;
    }
    const maxScroll = Math.max(0, stage.scrollHeight - stage.clientHeight);
    const scrollTop = stage.scrollTop;
    return {
      scrollTop,
      maxScroll,
      clientHeight: stage.clientHeight,
      scrollHeight: stage.scrollHeight,
      pinned: maxScroll > 0 && Math.abs(scrollTop - maxScroll) <= 2,
    };
  });
  return metrics;
}

async function waitForPinnedMetrics(
  page: Page,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<StageMetrics | null> {
  const result = await waitForCondition(
    page,
    async () => {
      const metrics = await readStageMetrics(page);
      if (metrics === null || metrics.maxScroll <= 0) {
        return null;
      }
      return metrics.pinned ? metrics : null;
    },
    timeoutMs,
  );
  return result;
}

async function waitForConversationText(
  page: Page,
  text: string,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<boolean> {
  const found = await waitForCondition(
    page,
    async () =>
      await page.evaluate((expected: string) => {
        const list = document.querySelector("[data-conversation-list]");
        return (
          list instanceof HTMLElement &&
          (list.textContent ?? "").includes(expected)
        );
      }, text),
    timeoutMs,
  );
  return found === true;
}

async function waitForMessageRendered(
  page: Page,
  messageId: string,
  containsText?: string,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<boolean> {
  const found = await waitForCondition(
    page,
    async () =>
      await page.evaluate(
        ({
          id,
          expectedText,
        }: {
          id: string;
          expectedText: string | null;
        }) => {
          const item = document.querySelector(`[data-message-id="${id}"]`);
          if (!(item instanceof HTMLElement)) {
            return false;
          }
          if (expectedText === null) {
            return true;
          }
          return (item.textContent ?? "").includes(expectedText);
        },
        { id: messageId, expectedText: containsText ?? null },
      ),
    timeoutMs,
  );
  return found === true;
}

async function readJumpButtonState(
  page: Page,
): Promise<JumpButtonState | null> {
  const state = await page.evaluate(() => {
    const button = document.querySelector("[data-conversation-jump-to-latest]");
    if (!(button instanceof HTMLElement)) {
      return null;
    }
    const count = button.getAttribute("data-conversation-unseen-count");
    if (count === null) {
      return null;
    }
    const label = button.querySelector("[data-conversation-unseen-label]");
    const status = document.querySelector("[data-conversation-unseen-status]");
    return {
      count,
      ariaLabel: button.getAttribute("aria-label") ?? "",
      text: (button.textContent ?? "").trim(),
      unseenLabel: (label?.textContent ?? "").trim(),
      statusRole: status?.getAttribute("role") ?? null,
      statusLive: status?.getAttribute("aria-live") ?? null,
      statusText: (status?.textContent ?? "").trim(),
    };
  });
  return state;
}

async function waitForUnseenState(
  page: Page,
  expectedCount: number,
  expectedLabel: string,
  timeoutMs = WAIT_TIMEOUT_MS,
): Promise<JumpButtonState | null> {
  const result = await waitForCondition(
    page,
    async () => {
      const state = await readJumpButtonState(page);
      if (state === null) {
        return null;
      }
      if (
        state.count !== String(expectedCount) ||
        state.unseenLabel !== expectedLabel
      ) {
        return null;
      }
      return state;
    },
    timeoutMs,
  );
  return result;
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
  const failing = violations.filter(
    (violation) =>
      violation.impact === "serious" ||
      violation.impact === "critical" ||
      violation.id === "color-contrast",
  );
  if (failing.length === 0) {
    checker.check(
      `axe ${label}: no serious/critical/color-contrast violations`,
      true,
    );
    context.log(
      `conversation axe ${label}: clean (${violations.length} lower-impact violation(s) ignored)`,
    );
    return;
  }
  const detail = failing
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
  checker.check(
    `axe ${label}: no serious/critical/color-contrast violations`,
    false,
    detail,
  );
  context.log(
    `conversation axe ${label}: ${failing.length} failing violation(s): ${detail}`,
  );
}

function checkHandleErrors(
  handle: AppPageHandle,
  checker: Checker,
  label: string,
): void {
  checker.check(
    `${label}: zero page errors`,
    handle.pageErrors.length === 0,
    handle.pageErrors.slice(0, 5).join(" | "),
  );
  checker.check(
    `${label}: zero console errors`,
    handle.consoleErrors.length === 0,
    handle.consoleErrors.slice(0, 5).join(" | "),
  );
}

async function runConversationChecks(
  context: BrowserSuiteContext,
  checker: Checker,
  handle: AppPageHandle,
): Promise<void> {
  const { page } = handle;

  // 1. Open Conversation and verify structure, follow state, timestamp, and
  // speaker structural differentiation.
  await page.locator("button[data-open-conversation]").first().click();
  const viewReady = await waitForVisible(
    page,
    'section[data-shell-destination="conversation"]',
  );
  checker.check("conversation: header button opens Conversation", viewReady);

  const stageReady = await waitForVisible(page, "[data-conversation-stage]");
  const listReady = await waitForVisible(page, "[data-conversation-list]");
  const liveReady =
    (await page.locator('[data-connection-status="live"]').count()) > 0;
  checker.check(
    "conversation: stage, list, and live connection are ready",
    stageReady && listReady && liveReady,
    `stage=${stageReady} list=${listReady} live=${liveReady}`,
  );

  const itemsRendered = await waitForCondition(page, async () =>
    await page.evaluate(
      (expected: number) =>
        document.querySelectorAll('[data-conversation-item="message"]').length >=
        expected,
      CONVERSATION_ENTRY_COUNT,
    ),
  );
  checker.check(
    "conversation: seeded transcript messages render",
    itemsRendered === true,
  );

  const structure = await page.evaluate(() => {
    const stage = document.querySelector("[data-conversation-stage]");
    const list = document.querySelector("[data-conversation-list]");
    if (!(stage instanceof HTMLElement) || !(list instanceof HTMLElement)) {
      return null;
    }
    return {
      stageTabIndexProp: stage.tabIndex,
      stageTabIndexAttr: stage.getAttribute("tabindex"),
      stageRole: stage.getAttribute("role"),
      stageAriaLabel: stage.getAttribute("aria-label") ?? "",
      stageHasAssertive:
        stage.getAttribute("aria-live") === "assertive" ||
        stage.querySelector('[aria-live="assertive"]') !== null,
      listTag: list.tagName,
      listHasAttr: list.hasAttribute("data-conversation-list"),
      listAriaLabel: list.getAttribute("aria-label") ?? "",
      listHasAssertive:
        list.getAttribute("aria-live") === "assertive" ||
        list.querySelector('[aria-live="assertive"]') !== null,
    };
  });
  checker.check(
    "conversation: stage is focusable region with accessible name",
    structure !== null &&
      structure.stageTabIndexProp === 0 &&
      structure.stageTabIndexAttr === "0" &&
      structure.stageRole === "region" &&
      structure.stageAriaLabel === "Conversation",
    JSON.stringify(structure),
  );
  checker.check(
    "conversation: list is an ordered list with data attribute and aria-label",
    structure !== null &&
      structure.listTag === "OL" &&
      structure.listHasAttr &&
      structure.listAriaLabel.length > 0,
    JSON.stringify(structure),
  );
  checker.check(
    "conversation: no assertive aria-live on stage or list",
    structure !== null &&
      !structure.stageHasAssertive &&
      !structure.listHasAssertive,
    JSON.stringify(structure),
  );

  const initialPin = await waitForPinnedMetrics(page);
  const initialMetrics = await readStageMetrics(page);
  checker.check(
    "conversation: initial view is pinned near bottom",
    initialPin !== null &&
      initialMetrics !== null &&
      initialMetrics.maxScroll > 40 &&
      Math.abs(initialMetrics.scrollTop - initialMetrics.maxScroll) <= 2,
    JSON.stringify(initialMetrics),
  );

  const timestamp = await page.evaluate(
    ({ messageId }: { messageId: string }) => {
      const item = document.querySelector(`[data-message-id="${messageId}"]`);
      if (!(item instanceof HTMLElement)) {
        return null;
      }
      const time = item.querySelector("time[data-conversation-time]");
      if (!(time instanceof HTMLElement)) {
        return {
          itemPresent: true,
          timePresent: false,
          dateTime: null,
          text: "",
        };
      }
      return {
        itemPresent: true,
        timePresent: true,
        dateTime: time.getAttribute("datetime"),
        text: (time.textContent ?? "").trim(),
      };
    },
    { messageId: CITIZEN_MESSAGE_ID },
  );
  checker.check(
    "conversation: timestamped message renders time[data-conversation-time] with datetime",
    timestamp !== null &&
      timestamp.timePresent &&
      timestamp.dateTime === CITIZEN_CREATED_AT &&
      timestamp.text.length > 0,
    JSON.stringify(timestamp),
  );

  const speakerState = await page.evaluate(() => {
    const px = (value: string): number => {
      const parsed = Number.parseFloat(value);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const read = (speaker: string) => {
      const item = document.querySelector(
        `[data-conversation-item="message"][data-conversation-speaker="${speaker}"]`,
      );
      if (!(item instanceof HTMLElement)) {
        return null;
      }
      const style = window.getComputedStyle(item);
      const meta = item.querySelector(".conversation-meta");
      const metaStyle =
        meta instanceof HTMLElement ? window.getComputedStyle(meta) : null;
      const speakerNode = item.querySelector(".conversation-speaker");
      return {
        speakerText: (speakerNode?.textContent ?? "").trim(),
        borderLeft: px(style.borderLeftWidth),
        borderRight: px(style.borderRightWidth),
        paddingLeft: px(style.paddingLeft),
        paddingRight: px(style.paddingRight),
        metaJustify: metaStyle?.justifyContent ?? "",
      };
    };
    return { citizen: read("citizen"), mind: read("mind") };
  });
  const citizen = speakerState.citizen;
  const mind = speakerState.mind;
  checker.check(
    "conversation: citizen and mind items render explicit speaker text",
    citizen !== null &&
      mind !== null &&
      citizen.speakerText === "You" &&
      mind.speakerText === "Mind",
    JSON.stringify(speakerState),
  );
  const mirroredBorders =
    citizen !== null &&
    mind !== null &&
    citizen.borderRight > 0 &&
    citizen.borderLeft === 0 &&
    mind.borderLeft > 0 &&
    mind.borderRight === 0;
  const mirroredAlignment =
    citizen !== null &&
    mind !== null &&
    citizen.metaJustify === "flex-end" &&
    mind.metaJustify === "flex-start" &&
    citizen.paddingRight > citizen.paddingLeft &&
    mind.paddingLeft > mind.paddingRight;
  checker.check(
    "conversation: citizen and mind items differ structurally (non-color-only)",
    mirroredBorders || mirroredAlignment,
    JSON.stringify({ mirroredBorders, mirroredAlignment, ...speakerState }),
  );

  // 2. Composer Enter and button submissions keep focus and bottom pinning.
  const composer = page.locator("[data-composer-input]").first();
  const sendButton = page.locator("button.app-composer-send").first();

  const commandsBeforeEnter = (await handle.getCommandRequests()).length;
  await composer.focus();
  await composer.fill(KEYBOARD_SEND_TEXT);
  await composer.press("Enter");
  const keyboardCommand = await waitForCondition(page, async () => {
    const requests = await handle.getCommandRequests();
    const next = requests.slice(commandsBeforeEnter);
    return (
      next.find(
        (request) =>
          request.command.type === "send_message" &&
          request.command.content?.["text"] === KEYBOARD_SEND_TEXT,
      ) ?? null
    );
  });
  checker.check(
    "conversation: Enter sends a new send_message command",
    keyboardCommand !== null,
  );
  const keyboardAppended = await waitForConversationText(
    page,
    KEYBOARD_SEND_TEXT,
  );
  const keyboardPin = await waitForPinnedMetrics(page);
  const activeAfterEnter = await page.evaluate(
    () =>
      document.activeElement?.matches("textarea[data-composer-input]") ?? false,
  );
  checker.check(
    "conversation: composer keeps focus after Enter send",
    activeAfterEnter,
  );
  checker.check(
    "conversation: stage stays pinned after Enter append",
    keyboardAppended && keyboardPin !== null,
    JSON.stringify(await readStageMetrics(page)),
  );

  const commandsBeforeButton = (await handle.getCommandRequests()).length;
  await composer.fill(BUTTON_SEND_TEXT);
  await sendButton.click();
  const buttonCommand = await waitForCondition(page, async () => {
    const requests = await handle.getCommandRequests();
    const next = requests.slice(commandsBeforeButton);
    return (
      next.find(
        (request) =>
          request.command.type === "send_message" &&
          request.command.content?.["text"] === BUTTON_SEND_TEXT,
      ) ?? null
    );
  });
  checker.check(
    "conversation: Send button sends a new send_message command",
    buttonCommand !== null,
  );
  const buttonAppended = await waitForConversationText(
    page,
    BUTTON_SEND_TEXT,
  );
  const buttonPin = await waitForPinnedMetrics(page);
  const activeAfterButton = await page.evaluate(
    () =>
      document.activeElement?.matches("textarea[data-composer-input]") ?? false,
  );
  checker.check(
    "conversation: composer keeps focus after Send button submit",
    activeAfterButton,
  );
  checker.check(
    "conversation: stage stays pinned after Send button append",
    buttonAppended && buttonPin !== null,
    JSON.stringify(await readStageMetrics(page)),
  );

  // 3. Streaming follow while pinned, including viewport resize.
  const streamId = await waitForCondition(page, async () => {
    const sent = await handle.getWsSent();
    for (let index = sent.length - 1; index >= 0; index -= 1) {
      const frame = sent[index];
      const candidate = frame["streamId"];
      if (
        frame["kind"] === "subscribe_stream" &&
        typeof candidate === "string" &&
        candidate.length > 0
      ) {
        return candidate;
      }
    }
    return null;
  });
  checker.check(
    "streaming: subscribe_stream frame carries a streamId",
    typeof streamId === "string" && streamId.length > 0,
    JSON.stringify(streamId),
  );
  if (typeof streamId !== "string" || streamId.length === 0) {
    return;
  }

  let streamSeq = 0;
  const pushStreamPayload = async (
    payload: Record<string, unknown>,
  ): Promise<void> => {
    streamSeq += 1;
    await handle.pushFrame(buildStreamFrame(streamId, streamSeq, payload));
  };

  await pushStreamPayload({
    type: "assistant_message",
    content: { messageId: "stream-1", text: "Streaming" },
    createdAt: STREAM_CREATED_AT,
  });
  const streamMessageRendered = await waitForMessageRendered(
    page,
    "stream-1",
    "Streaming",
  );
  const streamInitialPin = await waitForPinnedMetrics(page);
  checker.check(
    "streaming: assistant_message appends and stage follows to bottom",
    streamMessageRendered && streamInitialPin !== null,
    JSON.stringify(await readStageMetrics(page)),
  );

  for (const delta of STREAM_DELTAS) {
    await pushStreamPayload({
      type: "assistant_delta",
      content: { messageId: "stream-1", delta },
    });
    const rendered = await waitForMessageRendered(
      page,
      "stream-1",
      delta,
    );
    const pinned = await waitForPinnedMetrics(page);
    checker.check(
      `streaming: delta keeps stage pinned near bottom (${delta.slice(0, 7)})`,
      rendered && pinned !== null,
      JSON.stringify(await readStageMetrics(page)),
    );
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  const resizedPin = await waitForPinnedMetrics(page);
  const resizedMetrics = await readStageMetrics(page);
  checker.check(
    "streaming: stage stays pinned near bottom after viewport resize",
    resizedPin !== null &&
      resizedMetrics !== null &&
      resizedMetrics.maxScroll > 0,
    JSON.stringify(resizedMetrics),
  );

  // 4. Unpinned scroll-up stops following and tracks unseen counts.
  await page.evaluate(async () => {
    const stage = document.querySelector("[data-conversation-stage]");
    if (!(stage instanceof HTMLElement)) {
      return;
    }
    const waitFrame = () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      window.requestAnimationFrame(() => resolve());
      return promise;
    };
    stage.scrollTop = 0;
    stage.dispatchEvent(new Event("scroll"));
    await waitFrame();
    await waitFrame();
  });
  const jumpVisible = await waitForVisible(
    page,
    "[data-conversation-jump-to-latest]",
  );
  checker.check(
    "unseen: jump-to-latest button appears when unpinned",
    jumpVisible,
  );
  const initialJumpState = await waitForUnseenState(page, 0, "");
  checker.check(
    "unseen: jump-to-latest starts with unseen count 0",
    initialJumpState !== null && initialJumpState.count === "0",
    JSON.stringify(initialJumpState),
  );
  const recordedScrollTop = (await readStageMetrics(page))?.scrollTop ?? -1;

  const pushUnseenMessage = async (
    messageId: string,
    expectedCount: number,
    expectedLabel: string,
  ): Promise<void> => {
    await pushStreamPayload({
      type: "assistant_message",
      content: { messageId, text: `Unseen message ${messageId}` },
      createdAt: UNSEEN_CREATED_AT,
    });
    const rendered = await waitForMessageRendered(
      page,
      messageId,
      `Unseen message ${messageId}`,
    );
    checker.check(
      `unseen: ${messageId} renders while unpinned`,
      rendered,
    );
    const state = await waitForUnseenState(
      page,
      expectedCount,
      expectedLabel,
    );
    const metrics = await readStageMetrics(page);
    const expectedAria = `Jump to latest, ${expectedCount} new message${
      expectedCount === 1 ? "" : "s"
    }`;
    checker.check(
      `unseen: ${messageId} increments unseen count to ${expectedCount}`,
      state !== null &&
        state.count === String(expectedCount) &&
        state.unseenLabel === expectedLabel &&
        state.ariaLabel === expectedAria &&
        state.ariaLabel.includes(String(expectedCount)) &&
        state.text.includes("Jump to latest") &&
        state.text.includes(expectedLabel),
      JSON.stringify(state),
    );
    checker.check(
      `unseen: ${messageId} keeps scrollTop off the bottom`,
      metrics !== null &&
        metrics.scrollTop <= recordedScrollTop + 4 &&
        metrics.scrollTop < metrics.maxScroll - 40,
      JSON.stringify({ recordedScrollTop, metrics }),
    );
    checker.check(
      `unseen: ${messageId} live status announces ${expectedLabel}`,
      state !== null &&
        state.statusRole === "status" &&
        state.statusLive === "polite" &&
        state.statusText === expectedLabel,
      JSON.stringify(state),
    );
  };

  await pushUnseenMessage("unseen-1", 1, "1 new message");
  await pushUnseenMessage("unseen-2", 2, "2 new messages");

  const axeReady = await installAxe(context, page, checker);
  if (axeReady) {
    await runAxeScan(context, page, checker, "ConversationUnpinned");
  }

  // 5. Jump to latest resumes following, focuses the stage, clears unseen.
  await page.locator("[data-conversation-jump-to-latest]").first().click();
  const jumpHidden = await waitForCondition(page, async () => {
    const visible = await page
      .locator("[data-conversation-jump-to-latest]")
      .first()
      .isVisible()
      .catch(() => false);
    return !visible;
  });
  checker.check("jump: jump-to-latest button becomes hidden", jumpHidden === true);

  const jumpPinned = await waitForPinnedMetrics(page);
  const jumpMetrics = await readStageMetrics(page);
  checker.check(
    "jump: stage scrolls to bottom near max scroll",
    jumpPinned !== null &&
      jumpMetrics !== null &&
      Math.abs(jumpMetrics.scrollTop - jumpMetrics.maxScroll) <= 2,
    JSON.stringify(jumpMetrics),
  );

  const stageFocused = await waitForCondition(page, async () =>
    await page.evaluate(() => {
      const stage = document.querySelector("[data-conversation-stage]");
      return (
        stage instanceof HTMLElement &&
        document.activeElement === stage &&
        stage.tabIndex === 0
      );
    }),
  );
  checker.check(
    "jump: activeElement is the stage scroll region",
    stageFocused === true,
  );

  const unseenCleared = await page.evaluate(() => {
    const status = document.querySelector("[data-conversation-unseen-status]");
    const button = document.querySelector("[data-conversation-jump-to-latest]");
    const statusCleared =
      status === null || (status.textContent ?? "").trim() === "";
    return button === null && statusCleared;
  });
  checker.check(
    "jump: unseen count and status are cleared",
    unseenCleared,
  );

  const previousMaxScroll = jumpMetrics?.maxScroll ?? 0;
  await pushStreamPayload({
    type: "assistant_delta",
    content: { messageId: "stream-1", delta: POST_JUMP_DELTA },
  });
  const postJumpRendered = await waitForMessageRendered(
    page,
    "stream-1",
    POST_JUMP_DELTA,
  );
  const postJumpPin = await waitForPinnedMetrics(page);
  const postJumpMetrics = await readStageMetrics(page);
  checker.check(
    "jump: streaming delta keeps following to the new bottom while pinned",
    postJumpRendered &&
      postJumpPin !== null &&
      postJumpMetrics !== null &&
      postJumpMetrics.maxScroll > previousMaxScroll &&
      Math.abs(postJumpMetrics.scrollTop - postJumpMetrics.maxScroll) <= 2,
    JSON.stringify({ previousMaxScroll, postJumpMetrics }),
  );
}

async function withApp(
  context: BrowserSuiteContext,
  checker: Checker,
  label: string,
  body: (handle: AppPageHandle) => Promise<void>,
): Promise<void> {
  let handle: AppPageHandle | null = null;
  try {
    handle = await context.openApp({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
      conversationTranscripts: {
        [SEED_IDS.sessionMind]: buildLongConversationTranscript(
          CONVERSATION_ENTRY_COUNT,
        ),
      },
    });
    handle.page.setDefaultTimeout(WAIT_TIMEOUT_MS);
    try {
      await body(handle);
    } catch (error) {
      checker.fail(
        `${label}: scenario threw`,
        error instanceof Error ? error.message : String(error),
      );
    }
    checkHandleErrors(handle, checker, label);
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

export const conversationSuite: BrowserSuite = {
  name: "conversation",
  async run(context: BrowserSuiteContext) {
    const checker = createChecker("conversation");
    await withApp(
      context,
      checker,
      "conversation",
      async (handle) => {
        await runConversationChecks(context, checker, handle);
      },
    );
    return checker.report;
  },
};
