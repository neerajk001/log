/**
 * Token pricing for AI usage analytics (see `ai-usage-analytics.md`, Phase 2).
 *
 * Prices are configuration, not code: model rates change, and a wrong hardcoded
 * rate silently corrupts every historical cost report. Production sets
 * `AI_PRICING_JSON`; a flat fallback (`AI_PRICE_*_PER_1M`) covers simple setups.
 * When neither is present `estimateAiCostUsd` returns null — the event still
 * records exact tokens, so cost can be backfilled later.
 */

export interface ModelPrice {
  /** USD per 1M uncached input tokens. */
  inputPer1M: number;
  /** USD per 1M cached input tokens (usually a discount on `inputPer1M`). */
  cachedInputPer1M: number;
  /** USD per 1M output tokens; reasoning tokens are billed here too. */
  outputPer1M: number;
}

export interface AiPricing {
  models: Record<string, ModelPrice>;
  fallback: ModelPrice | null;
  version: string;
}

export interface AiTokenUsage {
  inputTokens?: number | null;
  cachedTokens?: number | null;
  outputTokens?: number | null;
}

const JSON_ENV = "AI_PRICING_JSON";
const FALLBACK_ENVS = {
  inputPer1M: "AI_PRICE_INPUT_PER_1M",
  cachedInputPer1M: "AI_PRICE_CACHED_INPUT_PER_1M",
  outputPer1M: "AI_PRICE_OUTPUT_PER_1M",
} as const;

function envNumber(env: NodeJS.ProcessEnv, name: string): number | null {
  const raw = env[name]?.trim();
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function toRate(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  if (typeof raw === "string" && raw.trim() !== "") {
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  return null;
}

function parsePrice(raw: unknown): ModelPrice | null {
  if (!raw || typeof raw !== "object") return null;
  const price = raw as Partial<Record<keyof ModelPrice, unknown>>;
  const input = toRate(price.inputPer1M);
  const output = toRate(price.outputPer1M);
  if (input == null || output == null) return null;
  const cached = price.cachedInputPer1M == null ? input : toRate(price.cachedInputPer1M);
  if (cached == null) return null;
  return { inputPer1M: input, cachedInputPer1M: cached, outputPer1M: output };
}

function parseModels(env: NodeJS.ProcessEnv): Record<string, ModelPrice> {
  const raw = env[JSON_ENV]?.trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const models: Record<string, ModelPrice> = {};
    for (const [model, value] of Object.entries(parsed as Record<string, unknown>)) {
      const price = parsePrice(value);
      if (price) models[model] = price;
    }
    return models;
  } catch {
    console.warn(`[aiPricing] ignoring unparseable ${JSON_ENV}`);
    return {};
  }
}

function parseFallback(env: NodeJS.ProcessEnv): ModelPrice | null {
  const input = envNumber(env, FALLBACK_ENVS.inputPer1M);
  const output = envNumber(env, FALLBACK_ENVS.outputPer1M);
  if (input == null || output == null) return null;
  const cached = envNumber(env, FALLBACK_ENVS.cachedInputPer1M) ?? input;
  return { inputPer1M: input, cachedInputPer1M: cached, outputPer1M: output };
}

/** Read pricing from the environment. Called per event so deploys/tests can vary it. */
export function loadAiPricing(env: NodeJS.ProcessEnv = process.env): AiPricing {
  return {
    models: parseModels(env),
    fallback: parseFallback(env),
    version: env.AI_PRICING_VERSION?.trim() || "env",
  };
}

export function priceForModel(
  model: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): ModelPrice | null {
  const pricing = loadAiPricing(env);
  if (model && Object.prototype.hasOwnProperty.call(pricing.models, model)) {
    return pricing.models[model];
  }
  return pricing.fallback;
}

function count(value: number | null | undefined): number {
  if (value == null || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

/**
 * Estimate one call's USD cost. Cached input is billed at the cached rate and
 * output includes reasoning tokens, matching the Responses API's usage shape.
 * Returns null when the model has no configured price.
 */
export function estimateAiCostUsd(
  model: string | null | undefined,
  usage: AiTokenUsage,
  env: NodeJS.ProcessEnv = process.env,
): number | null {
  const price = priceForModel(model, env);
  if (!price) return null;

  const input = count(usage.inputTokens);
  const cached = Math.min(count(usage.cachedTokens), input);
  const uncached = input - cached;
  const output = count(usage.outputTokens);

  const usd =
    (uncached * price.inputPer1M +
      cached * price.cachedInputPer1M +
      output * price.outputPer1M) /
    1_000_000;

  return Math.round(usd * 1_000_000) / 1_000_000;
}
