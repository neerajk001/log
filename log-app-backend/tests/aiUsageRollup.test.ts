import { describe, expect, it } from "vitest";
import {
  addUtcDays,
  isoDay,
  planRollupWindow,
  startOfUtcDay,
} from "../src/jobs/aiUsageRollup";

const NOW = new Date("2026-12-13T12:34:56Z");
const OPTIONS = { lookbackDays: 7, rawRetentionDays: 90 };

describe("planRollupWindow", () => {
  it("backfills every retained day when no rollups exist yet", () => {
    const window = planRollupWindow(NOW, null, OPTIONS);
    expect(isoDay(window.fromDay)).toBe("2026-09-14");
    expect(isoDay(window.toDay)).toBe("2026-12-13");
    expect(isoDay(window.toExclusive)).toBe("2026-12-14");
    expect(isoDay(window.rawCutoff)).toBe("2026-09-14");
  });

  it("recomputes the lookback window while rollups are current", () => {
    const window = planRollupWindow(NOW, new Date("2026-12-13T00:00:00Z"), OPTIONS);
    expect(isoDay(window.fromDay)).toBe("2026-12-07");
    expect(isoDay(window.toDay)).toBe("2026-12-13");
  });

  it("closes a gap when the job has been down past the lookback", () => {
    const window = planRollupWindow(NOW, new Date("2026-12-01T00:00:00Z"), OPTIONS);
    expect(isoDay(window.fromDay)).toBe("2026-12-02");
  });

  it("never seeks older than the raw-retention horizon", () => {
    const window = planRollupWindow(NOW, new Date("2025-01-01T00:00:00Z"), OPTIONS);
    expect(isoDay(window.fromDay)).toBe("2026-09-14");
  });

  it("keeps the window within a single day at minimum lookback", () => {
    const window = planRollupWindow(
      NOW,
      new Date("2026-12-13T00:00:00Z"),
      { lookbackDays: 1, rawRetentionDays: 90 },
    );
    expect(isoDay(window.fromDay)).toBe("2026-12-13");
    expect(isoDay(window.toDay)).toBe("2026-12-13");
  });
});

describe("UTC day helpers", () => {
  it("normalizes to UTC midnight and adds whole days", () => {
    expect(startOfUtcDay(new Date("2026-12-13T23:59:59.999Z")).toISOString()).toBe(
      "2026-12-13T00:00:00.000Z",
    );
    expect(addUtcDays(new Date("2026-12-31T00:00:00Z"), 1).toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
    expect(isoDay(new Date("2026-03-01T00:00:00Z"))).toBe("2026-03-01");
  });
});
