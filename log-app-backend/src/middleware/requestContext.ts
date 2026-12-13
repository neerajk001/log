import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import * as Sentry from "@sentry/node";

/**
 * Per-request correlation context. The request id is echoed to the client,
 * tagged on Sentry scopes and written on every `ai_usage_events` row so logs,
 * events and one turn's waterfall can be joined without carrying ids through
 * every service signature.
 *
 * `userId` is filled by `requireAuth` once the local user is resolved.
 */
export interface RequestContext {
  requestId: string;
  userId?: string;
}

const REQUEST_ID_HEADER = "x-request-id";
/** Client-supplied ids are accepted only when they look like ids (no PII). */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,128}$/;

const storage = new AsyncLocalStorage<RequestContext>();

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.get(REQUEST_ID_HEADER);
  const requestId =
    incoming && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();

  res.setHeader("X-Request-Id", requestId);
  Sentry.getCurrentScope().setTag("request_id", requestId);

  storage.run({ requestId }, () => next());
}

/** Called by auth middleware once the internal user id is known. */
export function setRequestUserId(userId: string): void {
  const context = storage.getStore();
  if (context) context.userId = userId;
}

export function getRequestContext(): RequestContext | undefined {
  return storage.getStore();
}

/** Run background work with an explicit context (tests, scripts, jobs). */
export function runWithRequestContext<T>(context: RequestContext, fn: () => T): T {
  return storage.run({ ...context }, fn);
}
