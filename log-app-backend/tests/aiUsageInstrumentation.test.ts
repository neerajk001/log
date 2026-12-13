import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const usageHooks = vi.hoisted(() => ({ recordAiUsage: vi.fn() }));

vi.mock("../src/services/aiUsage", () => ({
  recordAiUsage: usageHooks.recordAiUsage,
}));

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  process.env.AI_API_KEY = "test-key";
  vi.resetModules();
  usageHooks.recordAiUsage.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.AI_API_KEY;
});

describe("non-stream usage recording", () => {
  it("records a physique read with reasoning and cached token detail", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        response({
          status: "completed",
          usage: {
            input_tokens: 500,
            output_tokens: 60,
            total_tokens: 560,
            input_tokens_details: { cached_tokens: 25 },
            output_tokens_details: { reasoning_tokens: 10 },
          },
          output: [
            {
              content: [
                {
                  type: "output_text",
                  text: JSON.stringify({ headline: "Leaner", assessment: "Visible change." }),
                },
              ],
            },
          ],
        }),
      ),
    );

    const { analyzePhysique } = await import("../src/services/coach");
    const reading = await analyzePhysique(Buffer.from("image"), "image/jpeg");

    expect(reading.assessment).toBe("Visible change.");
    expect(usageHooks.recordAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: "physique",
        subfeature: "read",
        step: "model",
        inputTokens: 500,
        outputTokens: 60,
        reasoningTokens: 10,
        cachedTokens: 25,
        totalTokens: 560,
        status: "ok",
        errorCode: null,
      }),
    );
  });

  it("records a failed provider call with its error code", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ error: "bad" }, 400)));

    const { analyzePhysique } = await import("../src/services/coach");
    await expect(analyzePhysique(Buffer.from("image"), "image/jpeg")).rejects.toThrow();

    expect(usageHooks.recordAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: "physique",
        step: "model",
        status: "error",
        errorCode: "COACH_ERROR",
      }),
    );
  });
});

describe("plan import usage recording", () => {
  it("records tokens for a successful parse", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        response({
          status: "completed",
          usage: {
            input_tokens: 100,
            output_tokens: 20,
            total_tokens: 120,
            input_tokens_details: { cached_tokens: 10 },
            output_tokens_details: { reasoning_tokens: 5 },
          },
          output: [
            {
              content: [
                {
                  type: "output_text",
                  text: JSON.stringify({
                    days: [
                      {
                        day_name: "Push",
                        exercises: [{ name: "Bench Press", sets: 3, reps: "5" }],
                      },
                    ],
                  }),
                },
              ],
            },
          ],
        }),
      ),
    );

    const { parsePlanText } = await import("../src/services/planParser");
    const plan = await parsePlanText("plan text");

    expect(plan.days).toHaveLength(1);
    expect(usageHooks.recordAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: "plan_parse",
        subfeature: "text",
        step: "parse",
        inputTokens: 100,
        outputTokens: 20,
        reasoningTokens: 5,
        cachedTokens: 10,
        totalTokens: 120,
        status: "ok",
      }),
    );
  });
});
