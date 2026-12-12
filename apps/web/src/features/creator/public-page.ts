import { blockSchema, NO_IMAGE, profileSchema, type Block, type BlockOf, type Page } from "@linkyo/blocks";
import { withEventFeeds, withoutStoredSources, type EventFeed } from "@linkyo/blocks/event-feeds";
import { blocksShownNow } from "@linkyo/blocks/events";
import { prunedTranslations } from "@linkyo/blocks/translations";
import { BUTTON_SHAPES, BUTTON_STYLES, DESKTOP_STYLES, isTemplate, PAIRING_IDS, PRESET_IDS, PROJECTS_STYLES, type CreatorThemeConfig } from "@linkyo/tokens/creator";
import { cache } from "react";

import type { Legal } from "@/features/account/types";
import { legalStatus } from "@/features/app/legal";
import { isProxiedImage } from "@/features/directions/shared/remote-images";
import { FEED_STALE_DAYS } from "@/features/event-feeds/limits";
import { parseFeeds } from "@/features/event-feeds/rows";
import { domainsEnabled } from "@/features/custom-domains/server/config";
import { fanListEnabled } from "@/features/fans/server/config";
import { supabaseEnabled } from "@/lib/supabase/config";
import { anonServerSupabase, type Db } from "@/lib/supabase/server";

import { pausedPage } from "./visibility";

// The visibility helpers are pure (the dashboard's previews use them too); the routes read them here.
export { cardPage, indexable, pausedPage, searchTexts } from "./visibility";

/**
 * A creator's public page, read the way a visitor may see it: `public_page()` (active, confirmed and
 * onboarded accounts only; hidden and out-of-schedule blocks already left out in SQL), parsed block by
 * block, with the tour dates of the artists its events blocks connected merged in (`public_event_feeds()`,
 * ADR 0104; a failing or missing feed read leaves the creator's own dates), then filtered again here (also
 * leaving out the shows that have ended, ADR 0097, which SQL never looks at), and with nothing left that a
 * visitor's browser would fetch from another host. Server only: it never runs in a visitor's browser and
 * sets no cookie; the merge runs here, so a creator page carries no code of it.
 */

