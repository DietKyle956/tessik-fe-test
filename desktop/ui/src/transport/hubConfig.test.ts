import { describe, expect, test } from "bun:test";

import {
  HubConfigError,
  READ_HUB_CONFIG_COMMAND,
  buildHttpUrl,
  buildWebSocketUrl,
  parseHubConfig,
  redactSecret,
} from "./hubConfig";

describe("parseHubConfig", () => {
  test("exposes the read command id", () => {
    expect(READ_HUB_CONFIG_COMMAND).toBe("read_hub_config");
  });

  test("accepts loopback http and https configurations and strips trailing slashes", () => {
    expect(
      parseHubConfig({
        baseUrl: "http://127.0.0.1:8787/",
        token: "secret-token",
      }),
    ).toEqual({
      baseUrl: "http://127.0.0.1:8787",
      token: "secret-token",
    });

    expect(
      parseHubConfig({
        baseUrl: "https://localhost:8443/hub///",
        token: "secret-token",
      }),
    ).toEqual({
      baseUrl: "https://localhost:8443/hub",
      token: "secret-token",
    });

    expect(
      parseHubConfig({
        baseUrl: "http://[::1]:9000",
        token: "secret-token",
      }),
    ).toEqual({
      baseUrl: "http://[::1]:9000",
      token: "secret-token",
    });
  });

  test("rejects non-object and missing field inputs", () => {
    for (const input of [
      null,
      undefined,
      "http://localhost:8787",
      [],
      {},
      { baseUrl: "", token: "secret" },
      { baseUrl: "   ", token: "secret" },
      { baseUrl: "http://localhost:8787", token: "" },
      { baseUrl: "http://localhost:8787", token: "   " },
      { baseUrl: "http://localhost:8787", token: 42 },
      { baseUrl: 42, token: "secret" },
    ]) {
      expect(() => parseHubConfig(input)).toThrow(HubConfigError);
    }
  });

  test("rejects non-loopback hosts, unsupported schemes, credentials, queries, and fragments", () => {
    const invalidBaseUrls = [
      "ftp://localhost:21",
      "ws://localhost:8787",
      "http://example.com:8787",
      "http://0.0.0.0:8787",
      "http://127.0.0.2:8787",
      "http://localhost.example.com:8787",
      "http://user:pass@localhost:8787",
      "http://user@localhost:8787",
      "http://localhost:8787?token=abc",
      "http://localhost:8787/#frag",
      "not a url",
    ];

    for (const baseUrl of invalidBaseUrls) {
      expect(() =>
        parseHubConfig({ baseUrl, token: "top-secret-token" }),
      ).toThrow(HubConfigError);
    }
  });

  test("never includes the token or raw values in error messages", () => {
    const token = "unique-secret-token-value";
    try {
      parseHubConfig({ baseUrl: "http://evil.example", token });
      throw new Error("expected parseHubConfig to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(HubConfigError);
      if (error instanceof Error) {
        expect(error.message).not.toContain(token);
        expect(error.message).not.toContain("evil.example");
      }
    }

    try {
      parseHubConfig({ baseUrl: "http://localhost:8787", token: "   " });
      throw new Error("expected parseHubConfig to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(HubConfigError);
      if (error instanceof Error) {
        expect(error.message.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("URL builders", () => {
  const config = parseHubConfig({
    baseUrl: "https://127.0.0.1:9443/base/",
    token: "secret-token",
  });

  test("buildHttpUrl joins an absolute path without adding the token or query", () => {
    const url = buildHttpUrl(config, "/api/snapshot");
    expect(url).toBe("https://127.0.0.1:9443/base/api/snapshot");
    expect(url).not.toContain(config.token);
    expect(url).not.toContain("?");
  });

  test("buildHttpUrl requires a leading slash", () => {
    expect(() => buildHttpUrl(config, "api/snapshot")).toThrow(HubConfigError);
    expect(() => buildHttpUrl(config, "")).toThrow(HubConfigError);
  });

  test("buildWebSocketUrl maps scheme, preserves host/port, and uses /ws only", () => {
    const secure = buildWebSocketUrl(config);
    expect(secure).toBe("wss://127.0.0.1:9443/ws");
    expect(secure).not.toContain(config.token);
    expect(secure).not.toContain("?");
    expect(secure).not.toContain("#");
    expect(secure).not.toContain("/base");

    const plain = buildWebSocketUrl(
      parseHubConfig({
        baseUrl: "http://localhost:8787",
        token: "secret-token",
      }),
    );
    expect(plain).toBe("ws://localhost:8787/ws");

    const ipv6 = buildWebSocketUrl(
      parseHubConfig({
        baseUrl: "http://[::1]:8080",
        token: "secret-token",
      }),
    );
    expect(ipv6).toBe("ws://[::1]:8080/ws");
  });
});

describe("redactSecret", () => {
  test("replaces all literal occurrences including special characters", () => {
    expect(redactSecret("a token+1 b token+1", "token+1")).toBe(
      "a [redacted] b [redacted]",
    );
    expect(redactSecret("nothing to redact", "secret")).toBe(
      "nothing to redact",
    );
  });

  test("returns text unchanged for an empty secret", () => {
    expect(redactSecret("keep me", "")).toBe("keep me");
  });
});
