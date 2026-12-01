import { detectLink } from "./detect";
import { blockActive, contactStatus, primaryAction, projectTarget, shownPictures } from "./project";
import { defaultMetric, hasImage, isKitEmail, isMediaKitPlatform, MEDIA_KIT_LIMITS, MEDIA_KIT_STALE_DAYS, PLATFORMS, type MediaKitMetric, type MediaKitPlatform } from "./rules";
import type { Block, BlockOf, MediaKit, MediaKitAudience, MediaKitCollab, MediaKitOffer, MediaKitReach, Page, Profile } from "./schema";

/**
 * The media kit's rules as pure functions (ADR 0095): whether it is on, which address brands write to,
 * which of the page's blocks it shows as work, how its accounts group, what the dashboard may suggest
 * and what is stored. Nothing here imports Zod (the schema types are type-only), so the kit's page and
 * the dashboard can use it (`@linkyo/blocks/media-kit`) without the schemas in their JavaScript. Nothing
 * here computes a figure either: every number a kit shows is the creator's own.
 */

type KitPage = Pick<Page, "profile" | "blocks">;
type Contact = BlockOf<"contact">;
type Quotes = BlockOf<"quotes">;
type Picture = BlockOf<"card">["image"];

/** Who the kit is drawn for: brands (`public`), the person a page was prepared for (`preview`), or its owner in the dashboard (`owner`). */
export type KitMode = "public" | "preview" | "owner";

const isMailto = (url: string): boolean => /^mailto:/i.test(url.trim());
const isWebAddress = (url: string): boolean => /^https?:\/\//i.test(url.trim());
const blank = (value: unknown): boolean => typeof value === "string" && value.trim() === "";

// ─── On or off ────────────────────────────────────────────────────────────────────────────────

/** The kit is shown: its owner switched it on and the page is not paused. */
export const isKitOn = (profile: Pick<Profile, "mediaKit" | "visibility">): boolean => profile.mediaKit?.on === true && profile.visibility?.paused !== true;

// ─── Contact ──────────────────────────────────────────────────────────────────────────────────

/** A candidate as a bare address: "mailto:" and any query dropped, percent-decoded; null when it is not a well-formed address. */
function bareAddress(candidate: string | undefined): string | null {
  if (candidate === undefined) return null;
  const raw = candidate.trim().replace(/^mailto:/i, "");
  const query = raw.indexOf("?");
  let address: string;
  try {
    address = decodeURIComponent(query < 0 ? raw : raw.slice(0, query)).trim();
  } catch {
    return null;
  }
  return isKitEmail(address) ? address : null;
}

const activeContact = (blocks: readonly Block[], now: Date): Contact | undefined => blocks.find((block): block is Contact => block.type === "contact" && blockActive(block, now));

/**
 * The address brands write to, bare (no "mailto:", no query), or null. The first well-formed one of: the kit's
 * own (`email`); the active contact block's primary action when it is an e-mail; that block's e-mail links; the
 * active link blocks that are e-mails, in page order.
 */
export function kitEmail(page: KitPage, now: Date = new Date()): string | null {
  const contact = activeContact(page.blocks, now);
  const candidates = [
    page.profile.mediaKit?.email,
    contact && isMailto(contact.primary.url) ? contact.primary.url : undefined,
    ...(contact?.links ?? []).flatMap((link) => (link.kind === "email" ? [link.url] : [])),
    ...page.blocks.flatMap((block) => (block.type === "link" && blockActive(block, now) && isMailto(block.url) ? [block.url] : [])),
  ];
  for (const candidate of candidates) {
    const address = bareAddress(candidate);
    if (address !== null) return address;
  }
  return null;
}

/** The contact block's own way in when it is not an e-mail (a calendar, a booking form): the kit offers it beside the enquiry. */
export function kitContactAction(page: KitPage, now: Date = new Date()): Contact["primary"] | null {
  const primary = primaryAction(page.blocks, now);
  return primary && !isMailto(primary.url) ? primary : null;
}

