import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { formatMessage, getMessage } from "../generated/messages";
import { formatDate, formatTime } from "../lib/format";
import SettingsStage, {
  SettingsDevicesSection,
  SettingsProvidersSection,
} from "./SettingsStage";
import {
  CHAT_PROVIDERS,
  DEFAULT_MODEL_ROLES,
  MODEL_ROLES,
  type DeviceRecord,
  type ProviderStatusRow,
  type SettingsDataSource,
  type SettingsOverview,
  type SettingsProjectRecord,
  type SettingsStageProps,
} from "./settingsWire";

const BASE_PROPS: SettingsStageProps = {
  section: "general",
  hubName: null,
  projects: [],
  dataSource: null,
};

function renderStage(
  overrides: Partial<SettingsStageProps> = {},
): string {
  return renderToStaticMarkup(
    <SettingsStage {...BASE_PROPS} {...overrides} />,
  );
}

function renderWithSection(section: SettingsStageProps["section"]): string {
  return renderStage({ section });
}

const STUB_DATA_SOURCE: SettingsDataSource = {
  async fetchOverview() {
    throw new Error("unused");
  },
  async setHubName(hubName) {
    return hubName;
  },
  async setModelRole(assignment) {
    return assignment;
  },
  async startProviderSignIn(provider) {
    return { provider, verification: null, authUrl: null };
  },
  async startDevicePairing() {
    return {
      link: "https://example.test/pair",
      expiresAt: "2026-12-21T00:00:00.000Z",
    };
  },
  async respondToPairing() {},
  async revokeDevice() {},
  async updateProject(input) {
    return {
      id: input.projectId,
      key: "KEY",
      name: input.name,
      kind: "standard" as const,
      autonomy: input.autonomy,
      defaultRepoName: null,
      curvedProjectKey: null,
      personal: false,
    };
  },
  async eraseAllData() {},
};

const MODEL_ROLE_LABEL_IDS = {
  mind: "settings.modelRoles.role.mind",
  drone: "settings.modelRoles.role.drone",
  special_circumstances: "settings.modelRoles.role.special_circumstances",
  sub_mind: "settings.modelRoles.role.sub_mind",
} as const;

const EMPTY_OVERVIEW: SettingsOverview = {
  modelRoles: DEFAULT_MODEL_ROLES.map((entry) => ({ ...entry })),
  providers: CHAT_PROVIDERS.map((provider) => ({
    provider,
    configured: false,
    verification: "unverified",
  })),
  devices: [],
  relay: { status: "unconfigured", url: null },
};

function deviceChunk(html: string, deviceId: string): string {
  const marker = `data-settings-device="${deviceId}"`;
  const start = html.indexOf(marker);
  if (start === -1) {
    return "";
  }
  const end = html.indexOf("</li>", start);
  return html.slice(start, end === -1 ? undefined : end);
}

