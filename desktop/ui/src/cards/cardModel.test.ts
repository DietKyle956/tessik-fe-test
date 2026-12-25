import { describe, expect, test } from "bun:test";

import {
  CardAuthor,
  CardStatus,
  decodeCardSnapshot,
  type CardAction,
  type CardEffect,
  type CardSnapshot,
} from "../contract/generated";
import {
  buildMarkReadCommand,
  buildReplyCommand,
  deriveCardKind,
  extractSafeLinks,
  findTextRanges,
  isSupportedCardEffect,
  orderHistoryCards,
  orderOpenCards,
  parseCardDetail,
  parseCardEvidence,
  parseCardMessages,
  parseCardRevision,
  planCardAction,
  planCardWithdraw,
  reconcileCardSelection,
  resolveCardEffectIntent,
  shouldMarkCardRead,
  stepCardSelection,
} from "./cardModel";
import {
  CARD_CHECK_STATUSES,
  PROVIDER_SETTINGS_SECTION,
  type CardEvidence,
} from "./cardWire";

function makeCard(
  overrides: Partial<CardSnapshot> & { id: string },
): CardSnapshot {
  return {
    author: CardAuthor.Host,
    title: `Card ${overrides.id}`,
    status: CardStatus.Open,
    currentRevisionId: `rev-${overrides.id}`,
    actions: [],
    createdAt: "2026-12-16T00:00:00.000Z",
    updatedAt: "2026-12-16T00:00:00.000Z",
    ...overrides,
  };
}

function makeAction(overrides: Partial<CardAction> & { id: string }): CardAction {
  return { label: `Action ${overrides.id}`, ...overrides };
}

function makeEvidenceInput(): Record<string, unknown> {
  return {
    whatChanged: "Updated the parser",
    verified: "Ran the unit tests",
    risk: "Low risk",
    notDone: "No browser checks",
    pictures: {
      before: [
        {
          artifactId: "art-before",
          caption: "Before screen",
          alt: "Before screenshot",
          ignored: true,
        },
      ],
      after: [
        {
          artifactId: "art-after",
          caption: "After screen",
          alt: "After screenshot",
          isNew: true,
          ignored: "yes",
        },
      ],
    },
    checks: [
      {
        name: "unit",
        status: "passed",
        summary: "All green",
        logArtifactId: "log-1",
        ignored: 1,
      },
      { name: "lint", status: "skipped" },
    ],
    ignoredTopLevel: "ignored",
  };
}

