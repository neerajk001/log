-- Phase 3: daily AI cost rollups (see ai-usage-analytics.md).
-- Grain: UTC day x feature x subfeature x model. Empty string stands in for an
-- absent subfeature/model so the PK is a simple unique tuple.
CREATE TABLE "ai_usage_daily" (
    "day" DATE NOT NULL,
    "feature" TEXT NOT NULL,
    "subfeature" TEXT NOT NULL DEFAULT '',
    "model" TEXT NOT NULL DEFAULT '',
    "events_count" INTEGER NOT NULL DEFAULT 0,
    "ok_count" INTEGER NOT NULL DEFAULT 0,
    "error_count" INTEGER NOT NULL DEFAULT 0,
    "incomplete_count" INTEGER NOT NULL DEFAULT 0,
    "input_tokens" BIGINT NOT NULL DEFAULT 0,
    "output_tokens" BIGINT NOT NULL DEFAULT 0,
    "reasoning_tokens" BIGINT NOT NULL DEFAULT 0,
    "cached_tokens" BIGINT NOT NULL DEFAULT 0,
    "total_tokens" BIGINT NOT NULL DEFAULT 0,
    "cost_usd" DECIMAL(16,6),
    "latency_ms_sum" BIGINT NOT NULL DEFAULT 0,
    "latency_samples" INTEGER NOT NULL DEFAULT 0,
    "ttft_ms_sum" BIGINT NOT NULL DEFAULT 0,
    "ttft_samples" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT "ai_usage_daily_pkey" PRIMARY KEY ("day", "feature", "subfeature", "model")
);

CREATE INDEX "ai_usage_daily_day_idx" ON "ai_usage_daily"("day");
