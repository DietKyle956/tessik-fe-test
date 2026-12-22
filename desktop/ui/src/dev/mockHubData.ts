export const MOCK_HUB_IDS = {
  record: "0190d8f0-0000-7000-8000-000000000000",
  sessionMind: "0190d8f0-0000-7000-8000-000000000002",
  projectCore: "0190d8f0-0000-7000-8000-000000000003",
  projectHarbor: "0190d8f0-0000-7000-8000-000000000004",
  projectPersonal: "0190d8f0-0000-7000-8000-000000000005",
  taskGate: "0190d8f0-0000-7000-8000-000000000010",
  taskFind: "0190d8f0-0000-7000-8000-000000000011",
  taskActivity: "0190d8f0-0000-7000-8000-000000000012",
  taskRelease: "0190d8f0-0000-7000-8000-000000000013",
  taskDeploy: "0190d8f0-0000-7000-8000-000000000014",
  taskSandbox: "0190d8f0-0000-7000-8000-000000000015",
  taskTelemetry: "0190d8f0-0000-7000-8000-000000000016",
  taskPersonal: "0190d8f0-0000-7000-8000-000000000017",
  droneActivity: "0190d8f0-0000-7000-8000-000000000020",
  droneRelease: "0190d8f0-0000-7000-8000-000000000021",
  cardDecision: "0190d8f0-0000-7000-8000-000000000101",
  cardDecisionRevision: "0190d8f0-0000-7000-8000-000000000102",
  cardPlan: "0190d8f0-0000-7000-8000-000000000111",
  cardPlanRevision: "0190d8f0-0000-7000-8000-000000000112",
  cardSandbox: "0190d8f0-0000-7000-8000-000000000121",
  cardSandboxRevision: "0190d8f0-0000-7000-8000-000000000122",
  cardAnswered: "0190d8f0-0000-7000-8000-000000000131",
  cardAnsweredRevision: "0190d8f0-0000-7000-8000-000000000132",
  cardWithdrawn: "0190d8f0-0000-7000-8000-000000000141",
  cardWithdrawnRevision: "0190d8f0-0000-7000-8000-000000000142",
  devicePaired: "0190d8f0-0000-7000-8000-000000000201",
  pairingId: "0190d8f0-0000-7000-8000-000000000202",
} as const;

export type MockJsonRecord = Record<string, unknown>;

export interface MockHubData {
  snapshot: MockJsonRecord;
  cards: MockJsonRecord[];
  projects: MockJsonRecord[];
  tasks: MockJsonRecord[];
  drones: MockJsonRecord[];
  sessions: MockJsonRecord[];
  devices: MockJsonRecord[];
  cardEvidence: Map<string, MockJsonRecord | null>;
  cardRevisions: Map<string, MockJsonRecord>;
  cardMessages: Map<string, MockJsonRecord[]>;
  activityEvents: MockJsonRecord[];
  settings: MockJsonRecord;
  transcript: MockJsonRecord[];
  droneTranscripts: Map<string, MockJsonRecord[]>;
}

export interface MockHubDataOptions {
  now?: Date;
}

function isoAt(now: Date, minutesAgo: number): string {
  return new Date(now.getTime() - minutesAgo * 60_000).toISOString();
}

