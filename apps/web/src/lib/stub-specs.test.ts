import { spawn, type ChildProcess } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * The browser specs that need the stand-in for Supabase are listed once, in e2e/stub/specs.json; CI's job `e2e-stub` runs
 * that list on a build of its own. A spec that asks for the stand-in and is not on the list would be skipped everywhere.
 */
const WEB = path.resolve(import.meta.dirname, "../..");
const read = (file: string) => readFileSync(path.join(WEB, file), "utf8");
const LIST = JSON.parse(read("e2e/stub/specs.json")) as string[];
/** The switches a spec's code reads, however it takes them (`process.env.X`, `const { X } = process.env`); its comments may name others. */
const switches = (file: string) =>
  new Set(
    read(`e2e/${file}`)
      .replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, "")
      .match(/\b(?:E2E|NEXT_PUBLIC)_\w+/g),
  );

/** Specs of other builds that know the switch only to leave a case out. */
const STEP_ASIDE = ["arabic-font-preload-app.spec.ts", "settings-panes-app.spec.ts", "sign-out-others-app.spec.ts", "theme-app.spec.ts"];

describe("the local stand-ins for other services", () => {
  it("have a port of their own each: e2e/mocks/server.mjs starts them all at once", () => {
    const ports = readdirSync(path.join(WEB, "e2e/mocks"))
      .filter((file) => file.endsWith(".handler.mjs"))
      .map((file) => /^export const port = Number\(process\.env\.MOCK_\w+_PORT \?\? (\d+)\);$/m.exec(read(`e2e/mocks/${file}`))?.[1] ?? `${file}: no port`);
    expect(ports.length).toBeGreaterThanOrEqual(6);
    expect(ports.toSorted()).toEqual([...new Set(ports)].toSorted());
    expect(ports.filter((port) => !/^\d+$/.test(port))).toEqual([]);
  });
});

describe("the specs that need the stand-in", () => {
  it("are all on the list, in order: every spec that reads E2E_STUB is there or among those that step aside", () => {
    const asking = readdirSync(path.join(WEB, "e2e")).filter((file) => file.endsWith(".spec.ts") && switches(file).has("E2E_STUB"));
    expect([...LIST, ...STEP_ASIDE].sort()).toEqual(asking.sort());
    expect(LIST).toEqual([...LIST].sort());
  });

  it("run in CI from that list, with every switch their cases ask for: a case that misses one is skipped, and nobody sees it", () => {
    const { scripts } = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    expect(scripts["e2e:stub"]).toMatch(/^E2E_STUB=1 playwright test .*e2e\/stub\/specs\.json.* --project desktop --project mobile$/);
    const job = /\n {2}e2e-stub:\n(?:(?: {4}.*)?\n)+/.exec(read("../../.github/workflows/ci.yml"))?.[0] ?? "";
    expect(job).toContain("pnpm --filter @linkyo/web e2e:stub\n");
    // `E2E_STUB` comes with the script; the cases of `E2E_SUPABASE` run in the jobs with a database of their own.
    const elsewhere = ["E2E_STUB", "E2E_SUPABASE"];
    const missing = LIST.flatMap((file) => [...switches(file)].filter((name) => !elsewhere.includes(name) && !job.includes(`\n      ${name}: `)).map((name) => `${file}: ${name}`));
    expect(missing).toEqual([]);
  });
});

describe("the stand-in", () => {
  let stub: ChildProcess;
  let origin = "";
  beforeAll(async () => {
    const free = createServer();
    await new Promise<void>((resolve) => free.listen(0, "127.0.0.1", resolve));
    const { port } = free.address() as AddressInfo;
    await new Promise((resolve) => free.close(resolve));
    origin = `http://127.0.0.1:${String(port)}`;
    stub = spawn(process.execPath, [path.join(WEB, "e2e/stub/supabase-stub.mjs")], { env: { ...process.env, STUB_SUPABASE_PORT: String(port) }, stdio: "ignore" });
    await vi.waitFor(() => fetch(`${origin}/health`), { timeout: 10_000 });
  }, 15_000);
  afterAll(() => {
    stub.kill();
  });

  it("answers for the bookings' part of a public page as a database that does not have it, so the page takes the tour dates alone", async () => {
    const ask = (name: string) => fetch(`${origin}/rest/v1/rpc/${name}`, { method: "POST", body: JSON.stringify({ handle: "mila", stale_days: 7 }) });
    const extras = await ask("public_page_extras");
    expect(extras.status).toBe(404);
    expect(await extras.json()).toMatchObject({ code: "PGRST202" });
    const feeds = await ask("public_event_feeds");
    expect([feeds.status, await feeds.json()]).toEqual([200, []]);
  });
});
