import { describe, expect, it } from "vitest";
import { NOT_UPDATED, formatDateTime, parseTimestamp } from "./dates";

describe("dashboard dates", () => {
  it("never shows the Unix epoch for missing timestamps", () => {
    for (const bad of [null, undefined, "", 0, "not a date", "1970-01-01T00:00:00Z", "1970-01-01T00:00:00", new Date(0), NaN]) {
      expect(parseTimestamp(bad)).toBeNull();
      expect(formatDateTime(bad)).toBe(NOT_UPDATED);
      expect(formatDateTime(bad)).not.toMatch(/1970/);
    }
  });

  it("formats real UTC timestamps", () => {
    const text = formatDateTime("2026-10-12T09:34:00Z");
    expect(text).not.toBe(NOT_UPDATED);
    expect(text).toMatch(/2026/);
  });

  it("uses a custom fallback", () => {
    expect(formatDateTime(null, "-")).toBe("-");
  });
});
