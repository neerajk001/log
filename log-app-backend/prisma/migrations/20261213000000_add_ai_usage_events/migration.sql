-- CreateTable
CREATE TABLE "ai_usage_events" (
    "id" UUID NOT NULL,
    "request_id" TEXT,
    "user_id" UUID,
    "feature" TEXT NOT NULL,
    "subfeature" TEXT,
    "agent" TEXT,
    "model" TEXT,
    "step" TEXT NOT NULL,
    "round" INTEGER,
    "tool_name" TEXT,
    "session_id" UUID,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "reasoning_tokens" INTEGER NOT NULL DEFAULT 0,
    "cached_tokens" INTEGER NOT NULL DEFAULT 0,
    "total_tokens" INTEGER NOT NULL DEFAULT 0,
    "latency_ms" INTEGER,
    "ttft_ms" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "error_code" TEXT,
    "incomplete" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_usage_events_created_at_idx" ON "ai_usage_events"("created_at");

-- CreateIndex
CREATE INDEX "ai_usage_events_feature_created_at_idx" ON "ai_usage_events"("feature", "created_at");

-- CreateIndex
CREATE INDEX "ai_usage_events_request_id_idx" ON "ai_usage_events"("request_id");

-- CreateIndex
CREATE INDEX "ai_usage_events_user_id_created_at_idx" ON "ai_usage_events"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_usage_events_session_id_created_at_idx" ON "ai_usage_events"("session_id", "created_at");
