import { describe, expect, it } from "vitest";
import {
  REASONING_MIN_REPLY_TOKENS,
  collectMissingRuntimeConfig,
  parseAiUsageJobConfig,
  reasoningBudgetError,
} from "../src/config";

describe("collectMissingRuntimeConfig", () => {
  const complete = {
    database: { url: "postgresql://user:pass@host/db" },
    clerk: { secretKey: "sk_test_x" },
  };

  it("returns nothing when the required keys are present", () => {
    expect(collectMissingRuntimeConfig(complete)).toEqual([]);
  });

  it("names every missing required variable", () => {
    expect(
      collectMissingRuntimeConfig({
        database: { url: "" },
        clerk: { secretKey: "" },
      }),
    ).toEqual(["DATABASE_URL", "CLERK_SECRET_KEY"]);
  });

  it("does not require an AI key: core logging boots without AI", () => {
    expect(collectMissingRuntimeConfig(complete)).toEqual([]);
  });
});

describe("parseAiUsageJobConfig", () => {
  it("uses documented defaults", () => {
    expect(parseAiUsageJobConfig({} as NodeJS.ProcessEnv)).toEqual({
      enabled: true,
      intervalHours: 6,
      lookbackDays: 7,
      rawRetentionDays: 90,
      rollupRetentionDays: 730,
    });
  });

  it("clamps unsafe values instead of trusting them", () => {
    const lookback = parseAiUsageJobConfig({
      AI_USAGE_ROLLUP_INTERVAL_HOURS: "0",
      AI_USAGE_ROLLUP_LOOKBACK_DAYS: "999",
      AI_USAGE_RAW_RETENTION_DAYS: "90",
    } as NodeJS.ProcessEnv);

    expect(lookback.intervalHours).toBe(1);
    expect(lookback.lookbackDays).toBe(90);

    const retention = parseAiUsageJobConfig({
      AI_USAGE_RAW_RETENTION_DAYS: "3650",
      AI_USAGE_ROLLUP_RETENTION_DAYS: "90",
    } as NodeJS.ProcessEnv);

    expect(retention.rawRetentionDays).toBe(3650);
    expect(retention.rollupRetentionDays).toBe(3650);
  });

  it("can be disabled and falls back on garbage", () => {
    const parsed = parseAiUsageJobConfig({
      AI_USAGE_ROLLUP_ENABLED: "false",
      AI_USAGE_ROLLUP_INTERVAL_HOURS: "nope",
    } as NodeJS.ProcessEnv);

    expect(parsed.enabled).toBe(false);
    expect(parsed.intervalHours).toBe(6);
  });
});

describe("reasoningBudgetError", () => {
  it("passes when thinking is disabled (the default)", () => {
    expect(reasoningBudgetError("disabled", 400)).toBeNull();
  });

  it("passes when a thinking model has a large enough reply budget", () => {
    expect(reasoningBudgetError("on", REASONING_MIN_REPLY_TOKENS)).toBeNull();
    expect(reasoningBudgetError("on", 2000)).toBeNull();
  });

  it("refuses thinking with a small reply budget", () => {
    const message = reasoningBudgetError("on", 400);
    expect(message).toContain("AI_REPLY_TOKENS");
    expect(message).toContain("AI_THINKING=on");
    expect(message).toContain(String(REASONING_MIN_REPLY_TOKENS));
  });
});
