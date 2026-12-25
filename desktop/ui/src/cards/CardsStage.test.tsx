import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import {
  CardAuthor,
  CardStatus,
  type CardRevision,
  type CardSnapshot,
} from "../contract/generated";
import { formatMessage, getMessage } from "../generated/messages";
import type { ProjectOption } from "../shell/shellData";
import type { DroneRecord, TaskRecord } from "../tasks/taskWire";
import type { CardEvidence, CardMessage } from "./cardWire";
import {
  planCardAction,
  planCardWithdraw,
} from "./cardModel";
import { formatReplyTimestamp } from "../lib/format";
import CardsStage, {
  CardHostChrome,
  cardsBracketKeySelection,
  cardsCloseSelectionPatch,
  cardsFindQueryPatch,
  cardsFindStepIndex,
  cardsHistoryTogglePatch,
  cardsSelectionPatch,
  reconcileCardsViewSelectionPatch,
  resolveActionRevisionId,
} from "./CardsStage";

const PROJECTS: readonly ProjectOption[] = [
  { id: "p1", name: "Alpha" },
  { id: "p2", name: "Beta" },
];

function makeCard(
  overrides: Partial<CardSnapshot> & { id: string; title: string },
): CardSnapshot {
  return {
    author: CardAuthor.Mind,
    status: CardStatus.Open,
    currentRevisionId: "rev-1",
    actions: [],
    createdAt: "2026-12-16T10:00:00.000Z",
    updatedAt: "2026-12-16T10:00:00.000Z",
    ...overrides,
  };
}

function makeTask(
  overrides: Partial<TaskRecord> & { id: string },
): TaskRecord {
  return {
    projectId: "p1",
    key: "T-1",
    title: "Fix pipeline",
    description: "Task description",
    status: "active",
    outcome: null,
    summary: null,
    parentId: null,
    repoId: null,
    repoName: null,
    links: [],
    held: false,
    curvedLinked: false,
    curvedStatus: null,
    createdAt: "2026-12-16T10:00:00.000Z",
    updatedAt: "2026-12-16T10:00:00.000Z",
    settledAt: null,
    ...overrides,
  };
}

function makeDrone(
  overrides: Partial<DroneRecord> & { id: string },
): DroneRecord {
  return {
    taskId: "t1",
    status: "running",
    modelRole: "worker",
    report: null,
    evidence: null,
    createdAt: "2026-12-16T10:00:00.000Z",
    updatedAt: "2026-12-16T10:00:00.000Z",
    ...overrides,
  };
}

function makeRevision(overrides: Partial<CardRevision> = {}): CardRevision {
  return {
    revisionId: "rev-1",
    cardId: "dec-1",
    body: "Body text with https://example.com/guide and javascript:alert(1)",
    sha256: "abc123",
    revisionNumber: 4,
    createdAt: "2026-12-16T10:00:00.000Z",
    ...overrides,
  };
}

function makeEvidence(): CardEvidence {
  return {
    whatChanged: "Updated the parser",
    verified: "Ran the parser checks",
    risk: "Low risk",
    notDone: "Docs not updated",
    pictures: {
      before: [
        {
          artifactId: "pic-before",
          caption: "Before caption",
          alt: "Before image",
        },
      ],
      after: [
        {
          artifactId: "pic-after",
          caption: "After caption",
          alt: "After image",
          isNew: true,
        },
      ],
    },
    checks: [
      {
        name: "unit",
        status: "passed",
        summary: "12 tests",
        logArtifactId: "log-1",
      },
      { name: "lint", status: "failed" },
      { name: "build", status: "running" },
    ],
  };
}

describe("CardsStage empty state", () => {
  test("renders the quiet empty state without card chrome", () => {
    const html = renderToStaticMarkup(
      <CardsStage cards={[]} projects={PROJECTS} isMac={false} />,
    );

    expect(html).toContain(
      `data-stage-empty="">${getMessage("shell.stage.cards.empty")}</p>`,
    );
    expect(html).toContain('data-cards-stage=""');
    expect(html).not.toContain("card-host");
    expect(html).not.toContain("data-history-toggle");
  });

  test("keeps the History toggle when only past cards exist", () => {
    const historyCard = makeCard({
      id: "hist-1",
      title: "Closed card",
      status: CardStatus.Answered,
      answeredAt: "2026-12-16T12:00:00.000Z",
    });
    const html = renderToStaticMarkup(
      <CardsStage cards={[historyCard]} projects={PROJECTS} isMac={false} />,
    );

    expect(html).toContain(
      `data-stage-empty="">${getMessage("shell.stage.cards.empty")}</p>`,
    );
    expect(html).toContain("data-history-toggle");
    expect(html).toContain(getMessage("cards.history.show"));
    expect(html).not.toContain("Closed card");
  });
});

describe("CardsStage rail list without a data source", () => {
  test("lists open Cards as rail rows without opening a modal", () => {
    const cards: readonly CardSnapshot[] = [
      makeCard({
        id: "note-1",
        title: "Older note",
        author: CardAuthor.Drone,
        createdAt: "2026-12-15T09:00:00.000Z",
      }),
      makeCard({
        id: "dec-2",
        title: "Newer decision",
        createdAt: "2026-12-16T09:00:00.000Z",
        currentRevisionId: "rev-2",
        actions: [{ id: "act-ack", label: "Acknowledge" }],
      }),
      makeCard({
        id: "dec-1",
        title: "Older decision",
        projectId: "p1",
        createdAt: "2026-12-16T08:00:00.000Z",
        actions: [
          { id: "act-wait", label: "Keep waiting", default: true },
          {
            id: "act-retry",
            label: "Try again",
            danger: true,
            effect: { type: "retry_turn" },
          },
        ],
      }),
      makeCard({
        id: "hist-1",
        title: "Closed card",
        status: CardStatus.Answered,
        answeredAt: "2026-12-16T12:00:00.000Z",
        actions: [{ id: "hist-act", label: "Archived action" }],
      }),
      makeCard({
        id: "hist-2",
        title: "Withdrawn card",
        status: CardStatus.Withdrawn,
        withdrawnAt: "2026-12-16T13:00:00.000Z",
      }),
    ];

    const html = renderToStaticMarkup(
      <CardsStage cards={cards} projects={PROJECTS} isMac={false} />,
    );

    expect(html).toContain('data-cards-list=""');
    expect(html).toContain(
      `aria-label="${getMessage("cards.list.label")}"`,
    );
    const dec1Index = html.indexOf('data-card-id="dec-1"');
    const dec2Index = html.indexOf('data-card-id="dec-2"');
    const noteIndex = html.indexOf('data-card-id="note-1"');
    expect(dec1Index).toBeGreaterThan(-1);
    expect(dec2Index).toBeGreaterThan(dec1Index);
    expect(noteIndex).toBeGreaterThan(dec2Index);
    expect(html).not.toContain('data-card-id="hist-1"');
    expect(html).not.toContain('data-card-id="hist-2"');
    expect(html).toContain('data-rail-row=""');
    expect(html).not.toContain('data-detail-modal="card"');
    expect(html).not.toContain("card-host");
    expect(html).not.toContain("data-card-expand");
    expect(html).not.toContain("data-card-pager");
    expect(html).not.toContain("data-pager-prev");
    expect(html).not.toContain("data-pager-next");
    expect(html).not.toContain("data-pager-position");
    expect(html).not.toContain("data-card-action");
    expect(html).toContain('data-card-kind="decision"');
    expect(html).toContain(getMessage("cards.kind.decision"));
    expect(html).toContain(getMessage("cards.row.unread"));
    expect(html).toContain('data-rail-status="unread"');
    expect(html).toContain('data-rail-unread="true"');
    expect(html).toContain('class="rail-row-unread-dot"');
    expect(html).toContain("data-history-toggle");
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain(getMessage("cards.history.show"));
    expect(html).toContain("data-card-find-open");
    expect(html).toContain(getMessage("cards.find.open"));
    expect(html).toContain(
      '<span class="rail-row-title">Older decision</span>',
    );
  });

  test("derives the Note chip and read Open status from the Card", () => {
    const note = makeCard({
      id: "note-2",
      title: "A quiet note",
      author: CardAuthor.Drone,
      actions: [],
      readAt: "2026-12-16T11:00:00.000Z",
    });
    const html = renderToStaticMarkup(
      <CardsStage cards={[note]} projects={PROJECTS} isMac={false} />,
    );

    expect(html).toContain('data-card-kind="note"');
    expect(html).toContain(getMessage("cards.kind.note"));
    expect(html).not.toContain('data-card-kind="decision"');
    expect(html).toContain(getMessage("cards.status.open"));
    expect(html).toContain('data-rail-status="open"');
    expect(html).not.toContain('data-rail-unread="true"');
    expect(html).not.toContain("data-card-pager");
    expect(html).not.toContain("data-detail-modal");
  });

  test("renders history rows with Answered and Withdrawn status chips", () => {
    const cards: readonly CardSnapshot[] = [
      makeCard({
        id: "hist-1",
        title: "Closed card",
        status: CardStatus.Answered,
        answeredAt: "2026-12-16T12:00:00.000Z",
      }),
      makeCard({
        id: "hist-2",
        title: "Withdrawn card",
        status: CardStatus.Withdrawn,
        withdrawnAt: "2026-12-16T13:00:00.000Z",
      }),
    ];
    const html = renderToStaticMarkup(
      <CardsStage
        cards={cards}
        projects={PROJECTS}
        isMac={false}
        viewState={{
          historyMode: true,
          openSelectedId: null,
          historySelectedId: null,
          findOpen: false,
          findQuery: "",
          findIndex: 0,
        }}
      />,
    );

    expect(html).toContain('data-card-history="true"');
    expect(html).toContain(getMessage("cards.status.answered"));
    expect(html).toContain('data-rail-status="answered"');
    expect(html).toContain(getMessage("cards.status.withdrawn"));
    expect(html).toContain('data-rail-status="withdrawn"');
    expect(html).toMatch(
      /<button(?=[^>]*data-history-toggle="")(?=[^>]*aria-pressed="true")[^>]*>/,
    );
    expect(html).not.toContain("data-detail-modal");
  });
});

