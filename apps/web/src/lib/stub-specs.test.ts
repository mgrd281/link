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

/** Specs of other builds that know the switch only to leave a case out. */
const STEP_ASIDE = ["arabic-font-preload-app.spec.ts", "settings-panes-app.spec.ts", "sign-out-others-app.spec.ts", "theme-app.spec.ts"];

describe("the specs that need the stand-in", () => {
  it("are all on the list, in order: every spec that reads E2E_STUB is there or among those that step aside", () => {
    const asking = readdirSync(path.join(WEB, "e2e")).filter((file) => file.endsWith(".spec.ts") && read(`e2e/${file}`).includes("process.env.E2E_STUB"));
    expect([...LIST, ...STEP_ASIDE].sort()).toEqual(asking.sort());
    expect(LIST).toEqual([...LIST].sort());
  });

  it("run in CI from that list, with the variables of the build their cases ask for", () => {
    const { scripts } = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    expect(scripts["e2e:stub"]).toMatch(/^E2E_STUB=1 playwright test .*e2e\/stub\/specs\.json.* --project desktop --project mobile$/);
    const job = /\n {2}e2e-stub:\n(?:(?: {4}.*)?\n)+/.exec(read("../../.github/workflows/ci.yml"))?.[0] ?? "";
    expect(job).toContain("pnpm --filter @linkyo/web e2e:stub\n");
    const asked = new Set(LIST.flatMap((file) => [...read(`e2e/${file}`).matchAll(/process\.env\.(NEXT_PUBLIC_\w+)/g)].map((match) => match[1] ?? "")));
    expect([...asked].filter((name) => !job.includes(`      ${name}: `))).toEqual([]);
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