describe("parseCardEvidence", () => {
  test("returns null for null and undefined", () => {
    expect(parseCardEvidence(null)).toBeNull();
    expect(parseCardEvidence(undefined)).toBeNull();
  });

  test("parses and normalizes valid evidence", () => {
    const evidence = parseCardEvidence(makeEvidenceInput());
    const expected: CardEvidence = {
      whatChanged: "Updated the parser",
      verified: "Ran the unit tests",
      risk: "Low risk",
      notDone: "No browser checks",
      pictures: {
        before: [
          {
            artifactId: "art-before",
            caption: "Before screen",
            alt: "Before screenshot",
          },
        ],
        after: [
          {
            artifactId: "art-after",
            caption: "After screen",
            alt: "After screenshot",
            isNew: true,
          },
        ],
      },
      checks: [
        {
          name: "unit",
          status: "passed",
          summary: "All green",
          logArtifactId: "log-1",
        },
        { name: "lint", status: "skipped" },
      ],
    };
    expect(evidence).toEqual(expected);
  });

  test("defaults missing optional pictures and checks", () => {
    const evidence = parseCardEvidence({
      whatChanged: "a",
      verified: "b",
      risk: "c",
      notDone: "d",
    });
    expect(evidence).toEqual({
      whatChanged: "a",
      verified: "b",
      risk: "c",
      notDone: "d",
      pictures: { before: [], after: [] },
      checks: [],
    });
  });

  test("defaults missing before and after arrays inside pictures", () => {
    const evidence = parseCardEvidence({
      whatChanged: "a",
      verified: "b",
      risk: "c",
      notDone: "d",
      pictures: {},
    });
    expect(evidence?.pictures).toEqual({ before: [], after: [] });
  });

  test("throws for non-object evidence values", () => {
    for (const value of [[], "text", 3, true]) {
      expect(() => parseCardEvidence(value)).toThrow();
    }
  });

  test("requires every evidence text field", () => {
    const keys = ["whatChanged", "verified", "risk", "notDone"];
    for (const key of keys) {
      const input = makeEvidenceInput();
      delete input[key];
      expect(() => parseCardEvidence(input)).toThrow();

      const emptyInput = makeEvidenceInput();
      emptyInput[key] = "";
      expect(() => parseCardEvidence(emptyInput)).toThrow();

      const nonStringInput = makeEvidenceInput();
      nonStringInput[key] = 42;
      expect(() => parseCardEvidence(nonStringInput)).toThrow();
    }
  });

  test("enforces the 4096 byte evidence text cap", () => {
    const atLimit = makeEvidenceInput();
    atLimit.whatChanged = "a".repeat(4096);
    expect(parseCardEvidence(atLimit)?.whatChanged.length).toBe(4096);

    const overLimit = makeEvidenceInput();
    overLimit.whatChanged = "a".repeat(4097);
    expect(() => parseCardEvidence(overLimit)).toThrow();

    const multibyteOverLimit = makeEvidenceInput();
    multibyteOverLimit.verified = "é".repeat(2049);
    expect(() => parseCardEvidence(multibyteOverLimit)).toThrow();
  });

  test("validates pictures and their cap", () => {
    const tooManyPictures = makeEvidenceInput();
    tooManyPictures.pictures = {
      before: Array.from({ length: 7 }, (_, index) => ({
        artifactId: `b-${index}`,
        caption: "Before",
        alt: "Before",
      })),
      after: Array.from({ length: 6 }, (_, index) => ({
        artifactId: `a-${index}`,
        caption: "After",
        alt: "After",
      })),
    };
    expect(() => parseCardEvidence(tooManyPictures)).toThrow();

    const beforeIsNew = makeEvidenceInput();
    beforeIsNew.pictures = {
      before: [
        {
          artifactId: "b",
          caption: "Before",
          alt: "Before",
          isNew: true,
        },
      ],
    };
    expect(() => parseCardEvidence(beforeIsNew)).toThrow();

    const afterIsNewFalse = makeEvidenceInput();
    afterIsNewFalse.pictures = {
      after: [
        {
          artifactId: "a",
          caption: "After",
          alt: "After",
          isNew: false,
        },
      ],
    };
    expect(parseCardEvidence(afterIsNewFalse)?.pictures.after[0]?.isNew).toBe(
      false,
    );

    const nonBooleanIsNew = makeEvidenceInput();
    nonBooleanIsNew.pictures = {
      after: [
        {
          artifactId: "a",
          caption: "After",
          alt: "After",
          isNew: "yes",
        },
      ],
    };
    expect(() => parseCardEvidence(nonBooleanIsNew)).toThrow();

    const badPicturesShape = makeEvidenceInput();
    badPicturesShape.pictures = [];
    expect(() => parseCardEvidence(badPicturesShape)).toThrow();

    const badBeforeShape = makeEvidenceInput();
    badBeforeShape.pictures = { before: "nope" };
    expect(() => parseCardEvidence(badBeforeShape)).toThrow();

    const missingAlt = makeEvidenceInput();
    missingAlt.pictures = {
      after: [{ artifactId: "a", caption: "After" }],
    };
    expect(() => parseCardEvidence(missingAlt)).toThrow();
  });

  test("validates checks and their cap", () => {
    const tooManyChecks = makeEvidenceInput();
    tooManyChecks.checks = Array.from({ length: 33 }, (_, index) => ({
      name: `check-${index}`,
      status: "passed",
    }));
    expect(() => parseCardEvidence(tooManyChecks)).toThrow();

    const badStatus = makeEvidenceInput();
    badStatus.checks = [{ name: "unit", status: "bogus" }];
    expect(() => parseCardEvidence(badStatus)).toThrow();

    for (const status of CARD_CHECK_STATUSES) {
      const input = makeEvidenceInput();
      input.checks = [{ name: "unit", status }];
      expect(parseCardEvidence(input)?.checks[0]?.status).toBe(status);
    }

    const missingName = makeEvidenceInput();
    missingName.checks = [{ status: "passed" }];
    expect(() => parseCardEvidence(missingName)).toThrow();

    const badChecksShape = makeEvidenceInput();
    badChecksShape.checks = {};
    expect(() => parseCardEvidence(badChecksShape)).toThrow();

    const emptySummary = makeEvidenceInput();
    emptySummary.checks = [{ name: "unit", status: "passed", summary: "" }];
    expect(() => parseCardEvidence(emptySummary)).toThrow();

    const emptyLogId = makeEvidenceInput();
    emptyLogId.checks = [
      { name: "unit", status: "passed", logArtifactId: "" },
    ];
    expect(() => parseCardEvidence(emptyLogId)).toThrow();
  });
});

