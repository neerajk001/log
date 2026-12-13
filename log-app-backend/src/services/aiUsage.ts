import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "../db/client";
import { estimateAiCostUsd } from "../config/aiPricing";
import { getRequestContext } from "../middleware/requestContext";
import { incrementCounter } from "../utils/metricRegistry";

/**
 * Per-call AI usage analytics (see `ai-usage-analytics.md`).
 *
 * Writes are best-effort and fully decoupled from the user request: rows are
 * queued, batched into `ai_usage_events`, and dropped with a warning if the
 * database is unavailable. A logging failure must never fail a chat reply.
 */

export type AiFeature =
  | "chat"
  | "meal_scan"
  | "plan_generate"
  | "plan_parse"
  | "physique";

export type AiStep = "model" | "tool" | "parse" | "memory" | "turn";

export type AiUsageStatus = "ok" | "error" | "incomplete";

/** Metadata that identifies which bucket a provider call belongs to. */
export interface AiCallMeta {
  feature: AiFeature;
  subfeature?: string;
  agent?: string;
  step?: AiStep;
  sessionId?: string | null;
}

export interface AiUsageRecord extends AiCallMeta {
  /** Explicit ids win over the request context (scripts, background jobs). */
  requestId?: string | null;
  userId?: string | null;
  model?: string | null;
  round?: number | null;
  toolName?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  cachedTokens?: number;
  totalTokens?: number;
  latencyMs?: number | null;
  ttftMs?: number | null;
  status?: AiUsageStatus;
  errorCode?: string | null;
  incomplete?: boolean;
}

type Row = Prisma.AiUsageEventCreateManyInput;

const FLUSH_INTERVAL_MS = 2_000;
const MAX_QUEUE = 1_000;
const BATCH_SIZE = 500;

let queue: Row[] = [];
let dropped = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let activeFlush: Promise<void> | null = null;
let lastOverflowWarnAt = 0;

function int(value: number | undefined | null): number {
  if (value == null || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

function optionalInt(value: number | undefined | null): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.max(0, Math.trunc(value));
}

function status(value: AiUsageStatus | undefined): AiUsageStatus {
  return value === "error" || value === "incomplete" ? value : "ok";
}

function toRow(record: AiUsageRecord): Row {
  const context = getRequestContext();
  const inputTokens = int(record.inputTokens);
  const outputTokens = int(record.outputTokens);
  const cachedTokens = int(record.cachedTokens);
  const model = record.model ?? null;
  const totalTokens = record.totalTokens == null
    ? inputTokens + outputTokens
    : int(record.totalTokens);

  return {
    id: randomUUID(),
    requestId: record.requestId ?? context?.requestId ?? null,
    userId: record.userId ?? context?.userId ?? null,
    feature: record.feature,
    subfeature: record.subfeature ?? null,
    agent: record.agent ?? null,
    model,
    step: record.step ?? "model",
    round: optionalInt(record.round),
    toolName: record.toolName ?? null,
    sessionId: record.sessionId ?? null,
    inputTokens,
    outputTokens,
    reasoningTokens: int(record.reasoningTokens),
    cachedTokens,
    totalTokens,
    // Frozen at write time so later price changes never rewrite history.
    costUsd: estimateAiCostUsd(model, { inputTokens, cachedTokens, outputTokens }),
    latencyMs: optionalInt(record.latencyMs),
    ttftMs: optionalInt(record.ttftMs),
    status: status(record.status),
    errorCode: record.errorCode ?? null,
    incomplete: record.incomplete === true,
  };
}

function scheduleFlush(): void {
  // Unit tests call `flushAiUsage` explicitly; never let a timer reach a mock
  // database or keep the process alive after the assertion.
  if (process.env.NODE_ENV === "test") return;
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    void flushAiUsage();
  }, FLUSH_INTERVAL_MS);
  timer.unref?.();
}

/** Queue one event. Never throws. */
export function recordAiUsage(record: AiUsageRecord): void {
  try {
    const row = toRow(record);
    queue.push(row);
    // Forward provider tokens to Prometheus with bounded labels. This is the
    // single increment point for every AI path (chat, meal, plan, physique),
    // so the counters never drift from the events table.
    if (row.step !== "tool" && ((row.inputTokens ?? 0) > 0 || (row.outputTokens ?? 0) > 0)) {
      const labels = { feature: row.feature, model: row.model ?? "unknown" };
      incrementCounter("coach_input_tokens_total", labels, row.inputTokens ?? 0);
      incrementCounter("coach_output_tokens_total", labels, row.outputTokens ?? 0);
    }
    if (queue.length > MAX_QUEUE) {
      // Drop the oldest row: a burst must not grow memory without bound. Recent
      // events are the ones an operator is most likely to inspect.
      queue.shift();
      dropped += 1;
      const now = Date.now();
      if (now - lastOverflowWarnAt >= 60_000) {
        lastOverflowWarnAt = now;
        console.warn(
          `[aiUsage] queue full (${MAX_QUEUE}); dropping oldest events (dropped=${dropped})`,
        );
      }
    }
    scheduleFlush();
  } catch (err) {
    console.warn("[aiUsage] could not enqueue event", {
      name: err instanceof Error ? err.name : "UnknownError",
    });
  }
}

// Runtime mock in unit tests may omit the table; treat it as "no sink".
type UsageTable = {
  createMany?: (args: { data: Row[] }) => Promise<unknown>;
};

function usageTable(): UsageTable | undefined {
  return (prisma as unknown as { aiUsageEvent?: UsageTable }).aiUsageEvent;
}

async function drain(): Promise<void> {
  while (queue.length > 0) {
    const batch = queue.splice(0, BATCH_SIZE);
    const table = usageTable();
    if (!table?.createMany) {
      dropped += batch.length;
      return;
    }
    try {
      await table.createMany({ data: batch });
    } catch (err) {
      dropped += batch.length;
      console.warn("[aiUsage] dropping batch", {
        count: batch.length,
        dropped,
        name: err instanceof Error ? err.name : "UnknownError",
      });
      return;
    }
  }
}

/** Flush queued events now. Resolves when the current drain finishes. */
export function flushAiUsage(): Promise<void> {
  if (activeFlush) return activeFlush;
  activeFlush = drain().finally(() => {
    activeFlush = null;
    if (queue.length > 0) scheduleFlush();
  });
  return activeFlush;
}

/** Test hook. */
export function pendingAiUsageCount(): number {
  return queue.length;
}

/** Test hook. */
export function resetAiUsageRecorder(): void {
  queue = [];
  dropped = 0;
  activeFlush = null;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}