describe("CardsStage initial card selection", () => {
  test("opens a later open card matched by initialCardId in the detail modal", () => {
    const cards: readonly CardSnapshot[] = [
      makeCard({
        id: "open-1",
        title: "First open",
        createdAt: "2026-12-15T09:00:00.000Z",
      }),
      makeCard({
        id: "open-2",
        title: "Second open",
        createdAt: "2026-12-16T09:00:00.000Z",
      }),
    ];

    const html = renderToStaticMarkup(
      <CardsStage
        cards={cards}
        projects={PROJECTS}
        isMac={false}
        initialCardId="open-2"
      />,
    );

    expect(html).toContain('data-cards-list=""');
    expect(html).toMatch(
      /<button(?=[^>]*data-card-id="open-1")(?=[^>]*data-card-row="")[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-card-id="open-2")(?=[^>]*data-rail-current="true")[^>]*>/,
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('data-detail-modal="card"');
    expect(html).toContain('aria-labelledby="card-title-open-2"');
    expect(html).toContain(
      '<h2 id="card-title-open-2" class="card-title" data-card-title="">Second open</h2>',
    );
    expect(html).toContain(getMessage("cards.modal.close"));
    expect(html).toContain('data-detail-modal-close=""');
    expect(html).toContain('data-card-footer=""');
    expect(html).toContain("data-card-withdraw");
    expect(html).not.toContain("data-card-pager");
    expect(html).not.toContain("data-card-expand");
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain(getMessage("cards.history.show"));
  });

  test("opens a history card in History mode when matched by initialCardId", () => {
    const cards: readonly CardSnapshot[] = [
      makeCard({
        id: "open-1",
        title: "Open card",
        createdAt: "2026-12-16T09:00:00.000Z",
      }),
      makeCard({
        id: "hist-2",
        title: "Closed target",
        status: CardStatus.Answered,
        answeredAt: "2026-12-16T12:00:00.000Z",
      }),
    ];

    const html = renderToStaticMarkup(
      <CardsStage
        cards={cards}
        projects={PROJECTS}
        isMac={false}
        initialCardId="hist-2"
      />,
    );

    expect(html).not.toContain('data-card-id="open-1"');
    expect(html).toContain('data-card-id="hist-2"');
    expect(html).toContain('data-card-history="true"');
    expect(html).toContain(
      '<h2 id="card-title-hist-2" class="card-title" data-card-title="">Closed target</h2>',
    );
    expect(html).toContain('aria-labelledby="card-title-hist-2"');
    expect(html).not.toContain('data-detail-modal-footer=""');
    expect(html).not.toContain('data-card-footer=""');
    expect(html).not.toContain("data-card-action");
    expect(html).not.toContain("data-card-withdraw");
    expect(html).toMatch(
      /<button(?=[^>]*data-history-toggle="")(?=[^>]*aria-pressed="true")[^>]*>/,
    );
    expect(html).toContain(getMessage("cards.history.hide"));
  });

  test("accepts initialCardRequestId alongside initialCardId on initial render", () => {
    const cards: readonly CardSnapshot[] = [
      makeCard({
        id: "open-1",
        title: "First open",
        createdAt: "2026-12-15T09:00:00.000Z",
      }),
      makeCard({
        id: "open-2",
        title: "Second open",
        createdAt: "2026-12-16T09:00:00.000Z",
      }),
    ];

    const html = renderToStaticMarkup(
      <CardsStage
        cards={cards}
        projects={PROJECTS}
        isMac={false}
        initialCardId="open-2"
        initialCardRequestId={1}
      />,
    );

    expect(html).toContain('data-card-id="open-1"');
    expect(html).toContain('aria-labelledby="card-title-open-2"');
    expect(html).toContain(
      '<h2 id="card-title-open-2" class="card-title" data-card-title="">Second open</h2>',
    );
  });
});

describe("CardsStage controlled view state", () => {
  const cards: readonly CardSnapshot[] = [
    makeCard({
      id: "open-1",
      title: "First open",
      createdAt: "2026-12-15T09:00:00.000Z",
    }),
    makeCard({
      id: "open-2",
      title: "Second open",
      createdAt: "2026-12-16T09:00:00.000Z",
    }),
    makeCard({
      id: "hist-1",
      title: "Closed card",
      status: CardStatus.Answered,
      answeredAt: "2026-12-16T12:00:00.000Z",
    }),
  ];

  const historyCards: readonly CardSnapshot[] = [
    makeCard({
      id: "hist-1",
      title: "Closed card",
      status: CardStatus.Answered,
      answeredAt: "2026-12-16T12:00:00.000Z",
    }),
    makeCard({
      id: "hist-2",
      title: "Withdrawn card",
      status: CardStatus.Withdrawn,
      withdrawnAt: "2026-12-16T13:00:00.000Z",
    }),
  ];

  test("renders the controlled open selection without initialCardId", () => {
    const html = renderToStaticMarkup(
      <CardsStage
        cards={cards}
        projects={PROJECTS}
        isMac={false}
        viewState={{
          historyMode: false,
          openSelectedId: "open-2",
          historySelectedId: "hist-1",
          findOpen: false,
          findQuery: "",
          findIndex: 0,
        }}
      />,
    );

    expect(html).toMatch(
      /<button(?=[^>]*data-card-id="open-1")(?=[^>]*data-card-row="")[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-card-id="open-2")(?=[^>]*data-rail-current="true")[^>]*>/,
    );
    expect(html).not.toContain('data-card-id="hist-1"');
    expect(html).toContain('aria-labelledby="card-title-open-2"');
    expect(html).toContain(
      '<h2 id="card-title-open-2" class="card-title" data-card-title="">Second open</h2>',
    );
    expect(html).toContain('data-card-footer=""');
    expect(html).toContain("data-card-withdraw");
    expect(html).not.toContain("data-card-pager");
  });

  test("renders the controlled history selection and history mode without initialCardId", () => {
    const html = renderToStaticMarkup(
      <CardsStage
        cards={cards}
        projects={PROJECTS}
        isMac={false}
        viewState={{
          historyMode: true,
          openSelectedId: "open-2",
          historySelectedId: "hist-1",
          findOpen: false,
          findQuery: "",
          findIndex: 0,
        }}
      />,
    );

    expect(html).toContain('data-card-id="hist-1"');
    expect(html).toContain('data-card-history="true"');
    expect(html).not.toContain('data-card-id="open-1"');
    expect(html).not.toContain('data-card-id="open-2"');
    expect(html).toContain('aria-labelledby="card-title-hist-1"');
    expect(html).toContain(
      '<h2 id="card-title-hist-1" class="card-title" data-card-title="">Closed card</h2>',
    );
    expect(html).not.toContain('data-detail-modal-footer=""');
    expect(html).not.toContain('data-card-footer=""');
    expect(html).not.toContain("data-card-action");
    expect(html).toMatch(
      /<button(?=[^>]*data-history-toggle="")(?=[^>]*aria-pressed="true")[^>]*>/,
    );
    expect(html).toContain(getMessage("cards.history.hide"));
  });

  test("does not let initialCardId override the controlled selection", () => {
    const html = renderToStaticMarkup(
      <CardsStage
        cards={cards}
        projects={PROJECTS}
        isMac={false}
        initialCardId="open-2"
        viewState={{
          historyMode: false,
          openSelectedId: "open-1",
          historySelectedId: null,
          findOpen: false,
          findQuery: "",
          findIndex: 0,
        }}
      />,
    );

    expect(html).toContain('aria-labelledby="card-title-open-1"');
    expect(html).not.toContain('aria-labelledby="card-title-open-2"');
    expect(html).toMatch(
      /<button(?=[^>]*data-card-id="open-1")(?=[^>]*data-rail-current="true")[^>]*>/,
    );
  });

  test("renders controlled find state filtered by title with clamped count", () => {
    const html = renderToStaticMarkup(
      <CardsStage
        cards={cards}
        projects={PROJECTS}
        isMac={false}
        viewState={{
          historyMode: false,
          openSelectedId: "open-1",
          historySelectedId: null,
          findOpen: true,
          findQuery: "Second",
          findIndex: 5,
        }}
      />,
    );

    expect(html).toContain('data-card-find=""');
    const searchTag = html.match(
      /<div(?=[^>]*role="search")[^>]*>/,
    )?.[0];
    expect(searchTag).toBeDefined();
    expect(searchTag).toContain(
      `aria-label="${getMessage("cards.find.label")}"`,
    );
    const inputTag = html.match(
      /<input(?=[^>]*data-card-find-input="")[^>]*>/,
    )?.[0];
    expect(inputTag).toBeDefined();
    expect(inputTag).toContain('value="Second"');
    expect(inputTag).toContain(
      `placeholder="${getMessage("cards.find.placeholder")}"`,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-card-id="open-2")(?=[^>]*data-find-current="")[^>]*>/,
    );
    expect(html).not.toMatch(
      /<button(?=[^>]*data-card-row="")(?=[^>]*data-card-id="open-1")[^>]*>/,
    );
    expect(html).toContain(
      formatMessage("cards.find.count", { current: 1, total: 1 }),
    );
  });

  test("renders the selected open rail row as current with the detail modal open", () => {
    const html = renderToStaticMarkup(
      <CardsStage
        cards={cards}
        projects={PROJECTS}
        isMac={false}
        viewState={{
          historyMode: false,
          openSelectedId: "open-2",
          historySelectedId: null,
          findOpen: false,
          findQuery: "",
          findIndex: 0,
        }}
      />,
    );

    expect(html).toMatch(
      /<button(?=[^>]*data-card-id="open-2")(?=[^>]*aria-current="true")[^>]*>/,
    );
    expect(html).toContain('data-detail-modal="card"');
    expect(html).toContain('aria-labelledby="card-title-open-2"');
    expect(html).toContain(
      '<h2 id="card-title-open-2" class="card-title" data-card-title="">Second open</h2>',
    );
  });

  test("renders the selected history rail row and modal without unread markers", () => {
    const html = renderToStaticMarkup(
      <CardsStage
        cards={historyCards}
        projects={PROJECTS}
        isMac={false}
        viewState={{
          historyMode: true,
          openSelectedId: null,
          historySelectedId: "hist-1",
          findOpen: false,
          findQuery: "",
          findIndex: 0,
        }}
      />,
    );

    expect(html).toMatch(
      /<button(?=[^>]*data-card-id="hist-1")(?=[^>]*aria-current="true")(?=[^>]*data-card-history="true")[^>]*>/,
    );
    expect(html).toContain('data-detail-modal="card"');
    expect(html).toContain('aria-labelledby="card-title-hist-1"');
    expect(html).toContain(getMessage("cards.status.answered"));
    expect(html).toContain('data-rail-status="answered"');
    expect(html).toContain(getMessage("cards.status.withdrawn"));
    expect(html).toContain('data-rail-status="withdrawn"');
    expect(html).not.toContain("data-rail-unread");
    expect(html).not.toContain('data-rail-status="unread"');
  });

  test("filters history rows with controlled find query and clamped index", () => {
    const html = renderToStaticMarkup(
      <CardsStage
        cards={historyCards}
        projects={PROJECTS}
        isMac={false}
        viewState={{
          historyMode: true,
          openSelectedId: null,
          historySelectedId: null,
          findOpen: true,
          findQuery: "Closed",
          findIndex: 5,
        }}
      />,
    );

    expect(html).toMatch(
      /<button(?=[^>]*data-card-id="hist-1")(?=[^>]*data-find-current="")[^>]*>/,
    );
    expect(html).not.toMatch(
      /<button(?=[^>]*data-card-id="hist-2")[^>]*>/,
    );
    expect(html).toContain(
      formatMessage("cards.find.count", { current: 1, total: 1 }),
    );
  });

  test("filters rail rows by metadata and reports no matches", () => {
    const metaCards: readonly CardSnapshot[] = [
      makeCard({
        id: "meta-1",
        title: "Parser card",
        author: CardAuthor.Mind,
        createdAt: "2026-12-15T09:00:00.000Z",
      }),
      makeCard({
        id: "meta-2",
        title: "Other card",
        author: CardAuthor.Drone,
        createdAt: "2026-12-16T09:00:00.000Z",
      }),
    ];
    const matched = renderToStaticMarkup(
      <CardsStage
        cards={metaCards}
        projects={PROJECTS}
        isMac={false}
        viewState={{
          historyMode: false,
          openSelectedId: null,
          historySelectedId: null,
          findOpen: true,
          findQuery: getMessage("speakers.mind"),
          findIndex: 0,
        }}
      />,
    );
    expect(matched).toMatch(
      /<button(?=[^>]*data-card-id="meta-1")(?=[^>]*data-find-current="")[^>]*>/,
    );
    expect(matched).not.toMatch(
      /<button(?=[^>]*data-card-row="")(?=[^>]*data-card-id="meta-2")[^>]*>/,
    );

    const missing = renderToStaticMarkup(
      <CardsStage
        cards={metaCards}
        projects={PROJECTS}
        isMac={false}
        viewState={{
          historyMode: false,
          openSelectedId: null,
          historySelectedId: null,
          findOpen: true,
          findQuery: "zzz",
          findIndex: 0,
        }}
      />,
    );
    expect(missing).toContain(getMessage("cards.find.none"));
    expect(missing).not.toContain('data-rail-row=""');
  });

  test("renders empty-query find count without filtering rows", () => {
    const html = renderToStaticMarkup(
      <CardsStage
        cards={cards}
        projects={PROJECTS}
        isMac={false}
        viewState={{
          historyMode: false,
          openSelectedId: null,
          historySelectedId: null,
          findOpen: true,
          findQuery: "",
          findIndex: 0,
        }}
      />,
    );

    expect(html).toContain(
      formatMessage("cards.find.count", { current: 0, total: 0 }),
    );
    expect(html).not.toContain('data-find-current=""');
    expect(html).toMatch(
      /<button(?=[^>]*data-card-id="open-1")(?=[^>]*data-card-row="")[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-card-id="open-2")(?=[^>]*data-card-row="")[^>]*>/,
    );
  });

  test("computes selection, close, and find patches", () => {
    expect(cardsHistoryTogglePatch({ historyMode: false })).toEqual({
      historyMode: true,
    });
    expect(cardsHistoryTogglePatch({ historyMode: true })).toEqual({
      historyMode: false,
    });
    expect(cardsSelectionPatch(false, "open-2")).toEqual({
      openSelectedId: "open-2",
    });
    expect(cardsSelectionPatch(true, "hist-1")).toEqual({
      historySelectedId: "hist-1",
    });
    expect(cardsSelectionPatch(false, null)).toEqual({
      openSelectedId: null,
    });
    expect(cardsSelectionPatch(true, null)).toEqual({
      historySelectedId: null,
    });
    expect(cardsCloseSelectionPatch(false)).toEqual({
      openSelectedId: null,
    });
    expect(cardsCloseSelectionPatch(true)).toEqual({
      historySelectedId: null,
    });
    expect(cardsFindQueryPatch("beta")).toEqual({
      findQuery: "beta",
      findIndex: 0,
    });
    expect(cardsFindStepIndex(0, 3, 1)).toBe(1);
    expect(cardsFindStepIndex(2, 3, 1)).toBe(0);
    expect(cardsFindStepIndex(0, 3, -1)).toBe(2);
    expect(cardsFindStepIndex(7, 3, -1)).toBe(1);
    expect(cardsFindStepIndex(1, 0, 1)).toBe(0);
  });

  test("resolves bracket key selection for open-like and history-like lists", () => {
    const openIds = ["open-1", "open-2", "open-3"];
    expect(cardsBracketKeySelection(openIds, null, 1)).toBe("open-1");
    expect(cardsBracketKeySelection(openIds, null, -1)).toBe("open-3");
    expect(cardsBracketKeySelection(openIds, "open-1", 1)).toBe("open-2");
    expect(cardsBracketKeySelection(openIds, "open-2", -1)).toBe("open-1");
    expect(cardsBracketKeySelection(openIds, "open-3", 1)).toBeNull();
    expect(cardsBracketKeySelection(openIds, "open-1", -1)).toBeNull();

    const historyIds = ["hist-1", "hist-2"];
    expect(cardsBracketKeySelection(historyIds, null, 1)).toBe("hist-1");
    expect(cardsBracketKeySelection(historyIds, null, -1)).toBe("hist-2");
    expect(cardsBracketKeySelection(historyIds, "hist-1", 1)).toBe("hist-2");
    expect(cardsBracketKeySelection(historyIds, "hist-2", -1)).toBe("hist-1");
    expect(cardsBracketKeySelection(historyIds, "hist-2", 1)).toBeNull();
    expect(cardsBracketKeySelection(historyIds, "hist-1", -1)).toBeNull();

    expect(cardsBracketKeySelection([], null, 1)).toBeNull();
    expect(cardsBracketKeySelection([], "open-1", -1)).toBeNull();
    expect(cardsBracketKeySelection(["only"], null, 1)).toBe("only");
    expect(cardsBracketKeySelection(["only"], null, -1)).toBe("only");
    expect(cardsBracketKeySelection(["only"], "only", 1)).toBeNull();
    expect(cardsBracketKeySelection(["only"], "only", -1)).toBeNull();
  });

  test("reconciles conflicting invalid selection with neighbor preservation", () => {
    const html = renderToStaticMarkup(
      <CardsStage
        cards={cards}
        projects={PROJECTS}
        isMac={false}
        viewState={{
          historyMode: false,
          openSelectedId: "missing",
          historySelectedId: null,
          findOpen: false,
          findQuery: "",
          findIndex: 0,
        }}
      />,
    );

    expect(html).not.toContain('data-detail-modal="card"');
    expect(html).not.toContain("card-host");
    expect(html).toMatch(
      /<button(?=[^>]*data-card-id="open-1")(?=[^>]*data-card-row="")[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-card-id="open-2")(?=[^>]*data-card-row="")[^>]*>/,
    );
    expect(
      reconcileCardsViewSelectionPatch(
        "missing",
        "openSelectedId",
        ["open-1", "open-2"],
        ["open-1", "open-2"],
      ),
    ).toEqual({ openSelectedId: "open-1" });
    expect(
      reconcileCardsViewSelectionPatch(
        "open-2",
        "openSelectedId",
        ["open-1", "open-2"],
        ["open-1", "open-2"],
      ),
    ).toBeNull();
    expect(
      reconcileCardsViewSelectionPatch(
        "open-2",
        "openSelectedId",
        ["open-1", "open-2"],
        ["open-1", "open-3"],
      ),
    ).toEqual({ openSelectedId: "open-3" });
    expect(
      reconcileCardsViewSelectionPatch(
        "hist-1",
        "historySelectedId",
        ["hist-1"],
        [],
      ),
    ).toEqual({ historySelectedId: null });
  });
});

