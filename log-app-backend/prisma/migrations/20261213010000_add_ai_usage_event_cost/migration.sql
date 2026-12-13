-- Phase 2: freeze per-event USD cost at write time (see ai-usage-analytics.md).
-- Nullable: rows written while no price is configured keep exact tokens and can
-- be backfilled later. DECIMAL(12,6) holds sub-cent per-call costs without drift.
ALTER TABLE "ai_usage_events" ADD COLUMN "cost_usd" DECIMAL(12,6);