export interface PublicPage {
  page: Page;
  theme: CreatorThemeConfig;
  legal: Legal;
  updatedAt: string;
  /**
   * The owner paused the page (Settings › Sichtbarkeit): `page` then holds only the name and photo and
   * no block, so every route that reads it (the page, its project pages, the documents, the link
   * preview) shows nothing of the content. The page itself shows the calm offline page. Absent (a page
   * built elsewhere, as in tests) means not paused.
   */
  paused?: boolean | undefined;
  /**
   * false: the footer leaves out "Made with Linkyo" (ADR 0121). Only public_page() decides it (`hideCredit`: the owner's
   * switch is off and the account has Pro at the read); the page's own `visibility.credit` is never read for visitors,
   * so a Free account that stored it keeps the credit. Absent means shown.
   */
  credit?: false | undefined;
  /**
   * The page's own domain while it is its address (ADR 0125: active, and its owner has Pro now; `public_domain()`),
   * else null: the canonical link, link preview, QR code and printed address name it instead of linkyo.app/<username>.
   */
  domain?: string | null | undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** A project marked confidential never carries its client's name to a visitor. */
function withoutConfidentialClient(block: Block): Block {
  if (block.type !== "project" || block.confidential !== true || block.client === undefined) return block;
  const { client: _client, ...rest } = block;
  return rest;
}

/**
 * Sign-up blocks stay only where the fan list takes sign-ups (ADR 0122): with the list switched on
 * (`fanListEnabled`) and the creator's legal notice complete (whoever receives the addresses must be named, Art. 13
 * DSGVO). Anywhere else a sign-up form would promise something it cannot keep.
 */
function withoutNewsletters(blocks: readonly Block[]): Block[] {
  return blocks.filter((block) => block.type !== "newsletter");
}

export interface PublicOptions {
  /** Sign-up blocks stay (the fan list is on and the page names its controller). Default false. */
  fans?: boolean | undefined;
}

/**
 * What visitors see right now, step by step (one named step each, PLAN §3.2; public-page.test.ts holds one case per
 * step):
 * 1. no newsletter sign-ups (`withoutNewsletters`) unless the fan list takes them (`options.fans`), first, so a section
 *    title is judged on what visitors really get;
 * 2. `blocksShownNow` (ADR 0097): switched-on blocks inside their schedule, events trimmed to the shows that have not
 *    ended at `now` (a block with none left is gone), and a section title gone whose section held nothing but such
 *    events, unless it carries a section action of its own;
 * 3. a confidential project loses its `client` (`withoutConfidentialClient`): the schema already refuses such a block
 *    and the editor clears the field, so this only matters for a page that reached this function unparsed.
 */
export function filterPublic(page: Page, now: Date = new Date(), options: PublicOptions = {}): Page {
  const blocks = blocksShownNow(options.fans === true ? page.blocks : withoutNewsletters(page.blocks), now);
  return { ...page, blocks: blocks.map(withoutConfidentialClient) };
}

/**
 * A picture a visitor's browser may load: none, a bundled sample, one kept inside the page (a data
 * URL), or one our image optimizer re-serves (this deployment's Storage and the listed platform
 * hosts, https only). An allowlist: every other address, whatever its scheme, is somebody else's.
 */
export function isOwnPicture(src: string): boolean {
  return src === NO_IMAGE || src.startsWith("sample:") || src.startsWith("data:image/") || isProxiedImage(src);
}

/** One of our sample clips ("sample:motion-<key>", served from /media/motion): the only clips we host. */
const OWN_MOTION = /^sample:motion-[a-z0-9-]+$/;

/** Every `{ src }` picture below `value` that is not ours loses its address (the page shows its calm placeholder). */
function ownPicturesOnly<T>(value: T): T {
  if (Array.isArray(value)) return value.map(ownPicturesOnly) as T;
  if (!isRecord(value)) return value;
  const entries = Object.entries(value).map(([key, inner]) => [key, key === "src" && typeof inner === "string" && !isOwnPicture(inner) ? NO_IMAGE : ownPicturesOnly(inner)]);
  return Object.fromEntries(entries) as T;
}

/**
 * Creator pages load nothing from third parties (GDPR): the page's content is the creator's own
 * JSON, saved from their browser, so it can name any address. Pictures on a foreign host become "no
 * picture", and a hero clip that is not one of ours is left out (it would start by itself and tell
 * its host about every visitor). Players stay: they load only after the visitor's tap.
 */
export function withoutThirdParties(page: Page): Page {
  const { motion, ...profile } = page.profile;
  const ownMotion = motion && OWN_MOTION.test(motion.src) ? { motion } : {};
  return { profile: ownPicturesOnly({ ...profile, ...ownMotion }), blocks: ownPicturesOnly(page.blocks) };
}

/** Each block on its own: one that does not parse is left out, the rest of the page still shows. */
export function parseBlocks(raw: unknown): Block[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    const parsed = blockSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/** The page, or null when its profile cannot be shown (no address or name). */
export function parsePage(raw: unknown): Page | null {
  if (!isRecord(raw) || !isRecord(raw.profile)) return null;
  const profile = profileSchema.safeParse(raw.profile);
  if (!profile.success) return null;
  return { profile: profile.data, blocks: parseBlocks(raw.blocks) };
}

const HEX = /^#[0-9a-f]{6}$/i;
const MODES = new Set(["light", "dark", "vivid"]);
const BACKGROUNDS = new Set(["solid", "gradient", "image", "video"]);
const known = <T extends string>(list: readonly T[], value: unknown): T | undefined =>
  typeof value === "string" && (list as readonly string[]).includes(value) ? (value as T) : undefined;

/** Only the look choices the theme engine knows; anything else falls back to the template or preset. */
export function parseTheme(raw: unknown): CreatorThemeConfig {
  if (!isRecord(raw)) return {};
  const theme: CreatorThemeConfig = {};
  if (typeof raw.template === "string" && isTemplate(raw.template)) theme.template = raw.template;
  const preset = known(PRESET_IDS, raw.preset);
  if (preset) theme.preset = preset;
  if (typeof raw.accent === "string" && HEX.test(raw.accent)) theme.accent = raw.accent;
  if (typeof raw.neutral === "string" && HEX.test(raw.neutral)) theme.neutral = raw.neutral;
  if (typeof raw.tint === "number" && Number.isFinite(raw.tint) && raw.tint >= 0 && raw.tint <= 1) theme.tint = raw.tint;
  if (typeof raw.mode === "string" && MODES.has(raw.mode)) theme.mode = raw.mode as CreatorThemeConfig["mode"];
  const pairing = known(PAIRING_IDS, raw.pairing);
  if (pairing) theme.pairing = pairing;
  const buttonStyle = known(BUTTON_STYLES, raw.buttonStyle);
  if (buttonStyle) theme.buttonStyle = buttonStyle;
  const buttonShape = known(BUTTON_SHAPES, raw.buttonShape);
  if (buttonShape) theme.buttonShape = buttonShape;
  if (typeof raw.background === "string" && BACKGROUNDS.has(raw.background)) theme.background = raw.background as CreatorThemeConfig["background"];
  // The one layout choice an owner makes: how a run of projects is shown.
  const projects = known(PROJECTS_STYLES, raw.projects);
  if (projects) theme.projects = projects;
  // The canvas desktop layout (ADR 0093), kept when a prepared page is handed over; owners get no toggle yet.
  const desktop = known(DESKTOP_STYLES, raw.desktop);
  if (desktop) theme.desktop = desktop;
  // The second colour (ADR 0094), kept when a prepared page is handed over; owners get no control yet.
  if (typeof raw.spot === "string" && HEX.test(raw.spot)) theme.spot = raw.spot;
  return theme;
}

export function parseLegal(raw: unknown): Legal {
  const legal = isRecord(raw) ? raw : {};
  return { name: text(legal.name), address: text(legal.address), email: text(legal.email), phone: text(legal.phone) };
}

/**
 * The media kit only while its owner has it switched on (ADR 0095): an off kit (its figures, rates and override
 * e-mail) never reaches a visitor. `public_page()` already leaves it out in SQL; this is the second line of
 * defence, for an answer from elsewhere (a stub, a database without that migration yet).
 */
function withoutOffKit(page: Page): Page {
  if (page.profile.mediaKit === undefined || page.profile.mediaKit.on === true) return page;
  const { mediaKit: _off, ...profile } = page.profile;
  return { ...page, profile };
}

/**
 * Tour dates (ADR 0104): the page's events blocks with their connected feeds merged in. A stored `source` is dropped
 * first (only this merge may mark a show as synced, so a saved page cannot fake the attribution line or a row key);
 * each feed then joins the first shown events block that names it (`withEventFeeds`). A feed the list does not hold
 * (unavailable, gone, stale, or the read failed) leaves that block its own dates.
 */
function withFeeds(page: Page, feeds: readonly EventFeed[], now: Date): Page {
  return withEventFeeds({ ...page, blocks: page.blocks.map(withoutStoredSources) }, feeds, now);
}

/**
 * The page's other languages (ADR 0124), only for what visitors get: each translation read tolerantly (a broken entry
 * drops alone) and kept only for a text the shown page still has, in a block it still shows. `public_page()` already
 * leaves out the translations of hidden blocks; this also drops those of ended shows and left-out sign-ups, and is the
 * second line of defence for an answer from elsewhere.
 */
function withShownTranslations(page: Page): Page {
  if (!Object.hasOwn(page.profile, "translations")) return page;
  const { translations: _stored, ...profile } = page.profile;
  // A language added but not translated yet says nothing to visitors.
  const kept = Object.entries(prunedTranslations(page) ?? {}).filter(([, entry]) => entry.profile !== undefined || entry.blocks !== undefined);
  return { ...page, profile: kept.length > 0 ? { ...profile, translations: Object.fromEntries(kept) } : profile };
}

/**
 * The answer of `public_page()` as a page visitors may see, or null, with `feeds` (the answer of
 * `public_event_feeds()`, parsed) merged into its events blocks before the rest of the filtering. A paused page
 * keeps only its name and photo (`pausedPage`) and is never merged: SQL hands it no feeds either. Sign-up blocks stay
 * only with `options.fans` and a complete legal notice (ADR 0122). Its translations stay for what is shown
 * (`withShownTranslations`, ADR 0124); the routes put the one a visit asks for in place (page-language.ts).
 */
export function toPublicPage(raw: unknown, now: Date = new Date(), feeds: readonly EventFeed[] = [], options: PublicOptions = {}): PublicPage | null {
  if (!isRecord(raw)) return null;
  const page = parsePage(raw.page);
  if (!page) return null;
  const legal = parseLegal(raw.legal);
  const fans = options.fans === true && legalStatus(legal) === "complete";
  const paused = page.profile.visibility?.paused === true;
  const shown = paused ? pausedPage(page) : withShownTranslations(withoutOffKit(filterPublic(withFeeds(page, feeds, now), now, { fans })));
  return {
    page: withoutThirdParties(shown),
    theme: parseTheme(raw.theme),
    legal,
    updatedAt: text(raw.updatedAt),
    paused,
    // Only a plain true hides it; a database without the migration never answers the key, so its pages keep the credit.
    ...(raw.hideCredit === true ? { credit: false as const } : {}),
  };
}

/** The page's sign-up blocks a visitor can use now (none unless the fan list is on for it, `toPublicPage`). */
export const signUpBlocks = (page: Page): BlockOf<"newsletter">[] => page.blocks.filter((block): block is BlockOf<"newsletter"> => block.type === "newsletter");

/**
 * The feeds the page's events blocks name, as `public_event_feeds()` hands them out (at most FEED_STALE_DAYS old).
 * Feeds never break a page: an error of any kind (the hosted database without the migration answers PGRST202, a
 * failing call, a rejected request) gives none, and the page shows its own dates.
 */
async function readFeeds(client: Db, username: string): Promise<EventFeed[]> {
  try {
    const { data, error } = await client.rpc("public_event_feeds", { handle: username, stale_days: FEED_STALE_DAYS });
    return error ? [] : parseFeeds(data);
  } catch {
    return [];
  }
}

/**
 * The page's own domain (ADR 0125), or null. Never breaks a page: any error (the hosted database without the
 * migration answers PGRST202) gives none, and the page keeps its Linkyo address.
 */
async function readDomain(client: Db, username: string): Promise<string | null> {
  try {
    const { data, error } = await client.rpc("public_domain", { handle: username });
    return !error && typeof data === "string" && /^[a-z0-9.-]{4,253}$/.test(data) ? data : null;
  } catch {
    return null;
  }
}

/**
 * One read per request (the layout, the page, its metadata and viewport share it): the page, its feeds and, while
 * custom domains are on, its own domain side by side, so the page waits only for the slowest. A demo build has no database: every name is unknown, so
 * `/u/<anything>` is the 404 page rather than an error.
 */
export const loadPublicPage = cache(async (username: string): Promise<PublicPage | null> => {
  if (!supabaseEnabled) return null;
  const client = anonServerSupabase();
  // The own domain only while the feature is on (ADR 0125): switched off, no page names one, as the proxy serves none.
  const [{ data, error }, feeds, domain] = await Promise.all([
    client.rpc("public_page", { handle: username }),
    readFeeds(client, username),
    domainsEnabled() ? readDomain(client, username) : null,
  ]);
  if (error) throw new Error(`public_page failed: ${error.message}`);
  const found = toPublicPage(data, new Date(), feeds, { fans: fanListEnabled() });
  return found ? { ...found, domain } : null;
});