describe("parseCardDetail", () => {
  test("decodes the snapshot and parses optional evidence", () => {
    const card = makeCard({
      id: "card-1",
      title: "Review this",
      actions: [makeAction({ id: "approve", label: "Approve" })],
    });
    const detail = parseCardDetail({ ...card, evidence: makeEvidenceInput() });
    expect(detail.card).toEqual(decodeCardSnapshot(card));
    expect(detail.evidence).toEqual(
      parseCardEvidence(makeEvidenceInput()),
    );
  });

  test("returns null evidence when missing or null and ignores unknown fields", () => {
    const card = makeCard({ id: "card-2" });
    expect(
      parseCardDetail({ ...card, unexpected: "ignored" }).evidence,
    ).toBeNull();
    expect(parseCardDetail({ ...card, evidence: null }).evidence).toBeNull();
  });

  test("throws on invalid detail shapes", () => {
    expect(() => parseCardDetail(null)).toThrow();
    expect(() => parseCardDetail([])).toThrow();
    expect(() => parseCardDetail("{}")).toThrow();
    expect(() => parseCardDetail({ id: "only-id" })).toThrow();
    expect(() =>
      parseCardDetail({
        ...makeCard({ id: "card-3" }),
        evidence: "not-an-object",
      }),
    ).toThrow();
  });
});

describe("parseCardRevision", () => {
  test("decodes a valid revision and ignores unknown fields", () => {
    const revision = parseCardRevision({
      revisionId: "rev-1",
      cardId: "card-1",
      body: "<p>Hello</p>",
      sha256: "abc",
      revisionNumber: 2,
      createdAt: "2026-12-16T00:00:00.000Z",
      extra: "ignored",
    });
    expect(revision).toEqual({
      revisionId: "rev-1",
      cardId: "card-1",
      body: "<p>Hello</p>",
      sha256: "abc",
      revisionNumber: 2,
      createdAt: "2026-12-16T00:00:00.000Z",
    });
  });

  test("throws on invalid revisions", () => {
    expect(() => parseCardRevision({})).toThrow();
    expect(() =>
      parseCardRevision({
        revisionId: "rev-1",
        cardId: "card-1",
        body: "body",
        sha256: "abc",
        revisionNumber: -1,
        createdAt: "2026-12-16T00:00:00.000Z",
      }),
    ).toThrow();
    expect(() => parseCardRevision(null)).toThrow();
  });
});

