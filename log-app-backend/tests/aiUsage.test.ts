import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createMany: vi.fn() }));

vi.mock("../src/db/client", () => ({
  prisma: { aiUsageEvent: { createMany: mocks.createMany } },
}));

import {
  flushAiUsage,
  pendingAiUsageCount,
  recordAiUsage,
  resetAiUsageRecorder,
} from "../src/services/aiUsage";
import { runWithRequestContext } from "../src/middleware/requestContext";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

beforeEach(() => {
  resetAiUsageRecorder();
  mocks.createMany.mockReset().mockResolvedValue({ count: 1 });
});

describe("recordAiUsage", () => {
  it("batches queued events with the request context and token detail", async () => {
    await runWithRequestContext({ requestId: "req-1", userId: "user-1" }, async () => {
      recordAiUsage({
        feature: "chat",
        subfeature: "coach",
        agent: "coach",
        model: "gpt-test",
        step: "model",
        round: 1,
        sessionId: "11111111-1111-4111-8111-111111111111",
        inputTokens: 120,
        outputTokens: 30,
        reasoningTokens: 7,
        cachedTokens: 4,
        latencyMs: 850,
        ttftMs: 300,
        status: "ok",
      });
    });

    expect(pendingAiUsageCount()).toBe(1);
    await flushAiUsage();
    expect(pendingAiUsageCount()).toBe(0);
    expect(mocks.createMany).toHaveBeenCalledTimes(1);

    const row = mocks.createMany.mock.calls[0][0].data[0];
    expect(row).toMatchObject({
      requestId: "req-1",
      userId: "user-1",
      feature: "chat",
      subfeature: "coach",
      agent: "coach",
      model: "gpt-test",
      step: "model",
      round: 1,
      sessionId: "11111111-1111-4111-8111-111111111111",
      inputTokens: 120,
      outputTokens: 30,
      reasoningTokens: 7,
      cachedTokens: 4,
      totalTokens: 150,
      latencyMs: 850,
      ttftMs: 300,
      status: "ok",
      errorCode: null,
      incomplete: false,
    });
    expect(row.id).toMatch(UUID);
  });

  it("lets explicit ids win over the request context", async () => {
    await runWithRequestContext({ requestId: "context-req", userId: "context-user" }, async () => {
      recordAiUsage({
        requestId: "explicit-req",
        userId: "explicit-user",
        feature: "physique",
        step: "model",
      });
    });

    await flushAiUsage();
    expect(mocks.createMany.mock.calls[0][0].data[0]).toMatchObject({
      requestId: "explicit-req",
      userId: "explicit-user",
    });
  });

  it("clamps negative/NaN token counts and defaults totals", async () => {
    recordAiUsage({
      feature: "meal_scan",
      step: "model",
      inputTokens: -5,
      outputTokens: Number.NaN,
      reasoningTokens: 2.9,
    });
    await flushAiUsage();

    expect(mocks.createMany.mock.calls[0][0].data[0]).toMatchObject({
      inputTokens: 0,
      outputTokens: 0,
      reasoningTokens: 2,
      totalTokens: 0,
    });
  });

  it("never throws when the database write fails", async () => {
    mocks.createMany.mockRejectedValueOnce(new Error("db down"));
    recordAiUsage({ feature: "chat", step: "turn", status: "error", errorCode: "X" });

    await expect(flushAiUsage()).resolves.toBeUndefined();
    expect(pendingAiUsageCount()).toBe(0);
  });

  it("drops queued rows when the table is unavailable (test mocks)", async () => {
    const table = (
      await import("../src/db/client")
    ).prisma.aiUsageEvent as { createMany?: unknown };
    const original = table.createMany;
    delete table.createMany;

    try {
      recordAiUsage({ feature: "chat", step: "model" });
      await expect(flushAiUsage()).resolves.toBeUndefined();
      expect(pendingAiUsageCount()).toBe(0);
    } finally {
      table.createMany = original;
    }
  });
});