describe("SettingsStage navigation", () => {
  test("renders the six sections in order with tablist semantics and no Appearance", () => {
    const html = renderStage({ section: "providers" });

    const tabs = [...html.matchAll(/data-settings-tab="([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(tabs).toEqual([
      "general",
      "modelRoles",
      "providers",
      "projects",
      "devices",
      "data",
    ]);
    expect(html).toContain('role="tablist"');
    expect(html).not.toContain("<nav");
    expect(html).toMatch(
      /<div(?=[^>]*class="settings-subnav")(?=[^>]*role="tablist")(?=[^>]*aria-orientation="horizontal")[^>]*>/,
    );
    expect(html).toContain('aria-orientation="horizontal"');
    expect(html).toContain(
      `aria-label="${getMessage("settings.subnav.label")}"`,
    );
    expect(html.toLowerCase()).not.toContain("appearance");
    expect(html).not.toContain('data-settings-tab="appearance"');

    for (const label of [
      "settings.section.general",
      "settings.section.modelRoles",
      "settings.section.providers",
      "settings.section.projects",
      "settings.section.devices",
      "settings.section.data",
    ] as const) {
      expect(html).toContain(getMessage(label));
    }

    expect(html).toContain('data-settings-panel="providers"');
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain('id="settings-panel-providers"');
    expect(html).toContain('aria-labelledby="settings-tab-providers"');
    expect(html).toContain(
      `<h2 class="sr-only">${getMessage("settings.section.providers")}</h2>`,
    );
    expect(html.indexOf(`<h2 class="sr-only">`)).toBeLessThan(
      html.indexOf(getMessage("settings.providers.description")),
    );
    expect(html).toContain(getMessage("settings.providers.description"));
    expect(html).not.toContain(getMessage("settings.general.description"));
  });

  test("applies roving tabindex and ARIA tab-to-panel linkage", () => {
    const html = renderStage({ section: "modelRoles" });

    expect(html.match(/role="tab"/g)?.length).toBe(6);
    expect(html.match(/aria-selected="true"/g)?.length).toBe(1);
    expect(html.match(/tabindex="-1"/g)?.length).toBe(5);
    expect(html.match(/tabindex="0"/g)?.length).toBe(1);
    expect(html).toMatch(
      /<button(?=[^>]*data-settings-tab="modelRoles")(?=[^>]*role="tab")(?=[^>]*aria-selected="true")(?=[^>]*aria-controls="settings-panel-modelRoles")(?=[^>]*tabindex="0")[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-settings-tab="general")(?=[^>]*role="tab")(?=[^>]*aria-selected="false")(?=[^>]*aria-controls="settings-panel-general")(?=[^>]*tabindex="-1")[^>]*>/,
    );
    expect(html).toContain('id="settings-panel-modelRoles"');
    expect(html).toContain('aria-labelledby="settings-tab-modelRoles"');
  });

  test("renders providers panel when deep-linked through section prop", () => {
    const html = renderStage({ section: "providers" });

    expect(html).toMatch(
      /<button(?=[^>]*data-settings-tab="providers")(?=[^>]*aria-selected="true")[^>]*>/,
    );
    expect(html).toContain('data-settings-panel="providers"');
    expect(html).not.toContain('data-settings-panel="general"');
  });
});

describe("SettingsStage loading and error states", () => {
  test("renders loading status for the loading prop", () => {
    const html = renderStage({ section: "general", loading: true });

    expect(html).toContain('data-settings-loading=""');
    expect(html).toContain('role="status"');
    expect(html).toContain(getMessage("settings.loading"));
    expect(html).not.toContain("data-settings-tab");
  });

  test("renders loading status while initial overview fetch is pending", () => {
    const html = renderStage({
      section: "providers",
      dataSource: STUB_DATA_SOURCE,
    });

    expect(html).toContain('role="status"');
    expect(html).toContain(getMessage("settings.loading"));
  });

  test("renders an alert with retry for the error prop", () => {
    const html = renderStage({ section: "general", error: true });

    expect(html).toContain('data-settings-error=""');
    expect(html).toContain('role="alert"');
    expect(html).toContain(getMessage("settings.error.load"));
    expect(html).toContain("data-settings-retry");
    expect(html).toContain(getMessage("settings.retry"));
  });
});

describe("SettingsStage General", () => {
  test("renders hub name input with value, help copy, and disabled save when unchanged", () => {
    const html = renderStage({ section: "general", hubName: "Studio Hub" });

    expect(html).toContain(getMessage("settings.general.description"));
    expect(html).toContain(getMessage("settings.general.hubName.label"));
    expect(html).toContain(getMessage("settings.general.hubName.help"));
    expect(html).toMatch(
      /<input(?=[^>]*data-settings-hub-name-input="")(?=[^>]*value="Studio Hub")[^>]*>/,
    );
    expect(html).toMatch(
      /<button(?=[^>]*data-settings-hub-name-save="")(?=[^>]*disabled="")[^>]*>/,
    );
    expect(html).toContain(getMessage("settings.general.save"));
  });
});

