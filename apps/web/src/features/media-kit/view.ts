import type { BlockOf, MediaKit, MediaKitAudience, MediaKitCollab, MediaKitReach, Page } from "@linkyo/blocks";
import { hasAudience, kitContactAction, kitEmail, kitQuotes, kitStatus, kitWork, reachGroups, type KitMode, type KitWorkItem } from "@linkyo/blocks/media-kit";
import { AGE_BANDS, type CURRENCIES, type MediaKitMetric, type MediaKitPlatform, type VAT_NOTES } from "@linkyo/blocks/rules";
import type { HeadingStyle } from "@linkyo/tokens/creator";

/**
 * What a media kit shows, decided once and without words or markup (ADR 0095): which sections stand and in
 * which order, how they are numbered, where the owner sees a placeholder, what the "still to add" panel names,
 * how the reach and the work are laid out, how services and the audience read, and which disclaimer closes the
 * kit. The kit's page (P4) draws exactly this; the tests read it without rendering.
 *
 * Three modes (`KitMode`): `public` for brands (an empty part is left out), `preview` for the person a page was
 * prepared for (nothing inline; one panel names what is missing), `owner` in the dashboard's aside (a dashed
 * placeholder where a part is still empty).
 */

type KitPage = Pick<Page, "profile" | "blocks">;
type Quotes = BlockOf<"quotes">;
type Currency = (typeof CURRENCIES)[number];
type VatNote = (typeof VAT_NOTES)[number];
type AgeBand = (typeof AGE_BANDS)[number];

/** A message under `mediaKit` that the view names; the page translates it. */
export type KitWord =
  | "sections.reach"
  | "sections.audience"
  | "sections.collabs"
  | "sections.work"
  | "sections.quotes"
  | "sections.offer"
  | "fill.audience"
  | "fill.offer";

/**
 * The kit's sections in their one order: each with its address on the page (`/media-kit#services`, also the
 * `<section>` id) and the words of its title. The contact panel follows them, unnumbered (`#contact`).
 */
export const KIT_SECTIONS = [
  { key: "reach", title: "sections.reach" },
  { key: "audience", title: "sections.audience" },
  { key: "collaborations", title: "sections.collabs" },
  { key: "work", title: "sections.work" },
  { key: "testimonials", title: "sections.quotes" },
  { key: "services", title: "sections.offer" },
] as const satisfies readonly { key: string; title: KitWord }[];

export type KitSectionKey = (typeof KIT_SECTIONS)[number]["key"];

/**
 * What a part is called while it is missing: the title of the owner's placeholder, and an item of the "still to
 * add" panel. Testimonials have none: a kit without them is complete.
 */
export const KIT_FILL = {
  reach: "sections.reach",
  audience: "fill.audience",
  collaborations: "sections.collabs",
  work: "sections.work",
  services: "fill.offer",
} as const satisfies Record<Exclude<KitSectionKey, "testimonials">, KitWord>;

export interface KitSectionView {
  key: KitSectionKey;
  /** "01", "02" …: counted over the sections shown, so there are no gaps. */
  number: string;
  title: KitWord;
  /** Owner mode, nothing in it yet: the title of the dashed placeholder that stands in for the content. */
  placeholder: KitWord | null;
}

// ─── Section heads ────────────────────────────────────────────────────────────────────────────

/** How a section's head draws its number and its line. */
export interface SectionHead {
  /**
   * `accent`: the number in the accent; `headline`: the same, set small in the body face; `mono`: "//" in the
   * accent, then the number muted; `muted`: the number muted, small, in the body face.
   */
  number: "accent" | "headline" | "mono" | "muted";
  /** `top`: a hairline above the head; `trailing`: a rule after the title and none above. */
  line: "top" | "trailing";
}

/**
 * The head of a kit section in the template's own heading style, as the wide canvas draws a page's sections
 * (`PosterSection`, renderer.tsx), mirrored here and not shared, so the page's markup never moves for the kit.
 * The number shows at every width.
 */
export function sectionHead(headings: HeadingStyle): SectionHead {
  switch (headings) {
    case "numbered":
    case "marker":
      return { number: "accent", line: "top" };
    case "headline":
      return { number: "headline", line: "top" };
    case "mono":
      return { number: "mono", line: "top" };
    case "rule":
      return { number: "muted", line: "trailing" };
    default:
      return { number: "muted", line: "top" };
  }
}

// ─── Columns ──────────────────────────────────────────────────────────────────────────────────

/**
 * Grid columns by count, as literal class strings so Tailwind sees each one. Paper gets its own `print:`
 * class wherever it differs from the phone's: the A4 type area (about 642 px) is only just wider than
 * layout.prose, so print never relies on the container queries.
 *
 * - `reach` (cells of one group): one account a column of its own, two side by side; from three, two on a
 *   phone, never more than three from layout.prose (so a figure fits its cell), four from layout.work and on
 *   paper when the count divides by four, else three.
 * - `work` (4:5 tiles): two on a phone, three from layout.prose (two when there are exactly four, so they form
 *   a square), four from layout.work and on paper.
 */
