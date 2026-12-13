import { describe, expect, it, vi } from "vitest";
import {
  getRequestContext,
  requestContext,
  runWithRequestContext,
  setRequestUserId,
} from "../src/middleware/requestContext";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function run(headers: Record<string, string> = {}) {
  const req = { get: (name: string) => headers[name.toLowerCase()] };
  const res = { setHeader: vi.fn() };
  let inside: ReturnType<typeof getRequestContext>;
  requestContext(
    req as never,
    res as never,
    () => {
      inside = getRequestContext();
      setRequestUserId("user-1");
    },
  );
  return { res, inside: inside! };
}

describe("requestContext", () => {
  it("generates a UUID request id and echoes it on the response", () => {
    const { res, inside } = run();
    const header = res.setHeader.mock.calls.find(([name]) => name === "X-Request-Id");
    expect(header).toBeDefined();
    expect(header![1]).toMatch(UUID);
    expect(inside.requestId).toBe(header![1]);
  });

  it("accepts a caller-supplied id and scopes the resolved user to the request", () => {
    const { res, inside } = run({ "x-request-id": "req_abc-123" });
    expect(res.setHeader).toHaveBeenCalledWith("X-Request-Id", "req_abc-123");
    expect(inside.requestId).toBe("req_abc-123");
    expect(inside.userId).toBe("user-1");
  });

  it("rejects ids that could carry PII", () => {
    const { inside } = run({ "x-request-id": "not an id" });
    expect(inside.requestId).toMatch(UUID);
  });

  it("does not leak context outside the request", () => {
    run();
    expect(getRequestContext()).toBeUndefined();
  });

  it("supports explicit contexts for background work", () => {
    const seen = runWithRequestContext({ requestId: "job-1", userId: "user-2" }, () => ({
      ...getRequestContext(),
    }));
    expect(seen).toEqual({ requestId: "job-1", userId: "user-2" });
  });
});