describe("parseCardMessages", () => {
  test("parses messages in order and maps authors", () => {
    const messages = parseCardMessages({
      messages: [
        {
          id: "m1",
          cardId: "card-1",
          author: "mind",
          body: "First",
          createdAt: "2026-12-16T00:00:00.000Z",
          ignored: 1,
        },
        {
          id: "m2",
          cardId: "card-1",
          author: "drone",
          body: "Second",
          createdAt: "2026-12-16T00:01:00.000Z",
        },
        {
          id: "m3",
          cardId: "card-1",
          author: "host",
          body: "Third",
          createdAt: "2026-12-16T00:02:00.000Z",
        },
        {
          id: "m4",
          cardId: "card-1",
          author: "citizen",
          body: "Fourth",
          createdAt: "2026-12-16T00:03:00.000Z",
        },
      ],
      ignoredTopLevel: true,
    });

    expect(messages.map((message) => message.id)).toEqual([
      "m1",
      "m2",
      "m3",
      "m4",
    ]);
    expect(messages.map((message) => message.author)).toEqual([
      CardAuthor.Mind,
      CardAuthor.Drone,
      CardAuthor.Host,
      "citizen",
    ]);
    expect(messages[0]).toEqual({
      id: "m1",
      cardId: "card-1",
      author: CardAuthor.Mind,
      body: "First",
      createdAt: "2026-12-16T00:00:00.000Z",
    });
  });

  test("throws for invalid envelopes, authors, and fields", () => {
    expect(() => parseCardMessages([])).toThrow();
    expect(() => parseCardMessages({})).toThrow();
    expect(() => parseCardMessages({ messages: "nope" })).toThrow();
    expect(() => parseCardMessages(null)).toThrow();

    const base = {
      id: "m1",
      cardId: "card-1",
      author: "mind",
      body: "Hello",
      createdAt: "2026-12-16T00:00:00.000Z",
    };
    expect(() =>
      parseCardMessages({ messages: [{ ...base, author: "unknown" }] }),
    ).toThrow();
    expect(() =>
      parseCardMessages({ messages: [{ ...base, id: "" }] }),
    ).toThrow();
    expect(() =>
      parseCardMessages({ messages: [{ ...base, cardId: "" }] }),
    ).toThrow();
    expect(() =>
      parseCardMessages({ messages: [{ ...base, body: "" }] }),
    ).toThrow();
    expect(() =>
      parseCardMessages({ messages: [{ ...base, createdAt: "" }] }),
    ).toThrow();
    expect(() =>
      parseCardMessages({ messages: [{ ...base, body: 5 }] }),
    ).toThrow();
  });

  test("enforces the 8192 byte message body cap", () => {
    const base = {
      id: "m1",
      cardId: "card-1",
      author: "citizen",
      createdAt: "2026-12-16T00:00:00.000Z",
    };
    expect(
      parseCardMessages({
        messages: [{ ...base, body: "a".repeat(8192) }],
      }),
    ).toHaveLength(1);
    expect(() =>
      parseCardMessages({
        messages: [{ ...base, body: "a".repeat(8193) }],
      }),
    ).toThrow();
    expect(() =>
      parseCardMessages({
        messages: [{ ...base, body: "é".repeat(4097) }],
      }),
    ).toThrow();
  });
});

describe("deriveCardKind", () => {
  test("returns decision for non-empty actions and note otherwise", () => {
    expect(
      deriveCardKind({ actions: [makeAction({ id: "a1" })] }),
    ).toBe("decision");
    expect(deriveCardKind({ actions: [] })).toBe("note");
    expect(
      deriveCardKind({
        actions: undefined as unknown as CardAction[],
      }),
    ).toBe("note");
  });
});

