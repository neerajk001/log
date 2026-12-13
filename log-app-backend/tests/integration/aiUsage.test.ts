/** Persists real ai_usage_events and exercises the Phase 3 rollup job. */
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { describeDb, testPrisma } from "./helpers";

const NOW = new Date("2026-12-13T12:00:00Z");

function utcDay(offsetDays: number, hour = 12): Date {
  return new Date(
    Date.UTC(2026, 11, 13, hour) + offsetDays * 86_400_000,
  );
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

describeDb("ai usage events", () => {
  afterEach(async () => {
    const prisma = await testPrisma();
    await prisma.aiUsageEvent.deleteMany();
    await prisma.aiUsageDaily.deleteMany();
  });

  it("writes a queued event with its token detail", async () => {
    const { recordAiUsage, flushAiUsage } = await import("../../src/services/aiUsage");
    const requestId = randomUUID();
    const previousPricing = process.env.AI_PRICING_JSON;
    process.env.AI_PRICING_JSON = JSON.stringify({
      "gpt-test": { inputPer1M: 1, cachedInputPer1M: 0.5, outputPer1M: 2 },
    });

    try {
      recordAiUsage({
        requestId,
        userId: null,
        feature: "chat",
        subfeature: "coach",
        agent: "coach",
        model: "gpt-test",
        step: "model",
        round: 0,
        inputTokens: 1200,
        outputTokens: 45,
        reasoningTokens: 12,
        cachedTokens: 300,
        totalTokens: 1245,
        latencyMs: 900,
        status: "ok",
      });
      await flushAiUsage();
    } finally {
      if (previousPricing == null) delete process.env.AI_PRICING_JSON;
      else process.env.AI_PRICING_JSON = previousPricing;
    }

    const prisma = await testPrisma();
    const row = await prisma.aiUsageEvent.findFirst({ where: { requestId } });
    expect(row).toMatchObject({
      feature: "chat",
      subfeature: "coach",
      step: "model",
      round: 0,
      inputTokens: 1200,
      outputTokens: 45,
      reasoningTokens: 12,
      cachedTokens: 300,
      totalTokens: 1245,
      latencyMs: 900,
      status: "ok",
      incomplete: false,
    });
    // 900 uncached @ $1 + 300 cached @ $0.5 + 45 output @ $2, per 1M.
    expect(Number(row?.costUsd)).toBeCloseTo(0.00114, 6);
  });
});

describeDb("ai usage rollup job", () => {
  afterEach(async () => {
    const prisma = await testPrisma();
    await prisma.aiUsageEvent.deleteMany();
    await prisma.aiUsageDaily.deleteMany();
  });

  it("rolls up token/cost detail, retries idempotently, and expires raw events", async () => {
    const prisma = await testPrisma();
    const { runAiUsageRollup } = await import("../../src/jobs/aiUsageRollup");

    await prisma.aiUsageEvent.createMany({
      data: [
        {
          feature: "chat",
          subfeature: null,
          model: "m1",
          step: "model",
          inputTokens: 1000,
          outputTokens: 100,
          reasoningTokens: 20,
          cachedTokens: 200,
          totalTokens: 1100,
          costUsd: 0.01,
          latencyMs: 500,
          ttftMs: 100,
          status: "ok",
          createdAt: utcDay(0),
        },
        {
          feature: "chat",
          subfeature: null,
          model: "m1",
          step: "model",
          inputTokens: 500,
          outputTokens: 50,
          totalTokens: 550,
          latencyMs: null,
          status: "error",
          errorCode: "COACH_ERROR",
          createdAt: utcDay(0, 13),
        },
        {
          feature: "meal_scan",
          subfeature: "photo",
          model: "m2",
          step: "model",
          inputTokens: 2000,
          outputTokens: 200,
          totalTokens: 2200,
          costUsd: 0.02,
          latencyMs: 800,
          ttftMs: 150,
          status: "incomplete",
          incomplete: true,
          createdAt: utcDay(-1),
        },
        {
          feature: "meal_scan",
          subfeature: "photo",
          model: "m2",
          step: "model",
          inputTokens: 100,
          outputTokens: 10,
          totalTokens: 110,
          costUsd: 0.005,
          status: "ok",
          createdAt: utcDay(-10),
        },
        {
          // Outside the 90-day raw horizon: rolled up never, retained never.
          feature: "chat",
          subfeature: "memory",
          model: "m3",
          step: "memory",
          inputTokens: 50,
          outputTokens: 5,
          totalTokens: 55,
          status: "ok",
          createdAt: utcDay(-100),
        },
      ],
    });

    const first = await runAiUsageRollup({
      now: NOW,
      lookbackDays: 7,
      rawRetentionDays: 90,
      rollupRetentionDays: 730,
    });
    expect(first).toMatchObject({
      skipped: false,
      fromDay: "2026-09-14",
      toDay: "2026-12-13",
      rollupRows: 3,
    });

    const rows = await prisma.aiUsageDaily.findMany();
    const byKey = new Map(
      rows.map((row) => [
        `${isoDay(row.day)}|${row.feature}|${row.subfeature}|${row.model}`,
        row,
      ]),
    );

    const today = byKey.get("2026-12-13|chat||m1");
    expect(today).toBeDefined();
    expect(today).toMatchObject({
      eventsCount: 2,
      okCount: 1,
      errorCount: 1,
      incompleteCount: 0,
      latencySamples: 1,
      ttftSamples: 1,
    });
    expect(Number(today?.inputTokens)).toBe(1500);
    expect(Number(today?.outputTokens)).toBe(150);
    expect(Number(today?.reasoningTokens)).toBe(20);
    expect(Number(today?.cachedTokens)).toBe(200);
    expect(Number(today?.totalTokens)).toBe(1650);
    expect(Number(today?.costUsd)).toBeCloseTo(0.01, 6);
    expect(Number(today?.latencyMsSum)).toBe(500);
    expect(Number(today?.ttftMsSum)).toBe(100);

    const yesterday = byKey.get("2026-12-12|meal_scan|photo|m2");
    expect(yesterday).toMatchObject({
      eventsCount: 1,
      okCount: 0,
      errorCount: 0,
      incompleteCount: 1,
    });
    expect(Number(yesterday?.inputTokens)).toBe(2000);
    expect(Number(yesterday?.costUsd)).toBeCloseTo(0.02, 6);

    // Expired raw event is gone; retained ones stay.
    expect(await prisma.aiUsageEvent.count()).toBe(4);

    // A late event for yesterday is picked up by the next pass, without
    // duplicating the existing aggregate.
    await prisma.aiUsageEvent.create({
      data: {
        feature: "meal_scan",
        subfeature: "photo",
        model: "m2",
        step: "model",
        inputTokens: 100,
        outputTokens: 10,
        totalTokens: 110,
        costUsd: 0.001,
        status: "ok",
        createdAt: utcDay(-1, 18),
      },
    });
    const second = await runAiUsageRollup({
      now: NOW,
      lookbackDays: 7,
      rawRetentionDays: 90,
      rollupRetentionDays: 730,
    });
    expect(second.skipped).toBe(false);

    const updated = await prisma.aiUsageDaily.findUnique({
      where: {
        day_feature_subfeature_model: {
          day: new Date("2026-12-12T00:00:00Z"),
          feature: "meal_scan",
          subfeature: "photo",
          model: "m2",
        },
      },
    });
    expect(updated).toMatchObject({ eventsCount: 2, okCount: 1, incompleteCount: 1 });
    expect(Number(updated?.inputTokens)).toBe(2100);
    expect(Number(updated?.costUsd)).toBeCloseTo(0.021, 6);

    // Rollups past their own 2-year horizon are pruned.
    await prisma.aiUsageDaily.create({
      data: { day: new Date("2024-01-01T00:00:00Z"), feature: "chat" },
    });
    await runAiUsageRollup({
      now: NOW,
      lookbackDays: 7,
      rawRetentionDays: 90,
      rollupRetentionDays: 730,
    });
    expect(
      await prisma.aiUsageDaily.findUnique({
        where: {
          day_feature_subfeature_model: {
            day: new Date("2024-01-01T00:00:00Z"),
            feature: "chat",
            subfeature: "",
            model: "",
          },
        },
      }),
    ).toBeNull();
  });
});
