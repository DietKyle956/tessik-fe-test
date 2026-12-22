import { describe, expect, test } from "bun:test";

import {
  formatDate,
  formatNumber,
  formatReplyTimestamp,
  formatTime,
} from "./format";

const FIXED_INSTANT = "2026-12-19T15:04:00Z";

describe("formatDate", () => {
  test("formats a fixed UTC instant in explicit locales", () => {
    const enUs = formatDate(FIXED_INSTANT, "en-US", { timeZone: "UTC" });
    const deDe = formatDate(FIXED_INSTANT, "de-DE", { timeZone: "UTC" });

    expect(enUs.length).toBeGreaterThan(0);
    expect(deDe.length).toBeGreaterThan(0);
    expect(enUs).not.toBe(deDe);
  });

  test("honors timeZone when the instant is on a day boundary", () => {
    const instant = "2026-12-19T01:00:00Z";
    const utc = formatDate(instant, "en-US", { timeZone: "UTC" });
    const newYork = formatDate(instant, "en-US", {
      timeZone: "America/New_York",
    });

    expect(utc).not.toBe(newYork);
    expect(utc).toContain("19");
    expect(newYork).toContain("18");
  });

  test("does not mutate Date inputs", () => {
    const instant = new Date(FIXED_INSTANT);
    const before = instant.getTime();

    formatDate(instant, "de-DE", { timeZone: "UTC" });

    expect(instant.getTime()).toBe(before);
  });
});

describe("formatTime", () => {
  test("formats a fixed UTC instant in explicit locales", () => {
    const enUs = formatTime(FIXED_INSTANT, "en-US", { timeZone: "UTC" });
    const deDe = formatTime(FIXED_INSTANT, "de-DE", { timeZone: "UTC" });

    expect(enUs.length).toBeGreaterThan(0);
    expect(deDe.length).toBeGreaterThan(0);
    expect(enUs).not.toBe(deDe);
  });

  test("honors timeZone", () => {
    const instant = "2026-12-19T15:04:00Z";
    const utc = formatTime(instant, "en-US", { timeZone: "UTC" });
    const newYork = formatTime(instant, "en-US", {
      timeZone: "America/New_York",
    });

    expect(utc).not.toBe(newYork);
  });
});

describe("formatReplyTimestamp", () => {
  test("formats valid timestamps with formatDate and formatTime", () => {
    expect(formatReplyTimestamp(FIXED_INSTANT)).toBe(
      `${formatDate(FIXED_INSTANT)} ${formatTime(FIXED_INSTANT)}`,
    );
  });

  test("returns null for invalid timestamps without raw fallback", () => {
    expect(formatReplyTimestamp("not-a-date")).toBeNull();
    expect(formatReplyTimestamp("")).toBeNull();
  });
});

describe("formatNumber", () => {
  test("formats numbers differently across explicit locales", () => {
    const enUs = formatNumber(1234567.89, "en-US");
    const deDe = formatNumber(1234567.89, "de-DE");

    expect(enUs).toBe("1,234,567.89");
    expect(deDe).toBe("1.234.567,89");
    expect(enUs).not.toBe(deDe);
  });

  test("honors fraction digit options", () => {
    const formatted = formatNumber(12.3456, "en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

    expect(formatted).toBe("12.35");
  });

  test("combining formatted values with a message template keeps static text unchanged", () => {
    const template = "Particle Size: {value}";
    const staticPrefix = template.split("{value}")[0];

    const enText = template.replace(
      "{value}",
      formatNumber(1234567.89, "en-US"),
    );
    const deText = template.replace(
      "{value}",
      formatNumber(1234567.89, "de-DE"),
    );

    expect(enText.startsWith(staticPrefix)).toBe(true);
    expect(deText.startsWith(staticPrefix)).toBe(true);
    expect(enText.slice(staticPrefix.length)).not.toBe(
      deText.slice(staticPrefix.length),
    );
  });
});
