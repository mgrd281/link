import { describe, expect, it } from "vitest";

import { domainConfigMissing, domainConfigOk, domainInUse, missingTxt, projectDomainUnverified, projectDomainVerified } from "./__fixtures__/vercel";
import { VercelFailed, vercelClient } from "./vercel";

interface Call {
  method: string;
  url: string;
  auth: string | null;
  body: unknown;
}

/** A client whose fetch answers from `routes` ("METHOD path" → [status, body]), and the calls it made. */
function client(routes: Record<string, [number, unknown]>, teamId: string | null = "team_1") {
  const calls: Call[] = [];
  const send = ((input: string, init: RequestInit) => {
    const url = new URL(input);
    calls.push({ method: init.method ?? "GET", url: input, auth: new Headers(init.headers).get("authorization"), body: init.body ? JSON.parse(init.body as string) : null });
    const hit = routes[`${init.method ?? "GET"} ${url.pathname}`];
    if (!hit) return Promise.resolve(new Response("{}", { status: 500 }));
    return Promise.resolve(new Response(hit[1] === undefined ? null : JSON.stringify(hit[1]), { status: hit[0] }));
  }) as typeof fetch;
  return { vercel: vercelClient({ token: "tok", projectId: "prj_test", teamId, base: "https://api.vercel.com" }, send), calls };
}

const DOMAIN = "/v9/projects/prj_test/domains/www.mila-musik.de";

describe("vercelClient (ADR 0125)", () => {
  it("sends the token and the team on every call", async () => {
    const { vercel, calls } = client({ [`GET ${DOMAIN}`]: [200, projectDomainVerified] });
    await vercel.domain("www.mila-musik.de");
    expect(calls[0]).toEqual({ method: "GET", url: `https://api.vercel.com${DOMAIN}?teamId=team_1`, auth: "Bearer tok", body: null });
    const { vercel: personal, calls: personalCalls } = client({ [`GET ${DOMAIN}`]: [200, projectDomainVerified] }, null);
    await personal.domain("www.mila-musik.de");
    expect(personalCalls[0]?.url).toBe(`https://api.vercel.com${DOMAIN}`);
  });

  it("reads a project's domain, with the records Vercel still wants (TXT, CNAME and A only, short values)", async () => {
    expect(await client({ [`GET ${DOMAIN}`]: [200, projectDomainVerified] }).vercel.domain("www.mila-musik.de")).toEqual({ verified: true, records: [] });
    expect(await client({ [`GET ${DOMAIN}`]: [200, projectDomainUnverified] }).vercel.domain("www.mila-musik.de")).toEqual({
      verified: false,
      records: [{ type: "TXT", name: "_vercel.mila-musik.de", value: "vc-domain-verify=www.mila-musik.de,0123456789abcdef" }],
    });
    expect(await client({ [`GET ${DOMAIN}`]: [404, { error: { code: "not_found" } }] }).vercel.domain("www.mila-musik.de")).toBeNull();
  });

  it("adds a domain, and counts one already on the project as added", async () => {
    const { vercel, calls } = client({ "POST /v10/projects/prj_test/domains": [200, projectDomainUnverified] });
    expect(await vercel.add("www.mila-musik.de")).toBe("added");
    expect(calls[0]?.body).toEqual({ name: "www.mila-musik.de" });
    expect(await client({ "POST /v10/projects/prj_test/domains": [409, domainInUse], [`GET ${DOMAIN}`]: [200, projectDomainVerified] }).vercel.add("www.mila-musik.de")).toBe("added");
  });

  it("is refused a domain another project or account holds", async () => {
    expect(await client({ "POST /v10/projects/prj_test/domains": [409, domainInUse], [`GET ${DOMAIN}`]: [404, {}] }).vercel.add("www.mila-musik.de")).toBe("refused");
  });

  it("asks Vercel to verify again, and reads its configuration verdict", async () => {
    expect(await client({ [`POST ${DOMAIN}/verify`]: [200, projectDomainVerified] }).vercel.verify("www.mila-musik.de")).toBe(true);
    expect(await client({ [`POST ${DOMAIN}/verify`]: [400, missingTxt] }).vercel.verify("www.mila-musik.de")).toBe(false);
    expect(await client({ "GET /v6/domains/www.mila-musik.de/config": [200, domainConfigOk] }).vercel.configured("www.mila-musik.de")).toBe(true);
    expect(await client({ "GET /v6/domains/www.mila-musik.de/config": [200, domainConfigMissing] }).vercel.configured("www.mila-musik.de")).toBe(false);
  });

  it("removes a domain, gone already included", async () => {
    await expect(client({ [`DELETE ${DOMAIN}`]: [200, {}] }).vercel.remove("www.mila-musik.de")).resolves.toBeUndefined();
    await expect(client({ [`DELETE ${DOMAIN}`]: [404, {}] }).vercel.remove("www.mila-musik.de")).resolves.toBeUndefined();
  });

  it("fails on anything else: a 5xx, a 403, an answer of another shape, no answer", async () => {
    await expect(client({ [`GET ${DOMAIN}`]: [500, {}] }).vercel.domain("www.mila-musik.de")).rejects.toBeInstanceOf(VercelFailed);
    await expect(client({ [`GET ${DOMAIN}`]: [200, { name: "x" }] }).vercel.domain("www.mila-musik.de")).rejects.toBeInstanceOf(VercelFailed);
    await expect(client({ "POST /v10/projects/prj_test/domains": [403, { error: { code: "forbidden" } }] }).vercel.add("www.mila-musik.de")).rejects.toBeInstanceOf(VercelFailed);
    await expect(client({ "GET /v6/domains/www.mila-musik.de/config": [200, { configuredBy: "CNAME" }] }).vercel.configured("www.mila-musik.de")).rejects.toBeInstanceOf(VercelFailed);
    await expect(client({ [`DELETE ${DOMAIN}`]: [500, {}] }).vercel.remove("www.mila-musik.de")).rejects.toBeInstanceOf(VercelFailed);
    const offline = vercelClient({ token: "tok", projectId: "prj_test", teamId: null, base: "https://api.vercel.com" }, () => Promise.reject(new TypeError("fetch failed")));
    await expect(offline.domain("www.mila-musik.de")).rejects.toBeInstanceOf(VercelFailed);
  });
});
