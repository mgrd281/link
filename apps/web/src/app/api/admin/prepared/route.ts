import type { Page } from "@linkyo/blocks";
import { revalidatePath } from "next/cache";
import * as z from "zod";

import { mapSources } from "@/features/account/media-migrate";
import { mfaPassed, mfaRefusal } from "@/features/admin/mfa/answers";
import { checkToken, isTeamMember } from "@/features/admin/server";
import { parsePage } from "@/features/creator/public-page";
import { projectSlugs } from "@/features/creator/revalidate";
import { PREVIEW_ALIASES } from "@/features/previews/aliases";
import { findPrepared } from "@/features/previews/claim";
import { withIdentity } from "@/features/previews/identity";
import { PREVIEWS } from "@/features/previews/registry";
import { movePicturesOnServer } from "@/features/previews/server/pictures";
import { removePrefix, supabasePurgeQueue } from "@/lib/server/storage-purge";
import { requireUser } from "@/lib/server/user";
import { supabaseEnabled } from "@/lib/supabase/config";
import { toJson } from "@/lib/supabase/json";
import { missingInDatabase } from "@/lib/supabase/missing";
import { serviceSupabase, type Db } from "@/lib/supabase/server";

const noStore = { "Cache-Control": "no-store" };

/**
 * Who may list the prepared pages: the demo's team token (the code entered in this browser; only in the
 * demo, with real accounts it would walk past the second step, ADR 0128), or a signed-in member of the
 * team with real accounts. The role is checked on the server, as the member (`admin_me()`): every team
 * role sees the Creators screen. 401 without either, 403 for an account that is not on the team, or a
 * member whose session has not passed the second step.
 */
async function access(request: Request): Promise<200 | 401 | 403> {
  if (!supabaseEnabled && checkToken(request.headers.get("authorization"))) return 200;
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return 401;
  const { data, error } = await signedIn.db.rpc("admin_me");
  return !error && isTeamMember(data) && mfaPassed(data) ? 200 : 403;
}

/**
 * Published prepared pages for the team area: everything needed to show and copy them, never the
 * invite hashes (only how many invites there are). `taken`: every link the code uses, examples and
 * earlier links included, so no page is made for one that could never go online.
 */
export async function GET(request: Request) {
  const allowed = await access(request);
  if (allowed !== 200) return Response.json({ pages: [] }, { status: allowed, headers: noStore });
  // Example pages (a fictional person per kind) are marketing, not a creator's page: not listed.
  const pages = Object.entries(PREVIEWS)
    .filter(([, preview]) => !preview.sample)
    .map(([slug, preview]) => ({
    slug,
    username: preview.username,
    name: preview.name,
    theme: preview.theme,
    pages: preview.pages,
    invites: preview.invite?.emailSha256.length ?? 0,
    verified: preview.verified === true,
    examples: preview.examples === true,
  }));
  return Response.json({ pages, taken: [...Object.keys(PREVIEWS), ...Object.keys(PREVIEW_ALIASES)] }, { headers: noStore });
}

const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/);
const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("publish"), slug, version: z.number().int().nonnegative() }),
  z.object({ action: z.literal("unpublish"), slug }),
  z.object({ action: z.literal("delete"), slug }),
]);

type Locale = "de" | "en" | "ar";
type Pages = Partial<Record<Locale, Page>>;
const LOCALES: readonly Locale[] = ["de", "en", "ar"];

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

const answer = (status: number, error: string) => Response.json({ ok: false, error }, { status, headers: noStore });

/** What the database refuses with (`linkyo:<word>`), as this route answers it. */
const REFUSALS: Record<string, number> = { forbidden: 403, notFound: 404, conflict: 409, notReady: 409, usernameTaken: 409, invalid: 422 };

function refused(error: { message?: string | undefined }): Response {
  const second = mfaRefusal(error);
  if (second) return answer(403, second);
  const word = /linkyo:(\w+)/.exec(error.message ?? "")?.[1] ?? "";
  const status = Object.hasOwn(REFUSALS, word) ? REFUSALS[word] : undefined;
  return status ? answer(status, word) : answer(500, "server");
}

/** The pages that are online now, for the addresses to refresh; null when the database could not say. */
async function online(pageSlug: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await serviceSupabase().rpc("prepared_page", { page_slug: pageSlug });
  if (error) return missingInDatabase(error) ? {} : null;
  return record(record(data).pages);
}

