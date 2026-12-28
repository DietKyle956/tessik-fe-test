import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import App, { wireShellMenu } from "./App";
import {
  createEmptyActivityPayload,
  type ActivityEventRecord,
} from "./activity/activityWire";
import {
  decodeCardSnapshot,
  decodeSnapshot,
  type DroneSnapshot,
  type ProjectSnapshot,
  type SessionSnapshot,
  type Snapshot,
  type TaskSnapshot,
} from "./contract/generated";
import { formatMessage, getMessage } from "./generated/messages";
import type { NotificationHost } from "./notifications/notificationHost";
import type { ShellMenuAction } from "./shell/menuBridge";
import {
  SHELL_PREFERENCES_KEY,
  createShellState,
  getPersistedDestination,
  getRailActiveDestination,
  getWorkspaceView,
  isComposerVisibleForState,
  reduceShellState,
  type ShellState,
} from "./shell/shellState";
import { createViewStore, type ViewStore } from "./view/viewStore";

async function readFixture(name: string): Promise<unknown> {
  const text = await Bun.file(
    new URL(`../../../contract/fixtures/${name}`, import.meta.url),
  ).text();
  return JSON.parse(text) as unknown;
}

const snapshotFixture = decodeSnapshot(await readFixture("snapshot.json"));
const decisionCardFixture = decodeCardSnapshot(
  await readFixture("card_snapshot.json"),
);
const noteCardFixture = decodeCardSnapshot(await readFixture("card_note.json"));

function seededSnapshot(): Snapshot {
  return {
    ...snapshotFixture,
    cards: [
      { ...noteCardFixture, createdAt: "2026-12-16T16:51:00.000Z" },
      { ...decisionCardFixture, createdAt: "2026-12-16T16:50:00.000Z" },
    ],
  };
}

function renderApp(store?: ViewStore): string {
  return renderToStaticMarkup(<App viewStore={store} />);
}

function withStoredPreferences<T>(
  preferences: { destination: string; projectFocus: string | null },
  run: () => T,
): T {
  const globalScope = globalThis as { window?: unknown };
  const previousWindow = globalScope.window;
  globalScope.window = {
    localStorage: {
      getItem: (key: string) =>
        key === SHELL_PREFERENCES_KEY
          ? JSON.stringify(preferences)
          : null,
      setItem: () => undefined,
    },
  };
  try {
    return run();
  } finally {
    if (previousWindow === undefined) {
      delete globalScope.window;
    } else {
      globalScope.window = previousWindow;
    }
  }
}

function withStoredDestination<T>(destination: string, run: () => T): T {
  return withStoredPreferences({ destination, projectFocus: null }, run);
}

function withMatchMediaWindow<T>(matches: boolean, run: () => T): T {
  const globalScope = globalThis as { window?: unknown };
  const previousWindow = globalScope.window;
  const mediaQueryList = {
    matches,
    media: "(max-width: 860px)",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  globalScope.window = {
    localStorage: {
      getItem: () => null,
      setItem: () => undefined,
    },
    matchMedia: () => mediaQueryList,
  };
  try {
    return run();
  } finally {
    if (previousWindow === undefined) {
      delete globalScope.window;
    } else {
      globalScope.window = previousWindow;
    }
  }
}

function composerForm(html: string): string {
  const match = html.match(/<form[^>]*data-composer=""[^>]*>.*?<\/form>/s);
  expect(match).not.toBeNull();
  return match![0];
}

function railDestinations(html: string): string[] {
  return [
    ...html.matchAll(
      /<button(?=[^>]*class="shell-rail-item")(?=[^>]*data-shell-destination="([^"]+)")[^>]*>/g,
    ),
  ].map((match) => match[1]!);
}

function railMarkup(html: string): string {
  const match = html.match(
    /<nav(?=[^>]*class="shell-rail")[^>]*>[\s\S]*?<\/nav>/,
  );
  expect(match).not.toBeNull();
  return match![0];
}