describe("CardHostChrome evidence rendering", () => {
  test("renders evidence rows, checks, pictures, links, and version", () => {
    const card = makeCard({
      id: "dec-1",
      title: "Parser decision",
      projectId: "p1",
      actions: [{ id: "act-ok", label: "Approve", default: true }],
    });
    const html = renderToStaticMarkup(
      <CardHostChrome
        onClose={() => {}}
        card={card}
        kind="decision"
        revisionId="rev-1"
        evidence={makeEvidence()}
        revision={makeRevision()}
        messages={[]}
        projects={PROJECTS}
        historyMode={false}
        artifactUrls={{
          "pic-before": "blob:before",
          "pic-after": "blob:after",
        }}
      />,
    );

    expect(html).toContain('data-detail-modal="card"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="card-title-dec-1"');
    expect(html).toContain(getMessage("cards.modal.close"));
    expect(html).not.toContain("data-card-pager");
    const titleIndex = html.indexOf(
      '<h2 id="card-title-dec-1" class="card-title"',
    );
    const sectionIndex = html.indexOf('<h3 class="card-section-heading">');
    const subheadingIndex = html.indexOf('<h3 class="card-subheading">');
    expect(titleIndex).toBeGreaterThan(-1);
    expect(sectionIndex).toBeGreaterThan(titleIndex);
    expect(subheadingIndex).toBeGreaterThan(sectionIndex);
    expect(html).not.toContain("<h4");
    expect(html).not.toMatch(/<h[156][\s>]/);
    expect(html).toContain(getMessage("cards.evidence.heading"));
    for (const messageId of [
      "cards.evidence.whatChanged",
      "cards.evidence.verified",
      "cards.evidence.risk",
      "cards.evidence.notDone",
    ] as const) {
      expect(html).toContain(getMessage(messageId));
    }
    expect(html).toContain("Updated the parser");
    expect(html).toContain("Ran the parser checks");
    expect(html).toContain("Low risk");
    expect(html).toContain("Docs not updated");

    expect(html).toContain(getMessage("cards.checks.heading"));
    expect(html).toContain('data-check-status="passed"');
    expect(html).toContain('data-check-status="failed"');
    expect(html).toContain('data-check-status="running"');
    expect(html).toContain(getMessage("cards.checks.status.passed"));
    expect(html).toContain(getMessage("cards.checks.status.failed"));
    expect(html).toContain(getMessage("cards.checks.status.running"));
    expect(html).toContain("12 tests");

    expect(html).toContain("data-picture=\"before\"");
    expect(html).toContain("data-picture=\"after\"");
    expect(html).toContain('alt="Before image"');
    expect(html).toContain('alt="After image"');
    expect(html).toContain('src="blob:before"');
    expect(html).toContain('src="blob:after"');
    expect(html).toContain("Before caption");
    expect(html).toContain("After caption");
    expect(html.match(/data-picture-new/g)?.length).toBe(1);
    expect(html).toContain(getMessage("cards.evidence.new"));

    expect(html).toContain('data-artifact-open="log-1"');
    expect(html).toContain('data-artifact-open="pic-before"');
    expect(html).toContain('data-artifact-open="pic-after"');
    expect(html).toContain(getMessage("cards.checks.openLog"));

    expect(html).toContain('data-external-link="https://example.com/guide"');
    expect(html).not.toContain('data-external-link="javascript:alert(1)"');
    expect(html.match(/data-external-link=/g)?.length).toBe(1);

    expect(html).toContain(
      formatMessage("cards.body.version", { number: 4 }),
    );
    expect(html).toContain("data-card-frame");
    expect(html).toContain('data-frame-surface="cover"');
    expect(html).not.toContain("Body text with https://example.com/guide");
    expect(html).not.toContain("data-card-expand");
    expect(html).not.toContain("data-expanded-body");
    expect(html).not.toContain("data-card-find");
    expect(html).toContain('data-card-id="dec-1"');
    expect(html).toContain('data-card-footer=""');
    expect(html).toContain('data-card-action="act-ok"');
  });
});

