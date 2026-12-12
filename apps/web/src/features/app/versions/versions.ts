import type { Block, Page } from "@linkyo/blocks";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";

import { parseDb, STORAGE_KEY, type DemoVersion, type StorageLike } from "@/features/account/local-store";
import { canonical } from "@/lib/canonical-json";

import { parseSite } from "../import";
import { withSettings, type SiteDoc } from "../site-context";

/*
 * Settings › Versionen (ADR 0120): earlier versions of the page, kept as public.site_versions keeps them (the trigger
 * sites_history: before a change of the page or its look, at most once per ten minutes of editing, the newest 30), and
 * one restored into the working copy as an edit like any other. Pure: the screen (./versions-screen.tsx) reads and
 * writes; the demo's versions live in its store's JSON (STORAGE_KEY, `versions`), kept by LocalAccountStore.updateSite.
 */

/** How many versions an account keeps (the trigger's `limit 30`). */
export const VERSIONS_KEPT = 30;

/** A version in the list: its id and when the state it holds was saved (`at`). */
export interface VersionRow {
  id: number;
  /** When the kept state was saved; for a version kept before saved_at existed, when it was kept. */
  at: string;
}

/** What a version holds that a restore uses: the page and its look (the legal notice never comes back). */
export interface VersionSite {
  page: Page;
  theme: CreatorThemeConfig;
}

/** A row of public.site_versions as the list reads it (`id, created_at, saved_at`). */
export interface VersionRecord {
  id: number;
  created_at: string;
  saved_at: string | null;
}

/** The columns the list reads (never the snapshot: that is read for one version, when it is opened). */
export const VERSION_COLUMNS = "id, created_at, saved_at";

/** Rows as the list shows them, newest first as read; a row without an id or a time is left out. */
export function versionRows(records: readonly VersionRecord[] | null | undefined): VersionRow[] {
  return (records ?? []).flatMap((record) => {
    const at = record.saved_at ?? record.created_at;
    return Number.isFinite(record.id) && typeof at === "string" && Number.isFinite(Date.parse(at)) ? [{ id: record.id, at }] : [];
  });
}

/** A stored snapshot (`{ page, theme, legal }`) as a restore takes it: checked like an imported file, or null. */
export function parseVersion(snapshot: unknown): VersionSite | null {
  const site = parseSite(snapshot);
  return site ? { page: site.page, theme: site.theme } : null;
}

/**
 * A live block's status (`isLive`, `viewers`: LIVE_BLOCK_FIELDS of features/publishing/release.ts, whose only type is
 * "live"; versions.test.ts checks that) is the owner's "Gerade live", which applies at once and is never content
 * (ADR 0098): a restored live block takes it from the block of the same id on the page now, and a live block the page
 * no longer has comes back as not live.
 */
function withLiveStatus(block: Block, now: ReadonlyMap<string, Block>): Block {
  if (block.type !== "live") return block;
  const current = now.get(block.id);
  const { isLive: _kept, viewers: _viewers, ...content } = block;
  if (current?.type !== "live") return { ...content, isLive: false };
  return { ...content, isLive: current.isLive, ...(current.viewers !== undefined ? { viewers: current.viewers } : {}) };
}

/**
 * The editor's document a restore of `version` makes from `current`: the version's page and look, with everything a
 * restore never changes taken from the page as it is now. That is the address and the blue check (the server writes
 * them), the visibility settings and the media kit (`withSettings`: live settings, ADR 0095, 0098, 0121), and the
 * status of live blocks. The legal notice is not part of the document at all.
 */
export function restoredDoc(version: VersionSite, current: SiteDoc): SiteDoc {
  const now = new Map(current.blocks.map((block) => [block.id, block] as const));
  const profile = { ...version.page.profile, username: current.profile.username, verified: current.profile.verified };
  return withSettings({ profile, blocks: version.page.blocks.map((block) => withLiveStatus(block, now)), sizes: {}, theme: version.theme }, current.profile);
}

/** Whether restoring would change nothing: the page as it is now already looks like the version. */
export function sameAsNow(version: VersionSite, current: SiteDoc): boolean {
  const restored = restoredDoc(version, current);
  return canonical([restored.profile, restored.blocks, restored.theme]) === canonical([current.profile, current.blocks, current.theme]);
}

// ── The demo: versions in this browser's storage, under the store's key ──────────────────────────────────────────────

const readRaw = (storage: StorageLike): string | null => {
  try {
    return storage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

/** A demo account's versions as the list shows them, newest first. */
export function demoVersionRows(raw: string | null, accountId: string): VersionRow[] {
  return (parseDb(raw).versions?.[accountId] ?? []).map((version) => ({ id: version.id, at: version.savedAt }));
}

/** One demo version's page and look, or null when it is gone or does not parse. */
export function demoVersion(raw: string | null, accountId: string, id: number): VersionSite | null {
  const found = parseDb(raw).versions?.[accountId]?.find((version) => version.id === id);
  return found ? parseVersion(found.snapshot) : null;
}

/**
 * keep_my_page_version() for the demo: the account's page as it is stored now becomes the newest version, unless the
 * newest already holds it; the newest 30 stay. On a full storage the oldest give way (half at a time). Answers whether
 * the page is kept (false: no page, no storage, or not even the new version fits).
 */
export function keepDemoVersion(storage: StorageLike, accountId: string, at = Date.now()): boolean {
  const db = parseDb(readRaw(storage));
  const site = db.sites[accountId];
  if (!site) return false;
  const list = db.versions?.[accountId] ?? [];
  const newest = list[0];
  if (newest && canonical([newest.snapshot.page, newest.snapshot.theme]) === canonical([site.page, site.theme])) return true;
  const kept: DemoVersion = { id: Math.max(at, (newest?.id ?? 0) + 1), createdAt: new Date(at).toISOString(), savedAt: site.updatedAt, snapshot: { page: site.page, theme: site.theme } };
  for (let versions = [kept, ...list].slice(0, VERSIONS_KEPT); ; versions = versions.slice(0, Math.max(1, versions.length >> 1))) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify({ ...db, versions: { ...db.versions, [accountId]: versions } }));
      return true;
    } catch {
      if (versions.length === 1) return false;
    }
  }
}