function expectNoRailConnectionStatus(html: string): void {
  const rail = railMarkup(html);
  expect(rail).not.toContain("<footer");
  expect(rail).not.toContain("shell-rail-footer");
  expect(rail).not.toContain("shell-rail-connection");
  expect(rail.match(/data-rail-[a-z-]+=""/g)).toEqual([
    'data-rail-open-count=""',
  ]);
  expect(rail).not.toContain('role="status"');
  expect(rail).not.toContain(getMessage("shell.connection.retry"));
  for (const messageId of [
    "shell.rail.status.connecting",
    "shell.rail.status.live",
    "shell.rail.status.reconnecting",
    "shell.rail.status.offline",
  ] as const) {
    expect(rail).not.toContain(getMessage(messageId));
  }
}

function expectSingleHeaderConnection(html: string): string {
  expect(html.match(/data-connection-control=""/g)?.length).toBe(1);
  const header = html.match(
    /<header(?=[^>]*class="shell-header")[^>]*>[\s\S]*?<\/header>/,
  );
  expect(header).not.toBeNull();
  return header![0];
}

describe("App shell", () => {
  test("boots on Cards with the rail destinations in order and no conversation entry", () => {
    const html = renderApp();

    expect(railDestinations(html)).toEqual([
      "cards",
      "tasks",
      "activity",
      "settings",
    ]);
    expect(railDestinations(html)).not.toContain("conversation");
    expect(html.match(/aria-current="page"/g)?.length).toBe(1);
    expect(html).toMatch(
      /<button(?=[^>]*class="shell-rail-item")(?=[^>]*data-shell-destination="cards")(?=[^>]*aria-current="page")[^>]*>/,
    );
    expect(html).toContain(getMessage("shell.rail.label"));
    for (const messageId of [
      "shell.destination.cards",
      "shell.destination.tasks",
      "shell.destination.activity",
      "shell.destination.settings",
    ] as const) {
      expect(html).toContain(getMessage(messageId));
    }
    const header = expectSingleHeaderConnection(html);
    expect(
      header.match(
        new RegExp(
          `data-connection-label="">${getMessage("shell.rail.status.connecting")}`,
          "g",
        ),
      )?.length,
    ).toBe(1);
    expectNoRailConnectionStatus(html);
    expect(html).toMatch(
      new RegExp(
        `<button(?=[^>]*class="shell-rail-item")(?=[^>]*data-shell-destination="cards")(?=[^>]*aria-label="${formatMessage("shell.rail.cardsAria", { count: 0 })}")[^>]*>`,
      ),
    );
    expect(html).toContain(
      '<span class="shell-rail-badge" data-rail-open-count="" aria-hidden="true">0</span>',
    );
    expect(html.match(/data-rail-open-count=""/g)?.length).toBe(1);
  });

  test("renders the header with project focus and conversation controls", () => {
    const html = renderApp();

    expect(html).toContain(`<span class="shell-brand">${getMessage("app.title")}</span>`);
    expect(html).toContain(getMessage("shell.header.projectFocus"));
    expect(html).toContain(
      `<option value="" selected="">${getMessage("shell.project.all")}</option>`,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-open-conversation="")(?=[^>]*aria-pressed="false")[^>]*>/,
    );
    expect(html).toContain(getMessage("shell.destination.conversation"));
  });

  test("renders the content panel in the right rail with a closed drawer default", () => {
    const html = renderApp();

    expect(html).toMatch(/<div(?=[^>]*class="app")(?=[^>]*data-content-rail="closed")[^>]*>/);
    expect(html).toMatch(
      /<div(?=[^>]*class="app")(?=[^>]*data-active-destination="cards")(?=[^>]*data-workspace-view="cards")[^>]*>/,
    );
    expect(html).toMatch(
      /<div(?=[^>]*class="shell-content-sheet")(?=[^>]*data-content-sheet="")[^>]*>/,
    );
    expect(html).toContain(
      '<main class="shell-content-rail" id="shell-content-rail" data-shell-content-rail="" aria-labelledby="shell-stage-heading">',
    );
    expect(html).not.toMatch(/<main[^>]*role="dialog"/);
    expect(html).not.toContain("aria-modal");
    expect(html).not.toContain("data-sheet-close");
    expect(html).toMatch(
      new RegExp(
        `<button(?=[^>]*data-content-toggle="")(?=[^>]*aria-expanded="false")(?=[^>]*aria-controls="shell-content-rail")(?=[^>]*aria-label="${formatMessage("shell.content.toggleAria", { count: 0 })}")[^>]*>`,
      ),
    );
    expect(html).toContain(
      `<span class="shell-content-toggle-label">${getMessage("shell.content.toggleLabel")}</span>`,
    );
    expect(html).toContain(
      '<span class="shell-content-toggle-badge" data-content-toggle-badge="" aria-hidden="true">0</span>',
    );
    expect(html).not.toContain("Toggle content panel");
    expect(html.indexOf('data-shell-content-rail')).toBeLessThan(
      html.indexOf("data-cards-stage"),
    );
  });

  test("opens the content sheet as a modal dialog by default on narrow viewports", () => {
    const store = createViewStore();
    store.getState().applySnapshot(seededSnapshot());

    const html = withMatchMediaWindow(true, () => renderApp(store));

    expect(html).toMatch(
      /<div(?=[^>]*class="app")(?=[^>]*data-content-rail="open")[^>]*>/,
    );
    expect(html).toMatch(
      /<div(?=[^>]*class="shell-content-sheet")(?=[^>]*data-content-sheet="")[^>]*>/,
    );
    expect(html).toMatch(
      /<main(?=[^>]*class="shell-content-rail")(?=[^>]*id="shell-content-rail")(?=[^>]*role="dialog")(?=[^>]*aria-modal="true")[^>]*>/,
    );
    expect(html).toMatch(
      new RegExp(
        `<button(?=[^>]*data-content-toggle="")(?=[^>]*aria-expanded="true")(?=[^>]*aria-controls="shell-content-rail")(?=[^>]*aria-label="${formatMessage("shell.content.toggleAria", { count: 2 })}")[^>]*>`,
      ),
    );
    expect(html).toContain(
      `<span class="shell-content-toggle-label">${getMessage("shell.content.toggleLabel")}</span>`,
    );
    expect(html).toContain(
      '<span class="shell-content-toggle-badge" data-content-toggle-badge="" aria-hidden="true">2</span>',
    );
    expect(html).toContain(
      '<span class="shell-rail-badge" data-rail-open-count="" aria-hidden="true">2</span>',
    );
    expect(html).toMatch(
      /<button(?=[^>]*class="shell-sheet-close")(?=[^>]*data-sheet-close="")(?=[^>]*aria-label="[^"]*")[^>]*>/,
    );
    expect(html).toContain(
      `aria-label="${getMessage("shell.content.sheetClose")}"`,
    );
  });

  test("renders the composer with unscoped copy and the particle stage", () => {
    const html = renderApp();
    const form = composerForm(html);

    expect(html).toContain('data-composer=""');
    expect(html).toContain('data-composer-region=""');
    expect(html).toContain('data-composer-scope=""');
    expect(html).toContain(getMessage("shell.composer.scopeAll"));
    expect(html).toContain(
      `aria-label="${getMessage("shell.composer.region")}"`,
    );
    expect(form).toContain("<textarea");
    expect(form).toMatch(
      /<textarea(?=[^>]*data-composer-input="")(?=[^>]*rows="2")[^>]*>/,
    );
    expect(form).toContain(`aria-label="${getMessage("composer.label")}"`);
    expect(form).toContain(
      `placeholder="${getMessage("composer.placeholder")}"`,
    );
    expect(form).toMatch(
      /<button(?=[^>]*class="app-composer-send")(?=[^>]*type="submit")[^>]*>/,
    );
    expect(form).toContain(getMessage("composer.send"));
    expect(form).not.toContain("<input");
    expect(form).not.toContain('type="file"');
    expect(form).not.toContain("data-attachment");
    expect(form).not.toContain("data-voice-listening");
    expect(form).not.toContain(getMessage("prototype.voiceListening"));
    expect(html).toContain('class="particle-stage"');
    expect(html).toContain('data-particle-state="idle"');
  });

  test("renders the Cards rail badge and header connection status from the view store", () => {
    const store = createViewStore();
    store.getState().setStatus("live");
    store.getState().applySnapshot(seededSnapshot());

    const html = renderApp(store);

    const header = expectSingleHeaderConnection(html);
    expect(
      header.match(
        new RegExp(
          `data-connection-label="">${getMessage("shell.rail.status.live")}`,
          "g",
        ),
      )?.length,
    ).toBe(1);
    expectNoRailConnectionStatus(html);

    expect(html).toMatch(
      new RegExp(
        `<button(?=[^>]*class="shell-rail-item")(?=[^>]*data-shell-destination="cards")(?=[^>]*aria-label="${formatMessage("shell.rail.cardsAria", { count: 2 })}")[^>]*>`,
      ),
    );
    expect(html).toContain(
      '<span class="shell-rail-badge" data-rail-open-count="" aria-hidden="true">2</span>',
    );
    expect(html.match(/data-rail-open-count=""/g)?.length).toBe(1);
    expect(html).toContain(
      '<span class="shell-content-toggle-badge" data-content-toggle-badge="" aria-hidden="true">2</span>',
    );
    expect(html).toContain(
      `aria-label="${formatMessage("shell.content.toggleAria", { count: 2 })}"`,
    );
  });

  test("renders the quiet cards empty state", () => {
    const html = renderApp();

    expect(html).toContain(
      `data-stage-empty="">${getMessage("shell.stage.cards.empty")}</p>`,
    );
    expect(html).toContain("data-cards-stage");
    expect(html).not.toContain("data-cards-list");
    expect(html).toContain(`data-shell-view="cards"`);
  });

  test("renders quiet cards with no view error banner when no hub host is provided", () => {
    const html = renderApp();

    expect(html).toContain(
      `data-stage-empty="">${getMessage("shell.stage.cards.empty")}</p>`,
    );
    expect(html).not.toContain("data-shell-error");
  });

  test("boots on Cards without a hub host and without Activity loading or error", () => {
    const html = renderApp();

    expect(html).toContain('data-shell-view="cards"');
    expect(html).toContain("data-cards-stage");
    expect(html).not.toContain("data-shell-error");
    expect(html).not.toContain("data-activity-loading");
    expect(html).not.toContain("data-activity-error");
    expect(html).not.toContain(getMessage("activity.error"));
  });

  test("does not start Activity loading without a hub host even when live", () => {
    const store = createViewStore();
    store.getState().setStatus("live");

    const html = renderApp(store);

    expect(html).toContain('data-shell-view="cards"');
    expect(html).not.toContain("data-activity-loading");
    expect(html).not.toContain("data-activity-error");
  });

  test("renders the first open decision card as a Cards rail row with the detail modal closed by default", () => {
    const store = createViewStore();
    store.getState().applySnapshot(seededSnapshot());

    const html = renderApp(store);

    expect(html).toContain("data-cards-stage");
    expect(html).toContain("data-cards-list");
    expect(html).toContain("data-card-row");
    expect(html).toContain(`data-card-id="${decisionCardFixture.id}"`);
    expect(html).toContain(decisionCardFixture.title);
    expect(html).toContain(`data-card-kind="decision"`);
    expect(html).toContain(getMessage("cards.kind.decision"));
    expect(html).not.toContain('data-detail-modal="card"');
    expect(html).not.toContain("data-card-action=");
    expect(html).toContain(`data-shell-view="cards"`);
  });

  test("maps raw snapshot projects and tasks into the shell project focus options", () => {
    const rawProject = {
      id: "0190d8f0-0000-7000-8000-000000000003",
      key: "CORE",
      name: "Core",
    };
    const rawTask = {
      id: "0190d8f0-0000-7000-8000-000000000010",
      projectId: rawProject.id,
      key: "CORE-1",
      title: "Task title",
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
      createdAt: "2026-12-16T16:50:20.617Z",
      updatedAt: "2026-12-16T16:50:20.617Z",
      settledAt: null,
    };
    const store = createViewStore();
    store.getState().applySnapshot({
      ...seededSnapshot(),
      projects: [rawProject] as unknown as ProjectSnapshot[],
      tasks: [rawTask] as unknown as TaskSnapshot[],
    });

    const html = renderApp(store);

    expect(html).toContain(
      `<option value="${rawProject.id}">${rawProject.name}</option>`,
    );
    expect(html).toContain("data-cards-stage");
    expect(html).toContain(decisionCardFixture.title);
  });

  test("boots on Cards with a seeded mind session and conversation items", () => {
    const store = createViewStore();
    store.getState().applySnapshot({
      ...seededSnapshot(),
      sessions: [
        {
          id: "0190d8f0-0000-7000-8000-000000000099",
          kind: "mind",
          status: "open",
          updatedAt: "2026-12-20T12:00:00.000Z",
        } as unknown as SessionSnapshot,
      ],
    });
    store.getState().applyConversationHistory([
      {
        kind: "message",
        id: "m1",
        speaker: "mind",
        text: "Private conversation",
      },
    ]);

    const html = renderApp(store);

    expect(html).toContain('data-shell-view="cards"');
    expect(html).toContain("data-cards-stage");
    expect(html).not.toContain("data-conversation-stage");
    expect(html).not.toContain("Private conversation");
  });

  test("renders Cards loading without empty copy while the snapshot loads", () => {
    const store = createViewStore();
    store.getState().setStatus("loading_snapshot");

    const html = renderApp(store);

    expect(html).toContain("data-cards-loading");
    expect(html).toMatch(/data-cards-loading=""[^>]*role="status"/);
    expect(html).toContain(getMessage("cards.loading"));
    expect(html).not.toContain(getMessage("shell.stage.cards.empty"));
    expect(html).not.toContain("data-cards-error");
  });

  test("renders header offline retry and Cards error without empty copy", () => {
    const store = createViewStore();
    store.getState().setStatus("error");
    store.getState().setError({
      code: "connection_failed",
      message: "Connection failed",
      retryable: true,
      generic: true,
    });

    const html = renderApp(store);

    const header = expectSingleHeaderConnection(html);
    expect(html).toMatch(/data-connection-state="offline"/);
    expect(header).toContain("data-connection-state=\"offline\"");
    expect(
      header.match(
        new RegExp(
          `data-connection-label="">${getMessage("shell.rail.status.offline")}`,
          "g",
        ),
      )?.length,
    ).toBe(1);
    expect(
      html.match(new RegExp(getMessage("shell.rail.status.offline"), "g"))
        ?.length,
    ).toBe(1);
    expect(header).toContain("data-connection-retry");
    expect(header).toMatch(
      new RegExp(
        `<button[^>]*data-connection-retry=""[^>]*>${getMessage("shell.connection.retry")}</button>`,
      ),
    );
    expect(
      html.match(
        new RegExp(`>${getMessage("shell.connection.retry")}</button>`, "g"),
      )?.length,
    ).toBe(1);
    expectNoRailConnectionStatus(html);
    expect(html).toMatch(/data-cards-error=""[^>]*role="alert"/);
    expect(html).toContain("data-cards-retry");
    expect(html).toContain(getMessage("cards.error"));
    expect(html).toContain(getMessage("cards.retry"));
    expect(html).not.toContain(getMessage("shell.stage.cards.empty"));
  });

  test("renders quiet Cards empty copy after a successful empty snapshot", () => {
    const store = createViewStore();
    store.getState().setStatus("live");
    store.getState().applySnapshot({
      ...snapshotFixture,
      cards: [],
      projects: [],
      tasks: [],
      drones: [],
      sessions: [],
    });

    const html = renderApp(store);

    expect(html).toContain(
      `data-stage-empty="">${getMessage("shell.stage.cards.empty")}</p>`,
    );
    expect(html).not.toContain("data-cards-loading");
    expect(html).not.toContain("data-cards-error");
  });

  test("renders a scoped card as a Cards rail row without leaking raw ids (scope chips covered in CardsStage modal tests)", () => {
    const rawProject = {
      id: "0190d8f0-0000-7000-8000-000000000003",
      key: "CORE",
      name: "Core",
    };
    const rawTask = {
      id: "0190d8f0-0000-7000-8000-000000000004",
      projectId: rawProject.id,
      key: "CORE-7",
      title: "Scope fixture task",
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
      createdAt: "2026-12-16T16:50:20.617Z",
      updatedAt: "2026-12-16T16:50:20.617Z",
      settledAt: null,
    };
    const rawDrone = {
      id: "0190d8f0-0000-7000-8000-000000000020",
      taskId: rawTask.id,
      status: "running",
      modelRole: "worker",
      report: null,
      evidence: null,
      createdAt: "2026-12-16T16:50:20.617Z",
      updatedAt: "2026-12-16T16:50:20.617Z",
    };
    const scopedCard = {
      ...decisionCardFixture,
      projectId: rawProject.id,
      taskId: rawTask.id,
      droneId: rawDrone.id,
    };
    const store = createViewStore();
    store.getState().setStatus("live");
    store.getState().applySnapshot({
      ...seededSnapshot(),
      cards: [scopedCard],
      projects: [rawProject] as unknown as ProjectSnapshot[],
      tasks: [rawTask] as unknown as TaskSnapshot[],
      drones: [rawDrone] as unknown as DroneSnapshot[],
    });

    const html = renderApp(store);

    expect(html).toContain("data-cards-list");
    expect(html).toContain("data-card-row");
    expect(html).toContain(`data-card-id="${scopedCard.id}"`);
    expect(html).toContain(decisionCardFixture.title);
    expect(html).toContain(getMessage("cards.kind.decision"));
    expect(html).not.toContain('data-detail-modal="card"');
    expect(html).not.toContain(`>${rawProject.id}<`);
    expect(html).not.toContain(`>${rawTask.id}<`);
    expect(html).not.toContain(`>${rawDrone.id}<`);
  });

  test("keeps Cards default with tasks, cards, and seeded activity events in the view store", () => {
    const rawTask = {
      id: "0190d8f0-0000-7000-8000-000000000010",
      projectId: "0190d8f0-0000-7000-8000-000000000003",
      key: "CORE-1",
      title: "Seeded activity task",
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
      createdAt: "2026-12-16T16:50:20.617Z",
      updatedAt: "2026-12-16T16:50:20.617Z",
      settledAt: null,
    };
    const event: ActivityEventRecord = {
      seq: 1,
      type: "card_created",
      createdAt: "2026-12-16T16:51:00.000Z",
      actorKind: "mind",
      refs: {
        projectId: null,
        taskId: null,
        droneId: null,
        cardId: decisionCardFixture.id,
        sessionId: null,
      },
      payload: {
        ...createEmptyActivityPayload(),
        cardId: decisionCardFixture.id,
        cardTitle: decisionCardFixture.title,
        cardStatus: "open",
      },
      visible: true,
    };
    const store = createViewStore();
    store.getState().applySnapshot({
      ...seededSnapshot(),
      tasks: [rawTask] as unknown as TaskSnapshot[],
    });
    store.getState().applyActivityEvents([event]);

    const html = renderApp(store);

    expect(html).toContain('data-shell-view="cards"');
    expect(html).toContain("data-cards-stage");
    expect(html).toContain(decisionCardFixture.title);
    expect(html).not.toContain("data-activity-error");
  });

  test("loads stored destination and project focus preferences into the shell", () => {
    const rawProject = {
      id: "0190d8f0-0000-7000-8000-000000000003",
      key: "CORE",
      name: "Core",
    };
    const store = createViewStore();
    store.getState().setStatus("live");
    store.getState().applySnapshot({
      ...snapshotFixture,
      cards: [],
      projects: [rawProject] as unknown as ProjectSnapshot[],
      tasks: [],
      drones: [],
      sessions: [],
    });

    const html = withStoredPreferences(
      { destination: "tasks", projectFocus: rawProject.id },
      () => renderApp(store),
    );

    expect(html).toContain('data-shell-view="tasks"');
    expect(html).toMatch(
      /<div(?=[^>]*class="app")(?=[^>]*data-active-destination="tasks")[^>]*>/,
    );
    expect(html).toContain("data-tasks-stage");
    expect(html).toContain(
      `<option value="${rawProject.id}" selected="">${rawProject.name}</option>`,
    );
    expect(html).toMatch(
      /<button(?=[^>]*class="shell-rail-item")(?=[^>]*data-shell-destination="tasks")(?=[^>]*aria-current="page")[^>]*>/,
    );
    expect(html).toContain('data-composer=""');
  });

  test("ignores a stored Settings destination and boots on Cards", () => {
    const store = createViewStore();
    store.getState().setStatus("live");
    store.getState().applySnapshot({
      ...snapshotFixture,
      cards: [],
      projects: [],
      tasks: [],
      drones: [],
      sessions: [],
    });

    const html = withStoredDestination("settings", () => renderApp(store));

    expect(html).toContain('data-shell-view="cards"');
    expect(html).toMatch(
      /<div(?=[^>]*class="app")(?=[^>]*data-active-destination="cards")(?=[^>]*data-workspace-view="cards")[^>]*>/,
    );
    expect(html).toContain("data-cards-stage");
    expect(html).toContain('data-composer=""');
    expect(html).toMatch(
      /<button(?=[^>]*class="shell-rail-item")(?=[^>]*data-shell-destination="cards")(?=[^>]*aria-current="page")[^>]*>/,
    );
    expect(html).not.toMatch(
      /<button(?=[^>]*class="shell-rail-item")(?=[^>]*data-shell-destination="settings")(?=[^>]*aria-current="page")[^>]*>/,
    );
    expect(html).not.toContain("data-settings-dialog");
    expect(html).not.toContain("data-settings-section");
    expect(html).not.toContain(getMessage("settings.subnav.label"));
  });

  test("renders with an injected notification host without touching Tauri", () => {
    let activationListener: ((cardId: string) => void) | null = null;
    const notificationHost: NotificationHost = {
      async permissionState() {
        return "default";
      },
      async requestPermission() {
        return "default";
      },
      async show() {},
      onActivate(listener) {
        activationListener = listener;
        return () => {
          activationListener = null;
        };
      },
      async isWindowFocused() {
        return true;
      },
      async focusWindow() {},
    };

    const html = renderToStaticMarkup(
      <App notificationHost={notificationHost} />,
    );

    expect(html).toContain('data-shell-view="cards"');
    expect(activationListener).toBeNull();
  });
});

