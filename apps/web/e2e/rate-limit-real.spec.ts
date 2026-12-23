import { spawn, type ChildProcess } from "node:child_process";
import { randomInt } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";

import type { APIResponse } from "@playwright/test";

import { literal, session } from "./db";
import { expect, realEnabled, test, uniqueName } from "./real";

/**
 * The limits that count for the whole site (programme H2.7, lib/server/shared-limit.ts, ADR 0090-csp-and-limits): what one server counted
 * in the table `rate_limits` holds on another one, which starts with an empty memory. A second `next start` of the same
 * build is that other server.
 */

test.skip(!realEnabled, "Needs the local stack (E2E_SUPABASE=1).");

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as { port: number };
  probe.close();
  await once(probe, "close");
  return port;
}

/** A second server of this build, with this run's environment; the caller stops it. */
async function secondServer(): Promise<{ url: string; process: ChildProcess }> {
  const port = await freePort();
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], { stdio: "ignore" });
  const url = `http://localhost:${String(port)}`;
  await expect.poll(async () => fetch(`${url}/en`).then((response) => response.status, () => 0), { timeout: 45_000 }).toBe(200);
  return { url, process: server };
}

/** The e-mail limit's rows in the table, as text: `key|count|the whole row`. */
const rows = async () => (await session("select r.key, r.count, r::text from public.rate_limits r where r.name = 'reports-email';")).rows;

test("five reports from one e-mail address, counted under a key that names nobody; the sixth is refused by a server that has not seen one @real", async ({ request }) => {
  test.setTimeout(120_000);
  const { email, username } = uniqueName("reports");
  const network = `172.${String(randomInt(16, 32))}.${String(randomInt(0, 256))}`;
  let sent = 0;
  // Each report is about another page (the same one twice is one report) and comes from another address.
  const report = (from: string, sender = email): Promise<APIResponse> => {
    sent += 1;
    return request.post(`${from}/api/reports`, {
      headers: { "x-forwarded-for": `${network}.${String(sent)}, 10.0.0.1` },
      data: { page: `${username}-${String(sent)}`, category: "fraud", explanation: "The ticket link sells tickets that do not exist.", name: "Kai", email: sender, goodFaith: true, locale: "de" },
    });
  };
  const before = new Set((await rows()).map((row) => row.split("|")[0]));
  for (let n = 1; n <= 5; n++) expect((await report("")).status(), `report ${String(n)}`).toBe(201);

  const mine = (await rows()).filter((row) => !before.has(row.split("|")[0]) && row.split("|")[1] === "5");
  expect(mine).toHaveLength(1);
  expect(mine[0]?.split("|")[0]).toMatch(/^[A-Za-z0-9_-]{43}$/);
  // No table row says whose it is, in any limit.
  const named = await session(`select 'named', count(*) from public.rate_limits r where r::text ilike ${literal(`%${username}%`)} or r::text like ${literal(`%${network}.%`)};`);
  expect(named.rows).toEqual(["named|0"]);

  const other = await secondServer();
  try {
    const refused = await report(other.url);
    expect(refused.status()).toBe(429);
    expect(await refused.json()).toEqual({ ok: false, error: "tooManyRequests" });
    const wait = Number(refused.headers()["retry-after"]);
    expect(wait).toBeGreaterThan(3_000);
    expect(wait).toBeLessThanOrEqual(3_600);
    // It takes reports: only this sender's share is used up.
    expect((await report(other.url, uniqueName("reports").email)).status()).toBe(201);
  } finally {
    other.process.kill();
    if (other.process.exitCode === null && other.process.signalCode === null) await once(other.process, "exit");
  }
});
