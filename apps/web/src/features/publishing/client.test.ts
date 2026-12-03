import { describe, expect, it } from "vitest";

import type { PublishError } from "@/features/account/types";

import { postPublishing, type PublishingDeps } from "./client";

const token = () => Promise.resolve("token-1");
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Deps that answer `response` once and remember what was sent. */
const answering = (response: Response | (() => Promise<Response>)) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const deps: PublishingDeps = {
    token,
    fetch: (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: typeof input === "string" ? input : input instanceof URL ? input.href : input.url, init: init ?? {} });
      return typeof response === "function" ? response() : Promise.resolve(response);
    },
  };
  return { deps, calls };
};

describe("postPublishing", () => {
  it("posts the action and the expected version to the publish route as the signed-in user", async () => {
    const { deps, calls } = answering(json(200, { ok: true, publishedAt: "2026-12-02T10:00:00.123456+00:00" }));
    expect(await postPublishing({ action: "publish", expected: "2026-12-02T09:59:58.654321+00:00" }, deps)).toEqual({ ok: true, publishedAt: "2026-12-02T10:00:00.123456+00:00" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("/api/account/publish");
    expect(calls[0]?.init.method).toBe("POST");
    expect(calls[0]?.init.headers).toMatchObject({ Authorization: "Bearer token-1", "Content-Type": "application/json" });
    // The version goes back exactly as it was received (an opaque string, ADR 0088).
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual({ action: "publish", expected: "2026-12-02T09:59:58.654321+00:00" });
  });

  it("sends no expected version when there is none (start)", async () => {
    const { deps, calls } = answering(json(200, { ok: true, publishedAt: "2026-12-02T10:00:00Z" }));
    expect(await postPublishing({ action: "start" }, deps)).toEqual({ ok: true, publishedAt: "2026-12-02T10:00:00Z" });
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual({ action: "start" });
  });

  it("answers ok with no time after stop", async () => {
    const { deps } = answering(json(200, { ok: true, publishedAt: null }));
    expect(await postPublishing({ action: "stop", expected: "v1" }, deps)).toEqual({ ok: true, publishedAt: null });
  });

  it("maps the route's 409 states to the same error", async () => {
    for (const error of ["stale", "notManual", "notReady", "unavailable"] as const) {
      const { deps } = answering(json(409, { ok: false, error, ...(error === "stale" ? { updatedAt: "v2" } : {}) }));
      expect(await postPublishing({ action: "publish", expected: "v1" }, deps), error).toEqual({ ok: false, error });
    }
  });

  it("answers serverError for a 409 it does not know", async () => {
    for (const body of [{ ok: false, error: "conflict" }, { ok: false }, "stale", null]) {
      const { deps } = answering(json(409, body));
      expect(await postPublishing({ action: "publish", expected: "v1" }, deps), JSON.stringify(body)).toEqual({ ok: false, error: "serverError" });
    }
  });

  it("answers suspended for a suspended account, and serverError for any other 403 (a blocked address)", async () => {
    expect(await postPublishing({ action: "publish", expected: "v1" }, answering(json(403, { ok: false, error: "suspended" })).deps)).toEqual({ ok: false, error: "suspended" });
    expect(await postPublishing({ action: "publish", expected: "v1" }, answering(json(403, { ok: false, error: "blocked" })).deps)).toEqual({ ok: false, error: "serverError" });
    expect(await postPublishing({ action: "publish", expected: "v1" }, answering(new Response(null, { status: 403 })).deps)).toEqual({ ok: false, error: "serverError" });
  });

  it("answers tooManyRequests for 429, whatever its body", async () => {
    expect(await postPublishing({ action: "publish", expected: "v1" }, answering(json(429, { ok: false, error: "tooManyRequests" })).deps)).toEqual({ ok: false, error: "tooManyRequests" });
    expect(await postPublishing({ action: "start" }, answering(new Response("slow down", { status: 429 })).deps)).toEqual({ ok: false, error: "tooManyRequests" });
  });

  it("answers serverError for 401, 404, 5xx and every other status", async () => {
    const statuses: [number, string][] = [
      [401, "unauthorized"],
      [404, "notFound"],
      [400, "invalidJson"],
      [405, "methodNotAllowed"],
      [413, "tooLarge"],
      [422, "invalidBody"],
      [500, "serverError"],
      [502, "serverError"],
      [503, "unavailable"],
    ];
    for (const [status, error] of statuses) {
      const { deps } = answering(json(status, { ok: false, error }));
      expect(await postPublishing({ action: "publish", expected: "v1" }, deps), String(status)).toEqual({ ok: false, error: "serverError" });
    }
  });

  it("answers serverError for a 200 whose body is not the route's", async () => {
    const bodies = [
      new Response("<html>oops</html>", { status: 200 }),
      json(200, { ok: true }),
      json(200, { ok: true, publishedAt: 1733133600 }),
      json(200, { ok: false, publishedAt: "2026-12-02T10:00:00Z" }),
      json(200, [{ ok: true, publishedAt: "2026-12-02T10:00:00Z" }]),
      new Response(null, { status: 200 }),
    ];
    for (const response of bodies) {
      expect(await postPublishing({ action: "publish", expected: "v1" }, answering(response).deps)).toEqual({ ok: false, error: "serverError" });
    }
  });

  it("answers serverError when the request fails (offline, the answer lost)", async () => {
    const { deps } = answering(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(await postPublishing({ action: "publish", expected: "v1" }, deps)).toEqual({ ok: false, error: "serverError" });
  });

  it("answers unavailable without a request when nobody is signed in, and serverError when the session cannot be read", async () => {
    const { deps, calls } = answering(json(200, { ok: true, publishedAt: "2026-12-02T10:00:00Z" }));
    expect(await postPublishing({ action: "publish", expected: "v1" }, { ...deps, token: () => Promise.resolve(null) })).toEqual({ ok: false, error: "unavailable" });
    expect(await postPublishing({ action: "publish", expected: "v1" }, { ...deps, token: () => Promise.resolve("") })).toEqual({ ok: false, error: "unavailable" });
    expect(await postPublishing({ action: "publish", expected: "v1" }, { ...deps, token: () => Promise.reject(new Error("storage")) })).toEqual({ ok: false, error: "serverError" });
    expect(calls).toHaveLength(0);
  });

  it("never answers an error outside the contract", async () => {
    const known: readonly PublishError[] = ["stale", "notManual", "notReady", "suspended", "tooManyRequests", "unavailable", "serverError"];
    for (const status of [200, 201, 301, 400, 401, 403, 404, 409, 410, 418, 429, 500, 504]) {
      const result = await postPublishing({ action: "stop", expected: "v1" }, answering(json(status, { ok: false, error: "somethingNew" })).deps);
      if (!result.ok) expect(known).toContain(result.error);
    }
  });
});