describe("App menu wiring", () => {
  function createMenuHarness() {
    let handler: ((action: ShellMenuAction) => void) | null = null;
    let unlistenCalls = 0;
    let state: ShellState = createShellState();
    const mountMenu = (onAction: (action: ShellMenuAction) => void) => {
      handler = onAction;
      return () => {
        unlistenCalls += 1;
      };
    };
    const unmount = wireShellMenu(mountMenu, (action) => {
      state = reduceShellState(state, action);
    });
    return {
      dispatch: (action: ShellMenuAction) => {
        expect(handler).not.toBeNull();
        handler!(action);
      },
      getState: () => state,
      unmount,
      getUnlistenCalls: () => unlistenCalls,
    };
  }

  test("navigate events dispatch destinations and update rail and composer visibility", () => {
    const harness = createMenuHarness();

    harness.dispatch({ type: "navigate", destination: "tasks" });
    expect(harness.getState().view).toBe("tasks");
    expect(getRailActiveDestination(harness.getState())).toBe("tasks");
    expect(isComposerVisibleForState(harness.getState())).toBe(true);
    expect(getWorkspaceView(harness.getState())).toBe("tasks");
    expect(getPersistedDestination(harness.getState())).toBe("tasks");

    harness.dispatch({ type: "navigate", destination: "cards" });
    expect(harness.getState().view).toBe("cards");

    harness.dispatch({ type: "navigate", destination: "settings" });
    expect(harness.getState().view).toBe("settings");
    expect(getRailActiveDestination(harness.getState())).toBe("settings");
    expect(harness.getState().settingsReturnView).toBe("cards");
    expect(getWorkspaceView(harness.getState())).toBe("cards");
    expect(getPersistedDestination(harness.getState())).toBe("cards");
    expect(isComposerVisibleForState(harness.getState())).toBe(true);

    harness.dispatch({ type: "navigate", destination: "cards" });
    expect(harness.getState().view).toBe("cards");
    expect(harness.getState().settingsReturnView).toBeNull();
    expect(getWorkspaceView(harness.getState())).toBe("cards");
    expect(getPersistedDestination(harness.getState())).toBe("cards");
  });

  test("conversation events open the conversation view", () => {
    const harness = createMenuHarness();

    harness.dispatch({ type: "openConversation" });
    expect(harness.getState().view).toBe("conversation");
    expect(getRailActiveDestination(harness.getState())).toBeNull();
  });

  test("unmounting unsubscribes the menu listener", () => {
    const harness = createMenuHarness();

    harness.unmount();
    expect(harness.getUnlistenCalls()).toBe(1);
  });
});
