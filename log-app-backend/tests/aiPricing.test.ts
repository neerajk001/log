import { describe, expect, it, vi } from "vitest";
import {
  estimateAiCostUsd,
  loadAiPricing,
  priceForModel,
} from "../src/config/aiPricing";

function env(values: Record<string, string>): NodeJS.ProcessEnv {
  return values as NodeJS.ProcessEnv;
}

const JSON_RATES = JSON.stringify({
  "gpt-6-luna": { inputPer1M: 1, cachedInputPer1M: 0.25, outputPer1M: 4 },
});

describe("aiPricing", () => {
  it("uses the model JSON rate, then the flat fallback, then null", () => {
    const configured = env({
      AI_PRICING_JSON: JSON_RATES,
      AI_PRICE_INPUT_PER_1M: "2",
      AI_PRICE_OUTPUT_PER_1M: "8",
    });

    expect(priceForModel("gpt-6-luna", configured)).toEqual({
      inputPer1M: 1,
      cachedInputPer1M: 0.25,
      outputPer1M: 4,
    });
    expect(priceForModel("other-model", configured)).toEqual({
      inputPer1M: 2,
      cachedInputPer1M: 2,
      outputPer1M: 8,
    });
    expect(priceForModel("other-model", env({}))).toBeNull();
  });

  it("ignores unparseable or negative configuration instead of throwing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(loadAiPricing(env({ AI_PRICING_JSON: "{not json" })).models).toEqual({});
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("unparseable AI_PRICING_JSON"),
      );

      const negative = env({
        AI_PRICING_JSON: JSON.stringify({
          bad: { inputPer1M: -1, outputPer1M: 4 },
          alsoBad: { inputPer1M: null, outputPer1M: 4 },
        }),
        AI_PRICE_INPUT_PER_1M: "-2",
        AI_PRICE_OUTPUT_PER_1M: "4",
      });
      expect(loadAiPricing(negative).models).toEqual({});
      expect(loadAiPricing(negative).fallback).toBeNull();
    } finally {
      warn.mockRestore();
    }
  });

  it("bills uncached input, discounted cached input and output separately", () => {
    const configured = env({ AI_PRICING_JSON: JSON_RATES });
    // 600k uncached @ $1 + 400k cached @ $0.25 + 100k output @ $4, per 1M.
    expect(
      estimateAiCostUsd(
        "gpt-6-luna",
        { inputTokens: 1_000_000, cachedTokens: 400_000, outputTokens: 100_000 },
        configured,
      ),
    ).toBeCloseTo(1.1, 6);
  });

  it("clamps cached tokens to input and rounds to six decimals", () => {
    const configured = env({
      AI_PRICING_JSON: JSON.stringify({
        m: { inputPer1M: 3, cachedInputPer1M: 1, outputPer1M: 0 },
      }),
    });

    // Cached cannot exceed input: 2 tokens total, both billed at the cached rate.
    expect(
      estimateAiCostUsd("m", { inputTokens: 2, cachedTokens: 99 }, configured),
    ).toBeCloseTo(0.000002, 6);

    expect(
      estimateAiCostUsd("m", { inputTokens: 3, cachedTokens: 1 }, configured),
    ).toBeCloseTo(0.000007, 6);
  });

  it("returns null for unpriced models and treats bad token counts as zero", () => {
    expect(estimateAiCostUsd("nope", { inputTokens: 100 }, env({}))).toBeNull();
    expect(
      estimateAiCostUsd(
        "m",
        {
          inputTokens: Number.NaN,
          cachedTokens: -10,
          outputTokens: Number.POSITIVE_INFINITY,
        },
        env({ AI_PRICING_JSON: JSON.stringify({ m: { inputPer1M: 1, outputPer1M: 1 } }) }),
      ),
    ).toBe(0);
  });
});
