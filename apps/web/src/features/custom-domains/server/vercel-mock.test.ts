import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { handle } from "../../../../e2e/mocks/vercel.handler.mjs";
import { DEFAULT_TARGETS, requiredRecords } from "../records";

import { checkDomain } from "./check";
import { DnsFailed, standInResolver } from "./dns";
import { vercelClient, VercelFailed, type VercelClient } from "./vercel";

/**
 * The Vercel client and one whole check (ADR 0125) against the local stand-in the real-mode e2e suite uses
 * (e2e/mocks/vercel.handler.mjs), on an ephemeral loopback port: the stand-in answers in the shapes the client reads,
 * and its fake DNS in the shape the stand-in resolver reads. Nothing here leaves the machine.
 */

const TOKEN = "0123456789abcdef0123456789abcdef";

let server: Server;
let origin = "";
let vercel: VercelClient;

/** Sets a name's records in the stand-in's fake DNS. */
const records = (name: string, set: { TXT?: string[] | string[][]; CNAME?: string[]; A?: string[]; fail?: boolean }) =>
  fetch(`${origin}/__dns`, { method: "POST", body: JSON.stringify({ name, ...set }) }).then((response) => response.status);
const held = async (name: string) => (await (await fetch(`${origin}/__vercel/domains/${name}`)).json()) as { present: boolean; verified: boolean };

beforeAll(async () => {
  server = createServer((req, res) => {
    void handle(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  vercel = vercelClient({ token: "vercel-local-test", projectId: "prj_local", teamId: "team_local", base: origin });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("the Vercel stand-in", () => {
  it("refuses a call without the test token, as Vercel does (403 → VercelFailed)", async () => {
    const stranger = vercelClient({ token: "wrong", projectId: "prj_local", teamId: null, base: origin });
    await expect(stranger.domain("a.example.test")).rejects.toBeInstanceOf(VercelFailed);
    await expect(stranger.add("a.example.test")).rejects.toBeInstanceOf(VercelFailed);
  });

  it("adds, reads, verifies and removes a domain on the project", async () => {
    expect(await vercel.domain("plain.example.test")).toBeNull();
    expect(await vercel.add("plain.example.test")).toBe("added");
    expect(await held("plain.example.test")).toEqual({ present: true, verified: true, project: "prj_local" });
    // Adding it again is no refusal: the project holds it.
    expect(await vercel.add("plain.example.test")).toBe("added");
    expect(await vercel.domain("plain.example.test")).toEqual({ verified: true, records: [] });
    expect(await vercel.verify("plain.example.test")).toBe(true);
    await vercel.remove("plain.example.test");
    expect(await vercel.domain("plain.example.test")).toBeNull();
    // Removing what the project does not hold is fine (a second click, a deletion after a manual removal).
    await expect(vercel.remove("plain.example.test")).resolves.toBeUndefined();
  });

  it("refuses a domain another Vercel account holds, and another project's", async () => {
    expect(await vercel.add("held-band.example.test")).toBe("refused");
    const other = vercelClient({ token: "vercel-local-test", projectId: "prj_other", teamId: null, base: origin });
    expect(await other.add("shared.example.test")).toBe("added");
    expect(await vercel.add("shared.example.test")).toBe("refused");
  });

  it("asks for Vercel's own TXT record until the fake DNS holds it", async () => {
    const name = "challenge-mila.example.test";
    expect(await vercel.add(name)).toBe("added");
    const state = await vercel.domain(name);
    expect(state?.verified).toBe(false);
    expect(state?.records).toHaveLength(1);
    const [record] = state?.records ?? [];
    expect(record).toMatchObject({ type: "TXT", name: `_vercel.${name}` });
    expect(await vercel.verify(name)).toBe(false);
    expect(await records(record?.name ?? "", { TXT: [record?.value ?? ""] })).toBe(200);
    expect(await vercel.verify(name)).toBe(true);
    expect(await vercel.domain(name)).toEqual({ verified: true, records: [] });
  });

  it("calls a domain configured once its DNS points at Vercel's defaults", async () => {
    expect(await vercel.configured("cfg.example.test")).toBe(false);
    await records("cfg.example.test", { A: ["76.76.21.21"] });
    expect(await vercel.configured("cfg.example.test")).toBe(true);
    await records("cfg.example.test", { A: ["76.76.21.21", "192.0.2.1"] });
    expect(await vercel.configured("cfg.example.test")).toBe(false);
    await records("www.cfg.example.test", { CNAME: ["cname.vercel-dns.com."] });
    expect(await vercel.configured("www.cfg.example.test")).toBe(true);
  });
});

describe("a whole check against the stand-in (what POST /api/domains/check does in the real-mode suite)", () => {
  it("goes from the TXT record to a routed, served domain", async () => {
    const host = "www.0123456789abcdef.example.test";
    const dns = standInResolver(`${origin}/__dns`);
    const deps = { dns, vercel, targets: DEFAULT_TARGETS };
    expect(await checkDomain({ hostname: host, token: TOKEN, verified: false }, deps)).toEqual({ txtOk: false, routeOk: false, problem: "txt", records: null });
    expect(await held(host)).toMatchObject({ present: false });

    // The records the pane shows, put in as a creator would at their provider.
    for (const record of requiredRecords(host, TOKEN, DEFAULT_TARGETS)) {
      await records(record.name, record.type === "TXT" ? { TXT: [record.value] } : record.type === "CNAME" ? { CNAME: [record.value] } : { A: [record.value] });
    }
    expect(await checkDomain({ hostname: host, token: TOKEN, verified: false }, deps)).toEqual({ txtOk: true, routeOk: true, problem: null, records: [] });
    expect(await held(host)).toEqual({ present: true, verified: true, project: "prj_local" });
  });

  it("tells a lookup that could not be made from a missing record", async () => {
    const dns = standInResolver(`${origin}/__dns`);
    await records("_linkyo.down.example.test", { fail: true });
    await expect(dns.txt("_linkyo.down.example.test")).rejects.toBeInstanceOf(DnsFailed);
    expect(await checkDomain({ hostname: "down.example.test", token: TOKEN, verified: false }, { dns, vercel, targets: DEFAULT_TARGETS })).toMatchObject({ problem: "dns" });
    expect(await dns.txt("_linkyo.nothing.example.test")).toEqual([]);
  });
});
