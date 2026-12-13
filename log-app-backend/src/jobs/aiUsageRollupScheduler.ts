import { config } from "../config";
import { runAiUsageRollup } from "./aiUsageRollup";

/**
 * In-process scheduler for the Phase 3 rollup/retention job. The API deployment
 * is a single container; the job's advisory lock also makes rolling restarts
 * safe. The first pass waits briefly so boot and migrations settle.
 */

const FIRST_RUN_DELAY_MS = 60_000;

let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;
let stopped = false;

function describe(result: Awaited<ReturnType<typeof runAiUsageRollup>>): string {
  if (result.skipped) return "skipped (another instance holds the lock)";
  return (
    `days ${result.fromDay}..${result.toDay}, ` +
    `rollup rows ${result.rollupRows} (replaced ${result.rollupsDeleted}), ` +
    `raw events deleted ${result.rawDeleted}`
  );
}

async function tick(): Promise<void> {
  if (running || stopped) return;
  running = true;
  try {
    const result = await runAiUsageRollup();
    console.log(`[aiUsageRollup] ${describe(result)}`);
  } catch (err) {
    console.error("[aiUsageRollup] failed", {
      name: err instanceof Error ? err.name : "UnknownError",
      message: err instanceof Error ? err.message : undefined,
    });
  } finally {
    running = false;
    if (!stopped) schedule(config.aiUsage.intervalHours * 3_600_000);
  }
}

function schedule(delayMs: number): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void tick();
  }, delayMs);
  timer.unref?.();
}

export function startAiUsageRollupJob(): void {
  if (config.nodeEnv === "test") return;
  if (!config.aiUsage.enabled) {
    console.log("[aiUsageRollup] disabled (AI_USAGE_ROLLUP_ENABLED=false)");
    return;
  }
  console.log(
    `[aiUsageRollup] first run in ${FIRST_RUN_DELAY_MS / 1000}s, ` +
      `then every ${config.aiUsage.intervalHours}h ` +
      `(raw ${config.aiUsage.rawRetentionDays}d, rollups ${config.aiUsage.rollupRetentionDays}d)`,
  );
  schedule(FIRST_RUN_DELAY_MS);
}

/** Test/shutdown hook. A pass already in flight is allowed to finish. */
export function stopAiUsageRollupJob(): void {
  stopped = true;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}