/** Drops the cached copies of every address the old or the new version has, in every language either has. */
function refresh(pageSlug: string, versions: readonly Record<string, unknown>[]): void {
  for (const locale of LOCALES) {
    const pages = versions.flatMap((version) => (version[locale] ? [version[locale]] : []));
    if (pages.length === 0) continue;
    const base = `/${locale}/p/${pageSlug}`;
    const paths = [base, `${base}/media-kit`, ...new Set(pages.flatMap(projectSlugs).map((project) => `${base}/${project}`))];
    for (const path of paths) {
      revalidatePath(path);
      revalidatePath(`${path}/opengraph-image`);
    }
  }
}

/**
 * The row's pages ready to go online, or the answer that refuses: every language reads whole, no picture is still kept
 * inside the page, and the address is not one a page of the code keeps.
 */
function publishable(row: Record<string, unknown>): Pages | Response {
  const stored = record(row.pages);
  const languages = Object.keys(stored);
  if (languages.length === 0 || typeof row.username !== "string") return answer(422, "invalid");
  const sources: string[] = [];
  for (const language of languages) {
    const raw = record(stored[language]);
    const page = parsePage(raw);
    // A block that does not read would be missing for visitors: the whole page is refused.
    if (!page || !LOCALES.includes(language as Locale) || !Array.isArray(raw.blocks) || raw.blocks.length !== page.blocks.length) return answer(422, "invalid");
    mapSources(page, (src) => {
      sources.push(src);
      return src;
    });
  }
  if (sources.some((src) => src.startsWith("data:"))) return answer(422, "pictures");
  if (findPrepared({ email: "", username: row.username, locale: "de" }).kind === "reserved") return answer(409, "usernameTaken");
  return withIdentity(stored, { username: row.username, verified: row.verified === true });
}

/** The folder of a deleted page goes through the Storage API; if that fails, it waits in the purge queue. */
async function removeFolder(pageSlug: string): Promise<void> {
  const folder = `prepared/${pageSlug}/`;
  try {
    await removePrefix("media", folder);
  } catch (error) {
    try {
      await supabasePurgeQueue(serviceSupabase()).add("media", folder, error instanceof Error ? error.message : undefined);
    } catch {
      console.error("prepared page: its folder could not be queued for removal");
    }
  }
}

async function publish(db: Db, pageSlug: string, version: number): Promise<Response> {
  const read = await db.rpc("admin_prepared_page", { page_slug: pageSlug });
  if (read.error) return refused(read.error);
  if (read.data === null) return answer(404, "notFound");
  const row = record(read.data);
  if (row.version !== version) return answer(409, "conflict");
  if (row.status !== "ready") return answer(409, "notReady");
  // Asked before any file is copied; the database asks again when it publishes.
  const allowed = await db.rpc("has_permission", { wanted: "pages.publish" });
  if (allowed.error) return refused(allowed.error);
  if (!allowed.data) return answer(403, "forbidden");
  const ready = publishable(row);
  if (ready instanceof Response) return ready;
  const before = await online(pageSlug);
  if (!before) return answer(500, "server");
  const folder = `prepared/${pageSlug}/`;
  const moved = await movePicturesOnServer(ready, folder, (path) => !path.startsWith(folder));
  if (!moved) return answer(502, "pictures");
  const done = await db.rpc("admin_prepared_publish", { page_slug: pageSlug, expected: version, final_pages: toJson(moved) });
  if (done.error) return refused(done.error);
  refresh(pageSlug, [before, moved]);
  return Response.json({ ok: true, page: done.data }, { headers: noStore });
}

/**
 * The three things the team does with a page that need the server (H3.4): publish it, take it offline, delete it. The
 * database decides as the signed-in member; the server copies and removes pictures and drops the cached copies.
 */
export async function POST(request: Request) {
  if (!supabaseEnabled) return answer(404, "notFound");
  const signedIn = await requireUser(request);
  if (signedIn instanceof Response) return signedIn;
  const parsed = action.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return answer(400, "invalid");
  const input = parsed.data;
  if (Object.hasOwn(PREVIEWS, input.slug) || Object.hasOwn(PREVIEW_ALIASES, input.slug)) return answer(409, "builtIn");
  const { db } = signedIn;
  if (input.action === "publish") return publish(db, input.slug, input.version);

  const before = await online(input.slug);
  if (!before) return answer(500, "server");
  const done = await db.rpc(input.action === "delete" ? "admin_prepared_delete" : "admin_prepared_unpublish", { page_slug: input.slug });
  if (done.error) return refused(done.error);
  if (input.action === "delete") await removeFolder(input.slug);
  refresh(input.slug, [before]);
  return Response.json({ ok: true }, { headers: noStore });
}
