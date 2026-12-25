import { isProjectSlug, isUsernameFormat, MEDIA_KIT_SEGMENT } from "@linkyo/blocks/rules";
import { revalidatePath, revalidateTag } from "next/cache";
import { after } from "next/server";

import { readRelease } from "@/features/publishing/server";
import { creatorKeys } from "@/lib/creator-language";
import type { Db } from "@/lib/supabase/server";

import { creatorTag } from "./page-tag";

/**
 * Creator pages are cached (app/u/[username] and its project pages, refreshed at most once a minute),
 * and a cached page is still served once after it went stale, however much later that visit comes. So
 * whatever takes a page off the web or moves it (the account is deleted or suspended, the address
 * changes), and a publish or the end of manual publishing (ADR 0098), drops the cached copies here,
 * from the server route that did it: the very next visit is rendered from the database. A save does too: the
 * dashboard, which writes the page itself, tells (features/account/visitor-news.ts, /api/account/revalidate).
 *
 * Next.js tags a cached page with its own path only (`/u/mila/tidewatch` is not dropped with
 * `/u/mila`), so the routes read the page's project addresses before they act and each one is
 * dropped by name: the current ones, and the earlier ones, which answer with a cached redirect.
 * What no stored copy names any more (a project the creator has removed since somebody opened it, an
 * address asked for in capitals) goes with the mark that every read of the page carries (page-tag.ts).
 */

/**
 * The internal paths of a creator address (proxy.ts rewrites `/<name>` to `/u/<name>`): the page and
 * its link preview, its media kit and the kit's link preview (always: a kit switched off must not stay
 * cached, ADR 0095), then each project page with its link preview. Each of them once for every key the
 * proxy makes of the name (ADR 0124, `creatorKeys`: the plain one first, then each language's own and
 * each ranking of the visitor's languages), since each is cached on its own.
 */
export function creatorPaths(username: string, slugs: readonly string[] = []): string[] {
  return creatorKeys(username).flatMap((key) => [
    `/u/${key}`,
    `/u/${key}/opengraph-image`,
    `/u/${key}/${MEDIA_KIT_SEGMENT}`,
    `/u/${key}/${MEDIA_KIT_SEGMENT}/opengraph-image`,
    ...slugs.flatMap((slug) => [`/u/${key}/${slug}`, `/u/${key}/${slug}/opengraph-image`]),
  ]);
}

/** Longer than a kept copy takes to be drawn: a card waits up to 5 s for its photo (features/share/og-photo.ts). */
export const DRAWN = 6_000;

function drop(names: readonly string[], projects: readonly string[]): void {
  for (const name of names) {
    const tag = creatorTag(name);
    // Gone at once, as with a path; with a profile's name instead the old copy would be answered once more.
    if (tag) revalidateTag(tag, { expire: 0 });
    for (const path of creatorPaths(name, projects)) revalidatePath(path);
  }
}

/**
 * Drops whatever is kept of each address: by the mark of its page, and its page, its link preview and the project pages
 * `slugs` names by their paths. Values that are not an address (null for a profile that could not be read, anything
 * a client sent that is not a username) and slugs that are not a project address are skipped, and
 * each is dropped once. Answers the addresses it dropped.
 *
 * And once more a moment later (`DRAWN`): a copy that was being drawn meanwhile had read the page before the change, is
 * kept only after the first drop, and would pass for a fresh one.
 */
export function revalidateCreatorPages(usernames: readonly (string | null | undefined)[], slugs: readonly string[] = []): string[] {
  const names = [...new Set(usernames.flatMap((name) => (typeof name === "string" ? [name.trim().toLowerCase()] : [])))].filter(isUsernameFormat);
  const projects = [...new Set(slugs)].filter(isProjectSlug);
  if (names.length === 0) return names;
  drop(names, projects);
  try {
    after(async () => {
      await new Promise((resolve) => setTimeout(resolve, DRAWN));
      drop(names, projects);
    });
  } catch {
    // `after` needs a request to come after; without one (a script) the first drop is all there is.
  }
  return names;
}

/**
 * Every project address a stored page answers at: each project block's `slug` and its earlier
 * addresses (`was`), hidden and scheduled projects included (their page may have been cached while
 * they were shown). Anything that is not a project address is left out.
 */
export function projectSlugs(page: unknown): string[] {
  const blocks = typeof page === "object" && page !== null && "blocks" in page && Array.isArray(page.blocks) ? (page.blocks as unknown[]) : [];
  const slugs = blocks.flatMap((block) => {
    if (typeof block !== "object" || block === null || !("type" in block) || block.type !== "project") return [];
    const own: unknown[] = "slug" in block ? [block.slug] : [];
    const was: unknown[] = "was" in block && Array.isArray(block.was) ? (block.was as unknown[]) : [];
    return [...own, ...was].filter((slug): slug is string => typeof slug === "string" && isProjectSlug(slug));
  });
  return [...new Set(slugs)];
}

/** An account's current address, or null when it cannot be read (no such profile, no access). */
export async function usernameOf(db: Db, id: string): Promise<string | null> {
  try {
    const { data } = await db.from("profiles").select("username").eq("id", id).maybeSingle();
    return data?.username ?? null;
  } catch {
    return null;
  }
}

/** The project addresses of an account's working copy (`sites.page`); [] when it cannot be read. */
async function workingSlugs(db: Db, id: string): Promise<string[]> {
  try {
    const { data } = await db.from("sites").select("page").eq("profile_id", id).maybeSingle();
    return projectSlugs(data?.page);
  } catch {
    return [];
  }
}

/**
 * The project addresses of an account's stored pages (`projectSlugs`): the working copy's, and while manual publishing
 * is on the published copy's too (ADR 0098), since visitors' project pages are cached from that one. A copy that
 * cannot be read adds none; a database without the published copies yet adds none either (`readRelease`).
 */
export async function projectSlugsOf(db: Db, id: string): Promise<string[]> {
  const [working, release] = await Promise.all([workingSlugs(db, id), readRelease(db, id)]);
  return [...new Set([...working, ...(release.state === "release" ? projectSlugs(release.page) : [])])];
}
