import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { formatMessage, getMessage } from "../generated/messages";
import ShellHeader from "./ShellHeader";
import ShellRail from "./ShellRail";
import ShellStage from "./ShellStage";
import type {
  ProjectOption,
  ShellActivityItem,
  ShellTaskItem,
} from "./shellData";
import { SHELL_VIEW_HEADING_IDS, type ShellView } from "./shellState";

const PROJECTS: readonly ProjectOption[] = [
  { id: "p1", name: "Alpha" },
  { id: "p2", name: "Beta" },
];

describe("ShellRail", () => {
  test("renders the four destinations in order without conversation", () => {
    const html = renderToStaticMarkup(
      <ShellRail
        activeDestination={null}
        onNavigate={() => {}}
        openCardCount={0}
      />,
    );

    expect(html).toContain(`aria-label="${getMessage("shell.rail.label")}"`);

    const destinations = [...html.matchAll(/data-shell-destination="([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(destinations).toEqual(["cards", "tasks", "activity", "settings"]);
    expect(html).not.toContain('data-shell-destination="conversation"');
    expect(html.match(/<button/g)?.length).toBe(4);
    expect(html).not.toContain('aria-current="page"');
    expect(html).toContain(getMessage("shell.destination.cards"));
    expect(html).toContain(getMessage("shell.destination.tasks"));
    expect(html).toContain(getMessage("shell.destination.activity"));
    expect(html).toContain(getMessage("shell.destination.settings"));

    expect(html).not.toContain("<footer");
    expect(html).not.toContain("shell-rail-footer");
    expect(html).not.toContain("shell-rail-connection");
    expect(html.match(/data-rail-[a-z-]+=""/g)).toEqual([
      'data-rail-open-count=""',
    ]);
    expect(html).not.toContain(getMessage("shell.rail.status.connecting"));
    expect(html).not.toContain(getMessage("shell.rail.status.live"));
    expect(html).not.toContain(getMessage("shell.rail.status.reconnecting"));
    expect(html).not.toContain(getMessage("shell.rail.status.offline"));
    expect(html).not.toContain('role="status"');

    const cardsButton = html.match(
      /<button(?=[^>]*data-shell-destination="cards")[^>]*>([\s\S]*?)<\/button>/,
    );
    expect(cardsButton).not.toBeNull();
    expect(cardsButton![0]).toContain(
      `aria-label="${formatMessage("shell.rail.cardsAria", { count: 0 })}"`,
    );
    expect(cardsButton![1]).toContain(
      '<span class="shell-rail-badge" data-rail-open-count="" aria-hidden="true">0</span>',
    );
    expect(html.match(/data-rail-open-count=""/g)?.length).toBe(1);

    for (const match of html.matchAll(/<button[^>]*>/g)) {
      if (match[0].includes('data-shell-destination="cards"')) {
        continue;
      }
      expect(match[0]).not.toContain("aria-label=");
    }
  });

  test("renders the open Card count badge only on the Cards destination", () => {
    const html = renderToStaticMarkup(
      <ShellRail
        activeDestination={null}
        onNavigate={() => {}}
        openCardCount={3}
      />,
    );

    expect(html).not.toContain("<footer");
    expect(html).not.toContain("shell-rail-footer");
    expect(html).not.toContain("shell-rail-connection");
    expect(html.match(/data-rail-[a-z-]+=""/g)).toEqual([
      'data-rail-open-count=""',
    ]);
    expect(html).not.toContain(getMessage("shell.rail.status.live"));
    expect(html).not.toContain('role="status"');

    const cardsButton = html.match(
      /<button(?=[^>]*data-shell-destination="cards")[^>]*>([\s\S]*?)<\/button>/,
    );
    expect(cardsButton).not.toBeNull();
    expect(cardsButton![0]).toContain(
      `aria-label="${formatMessage("shell.rail.cardsAria", { count: 3 })}"`,
    );
    expect(cardsButton![1]).toContain(
      '<span class="shell-rail-badge" data-rail-open-count="" aria-hidden="true">3</span>',
    );

    expect(html.match(/data-rail-open-count=""/g)?.length).toBe(1);
    expect(html.match(/shell-rail-badge/g)?.length).toBe(1);
    for (const destination of ["tasks", "activity", "settings"]) {
      const button = html.match(
        new RegExp(
          `<button(?=[^>]*data-shell-destination="${destination}")[^>]*>([\\s\\S]*?)<\\/button>`,
        ),
      );
      expect(button).not.toBeNull();
      expect(button![0]).not.toContain("shell-rail-badge");
      expect(button![0]).not.toContain("data-rail-open-count");
      expect(button![0]).not.toContain("aria-label=");
    }
  });

  test("marks only the active destination with aria-current", () => {
    const html = renderToStaticMarkup(
      <ShellRail activeDestination="tasks" onNavigate={() => {}} />,
    );

    expect(html.match(/aria-current="page"/g)?.length).toBe(1);
    expect(html).toMatch(
      /<button(?=[^>]*data-shell-destination="tasks")(?=[^>]*aria-current="page")[^>]*>/,
    );
    expect(html).not.toMatch(
      /<button(?=[^>]*data-shell-destination="cards")(?=[^>]*aria-current="page")[^>]*>/,
    );
  });

  test("marks only settings as the active destination when settings is active", () => {
    const html = renderToStaticMarkup(
      <ShellRail activeDestination="settings" onNavigate={() => {}} />,
    );

    expect(html.match(/aria-current="page"/g)?.length).toBe(1);
    expect(html).toMatch(
      /<button(?=[^>]*data-shell-destination="settings")(?=[^>]*aria-current="page")[^>]*>/,
    );
    for (const destination of ["cards", "tasks", "activity"]) {
      expect(html).not.toMatch(
        new RegExp(
          `<button(?=[^>]*data-shell-destination="${destination}")(?=[^>]*aria-current="page")[^>]*>`,
        ),
      );
    }
  });
});

describe("ShellHeader", () => {
  test("renders project options, selected focus, and conversation state", () => {
    const html = renderToStaticMarkup(
      <ShellHeader
        projects={PROJECTS}
        projectFocus="p2"
        conversationActive={true}
        onProjectFocusChange={() => {}}
        onOpenConversation={() => {}}
      />,
    );

    expect(html).toContain(getMessage("app.title"));
    expect(html).toMatch(/class="shell-header-left"/);
    expect(html).toMatch(
      /<span class="shell-project-focus-label">[^<]+<\/span>/,
    );
    expect(html).not.toContain("shell-visually-hidden");
    expect(html).toContain(getMessage("shell.header.projectFocus"));
    expect(html).toContain(`<option value="">${getMessage("shell.project.all")}</option>`);
    expect(html).toContain('<option value="p1">Alpha</option>');
    expect(html).toContain('<option value="p2" selected="">Beta</option>');
    expect(html).toMatch(
      /<button(?=[^>]*class="shell-header-conversation")(?=[^>]*data-open-conversation="")(?=[^>]*aria-pressed="true")[^>]*>/,
    );
    expect(html).toContain(getMessage("shell.destination.conversation"));
  });

  test("renders all projects and unpressed conversation when inactive", () => {
    const html = renderToStaticMarkup(
      <ShellHeader
        projects={PROJECTS}
        projectFocus={null}
        conversationActive={false}
        onProjectFocusChange={() => {}}
        onOpenConversation={() => {}}
      />,
    );

    expect(html).toContain('<option value="" selected="">');
    expect(html).toMatch(/data-open-conversation=""[^>]*aria-pressed="false"/);
  });

  test("renders hub name, connection status, and generic error copy", () => {
    const html = renderToStaticMarkup(
      <ShellHeader
        projects={PROJECTS}
        projectFocus={null}
        conversationActive={false}
        onProjectFocusChange={() => {}}
        onOpenConversation={() => {}}
        hubName="Studio Hub"
        connectionStatus="reconnecting"
        error={{
          code: "transport_failed",
          message: "raw secret transport detail",
          retryable: true,
          generic: true,
        }}
      />,
    );

    expect(html).toMatch(/data-connection-status="reconnecting"/);
    expect(html).toMatch(/data-hub-name=""[^>]*>Studio Hub<\/span>/);
    expect(html).toMatch(/role="alert"/);
    expect(html).toContain(`data-view-error="">${getMessage("view.error.generic")}`);
    expect(html).not.toContain("raw secret transport detail");
  });

  test("shows persistent connection status labels for connected, reconnecting, and offline states", () => {
    const liveHtml = renderToStaticMarkup(
      <ShellHeader
        projects={PROJECTS}
        projectFocus={null}
        conversationActive={false}
        onProjectFocusChange={() => {}}
        onOpenConversation={() => {}}
        connectionStatus="live"
      />,
    );
    expect(liveHtml).toMatch(
      /data-connection-control=""[^>]*data-connection-state="connected"/,
    );
    expect(liveHtml).toContain(`data-connection-label="">${getMessage("shell.rail.status.live")}`);
    expect(liveHtml).toContain('role="status"');
    expect(liveHtml).toContain(`aria-label="${getMessage("shell.connection.label")}"`);
    expect(liveHtml).not.toContain("data-connection-retry");
    expect(liveHtml).not.toContain('role="alert"');

    const reconnectingHtml = renderToStaticMarkup(
      <ShellHeader
        projects={PROJECTS}
        projectFocus={null}
        conversationActive={false}
        onProjectFocusChange={() => {}}
        onOpenConversation={() => {}}
        connectionStatus="reconnecting"
      />,
    );
    expect(reconnectingHtml).toMatch(
      /data-connection-control=""[^>]*data-connection-state="reconnecting"/,
    );
    expect(reconnectingHtml).toContain(
      `data-connection-label="">${getMessage("shell.rail.status.reconnecting")}`,
    );
    expect(reconnectingHtml).not.toContain("data-connection-retry");
    expect(reconnectingHtml).not.toContain('role="alert"');

    const offlineHtml = renderToStaticMarkup(
      <ShellHeader
        projects={PROJECTS}
        projectFocus={null}
        conversationActive={false}
        onProjectFocusChange={() => {}}
        onOpenConversation={() => {}}
        connectionStatus="error"
      />,
    );
    expect(offlineHtml).toMatch(
      /data-connection-control=""[^>]*data-connection-state="offline"/,
    );
    expect(offlineHtml).toContain(
      `data-connection-label="">${getMessage("shell.rail.status.offline")}`,
    );
    expect(offlineHtml).toContain('data-connection-retry=""');
    expect(offlineHtml).toMatch(
      new RegExp(
        `<button[^>]*data-connection-retry=""[^>]*>${getMessage("shell.connection.retry")}</button>`,
      ),
    );
    expect(offlineHtml).not.toContain('role="alert"');
  });

  test("defaults connection status to idle and omits missing hub name and error", () => {
    const html = renderToStaticMarkup(
      <ShellHeader
        projects={PROJECTS}
        projectFocus={null}
        conversationActive={false}
        onProjectFocusChange={() => {}}
        onOpenConversation={() => {}}
        hubName={null}
        error={null}
      />,
    );

    expect(html).toMatch(/data-connection-status="idle"/);
    expect(html).toMatch(
      /data-connection-control=""[^>]*data-connection-state="connecting"/,
    );
    expect(html).toContain(
      `data-connection-label="">${getMessage("shell.rail.status.connecting")}`,
    );
    expect(html).not.toContain("data-connection-retry");
    expect(html).not.toContain("data-hub-name");
    expect(html).not.toContain("data-view-error");
    expect(html).not.toContain('role="alert"');
    expect(html).not.toContain("data-content-toggle");
  });

  test("renders the content rail toggle with label, count badge, and expanded state", () => {
    for (const { open, count } of [
      { open: false, count: 0 },
      { open: true, count: 2 },
    ]) {
      const html = renderToStaticMarkup(
        <ShellHeader
          projects={PROJECTS}
          projectFocus={null}
          conversationActive={false}
          onProjectFocusChange={() => {}}
          onOpenConversation={() => {}}
          contentRailOpen={open}
          openCardCount={count}
          onToggleContentRail={() => {}}
        />,
      );

      expect(html).toMatch(
        new RegExp(
          `<button(?=[^>]*class="shell-content-toggle")(?=[^>]*data-content-toggle="")(?=[^>]*aria-expanded="${open}")(?=[^>]*aria-controls="shell-content-rail")(?=[^>]*aria-label="${formatMessage("shell.content.toggleAria", { count })}")[^>]*>`,
        ),
      );
      expect(html).toContain(
        `<span class="shell-content-toggle-label">${getMessage("shell.content.toggleLabel")}</span>`,
      );
      expect(html).toContain(
        `<span class="shell-content-toggle-badge" data-content-toggle-badge="" aria-hidden="true">${count}</span>`,
      );
      expect(html).not.toContain("Toggle content panel");
    }
  });
});

describe("ShellStage", () => {
  const baseProps = {
    projectFocus: null,
    tasks: [] as readonly ShellTaskItem[],
    activity: [] as readonly ShellActivityItem[],
    particleState: "idle" as const,
    composer: <div data-test-composer="">composer</div>,
  };

  test("renders particle stage and quiet empty cards by default", () => {
    const html = renderToStaticMarkup(
      <ShellStage {...baseProps} view="cards" />,
    );

    expect(html).toContain('<div class="shell-stage" data-shell-view="cards">');
    expect(html).toContain('class="shell-particles"');
    expect(html).toContain('class="particle-stage"');
    expect(html).toContain('data-particle-state="idle"');
    expect(html).not.toContain("shell-stage-visual");
    expect(html).toContain(
      '<main class="shell-content-rail" id="shell-content-rail" data-shell-content-rail="" aria-labelledby="shell-stage-heading">',
    );
    expect(html).not.toContain("<aside");
    expect(html.indexOf('class="shell-particles"')).toBeLessThan(
      html.indexOf('class="shell-stage-content"'),
    );
    expect(html.indexOf('data-composer-region')).toBeLessThan(
      html.indexOf('data-shell-content-rail'),
    );
    expect(html).toMatch(/<header class="shell-stage-header">/);
    expect(html).toContain(
      `<h1 class="shell-stage-heading" id="shell-stage-heading" tabindex="-1">${getMessage("shell.destination.cards")}</h1>`,
    );
    expect(html).toMatch(
      /<main(?=[^>]*aria-labelledby="shell-stage-heading")[^>]*>[\s\S]*<h1(?=[^>]*id="shell-stage-heading")[^>]*>/,
    );
    expect(html).toContain('<div class="shell-stage-body">');
    expect(html).toContain(`data-stage-empty="">${getMessage("shell.stage.cards.empty")}</p>`);
    expect(html).not.toContain("data-cards-list");
    expect(html).toMatch(
      new RegExp(
        `<div(?=[^>]*class="shell-composer-region")(?=[^>]*data-composer-region="")(?=[^>]*role="region")(?=[^>]*aria-label="${getMessage("shell.composer.region")}")[^>]*>`,
      ),
    );
    expect(html).toContain("data-composer-region");
  });

  test("preserves the cards workspace underneath the settings dialog", () => {
    const html = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="settings"
        settingsReturnView="cards"
        settingsSection="modelRoles"
        cardsContent={<div data-test-cards="">cards</div>}
        tasksContent={<div data-test-tasks="">tasks</div>}
        settingsContent={<div data-test-settings="">settings content</div>}
        onCloseSettings={() => {}}
      />,
    );

    expect(html).toMatch(
      /<section(?=[^>]*class="settings-dialog")(?=[^>]*role="dialog")(?=[^>]*aria-labelledby="shell-stage-heading")(?=[^>]*data-settings-dialog="")(?=[^>]*data-shell-destination="settings")(?=[^>]*data-settings-section="modelRoles")[^>]*>/,
    );
    const dialogTag = html.match(
      /<section(?=[^>]*class="settings-dialog")(?=[^>]*data-settings-dialog="")[^>]*>/,
    );
    expect(dialogTag).not.toBeNull();
    expect(dialogTag![0]).toContain('role="dialog"');
    expect(dialogTag![0]).toContain('aria-labelledby="shell-stage-heading"');
    expect(dialogTag![0]).not.toContain("aria-modal");
    expect(dialogTag![0]).not.toContain("inert");
    expect(html).not.toContain("aria-modal");
    expect(html).not.toContain("data-settings-modal");
    expect(html).not.toContain("data-settings-open");
    expect(html).toContain(
      `<h1 class="shell-stage-heading" id="shell-stage-heading" tabindex="-1">${getMessage("shell.destination.settings")}</h1>`,
    );
    expect(html.match(/id="shell-stage-heading"/g)?.length).toBe(1);
    expect(html).toMatch(
      new RegExp(
        `<button(?=[^>]*class="shell-sheet-close settings-dialog-close")(?=[^>]*type="button")(?=[^>]*data-settings-close="")(?=[^>]*aria-label="${getMessage("settings.dialog.close")}")[^>]*>`,
      ),
    );
    expect(html).toMatch(
      /<div(?=[^>]*class="settings-dialog-scrim")(?=[^>]*data-settings-scrim="")(?=[^>]*aria-hidden="true")[^>]*>/,
    );
    expect(html).toContain("data-settings-dialog-layer");
    const scrimIndex = html.indexOf('data-settings-scrim=""');
    const dialogIndex = html.indexOf('data-settings-dialog=""');
    const headingIndex = html.indexOf('id="shell-stage-heading"');
    const closeIndex = html.indexOf('data-settings-close=""');
    expect(scrimIndex).toBeGreaterThan(-1);
    expect(scrimIndex).toBeLessThan(dialogIndex);
    expect(dialogIndex).toBeLessThan(headingIndex);
    expect(headingIndex).toBeLessThan(closeIndex);
    expect(html).toContain("data-test-settings");
    expect(dialogIndex).toBeLessThan(html.indexOf("data-test-settings"));

    const cardsSection = html.match(
      /<section(?=[^>]*class="shell-stage-content")(?=[^>]*data-shell-destination="cards")[^>]*>/,
    );
    expect(cardsSection).not.toBeNull();
    expect(cardsSection![0]).not.toContain("data-settings-section");
    expect(html).toContain("data-test-cards");
    expect(html).not.toContain("data-test-tasks");
    expect(html).not.toContain("data-stage-empty");
    expect(html).toContain("data-composer-region");
    expect(html).toContain("data-test-composer");
    expect(html).toMatch(
      /<main(?=[^>]*class="shell-content-rail")(?=[^>]*id="shell-content-rail")(?=[^>]*data-shell-content-rail="")(?=[^>]*aria-labelledby="shell-underlying-heading")[^>]*>/,
    );
    expect(html).toMatch(
      new RegExp(
        `<h1(?=[^>]*class="shell-stage-heading")(?=[^>]*id="shell-underlying-heading")[^>]*>${getMessage("shell.destination.cards")}</h1>`,
      ),
    );
    expect(html).toMatch(
      /<div(?=[^>]*class="shell-stage")(?=[^>]*data-shell-view="settings")(?=[^>]*inert="")[^>]*>/,
    );
    expect(html).toMatch(
      /<div(?=[^>]*class="shell-content-sheet")(?=[^>]*data-content-sheet="")(?=[^>]*inert="")[^>]*>/,
    );
    expect(html.indexOf("data-settings-dialog-layer")).toBeGreaterThan(
      html.indexOf('data-content-sheet=""'),
    );
  });

  test("preserves the conversation workspace underneath the settings dialog", () => {
    const html = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="settings"
        settingsReturnView="conversation"
        settingsSection="providers"
        conversationContent={
          <div data-test-conversation="">conversation stage</div>
        }
        settingsContent={<div data-test-settings="">settings content</div>}
      />,
    );

    expect(html).toMatch(
      /<section(?=[^>]*class="settings-dialog")(?=[^>]*role="dialog")(?=[^>]*data-settings-dialog="")(?=[^>]*data-shell-destination="settings")(?=[^>]*data-settings-section="providers")[^>]*>/,
    );
    expect(html).toMatch(
      /<section(?=[^>]*class="shell-stage-content")(?=[^>]*data-shell-destination="conversation")[^>]*>/,
    );
    expect(html).toContain("data-test-conversation");
    expect(html).toContain("data-test-settings");
    expect(html.indexOf('data-settings-dialog=""')).toBeLessThan(
      html.indexOf("data-test-settings"),
    );
    expect(html).not.toContain("data-stage-empty");
    expect(html).toContain("data-test-composer");
    expect(html).toMatch(
      new RegExp(
        `<h1(?=[^>]*class="shell-stage-heading")(?=[^>]*id="shell-underlying-heading")[^>]*>${getMessage("shell.destination.conversation")}</h1>`,
      ),
    );
    expect(html).toMatch(
      /<div(?=[^>]*class="shell-stage")(?=[^>]*data-shell-view="settings")(?=[^>]*inert="")[^>]*>/,
    );
    expect(html).toMatch(
      /<div(?=[^>]*class="shell-content-sheet")(?=[^>]*data-content-sheet="")(?=[^>]*inert="")[^>]*>/,
    );
  });

  test("renders non-settings views with the workspace heading and no settings dialog", () => {
    for (const view of ["cards", "tasks", "activity", "conversation"] as const) {
      const html = renderToStaticMarkup(
        <ShellStage {...baseProps} view={view} />,
      );

      expect(html).toContain(`data-shell-view="${view}"`);
      expect(html).toContain(`data-shell-destination="${view}"`);
      expect(html).toMatch(
        /<main(?=[^>]*class="shell-content-rail")(?=[^>]*aria-labelledby="shell-stage-heading")[^>]*>/,
      );
      expect(html).toContain(
        `<h1 class="shell-stage-heading" id="shell-stage-heading" tabindex="-1">${getMessage(SHELL_VIEW_HEADING_IDS[view])}</h1>`,
      );
      expect(html).not.toContain("data-settings-dialog");
      expect(html).not.toContain("data-settings-dialog-layer");
      expect(html).not.toContain("data-settings-section");
      expect(html).not.toContain("inert");
      expect(html).toContain("data-composer-region");
      expect(html).toContain("data-test-composer");
    }
  });

  test("defaults the settings dialog section to general", () => {
    const html = renderToStaticMarkup(
      <ShellStage {...baseProps} view="settings" />,
    );

    expect(html).toMatch(
      /<section(?=[^>]*class="settings-dialog")(?=[^>]*data-settings-section="general")[^>]*>/,
    );
  });

  test("renders supplied cards content in place of the quiet empty state", () => {
    const html = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="cards"
        cardsContent={<div data-test-cards="">cards</div>}
      />,
    );

    expect(html).toContain("data-test-cards");
    expect(html).not.toContain("data-stage-empty");

    const focusedHtml = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="cards"
        projectFocus="p2"
        cardsContent={<div data-test-cards="">cards</div>}
      />,
    );
    expect(focusedHtml).toContain("data-test-cards");
    expect(focusedHtml).not.toContain("data-stage-empty");
  });

  test("renders supplied settings content inside the settings dialog", () => {
    const html = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="settings"
        settingsReturnView="cards"
        settingsSection="modelRoles"
        cardsContent={<div data-test-cards="">cards</div>}
        settingsContent={<div data-test-settings="">settings content</div>}
      />,
    );

    expect(html).toContain("data-test-settings");
    expect(html).toContain(getMessage("shell.destination.settings"));
    expect(html).toContain('data-settings-section="modelRoles"');
    expect(html).toMatch(
      /<section(?=[^>]*class="settings-dialog")(?=[^>]*data-shell-destination="settings")[^>]*>/,
    );
    expect(html.indexOf('data-settings-dialog=""')).toBeLessThan(
      html.indexOf("data-test-settings"),
    );
    expect(html).toContain('<div class="settings-dialog-body">');
    expect(html).not.toContain("data-settings-placeholder");
    expect(html).not.toContain("data-settings-planned");
    expect(html.toLowerCase()).not.toContain("appearance");
    expect(html).toContain("data-composer-region");
    expect(html).toContain("data-test-composer");
    expect(html).not.toContain("data-stage-empty");
  });

  test("renders no placeholder when settings content is not supplied", () => {
    const html = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="settings"
        settingsReturnView="cards"
        cardsContent={<div data-test-cards="">cards</div>}
      />,
    );

    expect(html).not.toContain("data-settings-placeholder");
    expect(html).not.toContain("data-settings-planned");
    expect(html).not.toContain("data-stage-empty");
  });

  test("places the settings section attribute on the settings dialog only", () => {
    const settingsHtml = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="settings"
        settingsReturnView="cards"
        settingsSection="providers"
        cardsContent={<div data-test-cards="">cards</div>}
      />,
    );
    expect(settingsHtml).toContain('data-settings-section="providers"');
    const settingsSectionTag = settingsHtml.match(
      /<section(?=[^>]*data-settings-section="providers")[^>]*>/,
    );
    expect(settingsSectionTag).not.toBeNull();
    expect(settingsSectionTag![0]).toContain('data-settings-dialog=""');
    expect(settingsSectionTag![0]).not.toContain("shell-stage-content");

    const cardsHtml = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="cards"
        settingsSection="providers"
      />,
    );
    expect(cardsHtml).not.toContain("data-settings-section");
  });

  test("filters tasks and activity by project focus and shows empty copy", () => {
    const tasks: readonly ShellTaskItem[] = [
      { id: "t1", title: "Alpha task", projectId: "p1" },
      { id: "t2", title: "Beta task", projectId: "p2" },
    ];
    const activity: readonly ShellActivityItem[] = [
      { id: "a1", text: "Alpha activity", projectId: "p1" },
      { id: "a2", text: "Beta activity", projectId: "p2" },
    ];

    const tasksHtml = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="tasks"
        projectFocus="p1"
        tasks={tasks}
      />,
    );
    expect(tasksHtml).toContain("Alpha task");
    expect(tasksHtml).not.toContain("Beta task");
    expect(tasksHtml).not.toContain("data-stage-empty");

    const activityHtml = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="activity"
        projectFocus="p2"
        activity={activity}
      />,
    );
    expect(activityHtml).toContain("Beta activity");
    expect(activityHtml).not.toContain("Alpha activity");

    const emptyTasksHtml = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="tasks"
        projectFocus="p2"
        tasks={[tasks[0]!]}
      />,
    );
    expect(emptyTasksHtml).toContain(
      getMessage("shell.stage.tasks.empty"),
    );
    expect(emptyTasksHtml).not.toContain("data-tasks-list");

    const emptyActivityHtml = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="activity"
        projectFocus="p2"
        activity={[activity[0]!]}
      />,
    );
    expect(emptyActivityHtml).toContain(
      getMessage("shell.stage.activity.empty"),
    );
    expect(emptyActivityHtml).not.toContain("data-activity-list");
  });

  test("renders supplied tasks content in place of the fallback list and empty state", () => {
    const tasks: readonly ShellTaskItem[] = [
      { id: "t1", title: "Fallback task", projectId: "p1" },
    ];

    const populatedHtml = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="tasks"
        projectFocus="p1"
        tasks={tasks}
        tasksContent={<div data-test-tasks="">tasks stage</div>}
      />,
    );
    expect(populatedHtml).toContain("data-test-tasks");
    expect(populatedHtml).not.toContain("Fallback task");
    expect(populatedHtml).not.toContain("data-tasks-list");
    expect(populatedHtml).not.toContain(
      getMessage("shell.stage.tasks.empty"),
    );

    const emptyHtml = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="tasks"
        projectFocus="p2"
        tasks={tasks}
        tasksContent={<div data-test-tasks="">tasks stage</div>}
      />,
    );
    expect(emptyHtml).toContain("data-test-tasks");
    expect(emptyHtml).not.toContain(
      getMessage("shell.stage.tasks.empty"),
    );
  });

  test("renders supplied activity content in place of fallback list and empty state", () => {
    const activity: readonly ShellActivityItem[] = [
      { id: "a1", text: "Fallback activity", projectId: "p1" },
    ];

    const populatedHtml = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="activity"
        projectFocus="p1"
        activity={activity}
        activityContent={<div data-test-activity="">activity stage</div>}
      />,
    );
    expect(populatedHtml).toContain("data-test-activity");
    expect(populatedHtml).not.toContain("Fallback activity");
    expect(populatedHtml).not.toContain("data-activity-list");
    expect(populatedHtml).not.toContain(
      getMessage("shell.stage.activity.empty"),
    );
    expect(populatedHtml).toContain("data-composer-region");
    expect(populatedHtml).toContain("data-test-composer");

    const emptyHtml = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="activity"
        projectFocus="p2"
        activity={[activity[0]!]}
        activityContent={<div data-test-activity="">activity stage</div>}
      />,
    );
    expect(emptyHtml).toContain("data-test-activity");
    expect(emptyHtml).not.toContain(
      getMessage("shell.stage.activity.empty"),
    );
    expect(emptyHtml).not.toContain("data-stage-empty");
    expect(emptyHtml).toContain("data-composer-region");

    const fallbackHtml = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="activity"
        projectFocus="p1"
        activity={activity}
      />,
    );
    expect(fallbackHtml).toContain("Fallback activity");
    expect(fallbackHtml).toContain("data-activity-list");
    expect(fallbackHtml).toContain("data-composer-region");
    expect(fallbackHtml).not.toContain("data-test-activity");
  });

  test("renders the conversation empty message", () => {
    const html = renderToStaticMarkup(
      <ShellStage {...baseProps} view="conversation" />,
    );
    expect(html).toContain(
      getMessage("shell.stage.conversation.empty"),
    );
    expect(html).toContain(getMessage("shell.destination.conversation"));
  });

  test("renders supplied conversation content instead of the empty message", () => {
    const html = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="conversation"
        conversationContent={
          <div data-test-conversation="">conversation stage</div>
        }
      />,
    );

    expect(html).toContain("data-test-conversation");
    expect(html).not.toContain(getMessage("shell.stage.conversation.empty"));
    expect(html).not.toContain("data-stage-empty");
    expect(html).toContain("data-composer-region");
    expect(html).toContain("data-test-composer");
  });

  test("renders destination headings for every view", () => {
    const views: readonly ShellView[] = [
      "cards",
      "tasks",
      "activity",
      "settings",
      "conversation",
    ];
    for (const view of views) {
      const html = renderToStaticMarkup(
        <ShellStage {...baseProps} view={view} />,
      );
      expect(html).toContain(`data-shell-view="${view}"`);
      expect(html).toContain(`data-shell-destination="${view}"`);
    }
  });

  test("renders the content sheet wrapper without dialog semantics when closed", () => {
    const closedHtml = renderToStaticMarkup(
      <ShellStage {...baseProps} view="cards" />,
    );

    expect(closedHtml).toMatch(
      /<div(?=[^>]*class="shell-content-sheet")(?=[^>]*data-content-sheet="")[^>]*>/,
    );
    expect(closedHtml).toMatch(
      /<main(?=[^>]*class="shell-content-rail")(?=[^>]*data-shell-content-rail="")[^>]*>/,
    );
    expect(closedHtml).not.toMatch(/<main[^>]*role="dialog"/);
    expect(closedHtml).not.toContain("aria-modal");
    expect(closedHtml).not.toContain("data-sheet-close");
    expect(closedHtml).not.toContain(getMessage("shell.content.sheetClose"));
  });

  test("renders a modal content sheet with a close button when open", () => {
    const openHtml = renderToStaticMarkup(
      <ShellStage
        {...baseProps}
        view="cards"
        sheetOpen={true}
        onCloseSheet={() => {}}
      />,
    );

    expect(openHtml).toMatch(
      /<div(?=[^>]*class="shell-content-sheet")(?=[^>]*data-content-sheet="")[^>]*>/,
    );
    expect(openHtml).toMatch(
      /<main(?=[^>]*class="shell-content-rail")(?=[^>]*id="shell-content-rail")(?=[^>]*role="dialog")(?=[^>]*aria-modal="true")(?=[^>]*aria-labelledby="shell-stage-heading")[^>]*>/,
    );
    expect(openHtml).toMatch(
      new RegExp(
        `<button(?=[^>]*class="shell-sheet-close")(?=[^>]*type="button")(?=[^>]*data-sheet-close="")(?=[^>]*aria-label="${getMessage("shell.content.sheetClose")}")[^>]*>`,
      ),
    );
    expect(openHtml.indexOf('data-sheet-close')).toBeGreaterThan(
      openHtml.indexOf('id="shell-stage-heading"'),
    );
  });
});