describe("SettingsStage Model roles", () => {
  test("renders compact role rows in order with only mind selected", () => {
    const html = renderWithSection("modelRoles");

    expect(html).toContain(getMessage("settings.modelRoles.description"));
    expect(html).toMatch(
      /<div(?=[^>]*class="settings-model-role-rows")(?=[^>]*role="group")(?=[^>]*aria-label="[^"]+")[^>]*>/,
    );

    const rowMarkers = MODEL_ROLES.map(
      (role) => `data-settings-model-role-row="${role}"`,
    );
    const rows = [
      ...html.matchAll(/data-settings-model-role-row="([^"]+)"/g),
    ].map((match) => match[1]);
    expect(rows).toEqual([...MODEL_ROLES]);
    expect(html.match(/aria-pressed="true"/g)?.length).toBe(1);
    expect(html.match(/aria-pressed="false"/g)?.length).toBe(
      MODEL_ROLES.length - 1,
    );

    MODEL_ROLES.forEach((role, index) => {
      const start = html.indexOf(rowMarkers[index] ?? "");
      const nextMarker = rowMarkers[index + 1];
      const end = nextMarker === undefined ? undefined : html.indexOf(nextMarker);
      const rowHtml = html.slice(start, end === -1 ? undefined : end);
      expect(rowHtml).toContain(getMessage(MODEL_ROLE_LABEL_IDS[role]));
      expect(rowHtml).toContain('data-settings-model-summary="provider"');
      expect(rowHtml).toContain('data-settings-model-summary="model"');
      if (role === "mind") {
        expect(rowHtml).toContain('aria-pressed="true"');
      } else {
        expect(rowHtml).toContain('aria-pressed="false"');
      }
    });

    const mindStart = html.indexOf(rowMarkers[0] ?? "");
    const mindEnd = html.indexOf(rowMarkers[1] ?? "");
    const mindRow = html.slice(mindStart, mindEnd);
    expect(mindRow).toContain(
      getMessage("settings.modelRoles.provider.deepseek"),
    );
    expect(mindRow).toContain("deepseek-v4-flash");
    expect(mindRow).toContain(getMessage("settings.modelRoles.thinking.high"));

    const droneStart = html.indexOf(rowMarkers[1] ?? "");
    const specialStart = html.indexOf(rowMarkers[2] ?? "");
    const droneRow = html.slice(droneStart, specialStart);
    expect(droneRow).toContain(
      getMessage("settings.modelRoles.provider.deepseek"),
    );
    expect(droneRow).toContain("deepseek-v4-flash");
    expect(droneRow).toContain(getMessage("settings.modelRoles.thinking.high"));

    const specialStartRow = html.indexOf(rowMarkers[2] ?? "");
    const subMindStart = html.indexOf(rowMarkers[3] ?? "");
    const specialRow = html.slice(specialStartRow, subMindStart);
    expect(specialRow).toContain(getMessage("settings.modelRoles.provider.zai"));
    expect(specialRow).toContain("glm-5.3-flashx");
    expect(specialRow).toContain(
      getMessage("settings.modelRoles.thinking.high"),
    );

    const editorStart = html.indexOf(
      '<form class="settings-model-role"',
    );
    const subMindRow = html.slice(subMindStart, editorStart);
    expect(subMindRow).toContain(
      getMessage("settings.modelRoles.provider.local_jev"),
    );
    expect(subMindRow).toContain("jev-1.14");
    expect(subMindRow).not.toContain(
      'data-settings-model-summary="thinking"',
    );
    expect(subMindRow).not.toContain(
      getMessage("settings.modelRoles.provider.deepseek"),
    );
    expect(subMindRow).not.toContain(
      getMessage("settings.modelRoles.provider.zai"),
    );
  });

  test("renders exactly one editor for the selected mind role", () => {
    const html = renderWithSection("modelRoles");

    const editors = [
      ...html.matchAll(/data-settings-model-role="([^"]+)"/g),
    ].map((match) => match[1]);
    expect(editors).toEqual(["mind"]);
    expect(html.match(/class="settings-model-role"/g)?.length).toBe(1);

    const editorStart = html.indexOf('<form');
    const editorEnd = html.indexOf("</form>", editorStart);
    const editorHtml = html.slice(editorStart, editorEnd + "</form>".length);
    expect(editorHtml).toContain('data-settings-model-role="mind"');
    expect(editorHtml).toContain('class="settings-model-role-fields"');
    expect(editorHtml).toContain(
      getMessage("settings.modelRoles.provider.deepseek"),
    );
    expect(editorHtml).toContain(getMessage("settings.modelRoles.provider.zai"));
    expect(editorHtml).toContain('value="deepseek-v4-flash"');
    expect(editorHtml).toContain(
      getMessage("settings.modelRoles.field.thinking"),
    );
    expect(editorHtml).toContain(getMessage("settings.modelRoles.thinking.low"));
    expect(editorHtml).toContain(
      getMessage("settings.modelRoles.thinking.medium"),
    );
    expect(editorHtml).toContain(getMessage("settings.modelRoles.thinking.high"));
    expect(editorHtml).toContain("data-settings-model-save");
    expect(editorHtml).toMatch(
      /<button(?=[^>]*data-settings-model-save="")(?=[^>]*disabled="")[^>]*>/,
    );
  });
});

