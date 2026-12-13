import { config } from "../config";
import { prisma } from "../db/client";

/**
 * Daily AI usage rollups + retention (see `ai-usage-analytics.md`, Phase 3).
 *
 * The job recomputes a small UTC day window from raw events and deletes raw
 * events past the retention horizon. Rollup rows are rebuilt for the window
 * (delete + insert in one transaction) so late events and retries stay
 * idempotent. A Postgres advisory lock keeps overlapping instances (rolling
 * deploys, a second container) from writing at the same time.
 */

const LOCK_KEY = "log.ai_usage_rollup";
const RAW_DELETE_BATCH = 5_000;

export interface RollupOptions {
  now?: Date;
  lookbackDays?: number;
  rawRetentionDays?: number;
  rollupRetentionDays?: number;
}

export interface RollupResult {
  skipped: boolean;
  reason: "locked" | null;
  fromDay: string | null;
  toDay: string | null;
  rollupRows: number;
  rollupsDeleted: number;
  rawDeleted: number;
}

export interface RollupWindow {
  /** First UTC day included in the recompute. */
  fromDay: Date;
  /** Inclusive last UTC day (today). */
  toDay: Date;
  /** Exclusive upper bound for raw-event timestamps (tomorrow 00:00 UTC). */
  toExclusive: Date;
  /** Raw events before this instant are expired. */
  rawCutoff: Date;
}

export function startOfUtcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

export function addUtcDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Pick the recompute window. A missing rollup table backfills everything still
 * retained; otherwise recompute the lookback plus any gap since the newest
 * rollup (the job may have been down for a while). Never older than retention.
 */
export function planRollupWindow(
  now: Date,
  latestDay: Date | null,
  options: { lookbackDays: number; rawRetentionDays: number },
): RollupWindow {
  const today = startOfUtcDay(now);
  const rawCutoff = startOfUtcDay(addUtcDays(now, -options.rawRetentionDays));
  const lookbackStart = startOfUtcDay(
    addUtcDays(now, -Math.max(0, options.lookbackDays - 1)),
  );

  let fromDay = latestDay == null ? rawCutoff : lookbackStart;
  if (latestDay != null) {
    const next = startOfUtcDay(addUtcDays(latestDay, 1));
    if (next.getTime() < fromDay.getTime()) fromDay = next;
  }
  if (fromDay.getTime() < rawCutoff.getTime()) fromDay = rawCutoff;
  if (fromDay.getTime() > today.getTime()) fromDay = today;

  return {
    fromDay,
    toDay: today,
    toExclusive: addUtcDays(today, 1),
    rawCutoff,
  };
}

function positiveDays(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) && (value as number) > 0
    ? Math.trunc(value as number)
    : fallback;
}

/** Run one rollup + retention pass. Throws on database errors. */
export async function runAiUsageRollup(
  options: RollupOptions = {},
): Promise<RollupResult> {
  const now = options.now ?? new Date();
  const lookbackDays = positiveDays(options.lookbackDays, config.aiUsage.lookbackDays);
  const rawRetentionDays = positiveDays(
    options.rawRetentionDays,
    config.aiUsage.rawRetentionDays,
  );
  const rollupRetentionDays = Math.max(
    rawRetentionDays,
    positiveDays(options.rollupRetentionDays, config.aiUsage.rollupRetentionDays),
  );
  const rollupCutoff = startOfUtcDay(addUtcDays(now, -rollupRetentionDays));

  return prisma.$transaction(
    async (tx) => {
      const lock = await tx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(hashtext(${LOCK_KEY})) AS locked
      `;
      if (!lock[0]?.locked) {
        return {
          skipped: true,
          reason: "locked" as const,
          fromDay: null,
          toDay: null,
          rollupRows: 0,
          rollupsDeleted: 0,
          rawDeleted: 0,
        };
      }

      const latest = await tx.aiUsageDaily.findFirst({
        orderBy: { day: "desc" },
        select: { day: true },
      });
      const window = planRollupWindow(now, latest?.day ?? null, {
        lookbackDays,
        rawRetentionDays,
      });

      const rollupsDeleted = await tx.$executeRaw`
        DELETE FROM "ai_usage_daily"
        WHERE "day" >= ${isoDay(window.fromDay)}::date
          AND "day" <= ${isoDay(window.toDay)}::date
      `;

      const rollupRows = await tx.$executeRaw`
        INSERT INTO "ai_usage_daily" (
          "day", "feature", "subfeature", "model",
          "events_count", "ok_count", "error_count", "incomplete_count",
          "input_tokens", "output_tokens", "reasoning_tokens", "cached_tokens",
          "total_tokens", "cost_usd",
          "latency_ms_sum", "latency_samples", "ttft_ms_sum", "ttft_samples",
          "updated_at"
        )
        SELECT
          ("created_at" AT TIME ZONE 'UTC')::date,
          "feature",
          COALESCE("subfeature", ''),
          COALESCE("model", ''),
          COUNT(*)::int,
          COUNT(*) FILTER (WHERE "status" = 'ok')::int,
          COUNT(*) FILTER (WHERE "status" = 'error')::int,
          COUNT(*) FILTER (WHERE "status" = 'incomplete')::int,
          COALESCE(SUM("input_tokens"), 0)::bigint,
          COALESCE(SUM("output_tokens"), 0)::bigint,
          COALESCE(SUM("reasoning_tokens"), 0)::bigint,
          COALESCE(SUM("cached_tokens"), 0)::bigint,
          COALESCE(SUM("total_tokens"), 0)::bigint,
          SUM("cost_usd"),
          COALESCE(SUM("latency_ms"), 0)::bigint,
          COUNT("latency_ms")::int,
          COALESCE(SUM("ttft_ms"), 0)::bigint,
          COUNT("ttft_ms")::int,
          now()
        FROM "ai_usage_events"
        WHERE "created_at" >= ${window.fromDay}
          AND "created_at" < ${window.toExclusive}
        GROUP BY 1, 2, 3, 4
      `;

      await tx.$executeRaw`
        DELETE FROM "ai_usage_daily"
        WHERE "day" < ${isoDay(rollupCutoff)}::date
      `;

      // Expire raw events in batches so a first run cannot hold a long lock.
      let rawDeleted = 0;
      for (;;) {
        const deleted = await tx.$executeRaw`
          WITH "doomed" AS (
            SELECT "id" FROM "ai_usage_events"
            WHERE "created_at" < ${window.rawCutoff}
            LIMIT ${RAW_DELETE_BATCH}
          )
          DELETE FROM "ai_usage_events"
          WHERE "id" IN (SELECT "id" FROM "doomed")
        `;
        rawDeleted += deleted;
        if (deleted < RAW_DELETE_BATCH) break;
      }

      return {
        skipped: false,
        reason: null,
        fromDay: isoDay(window.fromDay),
        toDay: isoDay(window.toDay),
        rollupRows,
        rollupsDeleted,
        rawDeleted,
      };
    },
    { maxWait: 10_000, timeout: 120_000 },
  );
}