/** The availability line, or null when there is none or its last day (`statusUntil`) has passed. */
export const kitStatus = (kit: Pick<MediaKit, "status" | "statusUntil"> | undefined, now: Date = new Date()): string | null => (kit ? contactStatus(kit, now) : null);

// ─── Work and testimonials ────────────────────────────────────────────────────────────────────

/** One tile of the kit's selected work, read from a block on the page. */
export interface KitWorkItem {
  /** Unique in the list: the block id, and in a shorts block the item's address. */
  key: string;
  blockId: string;
  title: string;
  /** Where the tile leads: the work's own address, or a project's page on this site ("/mila/tidewatch"). */
  href: string;
  image: Picture;
  /**
   * Where it lives: a platform id from `PLATFORMS` (or "vimeo") when the address is on one, else its host
   * ("buchan.store"); null for a page of this site (a project page).
   */
  platform: string | null;
}

/** A short's poster is 9:16 and the tile 4:5: faces sit in the top third, so the crop keeps that (unless the creator set a focal point). */
const SHORT_FOCAL: [number, number] = [0.5, 0.35];
const PLATFORM_IDS: ReadonlySet<string> = new Set<string>([...PLATFORMS.filter((platform) => platform !== "website" && platform !== "email"), "vimeo"]);

function platformOf(href: string): string | null {
  if (!isWebAddress(href)) return null;
  const detected = detectLink(href)?.platform;
  if (detected !== undefined && PLATFORM_IDS.has(detected)) return detected;
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

const filled = (text: string | undefined): string | undefined => (text !== undefined && text.trim() !== "" ? text.trim() : undefined);

function workItem(block: Block, item: string | undefined, base: string, quotes: readonly Quotes[], suffix: string): KitWorkItem | null {
  const tile = (key: string, title: string | undefined, href: string, image: Picture | undefined): KitWorkItem | null =>
    title !== undefined && hasImage(image) && (isWebAddress(href) || href.startsWith("/")) ? { key, blockId: block.id, title, href, image, platform: platformOf(href) } : null;
  switch (block.type) {
    case "video":
      return tile(block.id, filled(block.title), block.url, block.poster);
    case "shorts": {
      const short = item === undefined ? undefined : block.items.find((candidate) => candidate.url === item);
      if (!short) return null;
      return tile(`${block.id} ${short.url}`, filled(short.title) ?? filled(short.poster.alt) ?? filled(block.title), short.url, { ...short.poster, focal: short.poster.focal ?? SHORT_FOCAL });
    }
    case "project": {
      const target = projectTarget(block, base, quotes, suffix);
      if (target.kind === "none") return null;
      return tile(block.id, filled(block.title), target.href, hasImage(block.cover) ? block.cover : shownPictures(block)[0]?.image);
    }
    case "card":
      return tile(block.id, filled(block.title), block.url, block.image);
    default:
      return null;
  }
}

/**
 * The kit's selected work (`work`), resolved against the page in the creator's order: a video, one item of a
 * shorts block, a project (leading where its card leads: `projectTarget`) or a card with a picture. A ref to a
 * block that is gone, switched off, out of its schedule or of another type is skipped, as is one without a
 * picture or a title, one that leads nowhere, and a second ref to the same tile. `base` is "/<username>" on
 * creator pages and "/<locale>/p/<slug>" on prepared ones.
 */
export function kitWork(page: KitPage, options: { base: string; now?: Date | undefined; suffix?: string | undefined }): KitWorkItem[] {
  const now = options.now ?? new Date();
  const blocks = new Map<string, Block>();
  for (const block of page.blocks) if (!blocks.has(block.id)) blocks.set(block.id, block);
  const quotes = page.blocks.filter((block): block is Quotes => block.type === "quotes" && blockActive(block, now));
  const seen = new Set<string>();
  return (page.profile.mediaKit?.work ?? []).flatMap((ref) => {
    const block = blocks.get(ref.block);
    if (!block || !blockActive(block, now)) return [];
    const tile = workItem(block, ref.item, options.base, quotes, options.suffix ?? "");
    if (!tile || seen.has(tile.key)) return [];
    seen.add(tile.key);
    return [tile];
  });
}

/** The quotes block the kit shows as its testimonials (`quotes`), when it is on the page and shown; else null. */
export function kitQuotes(page: KitPage, now: Date = new Date()): Quotes | null {
  const id = page.profile.mediaKit?.quotes;
  if (id === undefined) return null;
  const block = page.blocks.find((candidate) => candidate.id === id);
  return block?.type === "quotes" && blockActive(block, now) ? block : null;
}

// ─── Readiness, freshness, the checklist ──────────────────────────────────────────────────────

const hasValuedAccount = (kit: MediaKit | undefined): boolean => (kit?.reach ?? []).some((account) => account.value !== undefined);

/** What switching the kit on needs: an address brands can write to, and at least one account with its number. */
export function kitReadiness(page: KitPage, now: Date = new Date()): { email: boolean; reach: boolean } {
  return { email: kitEmail(page, now) !== null, reach: hasValuedAccount(page.profile.mediaKit) };
}

let berlinDays: Intl.DateTimeFormat | undefined;
/** Today in Berlin as YYYY-MM-DD: the day `reachAsOf` is written in. */
const berlinDay = (now: Date): string => (berlinDays ??= new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" })).format(now);

/** The numbers are more than `MEDIA_KIT_STALE_DAYS` days old (by `reachAsOf`): time to ask for fresh ones. */
export function kitStale(kit: Pick<MediaKit, "reachAsOf"> | undefined, now: Date = new Date()): boolean {
  const asOf = kit?.reachAsOf;
  if (asOf === undefined) return false;
  const days = (Date.parse(berlinDay(now)) - Date.parse(asOf)) / 86_400_000;
  return days > MEDIA_KIT_STALE_DAYS;
}

/** Any audience fact at all: a country, an age band, a gender share or the engagement rate. */
export function hasAudience(audience: MediaKitAudience | undefined): boolean {
  if (!audience) return false;
  return (audience.countries?.length ?? 0) > 0 || (audience.ages?.length ?? 0) > 0 || audience.women !== undefined || audience.men !== undefined || audience.engagement !== undefined;
}

/** What brands look for, part by part (the dashboard's plain checklist; there is no score). */
export function kitChecklist(page: KitPage, now: Date = new Date()): { reach: boolean; collabs: boolean; work: boolean; offer: boolean; audience: boolean } {
  const kit = page.profile.mediaKit;
  return {
    reach: hasValuedAccount(kit),
    collabs: (kit?.collabs?.length ?? 0) > 0,
    work: kitWork(page, { base: "", now }).length > 0,
    offer: (kit?.offers?.length ?? 0) > 0,
    audience: hasAudience(kit?.audience),
  };
}

// ─── Reach ────────────────────────────────────────────────────────────────────────────────────

export interface ReachGroup {
  /** The group's title, or null when no account has a group (then there is one group and no title is drawn). */
  title: string | null;
  items: MediaKitReach[];
}

/**
 * The kit's accounts as the page draws them. An account without a number shows only to its owner (`owner`
 * mode, as "Number to come"). Once any shown account has a `group`, the creator's own (ungrouped) accounts form
 * the first group, titled with the page's name, and every group follows in the order it first appears; group
 * names match whatever their case. Without any group there is one untitled group.
 */
export function reachGroups(kit: Pick<MediaKit, "reach"> | undefined, displayName: string, mode: KitMode): ReachGroup[] {
  const shown = (kit?.reach ?? []).filter((account) => mode === "owner" || account.value !== undefined);
  if (shown.length === 0) return [];
  if (!shown.some((account) => account.group !== undefined)) return [{ title: null, items: shown }];
  const own = displayName.trim().toLowerCase();
  const groups = new Map<string, ReachGroup>([[own, { title: displayName, items: [] }]]);
  for (const account of shown) {
    const key = account.group?.toLowerCase() ?? own;
    const group = groups.get(key) ?? { title: account.group ?? displayName, items: [] };
    group.items.push(account);
    groups.set(key, group);
  }
  return [...groups.values()].filter((group) => group.items.length > 0);
}

/** A display handle from a profile's address: "@name" where the platform writes one, the bare name elsewhere. */
export function handleFromUrl(platform: MediaKitPlatform, url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return url.trim();
  }
  const segments = parsed.pathname
    .split("/")
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
  const first = segments[0];
  const at = (name: string): string => `@${name.replace(/^@+/, "")}`;
  switch (platform) {
    case "instagram":
    case "x":
    case "threads":
      if (first) return at(first);
      break;
    case "tiktok":
    case "youtube": {
      const named = segments.find((segment) => segment.startsWith("@"));
      if (named) return named;
      if (platform === "youtube" && (first === "channel" || first === "c" || first === "user") && segments[1]) return segments[1].replace(/^@+/, "");
      break;
    }
    case "twitch":
    case "kick":
      if (first) return first.replace(/^@+/, "");
      break;
    default:
      break;
  }
  return segments.at(-1) ?? parsed.hostname.replace(/^www\./, "");
}

/** An account the dashboard may add from the page's social icons: never with a number, only the creator types those. */
export interface ReachSuggestion {
  platform: MediaKitPlatform;
  handle: string;
  url: string;
  metric: MediaKitMetric;
}

/** "instagram.com/elijah_buchan" for every way of writing the same profile's address. */
function addressKey(url: string): string {
  try {
    const parsed = new URL(url.trim());
    return `${parsed.hostname.replace(/^www\./, "").toLowerCase()}${parsed.pathname.replace(/\/+$/, "").toLowerCase()}`;
  } catch {
    return url.trim().toLowerCase();
  }
}
const accountKey = (platform: string, handle: string): string => `${platform} ${handle.replace(/^@+/, "").toLowerCase()}`;

/**
 * The page's shown social profiles on a platform with an audience number that the kit does not list yet (by
 * platform and handle, or by address), in page order, as many as still fit (`MEDIA_KIT_LIMITS.reach`). Without
 * numbers: Linkyo never fills one in.
 */
export function suggestReach(page: KitPage, now: Date = new Date()): ReachSuggestion[] {
  const listed = page.profile.mediaKit?.reach ?? [];
  const taken = new Set(listed.flatMap((account) => [accountKey(account.platform, account.handle), ...(account.url === undefined ? [] : [addressKey(account.url)])]));
  const suggestions: ReachSuggestion[] = [];
  for (const block of page.blocks) {
    if (block.type !== "socials" || !blockActive(block, now)) continue;
    for (const item of block.items) {
      if (!isMediaKitPlatform(item.platform) || !isWebAddress(item.url) || item.url.length > MEDIA_KIT_LIMITS.url) continue;
      const handle = handleFromUrl(item.platform, item.url).slice(0, MEDIA_KIT_LIMITS.handle).trim();
      const keys = [accountKey(item.platform, handle), addressKey(item.url)];
      if (handle === "" || keys.some((key) => taken.has(key))) continue;
      for (const key of keys) taken.add(key);
      suggestions.push({ platform: item.platform, handle, url: item.url, metric: defaultMetric(item.platform) });
    }
  }
  return suggestions.slice(0, Math.max(0, MEDIA_KIT_LIMITS.reach - listed.length));
}

// ─── Collaborations ───────────────────────────────────────────────────────────────────────────

/** A collaboration the dashboard may add from the page. */
export interface CollabSuggestion {
  brand: string;
  work?: string;
  year?: number;
}

/**
 * Collaborations the page already names, in page order: the shown brands blocks (the name is the brand, the
 * role what it was) and the shown projects with a client (the client, the title, the first year), never a
 * confidential one. One per brand, whatever its case, and none the kit lists already; as many as still fit.
 */
export function suggestCollabs(page: KitPage, now: Date = new Date()): CollabSuggestion[] {
  const listed = page.profile.mediaKit?.collabs ?? [];
  const taken = new Set(listed.map((collab) => collab.brand.trim().toLowerCase()));
  const suggestions: CollabSuggestion[] = [];
  const add = (name: string, what: string | undefined, year: number | undefined) => {
    const brand = name.trim().slice(0, MEDIA_KIT_LIMITS.brand).trim();
    const key = brand.toLowerCase();
    if (brand === "" || taken.has(key)) return;
    taken.add(key);
    const work = what?.trim().slice(0, MEDIA_KIT_LIMITS.collabWork).trim();
    suggestions.push({ brand, ...(work ? { work } : {}), ...(year === undefined ? {} : { year }) });
  };
  for (const block of page.blocks) {
    if (!blockActive(block, now)) continue;
    if (block.type === "brands") for (const item of block.items) add(item.name, item.role, undefined);
    else if (block.type === "project" && block.confidential !== true && block.client !== undefined) add(block.client, block.title, block.year?.from);
  }
  return suggestions.slice(0, Math.max(0, MEDIA_KIT_LIMITS.collabs - listed.length));
}

// ─── What is stored ───────────────────────────────────────────────────────────────────────────

/** What absent means: stored values equal to these are left out. */
const DEFAULTS: Partial<Record<keyof MediaKit, unknown>> = { on: false, footerLink: true, headline: true, currency: "EUR", vat: "plus" };

/** `value` without its empty texts, empty lists and undefined fields. */
function withoutEmpty<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, inner]) => inner !== undefined && !blank(inner) && !(Array.isArray(inner) && inner.length === 0))) as T;
}

