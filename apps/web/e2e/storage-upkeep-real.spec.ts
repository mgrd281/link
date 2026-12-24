import { randomUUID } from "node:crypto";

import type { APIRequestContext } from "@playwright/test";

import { toJson } from "../src/lib/supabase/json";

import { literal } from "./db";
import { expect, realEnabled, seedMedia, seedPage, service, test } from "./real";
import { storageGone } from "./storage";
import { sql } from "./team-mfa";

/**
 * The daily upkeep of Storage against the local stack (`POST /api/maintenance/storage-purge`): pictures below `prepared/`
 * that never got a page go once they are a day old (H3.4), and nothing else does. Which folders count is the business of
 * `queue_prepared_orphans()` and its pgTAP file; here are the route, Storage's own API and the files themselves.
 */
test.skip(!realEnabled, "Needs the local Supabase stack (E2E_SUPABASE=1).");

const slugs = new Set<string>();
const folder = (slug: string) => `prepared/${slug}/`;

test.afterEach(async () => {
  const listed = (values: readonly string[]) => [...values, ""].map(literal).join(", ");
  await sql(`delete from public.prepared_pages where slug in (${listed([...slugs])});
delete from public.storage_purge where bucket = 'media' and prefix in (${listed([...slugs].map(folder))});`);
  const { rows } = await sql(`select name from storage.objects where bucket_id = 'media' and split_part(name, '/', 1) = 'prepared' and split_part(name, '/', 2) in (${listed([...slugs])});`);
  if (rows.length > 0) await service().storage.from("media").remove(rows);
  slugs.clear();
});

/** A picture in the folder of a link of this test, that old: Storage stamps a file itself, so the time is changed past its triggers. */
async function picture(slug: string, age: string): Promise<string> {
  slugs.add(slug);
  const { path, url } = await seedMedia(`prepared/${slug}`);
  const { rows } = await sql(`begin;
set local session_replication_role = replica;
update storage.objects set created_at = now() - interval ${literal(age)}, updated_at = now() - interval ${literal(age)} where bucket_id = 'media' and name = ${literal(path)};
commit;
select greatest(created_at, updated_at) < now() - interval ${literal(age)} + interval '1 minute' from storage.objects where bucket_id = 'media' and name = ${literal(path)};`);
  expect(rows, `${path} is ${age} old`).toEqual(["t"]);
  return url;
}

async function upkeep(request: APIRequestContext): Promise<{ orphans: number; removed: number; failed: number }> {
  const response = await request.post("/api/maintenance/storage-purge", { headers: { authorization: `Bearer ${process.env.MAINTENANCE_SECRET ?? ""}` } });
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("no-store");
  const { ok, ...counts } = (await response.json()) as { ok: boolean; orphans: number; removed: number; failed: number };
  expect(ok).toBe(true);
  return counts;
}

test("pictures of a prepared page that never came go after a day; younger ones and a page's own stay @real", async ({ page, request }) => {
  const id = randomUUID().slice(0, 8);
  const old = await picture(`up-old-${id}`, "25 hours");
  const second = await picture(`up-old-${id}`, "9 days");
  const young = await picture(`up-young-${id}`, "23 hours");
  const kept = await picture(`up-page-${id}`, "9 days");
  const username = `up-${id}`;
  await sql(`insert into public.prepared_pages (slug, username, theme, pages) values (${literal(`up-page-${id}`)}, ${literal(username)}, '{"template": "nocturne"}',
  ${literal(JSON.stringify(toJson({ de: seedPage(username, "de") })))}::jsonb);`);
  for (const url of [old, second, young, kept]) expect(await storageGone(page, url)).toBe(false);

  // Nobody without the secret starts it.
  expect((await request.post("/api/maintenance/storage-purge")).status()).toBe(404);
  expect(await storageGone(page, old)).toBe(false);

  await upkeep(request);
  // Polled: another test may call the same route in this moment and be the one that is removing them.
  for (const url of [old, second]) await expect.poll(() => storageGone(page, url)).toBe(true);
  for (const url of [young, kept]) expect(await storageGone(page, url)).toBe(false);
  const waiting = `select prefix from public.storage_purge where prefix like ${literal(`prepared/up-%-${id}/`)};`;
  await expect.poll(async () => (await sql(waiting)).rows).toEqual([]);

  // The next day finds nothing: no other test makes a file older than it is.
  expect(await upkeep(request)).toMatchObject({ orphans: 0 });
  for (const url of [young, kept]) expect(await storageGone(page, url)).toBe(false);
  expect((await sql(waiting)).rows).toEqual([]);
});