export function gridColumns(count: number, kind: "reach" | "work"): string {
  if (kind === "work") return count === 4 ? "grid-cols-2 @work:grid-cols-4 print:grid-cols-4" : "grid-cols-2 @prose:grid-cols-3 @work:grid-cols-4 print:grid-cols-4";
  if (count <= 1) return "grid-cols-1";
  if (count === 2) return "grid-cols-2";
  if (count === 4 || count >= 7) return "grid-cols-2 @work:grid-cols-4 print:grid-cols-4";
  return "grid-cols-2 @prose:grid-cols-3 print:grid-cols-3";
}

/** The reach section's own grid when its two groups stand side by side (`sideBySide`), each in one half. */
export const REACH_SIDE_BY_SIDE = "@work:grid-cols-2 @work:gap-x-6 print:grid-cols-2 print:gap-x-6";

// ─── The parts ────────────────────────────────────────────────────────────────────────────────

export interface ReachView {
  groups: { title: string | null; items: MediaKitReach[]; columns: string }[];
  /** Exactly two groups of at most two accounts each: they stand side by side from layout.work and on paper. */
  sideBySide: boolean;
  /** The day the numbers are from (`reachAsOf`), for the section's meta line. */
  asOf: string | null;
}

export interface AudienceView {
  /** Largest share first. */
  countries: { code: string; share: number }[];
  /** Youngest band first. */
  ages: { band: AgeBand; share: number }[];
  /** Women, men, then "other or not stated" (100 − women − men, from 0.5 on, when both are given). */
  gender: { key: "women" | "men" | "other"; share: number }[];
  engagement: number | null;
  /** The meta line: the platform and the day, the day alone, or nothing. */
  meta: { words: "audience.source"; platform: MediaKitPlatform; date: string } | { words: "audience.sourceDate"; date: string } | null;
}

export interface OfferView {
  items: { id: string; title: string; detail: string | null; rate: { kind: "from"; amount: number } | { kind: "onRequest" } | null }[];
  currency: Currency;
  /** One caption under the list, only when a price is shown: the VAT note, then the guide-price line (`offer.guide`). */
  caption: { vat: `offer.vat.${VatNote}` } | null;
  /** The section's meta line when no service has a price. */
  meta: "offer.allOnRequest" | null;
}

export interface CoverView {
  /** The day the kicker names (month and year): the reach's date, else the page's last change, else none. */
  asOf: string | null;
  /** The kit's own introduction, else the bio. */
  intro: string;
  facts: { location: string | null; topics: string[]; languages: string[] };
  /** The availability chip, while it is current. */
  status: string | null;
  /** The page's headline numbers exactly as written (`profile.stats`), unless the creator switched them off. */
  headline: { value: string; label: string }[];
}

export interface ContactView {
  /** Where brands write. Without one, every enquiry button and the e-mail row are left out; the panel stays. */
  email: string | null;
  /** Owner mode without an address: a placeholder line where the e-mail would stand. */
  emailPlaceholder: boolean;
  /** The contact block's own way in when it is not an e-mail (a calendar, a booking form). */
  action: BlockOf<"contact">["primary"] | null;
  /** "Bookings via {agency}". */
  via: string | null;
  reply: string | null;
}

/** An item of the "still to add" panel: an account without its number, or a part that is missing. */
export type InviteItem = { kind: "number"; platform: MediaKitPlatform; metric: MediaKitMetric } | { kind: "part"; words: KitWord };

export type DisclaimerView = { words: "disclaimer" } | { words: "disclaimerPrepared"; date: string } | { words: "disclaimerPreparedUndated" };

export interface KitView {
  mode: KitMode;
  cover: CoverView;
  sections: KitSectionView[];
  reach: ReachView | null;
  audience: AudienceView | null;
  collabs: MediaKitCollab[];
  work: KitWorkItem[];
  quotes: Quotes | null;
  offer: OfferView | null;
  /** Preview mode only: what the person the page was prepared for still adds. Empty elsewhere. */
  invite: InviteItem[];
  contact: ContactView;
  disclaimer: DisclaimerView;
}

/** The creator's words without their outer spaces, or null when nothing is left. */
const text = (value: string | undefined): string | null => {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
};

function reachView(kit: MediaKit | undefined, displayName: string, mode: KitMode): ReachView | null {
  const groups = reachGroups(kit, displayName, mode);
  if (groups.length === 0) return null;
  return {
    groups: groups.map((group) => ({ ...group, columns: gridColumns(group.items.length, "reach") })),
    sideBySide: groups.length === 2 && groups.every((group) => group.items.length <= 2),
    asOf: kit?.reachAsOf ?? null,
  };
}