describe("CardHostChrome replies and history", () => {
  test("renders Replies sorted by time and the inline reply field", () => {
    const card = makeCard({
      id: "dec-1",
      title: "Discussion card",
      actions: [{ id: "act-ok", label: "Approve" }],
    });
    const messages: readonly CardMessage[] = [
      {
        id: "m2",
        cardId: "dec-1",
        author: "citizen",
        body: "Later reply",
        createdAt: "2026-12-16T12:00:00.000Z",
      },
      {
        id: "m1",
        cardId: "dec-1",
        author: CardAuthor.Mind,
        body: "Earlier question",
        createdAt: "2026-12-16T11:00:00.000Z",
      },
    ];
    const html = renderToStaticMarkup(
      <CardHostChrome
        onClose={() => {}}
        card={card}
        messages={messages}
        replyDraft=""
        projects={PROJECTS}
      />,
    );

    expect(html).toContain(getMessage("cards.replies.heading"));
    expect(html).toContain('data-reply-list=""');
    expect(html).toContain('data-reply-message="m2"');
    expect(html).toContain('data-reply-message="m1"');
    expect(html).toContain("Earlier question");
    expect(html).toContain("Later reply");
    expect(html).toContain(getMessage("speakers.mind"));
    expect(html).toContain(getMessage("speakers.citizen"));
    expect(html.indexOf("Earlier question")).toBeLessThan(
      html.indexOf("Later reply"),
    );
    const laterCreatedAt = "2026-12-16T12:00:00.000Z";
    expect(html).toContain(`dateTime="${laterCreatedAt}"`);
    expect(html).toContain(formatReplyTimestamp(laterCreatedAt)!);
    expect(html).toContain("data-reply-input");
    expect(html).toContain(getMessage("cards.replies.placeholder"));
    expect(html).toMatch(
      /<button(?=[^>]*data-reply-submit="")(?=[^>]*disabled="")[^>]*>/,
    );
    expect(html).not.toContain('data-card-status="answered"');
  });

  test("omits reply time when the timestamp is invalid", () => {
    const card = makeCard({ id: "dec-bad", title: "Bad timestamp" });
    const messages: readonly CardMessage[] = [
      {
        id: "m1",
        cardId: "dec-bad",
        author: "citizen",
        body: "Undated reply",
        createdAt: "not-a-date",
      },
    ];
    const html = renderToStaticMarkup(
      <CardHostChrome
        onClose={() => {}}
        card={card}
        messages={messages}
        replyDraft=""
        projects={PROJECTS}
      />,
    );

    expect(html).toContain("Undated reply");
    expect(html).not.toContain('class="card-reply-time"');
    expect(html).not.toContain("not-a-date");
  });

  test("history closed cards show status, version, evidence, and thread without active actions", () => {
    const card = makeCard({
      id: "hist-1",
      title: "Closed card",
      status: CardStatus.Answered,
      answeredAt: "2026-12-16T12:00:00.000Z",
      actions: [{ id: "archived-act", label: "Archived action" }],
    });
    const messages: readonly CardMessage[] = [
      {
        id: "m1",
        cardId: "hist-1",
        author: CardAuthor.Host,
        body: "Closed thread reply",
        createdAt: "2026-12-16T12:05:00.000Z",
      },
    ];
    const html = renderToStaticMarkup(
      <CardHostChrome
        onClose={() => {}}
        card={card}
        historyMode={true}
        revisionId="rev-1"
        evidence={makeEvidence()}
        revision={makeRevision({ cardId: "hist-1" })}
        messages={messages}
        projects={PROJECTS}
      />,
    );

    expect(html).toContain('data-detail-modal="card"');
    expect(html).toContain('data-card-history="true"');
    expect(html).toContain('aria-labelledby="card-title-hist-1"');
    expect(html).toContain(getMessage("cards.status.answered"));
    expect(html).toContain('data-card-status="answered"');
    expect(html).toContain(
      formatMessage("cards.body.version", { number: 4 }),
    );
    expect(html).toContain("Updated the parser");
    expect(html).toContain("Closed thread reply");
    expect(html).toContain(getMessage("speakers.host"));
    expect(html).not.toContain('data-detail-modal-footer=""');
    expect(html).not.toContain('data-card-footer=""');
    expect(html).not.toContain("data-card-action");
    expect(html).not.toContain("Archived action");
    expect(html).not.toContain("data-card-withdraw");
    expect(html).not.toContain(getMessage("cards.action.withdraw"));
  });

  test("withdrawn history cards show the Withdrawn status", () => {
    const card = makeCard({
      id: "hist-2",
      title: "Withdrawn card",
      status: CardStatus.Withdrawn,
      withdrawnAt: "2026-12-16T13:00:00.000Z",
    });
    const html = renderToStaticMarkup(
      <CardHostChrome card={card} historyMode={true} onClose={() => {}} />,
    );

    expect(html).toContain('data-card-status="withdrawn"');
    expect(html).toContain(getMessage("cards.status.withdrawn"));
    expect(html).not.toContain('data-detail-modal-footer=""');
    expect(html).not.toContain("data-card-action");
    expect(html).not.toContain("data-card-withdraw");
  });
});