function sha256Placeholder(body: string): string {
  // The mock host never verifies hashes; derive a stable 64-hex value so card
  // revisions remain deterministic for the same body.
  let hash = 0x811c9dc5;
  for (let index = 0; index < body.length; index += 1) {
    hash ^= body.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  const part = (hash >>> 0).toString(16).padStart(8, "0");
  return `${part}${part}${part}${part}${part}${part}${part}${part}`;
}

function revision(
  cardId: string,
  revisionId: string,
  body: string,
  createdAt: string,
): MockJsonRecord {
  return {
    revisionId,
    cardId,
    body,
    sha256: sha256Placeholder(body),
    revisionNumber: 1,
    createdAt,
  };
}

export function createMockHubData(
  options: MockHubDataOptions = {},
): MockHubData {
  const now = options.now ?? new Date();
  const at = (minutesAgo: number): string => isoAt(now, minutesAgo);

  const projects: MockJsonRecord[] = [
    {
      id: MOCK_HUB_IDS.projectCore,
      key: "CORE",
      name: "Core",
      kind: "standard",
      autonomy: "open-pr",
      defaultRepoName: "tessik",
      curvedProjectKey: "CORE",
    },
    {
      id: MOCK_HUB_IDS.projectHarbor,
      key: "HARBOR",
      name: "Harbor",
      kind: "standard",
      autonomy: "ask",
      defaultRepoName: "harbor-web",
      curvedProjectKey: "HARBOR",
    },
    {
      id: MOCK_HUB_IDS.projectPersonal,
      key: "PERSONAL",
      name: "Personal",
      kind: "personal",
      autonomy: "local-merge",
      defaultRepoName: null,
      curvedProjectKey: null,
    },
  ];

  const gateCreatedAt = at(1500);
  const findCreatedAt = at(1445);
  const activityCreatedAt = at(240);
  const releaseCreatedAt = at(600);
  const deployCreatedAt = at(320);
  const sandboxCreatedAt = at(300);
  const telemetryCreatedAt = at(280);
  const personalCreatedAt = at(200);

  const tasks: MockJsonRecord[] = [
    {
      id: MOCK_HUB_IDS.taskGate,
      projectId: MOCK_HUB_IDS.projectCore,
      key: "CORE-1",
      title: "Ship verification gates",
      description:
        "Make generated-artifact drift checks, strict TypeScript, and the browser suite run from ./init.sh so every session starts from a verified baseline.",
      status: "open",
      outcome: null,
      summary: null,
      parentId: null,
      repoId: "repo-core",
      repoName: "tessik",
      links: [
        {
          id: "link-related-gate-find",
          kind: "related",
          subjectTaskId: MOCK_HUB_IDS.taskGate,
          objectTaskId: MOCK_HUB_IDS.taskFind,
        },
      ],
      held: false,
      curvedLinked: true,
      curvedStatus: "todo",
      createdAt: gateCreatedAt,
      updatedAt: at(180),
      settledAt: null,
    },
    {
      id: MOCK_HUB_IDS.taskFind,
      projectId: MOCK_HUB_IDS.projectCore,
      key: "CORE-2",
      title: "Make Card Find cover visible Card artifacts",
      description:
        "Card Find should match the text a citizen can see in the current Card body, or state its scope plainly in the find bar.",
      status: "open",
      outcome: null,
      summary: null,
      parentId: null,
      repoId: "repo-core",
      repoName: "tessik",
      links: [],
      held: false,
      curvedLinked: false,
      curvedStatus: null,
      createdAt: findCreatedAt,
      updatedAt: at(140),
      settledAt: null,
    },
    {
      id: MOCK_HUB_IDS.taskActivity,
      projectId: MOCK_HUB_IDS.projectCore,
      key: "CORE-3",
      title: "Polish live Activity feed",
      description:
        "Group visible events by day, keep clickable rows obviously actionable, and jump straight to the related Card or Task.",
      status: "active",
      outcome: null,
      summary: null,
      parentId: null,
      repoId: "repo-core",
      repoName: "tessik",
      links: [],
      held: false,
      curvedLinked: true,
      curvedStatus: "in_progress",
      createdAt: activityCreatedAt,
      updatedAt: at(10),
      settledAt: null,
    },
    {
      id: MOCK_HUB_IDS.taskRelease,
      projectId: MOCK_HUB_IDS.projectCore,
      key: "CORE-4",
      title: "Draft v0.4 release notes",
      description:
        "Collect the design-review fixes and verification updates into a short release note.",
      status: "done",
      outcome: "done",
      summary: "Published release notes and verified every link.",
      parentId: null,
      repoId: "repo-core",
      repoName: "tessik",
      links: [],
      held: false,
      curvedLinked: true,
      curvedStatus: "done",
      createdAt: releaseCreatedAt,
      updatedAt: at(235),
      settledAt: at(235),
    },
    {
      id: MOCK_HUB_IDS.taskDeploy,
      projectId: MOCK_HUB_IDS.projectHarbor,
      key: "HARBOR-1",
      title: "Deploy staging hub",
      description:
        "Roll the staging hub to the new build after the sandbox policy is confirmed.",
      status: "open",
      outcome: null,
      summary: null,
      parentId: null,
      repoId: "repo-harbor",
      repoName: "harbor-web",
      links: [],
      held: true,
      curvedLinked: false,
      curvedStatus: null,
      createdAt: deployCreatedAt,
      updatedAt: at(60),
      settledAt: null,
    },
    {
      id: MOCK_HUB_IDS.taskSandbox,
      projectId: MOCK_HUB_IDS.projectHarbor,
      key: "HARBOR-2",
      title: "Tighten Card frame sandbox",
      description:
        "Keep Card frames script-only with no network access while preserving the bridge protocol.",
      status: "open",
      outcome: null,
      summary: null,
      parentId: null,
      repoId: "repo-harbor",
      repoName: "harbor-web",
      links: [
        {
          id: "link-blocks-gate-sandbox",
          kind: "blocks",
          subjectTaskId: MOCK_HUB_IDS.taskGate,
          objectTaskId: MOCK_HUB_IDS.taskSandbox,
        },
      ],
      held: false,
      curvedLinked: true,
      curvedStatus: "todo",
      createdAt: sandboxCreatedAt,
      updatedAt: at(150),
      settledAt: null,
    },
    {
      id: MOCK_HUB_IDS.taskTelemetry,
      projectId: MOCK_HUB_IDS.projectHarbor,
      key: "HARBOR-3",
      title: "Add loopback frame telemetry",
      description:
        "Record frame load timing and bridge round trips in the local dev server without sending data off-device.",
      status: "open",
      outcome: null,
      summary: null,
      parentId: null,
      repoId: "repo-harbor",
      repoName: "harbor-web",
      links: [],
      held: false,
      curvedLinked: true,
      curvedStatus: "todo",
      createdAt: telemetryCreatedAt,
      updatedAt: at(120),
      settledAt: null,
    },
    {
      id: MOCK_HUB_IDS.taskPersonal,
      projectId: MOCK_HUB_IDS.projectPersonal,
      key: "PERSONAL-1",
      title: "Capture prototype notes",
      description:
        "Write down the interaction details worth keeping before the next design pass.",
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
      createdAt: personalCreatedAt,
      updatedAt: at(90),
      settledAt: null,
    },
  ];

  const drones: MockJsonRecord[] = [
    {
      id: MOCK_HUB_IDS.droneActivity,
      taskId: MOCK_HUB_IDS.taskActivity,
      status: "running",
      modelRole: "builder",
      report: null,
      evidence: null,
      createdAt: at(20),
      updatedAt: at(8),
    },
    {
      id: MOCK_HUB_IDS.droneRelease,
      taskId: MOCK_HUB_IDS.taskRelease,
      status: "done",
      modelRole: "builder",
      report: "Published release notes and checked every link.",
      evidence: {
        whatChanged:
          "Drafted the v0.4 release notes and wired them into the project README.",
        verified:
          "Every command in the verification checklist ran green.",
        risk: "Release summary may need a wording pass from the project owner.",
        notDone: "No release branch was pushed or tagged.",
        pictures: { before: [], after: [] },
        checks: [
          { name: "Verify gates", status: "passed" },
          { name: "Browser suite", status: "passed" },
        ],
      },
      createdAt: at(420),
      updatedAt: at(235),
    },
  ];

  const sessions: MockJsonRecord[] = [
    {
      id: MOCK_HUB_IDS.sessionMind,
      kind: "mind",
      status: "open",
      updatedAt: at(42),
    },
  ];

  const pairedDevice: MockJsonRecord = {
    id: MOCK_HUB_IDS.devicePaired,
    name: "Workstation",
    model: "Framework 13",
    status: "paired",
    pairedAt: at(4320),
    lastSeenAt: at(2),
    revokedAt: null,
  };
  const devices: MockJsonRecord[] = [pairedDevice];

  const cards: MockJsonRecord[] = [
    {
      id: MOCK_HUB_IDS.cardDecision,
      projectId: MOCK_HUB_IDS.projectCore,
      taskId: MOCK_HUB_IDS.taskGate,
      droneId: null,
      sessionId: MOCK_HUB_IDS.sessionMind,
      author: "host",
      title: "Could not reach DeepSeek",
      status: "open",
      currentRevisionId: MOCK_HUB_IDS.cardDecisionRevision,
      actions: [
        {
          id: "action_retry",
          label: "Try again",
          danger: false,
          declines: false,
          effect: { type: "retry_turn" },
        },
        { id: "action_wait", label: "Keep waiting", default: true },
      ],
      readAt: null,
      answeredAt: null,
      withdrawnAt: null,
      createdAt: at(26),
      updatedAt: at(26),
    },
    {
      id: MOCK_HUB_IDS.cardPlan,
      projectId: MOCK_HUB_IDS.projectCore,
      taskId: MOCK_HUB_IDS.taskGate,
      droneId: null,
      sessionId: null,
      author: "mind",
      title: "Release plan ready",
      status: "open",
      currentRevisionId: MOCK_HUB_IDS.cardPlanRevision,
      actions: [],
      readAt: at(84),
      answeredAt: null,
      withdrawnAt: null,
      createdAt: at(90),
      updatedAt: at(90),
    },
    {
      id: MOCK_HUB_IDS.cardSandbox,
      projectId: MOCK_HUB_IDS.projectHarbor,
      taskId: MOCK_HUB_IDS.taskSandbox,
      droneId: null,
      sessionId: null,
      author: "mind",
      title: "Sandbox check results",
      status: "open",
      currentRevisionId: MOCK_HUB_IDS.cardSandboxRevision,
      actions: [],
      readAt: null,
      answeredAt: null,
      withdrawnAt: null,
      createdAt: at(70),
      updatedAt: at(70),
    },
    {
      id: MOCK_HUB_IDS.cardAnswered,
      projectId: MOCK_HUB_IDS.projectHarbor,
      taskId: MOCK_HUB_IDS.taskDeploy,
      droneId: null,
      sessionId: null,
      author: "host",
      title: "Retry the staging deploy?",
      status: "answered",
      currentRevisionId: MOCK_HUB_IDS.cardAnsweredRevision,
      actions: [
        {
          id: "action_retry",
          label: "Retry deploy",
          danger: false,
          declines: false,
          effect: { type: "retry_turn" },
        },
        { id: "action_wait", label: "Wait", default: true },
      ],
      readAt: at(185),
      answeredAt: at(180),
      withdrawnAt: null,
      createdAt: at(200),
      updatedAt: at(180),
    },
    {
      id: MOCK_HUB_IDS.cardWithdrawn,
      projectId: MOCK_HUB_IDS.projectCore,
      taskId: MOCK_HUB_IDS.taskFind,
      droneId: null,
      sessionId: null,
      author: "mind",
      title: "Draft Card Find scope note",
      status: "withdrawn",
      currentRevisionId: MOCK_HUB_IDS.cardWithdrawnRevision,
      actions: [],
      readAt: null,
      answeredAt: null,
      withdrawnAt: at(1430),
      createdAt: at(1440),
      updatedAt: at(1430),
    },
  ];

  const decisionBody =
    "<h2>Provider unavailable</h2><p>DeepSeek did not answer while Tessik was preparing the release checklist. Nothing in your workspace was changed.</p><p>Try the turn again, or keep waiting while the provider recovers.</p>";
  const planBody =
    "<h2>Release plan</h2><p>The release checklist is ready for review.</p><ol><li>Run the generated-artifact drift checks.</li><li>Run strict TypeScript and the Bun test suite.</li><li>Run the browser suite against the built UI.</li></ol><p>Every step must pass before the release is published.</p>";
  const sandboxBody =
    "<h2>Sandbox policy check</h2><p>The Card frame stays script-only with no network access.</p><ul><li>Scripts only: passed</li><li>Network requests blocked: passed</li><li>Bridge protocol: passed</li></ul>";
  const answeredBody =
    "<p>The staging deploy timed out after the health check exhausted its retries. Retry the deploy once the hub is reachable again.</p>";
  const withdrawnBody =
    "<p>This draft was replaced by the updated Card Find scope note.</p>";

  const cardRevisions = new Map<string, MockJsonRecord>([
    [
      `${MOCK_HUB_IDS.cardDecision}:${MOCK_HUB_IDS.cardDecisionRevision}`,
      revision(
        MOCK_HUB_IDS.cardDecision,
        MOCK_HUB_IDS.cardDecisionRevision,
        decisionBody,
        at(26),
      ),
    ],
    [
      `${MOCK_HUB_IDS.cardPlan}:${MOCK_HUB_IDS.cardPlanRevision}`,
      revision(
        MOCK_HUB_IDS.cardPlan,
        MOCK_HUB_IDS.cardPlanRevision,
        planBody,
        at(90),
      ),
    ],
    [
      `${MOCK_HUB_IDS.cardSandbox}:${MOCK_HUB_IDS.cardSandboxRevision}`,
      revision(
        MOCK_HUB_IDS.cardSandbox,
        MOCK_HUB_IDS.cardSandboxRevision,
        sandboxBody,
        at(70),
      ),
    ],
    [
      `${MOCK_HUB_IDS.cardAnswered}:${MOCK_HUB_IDS.cardAnsweredRevision}`,
      revision(
        MOCK_HUB_IDS.cardAnswered,
        MOCK_HUB_IDS.cardAnsweredRevision,
        answeredBody,
        at(200),
      ),
    ],
    [
      `${MOCK_HUB_IDS.cardWithdrawn}:${MOCK_HUB_IDS.cardWithdrawnRevision}`,
      revision(
        MOCK_HUB_IDS.cardWithdrawn,
        MOCK_HUB_IDS.cardWithdrawnRevision,
        withdrawnBody,
        at(1440),
      ),
    ],
  ]);

  const cardEvidence = new Map<string, MockJsonRecord | null>([
    [
      MOCK_HUB_IDS.cardDecision,
      {
        whatChanged:
          "No files or settings were changed because the turn stopped before it could edit anything.",
        verified: "The provider health check failed with a timeout.",
        risk: "The release checklist cannot finish until a provider responds.",
        notDone: "Provider credentials and model settings were not changed.",
        pictures: { before: [], after: [] },
        checks: [
          {
            name: "Provider health",
            status: "failed",
            summary: "Request timed out after 30 seconds.",
          },
        ],
      },
    ],
    [MOCK_HUB_IDS.cardPlan, null],
    [MOCK_HUB_IDS.cardSandbox, null],
    [MOCK_HUB_IDS.cardAnswered, null],
    [MOCK_HUB_IDS.cardWithdrawn, null],
  ]);

  const cardMessages = new Map<string, MockJsonRecord[]>([
    [
      MOCK_HUB_IDS.cardDecision,
      [
        {
          id: "0190d8f0-0000-7000-8000-000000000301",
          cardId: MOCK_HUB_IDS.cardDecision,
          author: "host",
          body: "DeepSeek did not respond. Choose how to continue.",
          createdAt: at(26),
        },
        {
          id: "0190d8f0-0000-7000-8000-000000000302",
          cardId: MOCK_HUB_IDS.cardDecision,
          author: "mind",
          body: "I will retry as soon as you choose an option.",
          createdAt: at(25),
        },
      ],
    ],
    [
      MOCK_HUB_IDS.cardPlan,
      [
        {
          id: "0190d8f0-0000-7000-8000-000000000303",
          cardId: MOCK_HUB_IDS.cardPlan,
          author: "mind",
          body: "The checklist covers drift gates, type safety, unit tests, and the browser suite.",
          createdAt: at(89),
        },
      ],
    ],
    [MOCK_HUB_IDS.cardSandbox, []],
    [
      MOCK_HUB_IDS.cardAnswered,
      [
        {
          id: "0190d8f0-0000-7000-8000-000000000304",
          cardId: MOCK_HUB_IDS.cardAnswered,
          author: "host",
          body: "Retry the staging deploy once the hub is reachable again.",
          createdAt: at(200),
        },
      ],
    ],
    [MOCK_HUB_IDS.cardWithdrawn, []],
  ]);

  const activityEvents: MockJsonRecord[] = [
    {
      seq: 1,
      type: "task_created",
      actor: { kind: "mind" },
      createdAt: gateCreatedAt,
      refs: {
        projectId: MOCK_HUB_IDS.projectCore,
        taskId: MOCK_HUB_IDS.taskGate,
        droneId: null,
        cardId: null,
        sessionId: null,
      },
      payload: {
        taskId: MOCK_HUB_IDS.taskGate,
        taskKey: "CORE-1",
        taskTitle: "Ship verification gates",
        status: "open",
      },
    },
    {
      seq: 2,
      type: "task_created",
      actor: { kind: "mind" },
      createdAt: sandboxCreatedAt,
      refs: {
        projectId: MOCK_HUB_IDS.projectHarbor,
        taskId: MOCK_HUB_IDS.taskSandbox,
        droneId: null,
        cardId: null,
        sessionId: null,
      },
      payload: {
        taskId: MOCK_HUB_IDS.taskSandbox,
        taskKey: "HARBOR-2",
        taskTitle: "Tighten Card frame sandbox",
        status: "open",
      },
    },
    {
      seq: 3,
      type: "card_created",
      actor: { kind: "mind" },
      createdAt: at(1440),
      refs: {
        projectId: MOCK_HUB_IDS.projectCore,
        taskId: MOCK_HUB_IDS.taskFind,
        droneId: null,
        cardId: MOCK_HUB_IDS.cardWithdrawn,
        sessionId: null,
      },
      payload: {
        cardId: MOCK_HUB_IDS.cardWithdrawn,
        cardTitle: "Draft Card Find scope note",
        status: "open",
      },
    },
    {
      seq: 4,
      type: "card_withdrawn",
      actor: { kind: "mind" },
      createdAt: at(1430),
      refs: {
        projectId: MOCK_HUB_IDS.projectCore,
        taskId: MOCK_HUB_IDS.taskFind,
        droneId: null,
        cardId: MOCK_HUB_IDS.cardWithdrawn,
        sessionId: null,
      },
      payload: {
        cardId: MOCK_HUB_IDS.cardWithdrawn,
        cardTitle: "Draft Card Find scope note",
        status: "withdrawn",
      },
    },
    {
      seq: 5,
      type: "drone_dispatched",
      actor: { kind: "host" },
      createdAt: at(420),
      refs: {
        projectId: MOCK_HUB_IDS.projectCore,
        taskId: MOCK_HUB_IDS.taskRelease,
        droneId: MOCK_HUB_IDS.droneRelease,
        cardId: null,
        sessionId: null,
      },
      payload: {
        droneId: MOCK_HUB_IDS.droneRelease,
        droneTaskId: MOCK_HUB_IDS.taskRelease,
        taskId: MOCK_HUB_IDS.taskRelease,
        taskKey: "CORE-4",
        taskTitle: "Draft v0.4 release notes",
      },
    },
    {
      seq: 6,
      type: "drone_reported",
      actor: { kind: "drone" },
      createdAt: at(260),
      refs: {
        projectId: MOCK_HUB_IDS.projectCore,
        taskId: MOCK_HUB_IDS.taskRelease,
        droneId: MOCK_HUB_IDS.droneRelease,
        cardId: null,
        sessionId: null,
      },
      payload: {
        droneId: MOCK_HUB_IDS.droneRelease,
        droneTaskId: MOCK_HUB_IDS.taskRelease,
        taskId: MOCK_HUB_IDS.taskRelease,
        taskKey: "CORE-4",
        taskTitle: "Draft v0.4 release notes",
        status: "done",
      },
    },
    {
      seq: 7,
      type: "drone_finished",
      actor: { kind: "host" },
      createdAt: at(245),
      refs: {
        projectId: MOCK_HUB_IDS.projectCore,
        taskId: MOCK_HUB_IDS.taskRelease,
        droneId: MOCK_HUB_IDS.droneRelease,
        cardId: null,
        sessionId: null,
      },
      payload: {
        droneId: MOCK_HUB_IDS.droneRelease,
        droneTaskId: MOCK_HUB_IDS.taskRelease,
        taskId: MOCK_HUB_IDS.taskRelease,
        taskKey: "CORE-4",
        taskTitle: "Draft v0.4 release notes",
        status: "done",
      },
    },
    {
      seq: 8,
      type: "task_settled",
      actor: { kind: "host" },
      createdAt: at(240),
      refs: {
        projectId: MOCK_HUB_IDS.projectCore,
        taskId: MOCK_HUB_IDS.taskRelease,
        droneId: null,
        cardId: null,
        sessionId: null,
      },
      payload: {
        taskId: MOCK_HUB_IDS.taskRelease,
        taskKey: "CORE-4",
        taskTitle: "Draft v0.4 release notes",
        outcome: "done",
        summary: "Published release notes and verified every link.",
      },
    },
    {
      seq: 9,
      type: "card_answered",
      actor: { kind: "host" },
      createdAt: at(180),
      refs: {
        projectId: MOCK_HUB_IDS.projectHarbor,
        taskId: MOCK_HUB_IDS.taskDeploy,
        droneId: null,
        cardId: MOCK_HUB_IDS.cardAnswered,
        sessionId: null,
      },
      payload: {
        cardId: MOCK_HUB_IDS.cardAnswered,
        cardTitle: "Retry the staging deploy?",
        status: "answered",
      },
    },
    {
      seq: 10,
      type: "task_status_changed",
      actor: { kind: "host" },
      createdAt: at(100),
      refs: {
        projectId: MOCK_HUB_IDS.projectCore,
        taskId: MOCK_HUB_IDS.taskActivity,
        droneId: null,
        cardId: null,
        sessionId: null,
      },
      payload: {
        taskId: MOCK_HUB_IDS.taskActivity,
        taskKey: "CORE-3",
        taskTitle: "Polish live Activity feed",
        fromStatus: "open",
        toStatus: "active",
      },
    },
    {
      seq: 11,
      type: "card_created",
      actor: { kind: "mind" },
      createdAt: at(90),
      refs: {
        projectId: MOCK_HUB_IDS.projectCore,
        taskId: MOCK_HUB_IDS.taskGate,
        droneId: null,
        cardId: MOCK_HUB_IDS.cardPlan,
        sessionId: null,
      },
      payload: {
        cardId: MOCK_HUB_IDS.cardPlan,
        cardTitle: "Release plan ready",
        status: "open",
      },
    },
    {
      seq: 12,
      type: "card_created",
      actor: { kind: "mind" },
      createdAt: at(70),
      refs: {
        projectId: MOCK_HUB_IDS.projectHarbor,
        taskId: MOCK_HUB_IDS.taskSandbox,
        droneId: null,
        cardId: MOCK_HUB_IDS.cardSandbox,
        sessionId: null,
      },
      payload: {
        cardId: MOCK_HUB_IDS.cardSandbox,
        cardTitle: "Sandbox check results",
        status: "open",
      },
    },
    {
      seq: 13,
      type: "card_created",
      actor: { kind: "host" },
      createdAt: at(26),
      refs: {
        projectId: MOCK_HUB_IDS.projectCore,
        taskId: MOCK_HUB_IDS.taskGate,
        droneId: null,
        cardId: MOCK_HUB_IDS.cardDecision,
        sessionId: MOCK_HUB_IDS.sessionMind,
      },
      payload: {
        cardId: MOCK_HUB_IDS.cardDecision,
        cardTitle: "Could not reach DeepSeek",
        status: "open",
      },
    },
    {
      seq: 14,
      type: "drone_dispatched",
      actor: { kind: "host" },
      createdAt: at(20),
      refs: {
        projectId: MOCK_HUB_IDS.projectCore,
        taskId: MOCK_HUB_IDS.taskActivity,
        droneId: MOCK_HUB_IDS.droneActivity,
        cardId: null,
        sessionId: null,
      },
      payload: {
        droneId: MOCK_HUB_IDS.droneActivity,
        droneTaskId: MOCK_HUB_IDS.taskActivity,
        taskId: MOCK_HUB_IDS.taskActivity,
        taskKey: "CORE-3",
        taskTitle: "Polish live Activity feed",
      },
    },
  ];

  const snapshot: MockJsonRecord = {
    protocolVersion: "1.0.0",
    recordId: MOCK_HUB_IDS.record,
    seq: activityEvents.length,
    hubName: "Studio",
    projects,
    tasks,
    drones,
    sessions,
    cards,
    settings: {},
    devices,
    standingDirections: [],
  };

  const settings: MockJsonRecord = {
    modelRoles: [
      {
        role: "mind",
        provider: "deepseek",
        modelId: "deepseek-v4-flash",
        thinkingLevel: "high",
      },
      {
        role: "drone",
        provider: "deepseek",
        modelId: "deepseek-v4-flash",
        thinkingLevel: "high",
      },
      {
        role: "special_circumstances",
        provider: "zai",
        modelId: "glm-5.3-flashx",
        thinkingLevel: "medium",
      },
      {
        role: "sub_mind",
        provider: "local_jev",
        modelId: "jev-1.14",
        thinkingLevel: null,
      },
    ],
    providers: [
      { provider: "deepseek", configured: true, verification: "verified" },
      { provider: "zai", configured: false, verification: "unverified" },
    ],
    devices,
    relay: { status: "unconfigured", url: null },
  };

  const transcript: MockJsonRecord[] = [
    {
      id: "0190d8f0-0000-7000-8000-000000000401",
      type: "user_message",
      content: {
        messageId: "0190d8f0-0000-7000-8000-000000000402",
        text: "Show me the release plan for Core.",
      },
      createdAt: at(130),
    },
    {
      id: "0190d8f0-0000-7000-8000-000000000403",
      type: "assistant_message",
      content: {
        messageId: "0190d8f0-0000-7000-8000-000000000404",
        text: "The release plan is ready: run the drift checks, strict TypeScript, Bun tests, and the browser suite before publishing.",
      },
      createdAt: at(128),
    },
    {
      id: "0190d8f0-0000-7000-8000-000000000405",
      type: "user_message",
      content: {
        messageId: "0190d8f0-0000-7000-8000-000000000406",
        text: "What is still blocking Harbor?",
      },
      createdAt: at(110),
    },
    {
      id: "0190d8f0-0000-7000-8000-000000000407",
      type: "assistant_message",
      content: {
        messageId: "0190d8f0-0000-7000-8000-000000000408",
        text: "HARBOR-1 is on hold, and HARBOR-2 is waiting for CORE-1 to settle.",
      },
      createdAt: at(108),
    },
    {
      id: "0190d8f0-0000-7000-8000-000000000409",
      type: "user_message",
      content: {
        messageId: "0190d8f0-0000-7000-8000-000000000410",
        text: "Keep the Card frames script-only.",
      },
      createdAt: at(45),
    },
    {
      id: "0190d8f0-0000-7000-8000-000000000411",
      type: "assistant_message",
      content: {
        messageId: "0190d8f0-0000-7000-8000-000000000412",
        text: "Understood. I will keep the Card frame sandbox script-only with no network access.",
      },
      createdAt: at(42),
    },
  ];

  const droneTranscripts = new Map<string, MockJsonRecord[]>([
    [
      MOCK_HUB_IDS.droneActivity,
      [
        {
          id: "0190d8f0-0000-7000-8000-000000000501",
          role: "user",
          text: "Polish the Activity feed states and wire day grouping.",
          createdAt: at(20),
        },
        {
          id: "0190d8f0-0000-7000-8000-000000000502",
          role: "tool",
          text: "Read desktop/ui/src/activity/ActivityStage.tsx",
          createdAt: at(19),
        },
        {
          id: "0190d8f0-0000-7000-8000-000000000503",
          role: "assistant",
          text: "The event list now groups by day and clickable rows jump to the related Card or Task. I am checking the empty-state copy next.",
          createdAt: at(12),
        },
      ],
    ],
    [
      MOCK_HUB_IDS.droneRelease,
      [
        {
          id: "0190d8f0-0000-7000-8000-000000000511",
          role: "user",
          text: "Summarize the release changes and verify each link.",
          createdAt: at(400),
        },
        {
          id: "0190d8f0-0000-7000-8000-000000000512",
          role: "tool",
          text: "Ran drift checks, strict TypeScript, Bun tests, and browser suite.",
          createdAt: at(250),
        },
        {
          id: "0190d8f0-0000-7000-8000-000000000513",
          role: "assistant",
          text: "Release notes drafted. All links resolve and the verification commands pass.",
          createdAt: at(240),
        },
      ],
    ],
  ]);

  return {
    snapshot,
    cards,
    projects,
    tasks,
    drones,
    sessions,
    devices,
    cardEvidence,
    cardRevisions,
    cardMessages,
    activityEvents,
    settings,
    transcript,
    droneTranscripts,
  };
}
