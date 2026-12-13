# AI Usage Analytics

Phase 0 decisions and Phase 1 implementation notes for per-feature AI cost
visibility. The dashboard itself (Next.js) is a later phase; this document is the
contract the backend and that app share.

## Why

The coach/free-tier quota table (`ai_usage`) counts uses, not tokens. Prometheus
counters (`coach_input_tokens_total`, …) are global and cover only coach chat, so
there is no way to answer "what does a meal photo cost?" or "why did this turn
use 9k input tokens?". This adds one event row per provider call, then rolls up
and exposes it behind an admin API.

## Decisions

- **Store metadata, never content.** No prompts, replies, images or tool
  arguments. User/session ids are allowed; prompts are not. This keeps the
  table safe to query and export.
- **One row per provider call** (`step = model`), plus one row per tool
  execution (`step = tool`) and a turn-level error row when a turn fails before
  any provider call. A turn's rows share `request_id`.
- **Feature taxonomy** matches `services/entitlements.ts` (`chat`, `meal_scan`,
  `plan_generate`, `plan_parse`, `physique`) with a free-form `subfeature`
  (`photo`, `read`, `checkin`, `generate`, `import`, …) and `agent`.
- **Correlation:** `X-Request-Id` middleware; the id is echoed to the client,
  tagged on Sentry scopes, and written on every event via AsyncLocalStorage.
- **No foreign key on `user_id`.** Analytics writes must never fail a user
  request; a partial user reference is acceptable and keeps writes cheap. The
  row is still scoped by internal user id.
- **Retention (Phase 3):** raw events 90 days, daily rollups 2 years, enforced by
  the in-process scheduled job.
- **Auth (Phase 4):** admin API behind a Clerk allowlist
  (`ADMIN_CLERK_USER_IDS`) plus an optional service token. Never `requireAuth`
  alone.
- **Cost (Phase 2):** versioned pricing module, not hardcoded queries; stored
  per event so historical costs stay stable when prices change.
- **Write safety:** bounded in-memory queue, batched `createMany`, drop-and-log
  on failure, auto-flush disabled under `NODE_ENV=test` so unit tests never hit
  the database.

## Schema (Phase 1)

`ai_usage_events` — see `prisma/schema.prisma`:

| Column | Meaning |
|---|---|
| `request_id` | HTTP request / turn correlation id |
| `user_id` | Internal user id (no FK) |
| `feature`, `subfeature`, `agent` | Cost bucket |
| `model` | Provider model id |
| `step`, `round`, `tool_name` | `model`, `tool`, `parse`, `memory`, `turn` |
| `session_id` | Coach session, when applicable |
| `input_tokens`, `output_tokens` | Provider-reported |
| `reasoning_tokens`, `cached_tokens`, `total_tokens` | Provider-reported detail |
| `cost_usd` | USD at write time, from configured pricing; null if unpriced |
| `latency_ms`, `ttft_ms` | Wall time; TTFT for streaming rounds |
| `status`, `error_code`, `incomplete` | `ok`, `error`, `incomplete` |

Indexes cover the dashboard queries: recent events, feature over time, one
request's waterfall, and one user's history.

### Rollups (Phase 3)

`ai_usage_daily` aggregates the same raw fields per UTC day × feature ×
subfeature × model: event/ok/error/incomplete counts, token sums, `cost_usd`,
and latency/TTFT sums with sample counts (so averages stay derivable). Empty
strings stand in for missing subfeature/model, keeping the primary key simple.

The job recomputes a rolling window (default 7 days), closes any gap since the
newest rollup after downtime, and backfills all retained raw days when the table
is empty. Inside one transaction it takes `pg_try_advisory_xact_lock`, replaces
the window's rows, prunes rollups older than the rollup horizon, then deletes
expired raw events in batches of 5,000. A locked pass exits without changes, so
overlapping deploys are safe.

## Phases

1. **Phase 1 (shipped):** schema, request id, async recorder, instrumentation
   of coach stream rounds, tools, non-stream calls (meal, plan, physique), and
   plan parsing, plus tests.
2. **Phase 2 (shipped):** feature/model labels on the token counters (single
   increment point in the recorder) and per-event `cost_usd` from a
   configuration-driven pricing module.
3. **Phase 3 (this change):** daily `ai_usage_daily` rollups, 90-day raw
   retention, 2-year rollup retention, run in-process under a Postgres advisory
   lock. First run backfills everything still retained.
4. **Phase 4:** admin read API + admin auth.
5. **Phase 5:** budgets/alerts.
6. **Phase 6 (optional):** server-side PostHog events for all features.
7. **Phase 7:** Next.js dashboard consuming the admin API.

## Pricing configuration (Phase 2)

Rates are config, not code — a wrong hardcoded rate would silently corrupt
history. Set `AI_PRICING_JSON` with USD per 1M tokens:

```json
{"gpt-6-luna":{"inputPer1M":1.25,"cachedInputPer1M":0.125,"outputPer1M":10}}
```

For a single-model deployment, flat `AI_PRICE_INPUT_PER_1M`,
`AI_PRICE_CACHED_INPUT_PER_1M` (optional, defaults to input) and
`AI_PRICE_OUTPUT_PER_1M` also work; JSON entries win. `AI_PRICING_VERSION` is
optional metadata for operators. Unknown models fall back to the flat rates.
With no rates configured, `cost_usd` is null but tokens are still exact, so cost
can be backfilled later.

Cost math: uncached input at the input rate, cached input at the cached rate,
output (which includes reasoning tokens) at the output rate.

## Operational notes

- Events are best-effort: a database outage drops the queued batch and logs a
  warning; the AI reply is unaffected.
- The queue is per-process; the backend currently runs one `param-api`
  container, and the rollup job's advisory lock makes extra instances safe.
- The rollup/retention job runs inside the API process: first pass ~60s after
  boot, then every 6h (`AI_USAGE_ROLLUP_INTERVAL_HOURS`). Retention defaults:
  90 days raw, 730 days rollups. Disable with `AI_USAGE_ROLLUP_ENABLED=false`.
  No external cron is required. The table-empty first run backfills all retained
  days and downtime gaps are closed automatically; to force a wider rebuild,
  temporarily raise `AI_USAGE_ROLLUP_LOOKBACK_DAYS` (up to the raw horizon) and
  wait for the next pass.
- `GET /metrics` exposes token rates grouped by `feature` and `model`; the
  recorder increments them for every AI path, so they never drift from the
  events table. Labels stay bounded: no user or session ids in Prometheus.