describe("stale rendered revision refusal", () => {
  test("resolveActionRevisionId prefers the displayed revision and falls back to current", () => {
    const card = makeCard({
      id: "dec-1",
      title: "Revision card",
      currentRevisionId: "rev-2",
    });

    expect(resolveActionRevisionId(card, null)).toBe("rev-2");
    expect(
      resolveActionRevisionId(card, { revisionId: "rev-1" }),
    ).toBe("rev-1");
  });

  test("an old displayed revision refuses answer and withdraw as stale", () => {
    const card = makeCard({
      id: "dec-1",
      title: "Revision card",
      currentRevisionId: "rev-2",
      actions: [{ id: "act-ok", label: "Approve" }],
    });
    const renderedRevisionId = resolveActionRevisionId(card, {
      revisionId: "rev-1",
    });

    expect(
      planCardAction({
        card,
        renderedRevisionId,
        actionId: "act-ok",
      }),
    ).toEqual({ kind: "refused", reason: "stale_revision" });
    expect(
      planCardWithdraw({
        card,
        renderedRevisionId,
      }),
    ).toEqual({ kind: "refused", reason: "stale_revision" });
  });

  test("stale refusal copy renders in an alert", () => {
    const card = makeCard({
      id: "dec-1",
      title: "Revision card",
      currentRevisionId: "rev-2",
      actions: [{ id: "act-ok", label: "Approve" }],
    });
    const html = renderToStaticMarkup(
      <CardHostChrome
        onClose={() => {}}
        card={card}
        revisionId="rev-1"
        refusalReason="stale_revision"
      />,
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('data-action-refusal="stale_revision"');
    expect(html).toContain(getMessage("cards.action.stale"));
    expect(html).toContain('data-detail-modal-footer=""');
    expect(html).toContain('data-card-footer=""');
  });
});

describe("CardHostChrome modal detail", () => {
  test("renders the Card in a labelled DetailModal with a cover body frame", () => {
    const card = makeCard({ id: "dec-1", title: "Searchable card" });
    const body = "alpha beta gamma beta";
    const html = renderToStaticMarkup(
      <CardHostChrome
        onClose={() => {}}
        card={card}
        revision={makeRevision({ body })}
      />,
    );

    expect(html).toContain('data-detail-modal="card"');
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="card-title-dec-1"');
    expect(html).toContain(
      '<h2 id="card-title-dec-1" class="card-title" data-card-title="">Searchable card</h2>',
    );
    expect(html).toContain(getMessage("cards.modal.close"));
    expect(html).toContain('data-detail-modal-close=""');
    expect(html).not.toContain("data-card-pager");
    expect(html).not.toContain("data-card-expand");
    expect(html).not.toContain("data-expanded-body");
    expect(html).not.toContain("data-card-find");
    expect(html).not.toContain("data-find-count");
    expect(html).not.toContain('class="card-find-match"');
    expect(html).not.toContain("data-find-current");
    expect(html).not.toContain(body);

    const bodyStart = html.indexOf('data-card-body=""');
    expect(bodyStart).toBeGreaterThan(-1);
    const bodySection = html.slice(
      bodyStart,
      html.indexOf("</section>", bodyStart),
    );
    expect(bodySection).toContain("data-card-frame");
    expect(bodySection).toContain('data-frame-surface="cover"');
    expect(bodySection).toContain(getMessage("cards.body.frameTitle"));
    expect(bodySection).not.toContain(body);
  });

  test("pins the open card decision footer in the DetailModal footer", () => {
    const card = makeCard({
      id: "dec-1",
      title: "Footer card",
      actions: [
        { id: "act-approve", label: "Approve", default: true },
        {
          id: "act-retry",
          label: "Retry turn",
          danger: true,
          effect: { type: "retry_turn" },
        },
      ],
    });
    const html = renderToStaticMarkup(
      <CardHostChrome
        onClose={() => {}}
        card={card}
        revision={makeRevision()}
        onAction={() => {}}
        onWithdraw={() => {}}
      />,
    );

    const modalFooterStart = html.indexOf('data-detail-modal-footer=""');
    expect(modalFooterStart).toBeGreaterThan(-1);
    expect(html).toContain(
      '<footer class="card-footer" data-card-footer="">',
    );
    const footerStart = html.indexOf(
      '<footer class="card-footer" data-card-footer="">',
    );
    expect(footerStart).toBeGreaterThan(modalFooterStart);
    const footerInner = html.slice(
      html.indexOf(">", footerStart) + 1,
      html.indexOf("</footer>", footerStart),
    );
    expect(footerInner).toContain('data-card-action="act-approve"');
    expect(footerInner).toContain('data-action-effect="reply"');
    expect(footerInner).toContain("Approve");
    expect(footerInner).toContain('data-card-action="act-retry"');
    expect(footerInner).toContain('data-action-effect="retry_turn"');
    expect(footerInner).toContain("Retry turn");
    expect(footerInner).toContain('data-card-withdraw=""');
    expect(footerInner).toContain(getMessage("cards.action.withdraw"));
    expect(html.match(/data-card-footer=""/g)?.length).toBe(1);
    expect(html).not.toContain("data-expanded-footer");
  });

  test("renders refusal and action errors in the modal footer", () => {
    const card = makeCard({
      id: "dec-1",
      title: "Refused card",
      actions: [{ id: "act-ok", label: "Approve" }],
    });

    const staleHtml = renderToStaticMarkup(
      <CardHostChrome
        onClose={() => {}}
        card={card}
        revision={makeRevision()}
        refusalReason="stale_revision"
      />,
    );
    const staleStart = staleHtml.indexOf('data-detail-modal-footer=""');
    expect(staleStart).toBeGreaterThan(-1);
    const staleFooterStart = staleHtml.indexOf("<footer", staleStart);
    expect(staleFooterStart).toBeGreaterThan(staleStart);
    const staleFooter = staleHtml.slice(
      staleFooterStart,
      staleHtml.indexOf("</footer>", staleFooterStart),
    );
    expect(staleFooter).toContain('role="alert"');
    expect(staleFooter).toContain('data-action-refusal="stale_revision"');
    expect(staleFooter).toContain(getMessage("cards.action.stale"));

    const genericRefusalHtml = renderToStaticMarkup(
      <CardHostChrome
        onClose={() => {}}
        card={card}
        revision={makeRevision()}
        refusalReason="action_missing"
      />,
    );
    const genericStart = genericRefusalHtml.indexOf(
      'data-detail-modal-footer=""',
    );
    const genericFooterStart = genericRefusalHtml.indexOf(
      "<footer",
      genericStart,
    );
    expect(genericFooterStart).toBeGreaterThan(genericStart);
    const genericFooter = genericRefusalHtml.slice(
      genericFooterStart,
      genericRefusalHtml.indexOf("</footer>", genericFooterStart),
    );
    expect(genericFooter).toContain(
      'data-action-refusal="action_missing"',
    );
    expect(genericFooter).toContain(getMessage("cards.action.error"));

    const errorHtml = renderToStaticMarkup(
      <CardHostChrome
        onClose={() => {}}
        card={card}
        revision={makeRevision()}
        actionError="Action failed"
      />,
    );
    const errorStart = errorHtml.indexOf('data-detail-modal-footer=""');
    const errorFooterStart = errorHtml.indexOf("<footer", errorStart);
    expect(errorFooterStart).toBeGreaterThan(errorStart);
    const errorFooter = errorHtml.slice(
      errorFooterStart,
      errorHtml.indexOf("</footer>", errorFooterStart),
    );
    expect(errorFooter).toContain('role="alert"');
    expect(errorFooter).toContain('data-action-error=""');
    expect(errorFooter).toContain("Action failed");
    expect(errorFooter).not.toContain("data-action-refusal");
  });

  test("omits the pinned footer in the modal for non-open cards", () => {
    const scenarios = [
      {
        card: makeCard({
          id: "answered-1",
          title: "Answered card",
          status: CardStatus.Answered,
          answeredAt: "2026-12-16T12:00:00.000Z",
          actions: [{ id: "archived-act", label: "Archived action" }],
        }),
        historyMode: false,
      },
      {
        card: makeCard({
          id: "withdrawn-1",
          title: "Withdrawn card",
          status: CardStatus.Withdrawn,
          withdrawnAt: "2026-12-16T13:00:00.000Z",
          actions: [{ id: "archived-act", label: "Archived action" }],
        }),
        historyMode: false,
      },
      {
        card: makeCard({
          id: "history-open-1",
          title: "History open card",
          status: CardStatus.Open,
          actions: [{ id: "archived-act", label: "Archived action" }],
        }),
        historyMode: true,
      },
    ];

    for (const { card, historyMode } of scenarios) {
      const html = renderToStaticMarkup(
        <CardHostChrome
          onClose={() => {}}
          card={card}
          revision={makeRevision({ cardId: card.id })}
          historyMode={historyMode}
        />,
      );

      expect(html).toContain('data-detail-modal="card"');
      expect(html).not.toContain('data-detail-modal-footer=""');
      expect(html).not.toContain('data-card-footer=""');
      expect(html).not.toContain("data-card-action");
      expect(html).not.toContain("data-card-withdraw");
      expect(html).not.toContain('class="card-withdraw"');
    }
  });

  test("does not render find marks or find controls inside the Card modal", () => {
    const card = makeCard({
      id: "dec-1",
      title: "Alpha parser decision",
      projectId: "p1",
    });
    const html = renderToStaticMarkup(
      <CardHostChrome
        onClose={() => {}}
        card={card}
        evidence={makeEvidence()}
        revision={makeRevision({ body: "Body without the term" })}
        messages={[]}
        projects={PROJECTS}
      />,
    );

    expect(html).not.toContain('class="card-find-match"');
    expect(html).not.toContain("data-find-current");
    expect(html).not.toContain("data-card-find");
    expect(html).not.toContain("data-find-count");
    expect(html).not.toContain(getMessage("cards.find.none"));
    expect(html).toContain("Alpha parser decision");
    expect(html).toContain("Updated the parser");
  });

  test("does not render the withdraw confirmation dialog by default", () => {
    const card = makeCard({ id: "dec-1", title: "Withdrawable card" });
    const html = renderToStaticMarkup(
      <CardHostChrome card={card} revisionId="rev-1" onClose={() => {}} />,
    );

    expect(html).toContain("data-card-withdraw");
    expect(html).not.toContain('data-withdraw-confirm-dialog=""');
    expect(html).not.toContain('data-withdraw-cancel=""');
    expect(html).not.toContain('data-withdraw-confirm=""');
    expect(html).not.toContain(
      getMessage("cards.action.withdrawConfirmTitle"),
    );
    expect(html).not.toContain(getMessage("cards.action.withdrawConfirmBody"));
  });

  test("orders header, scrolling content, and pinned footer in the host frame", () => {
    const card = makeCard({
      id: "dec-1",
      title: "Parser decision",
      actions: [{ id: "act-ok", label: "Approve" }],
    });
    const html = renderToStaticMarkup(
      <CardHostChrome
        onClose={() => {}}
        card={card}
        kind="decision"
        revisionId="rev-1"
        evidence={makeEvidence()}
        revision={makeRevision()}
        messages={[]}
        projects={PROJECTS}
        historyMode={false}
      />,
    );

    const headerIndex = html.indexOf('<header class="card-header">');
    const scrollIndex = html.indexOf('data-card-content-scroll=""');
    const bodyIndex = html.indexOf('data-card-body=""');
    const evidenceIndex = html.indexOf('data-card-evidence=""');
    const checksIndex = html.indexOf('data-card-checks=""');
    const repliesIndex = html.indexOf('data-card-replies=""');
    const articleEndIndex = html.indexOf("</article>");
    const modalFooterIndex = html.indexOf('data-detail-modal-footer=""');
    const footerIndex = html.indexOf(
      '<footer class="card-footer" data-card-footer="">',
    );

    expect(headerIndex).toBeGreaterThan(-1);
    expect(scrollIndex).toBeGreaterThan(headerIndex);
    expect(bodyIndex).toBeGreaterThan(scrollIndex);
    expect(evidenceIndex).toBeGreaterThan(bodyIndex);
    expect(checksIndex).toBeGreaterThan(evidenceIndex);
    expect(repliesIndex).toBeGreaterThan(checksIndex);
    expect(articleEndIndex).toBeGreaterThan(repliesIndex);
    expect(modalFooterIndex).toBeGreaterThan(articleEndIndex);
    expect(footerIndex).toBeGreaterThan(modalFooterIndex);
    expect(html).toContain(
      'class="card-content-scroll" data-card-content-scroll=""',
    );
  });

  test("opens Evidence and Checks by default with disclosure summaries", () => {
    const card = makeCard({ id: "dec-1", title: "Parser decision" });
    const html = renderToStaticMarkup(
      <CardHostChrome
        onClose={() => {}}
        card={card}
        kind="decision"
        revisionId="rev-1"
        evidence={makeEvidence()}
        revision={makeRevision()}
        messages={[]}
        projects={PROJECTS}
      />,
    );

    const evidenceTag = html.match(
      /<details(?=[^>]*data-card-disclosure="evidence")[^>]*>/,
    )?.[0];
    const checksTag = html.match(
      /<details(?=[^>]*data-card-disclosure="checks")[^>]*>/,
    )?.[0];
    expect(evidenceTag).toBeDefined();
    expect(checksTag).toBeDefined();
    expect(evidenceTag).toContain(' open=""');
    expect(checksTag).toContain(' open=""');
    const evidenceSummary = html.match(
      /<summary(?=[^>]*data-disclosure-summary="evidence")[^>]*>([\s\S]*?)<\/summary>/,
    )?.[1];
    expect(evidenceSummary).toBe(getMessage("cards.evidence.heading"));
    const checksSummary = html.match(
      /<summary(?=[^>]*data-disclosure-summary="checks")[^>]*>([\s\S]*?)<\/summary>/,
    )?.[1];
    expect(checksSummary).toBe(
      formatMessage("cards.checks.summary", { count: 3 }),
    );
    expect(html).toContain('class="card-section card-disclosure card-evidence"');
    expect(html).toContain('class="card-section card-disclosure card-checks"');
  });

  test("collapses Links and Replies by default with count summaries", () => {
    const card = makeCard({ id: "dec-1", title: "Parser decision" });
    const messages: readonly CardMessage[] = [
      {
        id: "m1",
        cardId: "dec-1",
        author: CardAuthor.Mind,
        body: "First",
        createdAt: "2026-12-16T11:00:00.000Z",
      },
      {
        id: "m2",
        cardId: "dec-1",
        author: "citizen",
        body: "Second",
        createdAt: "2026-12-16T12:00:00.000Z",
      },
    ];
    const html = renderToStaticMarkup(
      <CardHostChrome
        onClose={() => {}}
        card={card}
        kind="decision"
        revisionId="rev-1"
        revision={makeRevision()}
        messages={messages}
        projects={PROJECTS}
      />,
    );

    const linksTag = html.match(
      /<details(?=[^>]*data-card-disclosure="links")[^>]*>/,
    )?.[0];
    const repliesTag = html.match(
      /<details(?=[^>]*data-card-disclosure="replies")[^>]*>/,
    )?.[0];
    expect(linksTag).toBeDefined();
    expect(repliesTag).toBeDefined();
    expect(linksTag).not.toContain(' open=""');
    expect(repliesTag).not.toContain(' open=""');
    const linksSummary = html.match(
      /<summary(?=[^>]*data-disclosure-summary="links")[^>]*>([\s\S]*?)<\/summary>/,
    )?.[1];
    expect(linksSummary).toBe(
      formatMessage("cards.links.summary", { count: 1 }),
    );
    const repliesSummary = html.match(
      /<summary(?=[^>]*data-disclosure-summary="replies")[^>]*>([\s\S]*?)<\/summary>/,
    )?.[1];
    expect(repliesSummary).toBe(
      formatMessage("cards.replies.summary", { count: 2 }),
    );
    expect(html).toContain('class="card-section card-disclosure card-links"');
    expect(html).toContain('class="card-section card-disclosure card-replies"');
    expect(html).toMatch(
      /<div(?=[^>]*class="card-disclosure-body")[^>]*>[\s\S]*data-reply-list=""/,
    );
  });

  test("reports an empty Replies summary when there are no messages", () => {
    const card = makeCard({ id: "dec-1", title: "Quiet card" });
    const html = renderToStaticMarkup(
      <CardHostChrome card={card} messages={[]} projects={PROJECTS} onClose={() => {}} />,
    );

    const repliesSummary = html.match(
      /<summary(?=[^>]*data-disclosure-summary="replies")[^>]*>([\s\S]*?)<\/summary>/,
    )?.[1];
    expect(repliesSummary).toBe(getMessage("cards.replies.summaryEmpty"));
  });

  test("renders the file viewer contents when provided", () => {
    const card = makeCard({ id: "dec-1", title: "File card" });
    const html = renderToStaticMarkup(
      <CardHostChrome
        onClose={() => {}}
        card={card}
        artifactViewer={{
          artifactId: "log-1",
          contentType: "text/plain",
          url: null,
          text: "log output",
          loading: false,
          error: false,
        }}
      />,
    );

    expect(html).toContain('data-detail-modal="card"');
    expect(html).toContain("data-artifact-viewer");
    expect(html.indexOf("data-artifact-viewer")).toBeGreaterThan(
      html.indexOf('data-detail-modal="card"'),
    );
    expect(html).toContain(getMessage("cards.file.viewerTitle"));
    expect(html).toContain("log-1");
    expect(html).toContain("log output");
    expect(html).toContain(getMessage("cards.file.close"));
  });
});

describe("CardsStage loading, error, and global cue states", () => {
  test("renders the loading state without empty copy or card chrome", () => {
    const html = renderToStaticMarkup(
      <CardsStage cards={[]} projects={PROJECTS} isMac={false} loading={true} />,
    );

    expect(html).toContain('data-cards-stage=""');
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('data-cards-loading=""');
    expect(html).toContain(getMessage("cards.loading"));
    expect(html).not.toContain("data-stage-empty");
    expect(html).not.toContain(getMessage("shell.stage.cards.empty"));
    expect(html).not.toContain("card-host");
  });

  test("renders the error state with retry and without empty copy", () => {
    const html = renderToStaticMarkup(
      <CardsStage
        cards={[]}
        projects={PROJECTS}
        isMac={false}
        error={true}
        onRetry={() => {}}
      />,
    );

    expect(html).toContain('data-cards-stage=""');
    expect(html).toContain('role="alert"');
    expect(html).toContain('data-cards-error=""');
    expect(html).toContain(getMessage("cards.error"));
    expect(html).toContain('data-cards-retry=""');
    expect(html).toContain(getMessage("cards.retry"));
    expect(html).not.toContain("data-stage-empty");
    expect(html).not.toContain(getMessage("shell.stage.cards.empty"));
    expect(html).not.toContain("card-host");
  });

  test("prefers the error state over loading", () => {
    const html = renderToStaticMarkup(
      <CardsStage
        cards={[]}
        projects={PROJECTS}
        isMac={false}
        loading={true}
        error={true}
      />,
    );

    expect(html).toContain('data-cards-error=""');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("data-cards-loading");
    expect(html).not.toContain(getMessage("cards.loading"));
  });

  test("shows the global cue with project focus in active and empty views", () => {
    const card = makeCard({
      id: "dec-1",
      title: "Scoped card",
      projectId: "p1",
    });
    const activeHtml = renderToStaticMarkup(
      <CardsStage
        cards={[card]}
        projects={PROJECTS}
        isMac={false}
        projectFocus="p2"
      />,
    );
    const emptyHtml = renderToStaticMarkup(
      <CardsStage
        cards={[]}
        projects={PROJECTS}
        isMac={false}
        projectFocus=" p1 "
      />,
    );

    expect(activeHtml).toContain('data-cards-global-cue=""');
    expect(activeHtml).toContain(getMessage("cards.globalCue"));
    expect(activeHtml).toContain("Scoped card");
    expect(emptyHtml).toContain('data-cards-global-cue=""');
    expect(emptyHtml).toContain(getMessage("cards.globalCue"));
  });

  test("omits the global cue without project focus", () => {
    const card = makeCard({ id: "dec-1", title: "Global card" });
    const unsetHtml = renderToStaticMarkup(
      <CardsStage cards={[card]} projects={PROJECTS} isMac={false} />,
    );
    const blankHtml = renderToStaticMarkup(
      <CardsStage
        cards={[card]}
        projects={PROJECTS}
        isMac={false}
        projectFocus="   "
      />,
    );

    expect(unsetHtml).not.toContain("data-cards-global-cue");
    expect(unsetHtml).not.toContain(getMessage("cards.globalCue"));
    expect(blankHtml).not.toContain("data-cards-global-cue");
  });
});

describe("CardHostChrome human scope chips", () => {
  test("renders known project, task, and drone chips as labeled buttons", () => {
    const card = makeCard({
      id: "dec-1",
      title: "Scoped card",
      projectId: "p1",
      taskId: "t1",
      droneId: "d2",
      sessionId: "s3",
    });
    const tasks: readonly TaskRecord[] = [
      makeTask({ id: "t1", key: "T-1", title: "Fix pipeline" }),
    ];
    const drones: readonly DroneRecord[] = [
      makeDrone({ id: "d2", taskId: "t1" }),
    ];
    const html = renderToStaticMarkup(
      <CardsStage
        cards={[card]}
        projects={PROJECTS}
        isMac={false}
        tasks={tasks}
        drones={drones}
        initialCardId="dec-1"
      />,
    );

    expect(html).toMatch(
      /<button(?=[^>]*data-project-chip="")(?=[^>]*data-scope-project="p1")[^>]*>/,
    );
    expect(html).toContain(
      formatMessage("shell.card.projectChip", { project: "Alpha" }),
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-scope-task="t1")(?=[^>]*card-scope-button)[^>]*>/,
    );
    expect(html).toContain(
      formatMessage("cards.scope.task", { task: "T-1 Fix pipeline" }),
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-scope-drone="d2")(?=[^>]*card-scope-button)[^>]*>/,
    );
    expect(html).toContain(
      formatMessage("cards.scope.drone", { task: "T-1 Fix pipeline" }),
    );
    const conversationText = html.match(
      /<span(?=[^>]*data-scope-conversation="")(?=[^>]*class="card-meta-item card-scope-metadata")[^>]*>([\s\S]*?)<\/span>/,
    )?.[1];
    expect(conversationText).toBe(getMessage("cards.scope.conversation"));
    expect(html).not.toMatch(
      /<span(?=[^>]*data-scope-conversation="")[^>]*(?:card-chip|card-scope-button)[^>]*>/,
    );
    expect(html).not.toContain("s3");
  });

  test("uses generic fallbacks for unknown refs and never renders raw ids", () => {
    const card = makeCard({
      id: "dec-1",
      title: "Unknown refs",
      projectId: "p9",
      taskId: "t1",
      droneId: "d2",
    });
    const html = renderToStaticMarkup(
      <CardsStage
        cards={[card]}
        projects={PROJECTS}
        isMac={false}
        initialCardId="dec-1"
      />,
    );

    expect(html).toMatch(/<button(?=[^>]*data-scope-project="p9")[^>]*>/);
    expect(html).toMatch(/<button(?=[^>]*data-scope-task="t1")[^>]*>/);
    expect(html).toMatch(/<button(?=[^>]*data-scope-drone="d2")[^>]*>/);
    expect(html).toContain(
      `>${getMessage("shell.card.projectChipUnknown")}</button>`,
    );
    expect(html).toContain(
      `>${getMessage("cards.scope.taskUnknown")}</button>`,
    );
    expect(html).toContain(
      `>${getMessage("cards.scope.droneUnknown")}</button>`,
    );
    expect(html).not.toContain("Project: p9");
    expect(html).not.toContain("Task: t1");
    expect(html).not.toContain("Drone: d2");
  });
});