describe("SettingsStage Providers", () => {
  test("renders default chat provider rows with status, verification, and sign-in", () => {
    const html = renderWithSection("providers");

    expect(html).toContain(getMessage("settings.providers.description"));
    expect(html).toContain(getMessage("settings.providers.secretNote"));
    const providers = [
      ...html.matchAll(/data-settings-provider="([^"]+)"/g),
    ].map((match) => match[1]);
    expect(providers).toEqual(["deepseek", "zai"]);
    expect(html.match(/data-settings-provider-sign-in=""/g)?.length).toBe(2);
    expect(html.match(/data-settings-provider-verification="unverified"/g)?.length).toBe(2);
    expect(html.match(new RegExp(getMessage("settings.providers.notConfigured"), "g"))?.length).toBe(2);
    expect(html).toContain(getMessage("settings.providers.verification.unverified"));
    expect(html).toContain(getMessage("settings.providers.signIn"));
  });

  test("renders configured and verification values while ignoring unknown secret fields", () => {
    const overview: SettingsOverview = {
      ...EMPTY_OVERVIEW,
      providers: [
        {
          provider: "deepseek",
          configured: true,
          verification: "verified",
          apiKey: "sk-secret-123",
          secret: "hidden-secret-value",
        } as ProviderStatusRow,
        { provider: "zai", configured: false, verification: "rejected" },
      ],
    };
    const html = renderToStaticMarkup(
      <SettingsProvidersSection
        overview={overview}
        dataSource={null}
        onUpdateOverview={() => {}}
      />,
    );

    const deepseekStart = html.indexOf('data-settings-provider="deepseek"');
    const zaiStart = html.indexOf('data-settings-provider="zai"');
    const deepseekHtml = html.slice(deepseekStart, zaiStart);
    const zaiHtml = html.slice(zaiStart);
    expect(deepseekHtml).toContain(getMessage("settings.providers.configured"));
    expect(deepseekHtml).not.toContain(
      getMessage("settings.providers.notConfigured"),
    );
    expect(deepseekHtml).toContain(
      'data-settings-provider-verification="verified"',
    );
    expect(deepseekHtml).toContain(
      getMessage("settings.providers.verification.verified"),
    );
    expect(zaiHtml).toContain(
      getMessage("settings.providers.notConfigured"),
    );
    expect(zaiHtml).toContain(
      'data-settings-provider-verification="rejected"',
    );
    expect(zaiHtml).toContain(
      getMessage("settings.providers.verification.rejected"),
    );
    expect(html).not.toContain("sk-secret-123");
    expect(html).not.toContain("hidden-secret-value");
    expect(html).not.toContain('type="password"');
  });
});

