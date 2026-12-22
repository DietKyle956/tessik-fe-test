import type { Browser, BrowserContext, Page } from "playwright";

export interface SuiteReport {
  name: string;
  checks: number;
  passed: number;
  failures: string[];
}

export interface Checker {
  readonly report: SuiteReport;
  check(name: string, condition: boolean, detail?: string): boolean;
  fail(name: string, detail: string): void;
}

export interface AppRequestRecord {
  method: string;
  path: string;
  url: string;
  headers: Record<string, string>;
  body: string;
}

export interface AppCommandRequest {
  commandId: string;
  command: {
    type: string;
    content?: Record<string, unknown>;
  };
}

export interface TauriNotificationOptions {
  title: string;
  body?: string;
  extra?: Record<string, unknown>;
  id?: number;
}

export interface AppSeedOptions {
  hubName?: string;
  seq?: number;
  hubCards?: readonly unknown[];
  hubProjects?: readonly unknown[];
  hubTasks?: readonly unknown[];
  hubDrones?: readonly unknown[];
  hubSessions?: readonly unknown[];
  hubDevices?: readonly unknown[];
  hubSettings?: Record<string, unknown>;
  cardDetails?: Record<string, unknown>;
  /** Keyed by `${cardId}:${revisionId}`. */
  cardRevisions?: Record<string, unknown>;
  cardMessages?: Record<string, readonly unknown[]>;
  activityEvents?: unknown;
  settingsOverview?: unknown;
  conversationTranscripts?: Record<string, unknown>;
  taskTimelines?: Record<string, readonly unknown[]>;
  droneTranscripts?: Record<string, readonly unknown[]>;
  notificationPermission?: "granted" | "denied" | "default";
  windowFocused?: boolean;
}

export interface AppPageOptions extends AppSeedOptions {
  viewport?: { width: number; height: number };
  reducedMotion?: "reduce" | "no-preference";
  localStorage?: Record<string, string>;
  /** Wait for the seeded connection to reach live before returning. Default true. */
  waitForLive?: boolean;
  /** Make GET /api/snapshot return a retryable 500. Default false. */
  snapshotFailing?: boolean;
  /** Additional pre-load init script content (e.g. WebGL instrumentation). */
  initScript?: string;
}

export interface AppPageHandle {
  context: BrowserContext;
  page: Page;
  pageErrors: string[];
  consoleErrors: string[];
  pushFrame(frame: Record<string, unknown>): Promise<void>;
  pushEvent(event: Record<string, unknown>): Promise<void>;
  setWindowFocused(focused: boolean): Promise<void>;
  setNotificationPermission(
    state: "granted" | "denied" | "default",
  ): Promise<void>;
  setSnapshotFailure(failing: boolean): Promise<void>;
  closeWebSocket(): Promise<void>;
  triggerNotificationAction(event: {
    actionId: string;
    notification?: {
      id?: number;
      extra?: Record<string, unknown>;
    };
  }): Promise<void>;
  getNotifications(): Promise<TauriNotificationOptions[]>;
  getRequests(): Promise<AppRequestRecord[]>;
  getCommandRequests(): Promise<AppCommandRequest[]>;
  getWsSent(): Promise<Array<Record<string, unknown>>>;
  close(): Promise<void>;
}

export interface BrowserSuiteContext {
  browser: Browser;
  appUrl: string;
  harnessUrl: string;
  axeSource: string;
  log(message: string): void;
  openApp(options?: AppPageOptions): Promise<AppPageHandle>;
}

export interface BrowserSuite {
  name: string;
  run(context: BrowserSuiteContext): Promise<SuiteReport>;
}
