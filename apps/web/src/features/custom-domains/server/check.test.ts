import { describe, expect, it } from "vitest";

import { DEFAULT_TARGETS } from "../records";

import { checkDomain } from "./check";
import { memoryResolver, type FakeZone } from "./dns";
import type { ProjectDomain, VercelClient } from "./vercel";

const TOKEN = "0123456789abcdef0123456789abcdef";
const HOST = "www.mila-musik.de";

const zone = (records: FakeZone["records"], fail?: string[]): FakeZone => ({ records, ...(fail ? { fail } : {}) });
const txt = { "_linkyo.www.mila-musik.de": { TXT: [[TOKEN.slice(0, 10), TOKEN.slice(10)]] } };
const cname = { [HOST]: { CNAME: ["CNAME.Vercel-DNS.com."] } };

/** A Vercel stand-in in memory: `held` is whether the project holds the domain, then its state. */
function fakeVercel(start: { held: boolean; verified: boolean; records?: ProjectDomain["records"]; addable?: boolean; verifies?: boolean; configured?: boolean }) {
  const state = { ...start };
  const calls: string[] = [];
  const vercel: VercelClient = {
    domain: (name) => {
      calls.push(`domain ${name}`);
      return Promise.resolve(state.held ? { verified: state.verified, records: state.verified ? [] : (state.records ?? []) } : null);
    },
    add: (name) => {
      calls.push(`add ${name}`);
      if (state.addable === false) return Promise.resolve("refused");
      state.held = true;
      return Promise.resolve("added");
    },
    verify: (name) => {
      calls.push(`verify ${name}`);
      if (state.verifies) state.verified = true;
      return Promise.resolve(state.verified);
    },
    configured: (name) => {
      calls.push(`configured ${name}`);
      return Promise.resolve(state.configured ?? false);
    },
    remove: () => Promise.resolve(),
  };
  return { vercel, calls };
}

const run = (records: FakeZone, vercel: VercelClient | null, verified = false, fail?: string[]) =>
  checkDomain({ hostname: HOST, token: TOKEN, verified }, { dns: memoryResolver(fail ? { ...records, fail } : records), vercel, targets: DEFAULT_TARGETS });

describe("checkDomain (ADR 0125)", () => {
  it("names the TXT record first, and asks Vercel nothing before it is found", async () => {
    const { vercel, calls } = fakeVercel({ held: false, verified: false });
    expect(await run(zone(cname), vercel)).toEqual({ txtOk: false, routeOk: false, problem: "txt", records: null });
    expect(await run(zone({ "_linkyo.www.mila-musik.de": { TXT: [["someone-else"]] } }), vercel)).toMatchObject({ txtOk: false, problem: "txt" });
    expect(calls).toEqual([]);
  });

  it("says when the DNS could not be asked", async () => {
    expect(await run(zone({}), null, false, ["_linkyo.www.mila-musik.de"])).toMatchObject({ txtOk: false, problem: "dns" });
  });

  it("without Vercel, the CNAME or the A records decide", async () => {
    expect(await run(zone({ ...txt, ...cname }), null)).toEqual({ txtOk: true, routeOk: true, problem: null, records: [] });
    expect(await run(zone(txt), null)).toEqual({ txtOk: true, routeOk: false, problem: "route", records: [] });
    expect(await run(zone({ ...txt, [HOST]: { CNAME: ["elsewhere.example."] } }), null)).toMatchObject({ routeOk: false, problem: "route" });
    expect(await run(zone({ ...txt, [HOST]: { A: ["76.76.21.21"] } }), null)).toMatchObject({ routeOk: true });
    // One address elsewhere splits the visitors: not routed.
    expect(await run(zone({ ...txt, [HOST]: { A: ["76.76.21.21", "203.0.113.9"] } }), null)).toMatchObject({ routeOk: false, problem: "route" });
  });

  it("keeps a verified domain verified when its TXT record is gone", async () => {
    expect(await run(zone(cname), null, true)).toEqual({ txtOk: false, routeOk: true, problem: null, records: [] });
  });

  it("adds a verified domain to the project, and is active once Vercel serves it", async () => {
    const { vercel, calls } = fakeVercel({ held: false, verified: true, configured: true });
    expect(await run(zone({ ...txt, ...cname }), vercel)).toEqual({ txtOk: true, routeOk: true, problem: null, records: [] });
    expect(calls).toEqual([`domain ${HOST}`, `add ${HOST}`, `domain ${HOST}`, `configured ${HOST}`]);
  });

  it("names Vercel's own records while Vercel wants them", async () => {
    const records = [{ type: "TXT" as const, name: "_vercel.mila-musik.de", value: "vc-domain-verify=1" }];
    const { vercel } = fakeVercel({ held: true, verified: false, records });
    expect(await run(zone({ ...txt, ...cname }), vercel)).toEqual({ txtOk: true, routeOk: false, problem: "vercel", records });
    const { vercel: now } = fakeVercel({ held: true, verified: false, records, verifies: true, configured: true });
    expect(await run(zone({ ...txt, ...cname }), now)).toMatchObject({ routeOk: true, problem: null });
  });

  it("says when Vercel would not take the domain", async () => {
    const { vercel } = fakeVercel({ held: false, verified: false, addable: false });
    expect(await run(zone({ ...txt, ...cname }), vercel)).toEqual({ txtOk: true, routeOk: false, problem: "vercelAdd", records: [] });
  });

  it("follows Vercel's verdict on the routing", async () => {
    const { vercel } = fakeVercel({ held: true, verified: true, configured: false });
    expect(await run(zone({ ...txt, ...cname }), vercel)).toMatchObject({ routeOk: false, problem: "route" });
  });
});