describe("orderOpenCards", () => {
  test("orders open decisions oldest-first then open notes, excluding closed", () => {
    const decisionA = makeAction({ id: "decision" });
    const cards: CardSnapshot[] = [
      makeCard({
        id: "note-old",
        actions: [],
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
      makeCard({
        id: "dec-late",
        actions: [decisionA],
        createdAt: "2026-03-01T00:00:00.000Z",
      }),
      makeCard({
        id: "dec-early",
        actions: [decisionA],
        createdAt: "2026-02-01T00:00:00.000Z",
      }),
      makeCard({
        id: "dec-tie-b",
        actions: [decisionA],
        createdAt: "2026-02-01T00:00:00.000Z",
      }),
      makeCard({
        id: "dec-tie-a",
        actions: [decisionA],
        createdAt: "2026-02-01T00:00:00.000Z",
      }),
      makeCard({
        id: "note-new",
        actions: [],
        createdAt: "2026-04-01T00:00:00.000Z",
      }),
      makeCard({
        id: "answered",
        actions: [decisionA],
        status: CardStatus.Answered,
        answeredAt: "2026-05-01T00:00:00.000Z",
        createdAt: "2026-01-15T00:00:00.000Z",
      }),
      makeCard({
        id: "withdrawn",
        actions: [],
        status: CardStatus.Withdrawn,
        withdrawnAt: "2026-05-02T00:00:00.000Z",
        createdAt: "2026-01-16T00:00:00.000Z",
      }),
    ];
    const originalIds = cards.map((card) => card.id);

    const ordered = orderOpenCards(cards);
    expect(ordered.map((card) => card.id)).toEqual([
      "dec-early",
      "dec-tie-a",
      "dec-tie-b",
      "dec-late",
      "note-old",
      "note-new",
    ]);
    expect(cards.map((card) => card.id)).toEqual(originalIds);
  });
});

describe("orderHistoryCards", () => {
  test("orders closed cards by closed time descending with stable ties", () => {
    const cards: CardSnapshot[] = [
      makeCard({
        id: "open",
        status: CardStatus.Open,
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
      makeCard({
        id: "h1",
        status: CardStatus.Answered,
        answeredAt: "2026-02-01T00:00:00.000Z",
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
      makeCard({
        id: "h2",
        status: CardStatus.Withdrawn,
        withdrawnAt: "2026-03-01T00:00:00.000Z",
        createdAt: "2026-01-05T00:00:00.000Z",
      }),
      makeCard({
        id: "h3",
        status: CardStatus.Answered,
        updatedAt: "2026-04-01T00:00:00.000Z",
        createdAt: "2026-01-02T00:00:00.000Z",
      }),
      makeCard({
        id: "h4",
        status: CardStatus.Answered,
        answeredAt: "2026-02-01T00:00:00.000Z",
        createdAt: "2026-01-10T00:00:00.000Z",
      }),
      makeCard({
        id: "tie-b",
        status: CardStatus.Answered,
        answeredAt: "2026-01-15T00:00:00.000Z",
        createdAt: "2026-01-03T00:00:00.000Z",
      }),
      makeCard({
        id: "tie-a",
        status: CardStatus.Answered,
        answeredAt: "2026-01-15T00:00:00.000Z",
        createdAt: "2026-01-03T00:00:00.000Z",
      }),
    ];
    const originalIds = cards.map((card) => card.id);

    const ordered = orderHistoryCards(cards);
    expect(ordered.map((card) => card.id)).toEqual([
      "h3",
      "h2",
      "h4",
      "h1",
      "tie-a",
      "tie-b",
    ]);
    expect(cards.map((card) => card.id)).toEqual(originalIds);
  });
});

describe("reconcileCardSelection", () => {
  test("keeps a null selection as null even with a non-empty current list", () => {
    expect(reconcileCardSelection([], null, ["x", "y"])).toBeNull();
    expect(reconcileCardSelection(["a"], null, ["a", "b"])).toBeNull();
    expect(reconcileCardSelection([], null, [])).toBeNull();
  });

  test("clears a non-null selection for an empty current list", () => {
    expect(reconcileCardSelection(["a"], "a", [])).toBeNull();
    expect(reconcileCardSelection([], "missing", [])).toBeNull();
  });

  test("keeps a selected card that still exists", () => {
    expect(reconcileCardSelection(["a", "b"], "b", ["x", "b", "a"])).toBe("b");
  });

  test("auto-advances to the next card when the selected card is removed", () => {
    expect(reconcileCardSelection(["a", "b", "c"], "b", ["a", "c"])).toBe("c");
    expect(reconcileCardSelection(["a", "b", "c"], "a", ["b", "c"])).toBe("b");
  });

  test("clamps to the last card when removal shortens the list", () => {
    expect(reconcileCardSelection(["a", "b", "c"], "c", ["a", "b"])).toBe("b");
  });

  test("falls back to the first card for an unknown non-null selection", () => {
    expect(reconcileCardSelection(["a"], "missing", ["x", "y"])).toBe("x");
  });
});

describe("stepCardSelection", () => {
  test("returns null for an empty list", () => {
    expect(stepCardSelection([], "a", 1)).toBeNull();
    expect(stepCardSelection([], null, -1)).toBeNull();
  });

  test("steps forward and backward and clamps at the ends", () => {
    const ids = ["a", "b", "c"];
    expect(stepCardSelection(ids, "a", 1)).toBe("b");
    expect(stepCardSelection(ids, "b", -1)).toBe("a");
    expect(stepCardSelection(ids, "c", 1)).toBe("c");
    expect(stepCardSelection(ids, "a", -1)).toBe("a");
    expect(stepCardSelection(["only"], "only", 1)).toBe("only");
  });

  test("uses index zero when no valid selection exists", () => {
    const ids = ["a", "b", "c"];
    expect(stepCardSelection(ids, null, 1)).toBe("b");
    expect(stepCardSelection(ids, null, -1)).toBe("a");
    expect(stepCardSelection(ids, "missing", 1)).toBe("a");
  });
});

describe("shouldMarkCardRead", () => {
  test("is true only when displayed, focused, and unread", () => {
    expect(shouldMarkCardRead({ id: "card-1" }, "card-1", true)).toBe(true);
    expect(
      shouldMarkCardRead({ id: "card-1", readAt: "2026-12-16T00:00:00.000Z" }, "card-1", true),
    ).toBe(false);
    expect(shouldMarkCardRead({ id: "card-1" }, "card-2", true)).toBe(false);
    expect(shouldMarkCardRead({ id: "card-1" }, null, true)).toBe(false);
    expect(shouldMarkCardRead({ id: "card-1" }, "card-1", false)).toBe(false);
  });

  test("treats null readAt as unread", () => {
    const unreadWithNull = {
      id: "card-1",
      readAt: null,
    } as unknown as Pick<CardSnapshot, "id" | "readAt">;
    expect(shouldMarkCardRead(unreadWithNull, "card-1", true)).toBe(true);
  });
});

describe("card effects", () => {
  test("recognizes only the four supported effects", () => {
    expect(isSupportedCardEffect({ type: "open_provider_settings" })).toBe(true);
    expect(isSupportedCardEffect({ type: "retry_turn" })).toBe(true);
    expect(isSupportedCardEffect({ type: "use_other_provider" })).toBe(true);
    expect(isSupportedCardEffect({ type: "start_new_session" })).toBe(true);

    expect(isSupportedCardEffect({ type: "launch_missiles" })).toBe(false);
    expect(isSupportedCardEffect({ type: "" })).toBe(false);
    expect(isSupportedCardEffect(null)).toBe(false);
    expect(isSupportedCardEffect(undefined)).toBe(false);
    expect(isSupportedCardEffect("retry_turn")).toBe(false);
    expect(isSupportedCardEffect([])).toBe(false);
    expect(isSupportedCardEffect({})).toBe(false);
  });

  test("resolves supported effects to intents", () => {
    expect(resolveCardEffectIntent({ type: "open_provider_settings" })).toEqual({
      kind: "navigate_settings",
      section: PROVIDER_SETTINGS_SECTION,
    });
    expect(resolveCardEffectIntent({ type: "retry_turn" })).toEqual({
      kind: "retry_turn",
    });
    expect(resolveCardEffectIntent({ type: "use_other_provider" })).toEqual({
      kind: "use_other_provider",
    });
    expect(resolveCardEffectIntent({ type: "start_new_session" })).toEqual({
      kind: "start_new_session",
    });
    expect(
      resolveCardEffectIntent({
        type: "unknown",
      } as unknown as CardEffect),
    ).toBeNull();
  });
});

describe("planCardAction", () => {
  const approve = makeAction({ id: "approve", label: "Approve" });
  const provider = makeAction({
    id: "open-provider-settings-action-id",
    label: "Open Settings",
    effect: { type: "open_provider_settings" },
  });
  const opaque = makeAction({
    id: "retry_turn",
    label: "Open Provider",
    effect: { type: "open_provider_settings" },
  });
  const unknownEffect = makeAction({
    id: "bad-effect",
    label: "Bad",
    effect: { type: "launch_missiles" } as unknown as CardEffect,
  });
  const emptyLabel = makeAction({ id: "empty-label", label: "" });
  const emptyId = makeAction({ id: "", label: "Empty Id" });

  test("refuses closed cards, stale revisions, and missing actions", () => {
    const answered = makeCard({
      id: "card-1",
      status: CardStatus.Answered,
      actions: [approve],
    });
    expect(
      planCardAction({
        card: answered,
        renderedRevisionId: "wrong",
        actionId: "approve",
      }),
    ).toEqual({ kind: "refused", reason: "card_not_open" });

    const open = makeCard({ id: "card-1", actions: [approve] });
    expect(
      planCardAction({
        card: open,
        renderedRevisionId: "rev-stale",
        actionId: "approve",
      }),
    ).toEqual({ kind: "refused", reason: "stale_revision" });

    expect(
      planCardAction({
        card: open,
        renderedRevisionId: open.currentRevisionId,
        actionId: "missing",
      }),
    ).toEqual({ kind: "refused", reason: "action_missing" });
  });

  test("refuses malformed actions and unknown effects", () => {
    const open = makeCard({
      id: "card-1",
      actions: [emptyLabel, emptyId, unknownEffect],
    });
    expect(
      planCardAction({
        card: open,
        renderedRevisionId: open.currentRevisionId,
        actionId: "empty-label",
      }),
    ).toEqual({ kind: "refused", reason: "invalid_action" });

    expect(
      planCardAction({
        card: open,
        renderedRevisionId: open.currentRevisionId,
        actionId: "",
      }),
    ).toEqual({ kind: "refused", reason: "invalid_action" });

    expect(
      planCardAction({
        card: open,
        renderedRevisionId: open.currentRevisionId,
        actionId: "bad-effect",
      }),
    ).toEqual({ kind: "refused", reason: "unknown_effect" });
  });

  test("accepts effect-free actions with a null effect", () => {
    const open = makeCard({ id: "card-1", actions: [approve] });
    const result = planCardAction({
      card: open,
      renderedRevisionId: open.currentRevisionId,
      actionId: "approve",
    });
    if (result.kind !== "accepted") {
      throw new Error("expected accepted plan");
    }
    expect(result.command).toEqual({ cardId: "card-1", actionId: "approve" });
    expect(result.effect).toBeNull();
    expect(result.effectIntent).toBeNull();
  });

  test("omits answers from the command when none are supplied", () => {
    const open = makeCard({ id: "card-1", actions: [approve] });
    const result = planCardAction({
      card: open,
      renderedRevisionId: open.currentRevisionId,
      actionId: "approve",
      answers: [],
    });
    if (result.kind !== "accepted") {
      throw new Error("expected accepted plan");
    }
    expect("answers" in result.command).toBe(false);
    expect(result.command).toEqual({ cardId: "card-1", actionId: "approve" });
  });

  test("copies supplied answers into the command as plain pairs", () => {
    const open = makeCard({ id: "card-1", actions: [approve] });
    const answers = [
      { name: "email", value: "citizen@example.com" },
      { name: "notes", value: "Ship it" },
    ];
    const result = planCardAction({
      card: open,
      renderedRevisionId: open.currentRevisionId,
      actionId: "approve",
      answers,
    });
    if (result.kind !== "accepted") {
      throw new Error("expected accepted plan");
    }
    expect(result.command).toEqual({
      cardId: "card-1",
      actionId: "approve",
      answers: [
        { name: "email", value: "citizen@example.com" },
        { name: "notes", value: "Ship it" },
      ],
    });
    expect(result.command.answers?.[0]).not.toBe(answers[0]);
  });

  test("accepts effect-bearing actions and dispatches by effect kind, not id", () => {
    const open = makeCard({
      id: "card-1",
      actions: [provider, opaque],
    });
    const providerResult = planCardAction({
      card: open,
      renderedRevisionId: open.currentRevisionId,
      actionId: provider.id,
    });
    if (providerResult.kind !== "accepted") {
      throw new Error("expected accepted plan");
    }
    expect(providerResult.command).toEqual({
      cardId: "card-1",
      actionId: provider.id,
    });
    expect(providerResult.effect).toEqual({ type: "open_provider_settings" });
    expect(providerResult.effectIntent).toEqual({
      kind: "navigate_settings",
      section: "providers",
    });

    const opaqueResult = planCardAction({
      card: open,
      renderedRevisionId: open.currentRevisionId,
      actionId: "retry_turn",
    });
    if (opaqueResult.kind !== "accepted") {
      throw new Error("expected accepted plan");
    }
    expect(opaqueResult.command.actionId).toBe("retry_turn");
    expect(opaqueResult.effectIntent).toEqual({
      kind: "navigate_settings",
      section: "providers",
    });
  });
});

describe("planCardWithdraw", () => {
  test("refuses closed cards and stale revisions", () => {
    const answered = makeCard({
      id: "card-1",
      status: CardStatus.Answered,
    });
    expect(
      planCardWithdraw({
        card: answered,
        renderedRevisionId: answered.currentRevisionId,
      }),
    ).toEqual({ kind: "refused", reason: "card_not_open" });

    const open = makeCard({ id: "card-1" });
    expect(
      planCardWithdraw({ card: open, renderedRevisionId: "stale" }),
    ).toEqual({ kind: "refused", reason: "stale_revision" });
  });

  test("accepts open cards at the rendered revision", () => {
    const open = makeCard({ id: "card-1" });
    expect(
      planCardWithdraw({
        card: open,
        renderedRevisionId: open.currentRevisionId,
      }),
    ).toEqual({
      kind: "accepted",
      command: { cardId: "card-1" },
    });
  });
});

describe("reply and read commands", () => {
  test("buildReplyCommand trims outer whitespace and preserves inner newlines", () => {
    expect(buildReplyCommand("card-1", " \n hello\nworld \t ")).toEqual({
      type: "reply_to_card",
      content: { cardId: "card-1", body: "hello\nworld" },
    });
  });

  test("buildReplyCommand rejects blank and oversized bodies", () => {
    expect(buildReplyCommand("card-1", "")).toBeNull();
    expect(buildReplyCommand("card-1", "  \n\t ")).toBeNull();
    expect(buildReplyCommand("card-1", "a".repeat(8192))).toEqual({
      type: "reply_to_card",
      content: { cardId: "card-1", body: "a".repeat(8192) },
    });
    expect(buildReplyCommand("card-1", "a".repeat(8193))).toBeNull();
    expect(buildReplyCommand("card-1", "é".repeat(4097))).toBeNull();
  });

  test("buildMarkReadCommand builds the host command", () => {
    expect(buildMarkReadCommand("card-1")).toEqual({
      type: "mark_card_read",
      content: { cardId: "card-1" },
    });
  });
});

describe("extractSafeLinks", () => {
  test("extracts href values and bare http(s) URLs in order", () => {
    const body =
      '<p>See <a href="https://example.com/a?x=1&amp;y=2">docs</a> and ' +
      "<a href='http://example.org'>site</a>. Bare https://example.net/path. " +
      "(https://example.com/wiki/Foo_(bar))!</p>";
    expect(extractSafeLinks(body)).toEqual([
      "https://example.com/a?x=1&y=2",
      "http://example.org",
      "https://example.net/path",
      "https://example.com/wiki/Foo_(bar)",
    ]);
  });

  test("rejects unsafe and relative links", () => {
    const body =
      '<a href="javascript:alert(1)">js</a>' +
      '<a href="data:text/html,hi">data</a>' +
      '<a href="file:///etc/passwd">file</a>' +
      '<a href="mailto:test@example.com">mail</a>' +
      '<a href="/relative">relative</a>' +
      '<a href="//example.com">scheme relative</a>' +
      '<a href="ftp://example.com">ftp</a>';
    expect(extractSafeLinks(body)).toEqual([]);
  });

  test("dedupes preserving first order and caps at 20 links", () => {
    expect(
      extractSafeLinks(
        "https://a.example https://b.example " +
          '<a href="https://a.example">again</a>',
      ),
    ).toEqual(["https://a.example", "https://b.example"]);

    const many = Array.from(
      { length: 25 },
      (_, index) => `https://example.com/page-${index}`,
    ).join(" ");
    const links = extractSafeLinks(many);
    expect(links).toHaveLength(20);
    expect(links[0]).toBe("https://example.com/page-0");
    expect(links[19]).toBe("https://example.com/page-19");
  });

  test("returns an empty list for text without links", () => {
    expect(extractSafeLinks("")).toEqual([]);
    expect(extractSafeLinks("No links here.")).toEqual([]);
    expect(extractSafeLinks("https://")).toEqual([]);
  });
});

describe("findTextRanges", () => {
  test("finds case-insensitive ranges in ascending order", () => {
    expect(findTextRanges("The cat sat on the CAT mat", "cat")).toEqual([
      { start: 4, end: 7 },
      { start: 19, end: 22 },
    ]);
  });

  test("returns non-overlapping ranges", () => {
    expect(findTextRanges("aaaa", "aa")).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ]);
    expect(findTextRanges("aaaaa", "aa")).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ]);
  });

  test("returns an empty list for empty text or blank query", () => {
    expect(findTextRanges("", "cat")).toEqual([]);
    expect(findTextRanges("cat", "")).toEqual([]);
    expect(findTextRanges("cat", "   ")).toEqual([]);
    expect(findTextRanges("cat", "\t\n")).toEqual([]);
  });

  test("escapes regular expression metacharacters", () => {
    expect(findTextRanges("a.b [x] (y)", ".")).toEqual([
      { start: 1, end: 2 },
    ]);
    expect(findTextRanges("a.b [x] (y)", "[x]")).toEqual([
      { start: 4, end: 7 },
    ]);
    expect(findTextRanges("a.b [x] (y)", "(y)")).toEqual([
      { start: 8, end: 11 },
    ]);
    expect(findTextRanges("plain text", "missing")).toEqual([]);
  });
});
