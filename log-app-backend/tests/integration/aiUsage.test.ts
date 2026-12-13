/** Persists a real `ai_usage_events` row against the scratch Postgres. */
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { describeDb, testPrisma } from "./helpers";

describeDb("ai usage events", () => {
  afterEach(async () => {
    const prisma = await testPrisma();
    await prisma.aiUsageEvent.deleteMany();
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