describe("SettingsStage Projects", () => {
  const projects: readonly SettingsProjectRecord[] = [
    {
      id: "p1",
      key: "ALPHA",
      name: "Alpha",
      kind: "standard",
      autonomy: "ask",
      defaultRepoName: "alpha-repo",
      curvedProjectKey: "CURVED-ALPHA",
      personal: false,
    },
    {
      id: "p2",
      key: "PERSONAL",
      name: "Personal",
      kind: "personal",
      autonomy: "local-merge",
      defaultRepoName: null,
      curvedProjectKey: null,
      personal: true,
    },
  ];

  test("renders project fields, editable controls, and locked personal autonomy", () => {
    const html = renderStage({ section: "projects", projects });

    expect(html).toContain(getMessage("settings.projects.description"));
    const alphaStart = html.indexOf('data-settings-project="p1"');
    const personalStart = html.indexOf('data-settings-project="p2"');
    const alphaHtml = html.slice(alphaStart, personalStart);
    const personalHtml = html.slice(personalStart);

    expect(alphaHtml).toContain("ALPHA");
    expect(alphaHtml).toContain(getMessage("settings.projects.kind.standard"));
    expect(alphaHtml).toContain("CURVED-ALPHA");
    expect(alphaHtml).toContain("alpha-repo");
    expect(alphaHtml).toMatch(
      /<input(?=[^>]*data-settings-project-name="")(?=[^>]*value="Alpha")[^>]*>/,
    );
    expect(alphaHtml).toContain("data-settings-project-autonomy");
    expect(alphaHtml).not.toMatch(
      /<select(?=[^>]*data-settings-project-autonomy="")(?=[^>]*disabled="")[^>]*>/,
    );
    expect(alphaHtml).toMatch(
      /<button(?=[^>]*data-settings-project-save="")(?=[^>]*disabled="")[^>]*>/,
    );
    expect(alphaHtml).toContain(getMessage("settings.projects.save"));
    expect(alphaHtml).not.toContain(
      getMessage("settings.projects.personalLocked"),
    );

    expect(personalHtml).toContain("PERSONAL");
    expect(personalHtml).toContain(getMessage("settings.projects.kind.personal"));
    expect(personalHtml).toContain(getMessage("settings.projects.noCurved"));
    expect(personalHtml).toContain(getMessage("settings.projects.noRepo"));
    expect(personalHtml).toContain(getMessage("settings.projects.personalLocked"));
    expect(personalHtml).toMatch(
      /<select(?=[^>]*data-settings-project-autonomy="")(?=[^>]*disabled="")[^>]*>/,
    );
    expect(personalHtml).toMatch(
      /<option(?=[^>]*value="local-merge")(?=[^>]*selected="")[^>]*>/,
    );
    expect(personalHtml).toContain(
      getMessage("settings.projects.autonomy.local-merge"),
    );
    expect(personalHtml).toContain(getMessage("settings.projects.autonomy.ask"));
    expect(personalHtml).toContain(
      getMessage("settings.projects.autonomy.open-pr"),
    );
  });

  test("renders empty Projects copy when there are no projects", () => {
    const html = renderStage({ section: "projects", projects: [] });

    expect(html).toContain(getMessage("settings.projects.description"));
    expect(html).toContain(getMessage("settings.projects.empty"));
  });
});