/** The audience as the kit reads it, or null when there is no fact to show. */
export function audienceView(audience: MediaKitAudience | undefined): AudienceView | null {
  if (!audience || !hasAudience(audience)) return null;
  const gender: AudienceView["gender"] = [];
  if (audience.women !== undefined) gender.push({ key: "women", share: audience.women });
  if (audience.men !== undefined) gender.push({ key: "men", share: audience.men });
  if (audience.women !== undefined && audience.men !== undefined) {
    // In tenths, as the shares are entered, so 100 − 61.2 − 37.9 is 0.9 and not 0.8999….
    const other = Math.round((100 - audience.women - audience.men) * 10) / 10;
    if (other >= 0.5) gender.push({ key: "other", share: other });
  }
  const { platform, asOf } = audience;
  return {
    countries: [...(audience.countries ?? [])].sort((a, b) => b.share - a.share),
    ages: [...(audience.ages ?? [])].sort((a, b) => AGE_BANDS.indexOf(a.band) - AGE_BANDS.indexOf(b.band)),
    gender,
    engagement: audience.engagement ?? null,
    meta: asOf === undefined ? null : platform === undefined ? { words: "audience.sourceDate", date: asOf } : { words: "audience.source", platform, date: asOf },
  };
}

/** The services as the kit reads them, or null without any. */
export function offerView(kit: Pick<MediaKit, "offers" | "currency" | "vat"> | undefined): OfferView | null {
  const offers = kit?.offers ?? [];
  if (offers.length === 0) return null;
  const priced = offers.some((offer) => offer.from !== undefined);
  return {
    items: offers.map((offer) => ({
      id: offer.id,
      title: offer.title,
      detail: text(offer.detail),
      rate: !priced ? null : offer.from === undefined ? { kind: "onRequest" } : { kind: "from", amount: offer.from },
    })),
    currency: kit?.currency ?? "EUR",
    caption: priced ? { vat: `offer.vat.${kit?.vat ?? "plus"}` } : null,
    meta: priced ? null : "offer.allOnRequest",
  };
}

/** What the person a page was prepared for still adds, in the kit's order. */
function inviteItems(kit: MediaKit | undefined, has: Record<Exclude<KitSectionKey, "testimonials">, boolean>): InviteItem[] {
  const accounts = kit?.reach ?? [];
  const items: InviteItem[] =
    accounts.length === 0
      ? [{ kind: "part", words: KIT_FILL.reach }]
      : accounts.flatMap((account): InviteItem[] => (account.value === undefined ? [{ kind: "number", platform: account.platform, metric: account.metric }] : []));
  for (const key of ["audience", "collaborations", "work", "services"] as const) if (!has[key]) items.push({ kind: "part", words: KIT_FILL[key] });
  return items;
}

/**
 * The kit of a page, for one mode. `base` is where the page lives ("/mila", "/en/p/mila"), for the work that
 * leads to a project's page; `updatedAt` is the page's last change (real pages), the kicker's date when the
 * reach has none.
 */
export function kitView(page: KitPage, options: { mode: KitMode; base: string; now?: Date | undefined; updatedAt?: string | undefined; suffix?: string | undefined }): KitView {
  const { mode } = options;
  const now = options.now ?? new Date();
  const { profile } = page;
  const kit = profile.mediaKit;

  const reach = reachView(kit, profile.displayName, mode);
  const audience = audienceView(kit?.audience);
  const collabs = kit?.collabs ?? [];
  const work = kitWork(page, { base: options.base, now, suffix: options.suffix });
  const quotes = kitQuotes(page, now);
  const offer = offerView(kit);

  const has = { reach: reach !== null, audience: audience !== null, collaborations: collabs.length > 0, work: work.length > 0, services: offer !== null };
  const sections = KIT_SECTIONS.flatMap(({ key, title }) => {
    const filled = key === "testimonials" ? quotes !== null : has[key];
    // The owner sees every part but the testimonials, a placeholder where one is still empty.
    const placeholder = !filled && mode === "owner" && key !== "testimonials" ? KIT_FILL[key] : null;
    return filled || placeholder ? [{ key, title, placeholder }] : [];
  }).map((section, index): KitSectionView => ({ ...section, number: String(index + 1).padStart(2, "0") }));

  const email = kitEmail(page, now);
  const reachAsOf = kit?.reachAsOf ?? null;
  return {
    mode,
    cover: {
      asOf: reachAsOf ?? options.updatedAt ?? null,
      intro: text(kit?.intro) ?? profile.bio,
      facts: { location: text(profile.location), topics: kit?.topics ?? [], languages: kit?.languages ?? [] },
      status: kitStatus(kit, now),
      headline: kit?.headline === false ? [] : (profile.stats ?? []).slice(0, 3).map(({ value, label }) => ({ value, label })),
    },
    sections,
    reach,
    audience,
    collabs,
    work,
    quotes,
    offer,
    invite: mode === "preview" ? inviteItems(kit, has) : [],
    contact: {
      email,
      emailPlaceholder: mode === "owner" && email === null,
      action: kitContactAction(page, now),
      via: text(kit?.representedBy),
      reply: text(kit?.reply),
    },
    disclaimer: mode !== "preview" ? { words: "disclaimer" } : reachAsOf === null ? { words: "disclaimerPreparedUndated" } : { words: "disclaimerPrepared", date: reachAsOf },
  };
}