/** An entry without empty optional texts, or null when the text it needs is empty (it would not parse). */
function entry<T extends object>(value: T, needs: (kept: T) => string | undefined): T | null {
  const kept = withoutEmpty(value);
  const needed = needs(kept);
  return needed === undefined || blank(needed) ? null : kept;
}

const list = <T>(items: T[]): T[] | undefined => (items.length > 0 ? items : undefined);

function storedValue(key: keyof MediaKit, value: unknown): unknown {
  if (value === undefined || blank(value) || (Array.isArray(value) && value.length === 0) || DEFAULTS[key] === value) return undefined;
  switch (key) {
    case "reach":
      return list((value as MediaKitReach[]).flatMap((account) => entry(account, (kept) => kept.handle) ?? []));
    case "collabs":
      return list((value as MediaKitCollab[]).flatMap((collab) => entry(collab, (kept) => kept.brand) ?? []));
    case "offers":
      return list((value as MediaKitOffer[]).flatMap((offer) => entry(offer, (kept) => kept.title) ?? []));
    case "audience": {
      const audience = withoutEmpty(value as MediaKitAudience);
      return Object.keys(audience).length > 0 ? audience : undefined;
    }
    default:
      return value;
  }
}

/**
 * The kit as it is saved: without empty texts and lists, without entries that would not parse for an empty
 * text they need, and without the defaults (off, the footer link and the headline numbers shown, EUR, plus VAT),
 * as the visibility settings are stored. Undefined when nothing is left.
 */
export function storedKit(kit: MediaKit | undefined): MediaKit | undefined {
  if (kit === undefined) return undefined;
  const stored: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(kit) as [keyof MediaKit, unknown][]) {
    const kept = storedValue(key, value);
    if (kept !== undefined) stored[key] = kept;
  }
  return Object.keys(stored).length > 0 ? stored : undefined;
}