describe("SettingsStage Devices", () => {
  test("renders relay defaults, pairing start, and empty devices without dialogs", () => {
    const html = renderWithSection("devices");

    expect(html).toContain(getMessage("settings.devices.description"));
    expect(html).toContain(getMessage("settings.devices.relayHeading"));
    expect(html).toContain('data-settings-relay-status="unconfigured"');
    expect(html).toContain(
      getMessage("settings.devices.relay.status.unconfigured"),
    );
    expect(html).toContain(getMessage("settings.devices.relay.address"));
    expect(html).toContain(getMessage("settings.devices.relay.unconfigured"));
    expect(html).toContain("data-settings-start-pairing");
    expect(html).toContain(getMessage("settings.devices.pair"));
    expect(html).toContain(getMessage("settings.devices.empty"));
    expect(html).not.toContain("data-settings-pairing-link");
    expect(html).not.toContain("data-settings-copy-link");
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("data-settings-revoke-confirm");
  });

  test("renders relay status and pending, paired, and revoked device states", () => {
    const pairedAt = new Date(2026, 11, 20, 9, 30, 0).toISOString();
    const devices: DeviceRecord[] = [
      {
        id: "d-pending",
        name: "New phone",
        model: null,
        status: "pending",
        pairedAt: null,
        lastSeenAt: null,
        revokedAt: null,
      },
      {
        id: "d-paired",
        name: "Laptop",
        model: "Pixel 10",
        status: "paired",
        pairedAt,
        lastSeenAt: null,
        revokedAt: null,
      },
      {
        id: "d-unknown",
        name: "Tablet",
        model: null,
        status: "paired",
        pairedAt,
        lastSeenAt: null,
        revokedAt: null,
      },
      {
        id: "d-revoked",
        name: "Old phone",
        model: "Old model",
        status: "revoked",
        pairedAt,
        lastSeenAt: null,
        revokedAt: pairedAt,
      },
    ];
    const overview: SettingsOverview = {
      ...EMPTY_OVERVIEW,
      relay: { status: "connected", url: "https://relay.example" },
      devices,
    };
    const html = renderToStaticMarkup(
      <SettingsDevicesSection
        overview={overview}
        dataSource={null}
        onUpdateOverview={() => {}}
      />,
    );

    expect(html).toContain('data-settings-relay-status="connected"');
    expect(html).toContain(getMessage("settings.devices.relay.status.connected"));
    expect(html).toContain("https://relay.example");

    const pendingHtml = deviceChunk(html, "d-pending");
    expect(pendingHtml).toContain("New phone");
    expect(pendingHtml).toContain(
      formatMessage("settings.devices.pendingDescription", {
        name: "New phone",
      }),
    );
    expect(pendingHtml).toContain(getMessage("settings.devices.status.pending"));
    expect(pendingHtml).toContain("data-settings-device-allow");
    expect(pendingHtml).toContain("data-settings-device-deny");
    expect(pendingHtml).toContain(getMessage("settings.devices.allow"));
    expect(pendingHtml).toContain(getMessage("settings.devices.deny"));

    const pairedHtml = deviceChunk(html, "d-paired");
    expect(pairedHtml).toContain("Laptop");
    expect(pairedHtml).toContain(
      formatMessage("settings.devices.model", { model: "Pixel 10" }),
    );
    expect(pairedHtml).toContain(
      formatMessage("settings.devices.pairedAt", {
        time: `${formatDate(pairedAt)} ${formatTime(pairedAt)}`,
      }),
    );
    expect(pairedHtml).toContain("data-settings-device-revoke");
    expect(pairedHtml).toContain(getMessage("settings.devices.revoke"));

    const unknownModelHtml = deviceChunk(html, "d-unknown");
    expect(unknownModelHtml).toContain(
      getMessage("settings.devices.modelUnknown"),
    );

    const revokedHtml = deviceChunk(html, "d-revoked");
    expect(revokedHtml).toContain("Old phone");
    expect(revokedHtml).toContain(getMessage("settings.devices.status.revoked"));
    expect(revokedHtml).not.toContain("data-settings-device-allow");
    expect(revokedHtml).not.toContain("data-settings-device-deny");
    expect(revokedHtml).not.toContain("data-settings-device-revoke");

    expect(html.match(/data-settings-device-allow=""/g)?.length).toBe(1);
    expect(html.match(/data-settings-device-deny=""/g)?.length).toBe(1);
    expect(html.match(/data-settings-device-revoke=""/g)?.length).toBe(2);
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("data-settings-revoke-confirm");
    expect(html).not.toContain(
      getMessage("settings.devices.revokeConfirmTitle"),
    );
  });
});

describe("SettingsStage Data", () => {
  test("renders erase button without opening confirmation by default", () => {
    const html = renderWithSection("data");

    expect(html).toContain(getMessage("settings.data.description"));
    expect(html).toContain("data-settings-erase");
    expect(html).toContain(getMessage("settings.data.erase"));
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("data-settings-confirm-cancel");
    expect(html).not.toContain("data-settings-confirm-action");
    expect(html).not.toContain(getMessage("settings.data.confirmTitle"));
    expect(html).not.toContain(getMessage("settings.data.confirmBody"));
    expect(html).not.toContain(getMessage("settings.data.confirmAction"));
  });
});
