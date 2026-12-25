/**
 * Rules the browser needs without the schemas (and without Zod): page addresses, "no picture yet", and the lists and
 * limits the schemas are built from. The schemas in schema.ts use the same rules, so there is one source of truth;
 * import from "@linkyo/blocks/rules" in code that ships on public pages, to keep Zod out of their JavaScript.
 */

/** A page address: 3–30 lowercase letters, numbers and dashes, not starting or ending with a dash. */
export const USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 30;

export const isUsernameFormat = (value: string): boolean => value.length >= USERNAME_MIN && value.length <= USERNAME_MAX && USERNAME_PATTERN.test(value);

/**
 * Names we never hand out as page addresses: product routes and words people could be misled by.
 * The database has the same list (public.reserved_usernames, filled by supabase/migrations);
 * apps/web/src/features/account/reserved.test.ts compares the two.
 */
export const RESERVED_USERNAMES = new Set([
  "about", "admin", "api", "app", "ar", "auth", "billing", "blog", "de", "design", "directions", "en", "forgot",
  "help", "imprint", "impressum", "legal", "linkyo", "login", "logout", "official", "preview", "pricing", "privacy",
  "report", "security", "settings", "signup", "status", "support", "terms", "welcome", "www",
  // v7: every first-level route, files at the root and the selling flows.
  "account", "agb", "ai", "build", "checkout", "dashboard", "datenschutz", "kontakt", "kuendigen", "manifest", "media",
  "orders", "pro", "robots", "reset-password", "service", "services", "sitemap", "studio", "team", "templates",
  "widerruf", "widerrufsbelehrung",
  // The portfolio section, the help and trust pages that follow it, and words of the claim and report flows.
  "arbeiten", "changelog", "claim", "contact", "features", "funktionen", "hilfe", "melden", "plan", "portfolio",
  "portfolios", "sicherheit", "ueber-uns",
  // Bookings (ADR 0110 §1): the manage page is /<locale>/termin, so nobody may own a look-alike such as linkyo/termin.
  "appointments", "booking", "bookings", "termin", "termine",
  // The price page's German word (D3); "pricing" is in the first group.
  "preise",
  // The fan list's pages for visitors (/<locale>/fans/sent, /confirm, /unsubscribe; ADR 0122).
  "fans",
]);

/**
 * Image source of a creator who has not added a photo yet. Renderers show a monogram instead of an
 * image, so a brand-new page never shows a broken or borrowed picture.
 */
export const NO_IMAGE = "none:";
export const hasImage = (image: { src: string } | undefined | null): image is { src: string } => !!image && image.src !== NO_IMAGE && image.src.length > 0;

/**
 * The platforms a social profile or a smart link can be on. `platformSchema` (./schema) is built from
 * this list; it lives here so the dashboard's editor can check a value without loading Zod.
 */
export const PLATFORMS = [
  "youtube",
  "youtubemusic",
  "spotify",
  "applemusic",
  "soundcloud",
  "deezer",
  "tidal",
  "anghami",
  "bandcamp",
  "tiktok",
  "instagram",
  "twitch",
  "kick",
  "x",
  "threads",
  "bluesky",
  "discord",
  "whatsapp",
  "telegram",
  "facebook",
  "linkedin",
  "github",
  "email",
  "website",
] as const;

/**
 * A project's address part: /<username>/<slug>. 2–48 lowercase letters, numbers and single dashes.
 * Made by code from the title (`slugFor`, ./project), unique on its page, never a reserved word.
 */
export const PROJECT_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const PROJECT_SLUG_MIN = 2;
export const PROJECT_SLUG_MAX = 48;
/** A page holds at most this many projects (a quality cap, the same for every plan). */
export const MAX_PROJECTS = 24;
/** A run of projects shows this many; the rest sits under "Show all projects". */
export const FEATURED_PROJECTS = 6;

// limits (ADR 0096): the caps of the two list blocks. The schema and every app place read them from here, never
// from a literal of their own. Forward-only: lowering one would drop saved blocks from public pages, so it would
// need a migration that trims them, and an ADR.
/** Photos one gallery block holds (a cap of the block, the same for every plan; ADR 0096). */
export const MAX_GALLERY_IMAGES = 50;
/** Dates one events block holds (a cap of the block, the same for every plan; ADR 0096). */
export const MAX_EVENT_DATES = 100;

/**
 * Words a project address never takes: routes that exist or may come under a creator's name, and
 * words visitors could be misled by. `opengraph-image` must stay: it is a static sibling of the
 * project segment (apps/web/src/app/u/[username]/opengraph-image.tsx).
 */
export const RESERVED_PROJECT_SLUGS = new Set([
  "p", "w", "work", "projects", "projekte", "about", "contact", "kontakt", "cv", "services", "leistungen", "links",
  "shop", "feed", "rss", "og", "opengraph-image", "edit", "new", "admin", "api", "media", "imprint", "impressum",
  "privacy", "datenschutz", "legal", "report", "melden",
  // The application documents (`DOCUMENT_SEGMENTS`) and the words people may try for them.
  "letter", "application", "lebenslauf", "anschreiben", "bewerbung", "unterlagen",
  // The media kit (`MEDIA_KIT_SEGMENT`, ADR 0095) and the words people type for it (`MEDIA_KIT_ALIASES`).
  "media-kit", "kit", "mediakit", "press-kit", "presskit", "presse", "pressemappe",
  // The booking flow (`BOOKING_SEGMENTS`, ADR 0110 §1). "book", "booking" and "buchen" stay free: a writer's "book".
  "termin", "termine",
  // The page's languages (ADR 0124): on a creator's own domain "/en" is the page in English (ADR 0125), never a project.
  "de", "en", "ar",
]);
export const isProjectSlug = (value: string): boolean =>
  value.length >= PROJECT_SLUG_MIN && value.length <= PROJECT_SLUG_MAX && PROJECT_SLUG.test(value) && !RESERVED_PROJECT_SLUGS.has(value);

/**
 * A code a link carries for visitors to copy (a discount or member code, ADR 0094): 1–32 Latin letters,
 * digits, "-" and "_", stored trimmed. Shops take codes like these; a space or a sign is a typing slip.
 */
export const LINK_CODE = /^[A-Za-z0-9_-]+$/;
export const LINK_CODE_MAX = 32;
export const isLinkCode = (value: string): boolean => value.length >= 1 && value.length <= LINK_CODE_MAX && LINK_CODE.test(value);

/**
 * The page's compact bar (ADR 0094, audit item 21): the profile names one link there by its block id
 * (`barAction`, at most 100 characters, as long as any id the editor makes), and that link may carry its own
 * short words for it (`barLabel`, 1–16 characters: "Shop", "Tickets", "Termin buchen").
 */
export const BAR_ACTION_MAX = 100;
export const BAR_LABEL_MAX = 16;

/**
 * A section's one action (ADR 0094, audit item 25): the words on its button, 1–40 characters stored trimmed
 * ("All products", "YouTube channel"), as long as the page's primary action may be (the contact block's).
 */
export const SECTION_ACTION_LABEL_MAX = 40;

// ─── Tour dates from ticket providers (ADR 0104) ──────────────────────────────────────────────

/** Ticket providers an events block can take its dates from (ADR 0104). Eventim and Bandsintown are later rows. */
export const EVENT_FEED_PROVIDERS = ["ticketmaster"] as const;
export type EventFeedProvider = (typeof EVENT_FEED_PROVIDERS)[number];
export const isEventFeedProvider = (value: string): value is EventFeedProvider => (EVENT_FEED_PROVIDERS as readonly string[]).includes(value);
/** Brand names as the providers write them (never translated). */
export const FEED_PROVIDER_NAMES: Readonly<Record<EventFeedProvider, string>> = { ticketmaster: "Ticketmaster" };
/** A provider's id of an artist or a show. Mirrored by the SQL check external_id_format. */
export const EVENT_FEED_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** The artist's name as an events block stores it (`feed.name`, trimmed). */
export const EVENT_FEED_NAME_MAX = 120;
/** Synced shows one block can hide (prunedHidden keeps the list within the feed's own items, so this is a backstop). */
export const EVENT_FEED_HIDDEN_MAX = 100;
/** A feed's key: "ticketmaster:<artist id>". Tiny and Zod-free, so the dashboard's first load may import it. */
export const feedKey = (feed: { provider: string; id: string }): string => `${feed.provider}:${feed.id}`;
/**
 * Whether any events block names a feed (decides whether the dashboard loads feeds before an events sheet opens).
 * It takes a structural type, so this file keeps importing nothing from the schemas.
 */
export const hasFeedBlock = (blocks: readonly { type: string; feed?: unknown }[]): boolean =>
  blocks.some((block) => block.type === "events" && block.feed !== undefined);

/**
 * The PDFs of an application page (Laufbahn): /<username>/cv, /<username>/letter and
 * /<username>/application (the letter and the CV in one file), static siblings of the project segment
 * (apps/web/src/app/u/[username]/cv/route.ts and the others). Undotted: the proxy skips every path
 * with a dot. Each is a reserved project address (above).
 */
export const DOCUMENT_SEGMENTS = { cv: "cv", letter: "letter", application: "application" } as const;
export type DocumentSegment = (typeof DOCUMENT_SEGMENTS)[keyof typeof DOCUMENT_SEGMENTS];
export const isDocumentSegment = (value: string): value is DocumentSegment => (Object.values(DOCUMENT_SEGMENTS) as string[]).includes(value);

// ─── Bookings (ADR 0110) ──────────────────────────────────────────────────────────────────────

/**
 * The booking flow's address parts under a creator: /<username>/termin and /<username>/termine (ADR 0110 §1). Each is
 * a reserved project address (above): the bookings migration (supabase/migrations/20261220100000_bookings.sql) moved
 * every project that held one to `<slug>-2` with the old address first in `was`, and
 * apps/web/src/features/bookings/reserved-slugs.test.ts compares this list with the migration's.
 */
export const BOOKING_SEGMENTS = ["termin", "termine"] as const;

/** A booking block's own title and how many services it may name (ADR 0110 §7); absent services: every active one. */
export const BOOKING_TITLE_MAX = 80;
export const BOOKING_SERVICES_MAX = 12;

/** The derived booking action's block id: the beacon counts its taps through `data-block` like any link's (ADR 0081). */
export const BOOKING_ACTION_ID = "booking-action";

/** The booking flow's address segment under a creator (ADR 0110 §1): `termin` in every language. */
export const BOOKING_PATH = "termin";

/**
 * At most this many links stand under the profile's words (Poster's opening links, ADR 0094). The derived booking
 * action (ADR 0110 §7) joins them only while fewer stand there.
 */
export const HERO_LINKS = 3;

// ─── The media kit (ADR 0095) ─────────────────────────────────────────────────────────────────

/** The media kit's address part: /<username>/media-kit (ADR 0095). Undotted: the proxy skips dotted paths. */
export const MEDIA_KIT_SEGMENT = "media-kit";
export const isMediaKitSegment = (value: string): boolean => value === MEDIA_KIT_SEGMENT;
/**
 * Words people type for it: each answers with a permanent redirect to /<username>/media-kit
 * (apps/web/src/lib/creator-path.ts). Each is a reserved project address (above), as the kit's own is.
 */
export const MEDIA_KIT_ALIASES: ReadonlySet<string> = new Set(["kit", "mediakit", "press-kit", "presskit", "presse", "pressemappe"]);

type PlatformId = (typeof PLATFORMS)[number];

/** Platforms whose public profile shows an audience number: the accounts a kit's reach can list. */
export const MEDIA_KIT_PLATFORMS = [
  "instagram",
  "tiktok",
  "youtube",
  "twitch",
  "kick",
  "x",
  "threads",
  "bluesky",
  "facebook",
  "linkedin",
  "spotify",
  "soundcloud",
  "telegram",
  "github",
] as const satisfies readonly PlatformId[];
export type MediaKitPlatform = (typeof MEDIA_KIT_PLATFORMS)[number];
export const isMediaKitPlatform = (value: string): value is MediaKitPlatform => (MEDIA_KIT_PLATFORMS as readonly string[]).includes(value);

/** What a reach number counts, and what its optional second number counts. */
export const MEDIA_KIT_METRICS = ["followers", "subscribers", "listeners"] as const;
export type MediaKitMetric = (typeof MEDIA_KIT_METRICS)[number];
export const MEDIA_KIT_EXTRAS = ["likes", "views"] as const;

/** The audience's age bands, youngest first (the order the kit draws them in). */
export const AGE_BANDS = ["13-17", "18-24", "25-34", "35-44", "45-54", "55+"] as const;
/** The currencies a price can be in: a product's, and the media kit's services. */
export const CURRENCIES = ["EUR", "USD", "GBP", "CHF"] as const;
/** How a kit's prices stand to VAT: plus VAT, including it, or none charged (a small business). Absent means "plus". */
export const VAT_NOTES = ["plus", "incl", "none"] as const;

/** How much a media kit holds, and how long each of its texts may be. */
export const MEDIA_KIT_LIMITS = {
  reach: 8,
  collabs: 12,
  offers: 6,
  work: 8,
  topics: 5,
  countries: 5,
  languages: 4,
  intro: 280,
  handle: 40,
  group: 32,
  note: 32,
  brand: 80,
  collabWork: 80,
  offerTitle: 60,
  offerDetail: 140,
  reply: 80,
  status: 40,
  topic: 24,
  represented: 60,
  url: 2048,
  amount: 1_000_000,
  count: 10_000_000_000,
} as const;

/** What a platform's audience is called: subscribers on YouTube and Telegram, monthly listeners on Spotify, else followers. */
export const defaultMetric = (platform: PlatformId): MediaKitMetric =>
  platform === "youtube" || platform === "telegram" ? "subscribers" : platform === "spotify" ? "listeners" : "followers";

/** How many days after `reachAsOf` the dashboard asks for fresh numbers. */
export const MEDIA_KIT_STALE_DAYS = 90;

let berlinDays: Intl.DateTimeFormat | undefined;
/** Today in Berlin as YYYY-MM-DD: the day `reachAsOf` is written in. Shared with ./release (a release's day count). */
export const berlinDay = (now: Date): string => (berlinDays ??= new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" })).format(now);

/**
 * The kit is shown: its owner switched it on and the page is not paused (the public routes' own rule). Here, with the
 * rules, for the same reason as `kitStale`: the dashboard's Home asks it on its first load.
 */
export const isKitOn = (profile: { mediaKit?: { on?: boolean | undefined } | undefined; visibility?: { paused?: boolean | undefined } | undefined }): boolean =>
  profile.mediaKit?.on === true && profile.visibility?.paused !== true;

/**
 * The numbers are more than `MEDIA_KIT_STALE_DAYS` days old (by `reachAsOf`): time to ask for fresh ones. Here, with
 * the rules, rather than with the kit's other derived data (./media-kit): the dashboard's Home asks it on its first
 * load, which should not carry the rest.
 */
export function kitStale(kit: { reachAsOf?: string | undefined } | undefined, now: Date = new Date()): boolean {
  const asOf = kit?.reachAsOf;
  if (asOf === undefined) return false;
  const days = (Date.parse(berlinDay(now)) - Date.parse(asOf)) / 86_400_000;
  return days > MEDIA_KIT_STALE_DAYS;
}

/**
 * A business e-mail a kit can show and write to: at most 254 characters, in this form (Zod's own e-mail
 * pattern, named here so the schema and the browser-side `kitEmail` test the very same thing).
 */
export const KIT_EMAIL = /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;
export const KIT_EMAIL_MAX = 254;
export const isKitEmail = (value: string): boolean => value.length <= KIT_EMAIL_MAX && KIT_EMAIL.test(value);

// ─── The lists and limits the schemas are built from ──────────────────────────────────────────
// Here, and not beside the schemas, so a page takes a list without Zod (ADR 0137).

/**
 * Icons a creator can put in front of a link (a curated set, so every page stays consistent). Without
 * one, the page picks an icon from the address (a phone number, WhatsApp, a PDF, a map, a platform).
 */
export const LINK_ICONS = [
  "link",
  "globe",
  "shop",
  "cart",
  "tag",
  "percent",
  "gift",
  "truck",
  "calendar",
  "clock",
  "phone",
  "mail",
  "chat",
  "map",
  "file",
  "download",
  "play",
  "mic",
  "music",
  "book",
  "newspaper",
  "briefcase",
  "code",
  "palette",
  "chart",
  "users",
  "star",
  "heart",
  "sparkles",
  "graduation",
  "ticket",
  "rocket",
] as const;
export type LinkIcon = (typeof LINK_ICONS)[number];

/** Where an app can be got: Apple's App Store, Google Play, or the web. */
export const APP_STORES = ["appstore", "googleplay", "web"] as const;
export type AppStore = (typeof APP_STORES)[number];

/** How an app is paid for, as the stores say it (no prices: they differ by country). */
export const APP_PRICING = ["free", "freemium", "paid"] as const;
export type AppPricing = (typeof APP_PRICING)[number];

/** How a video plays after the tap (see the video block). */
export const VIDEO_PLAYBACK = ["inline", "preview", "external"] as const;
export type VideoPlayback = (typeof VIDEO_PLAYBACK)[number];

/** Languages a project's code sample can name (they decide how comments and strings are toned). */
export const CODE_LANGS = [
  "ts",
  "js",
  "go",
  "rust",
  "swift",
  "kotlin",
  "java",
  "csharp",
  "cpp",
  "php",
  "dart",
  "python",
  "ruby",
  "shell",
  "yaml",
  "toml",
  "sql",
  "lua",
  "html",
  "css",
  "json",
  "text",
] as const;
export type CodeLang = (typeof CODE_LANGS)[number];

/** Ways to reach someone besides the page's one primary action (the contact block's links). */
export const CONTACT_KINDS = ["email", "phone", "whatsapp", "calendar", "cv", "link"] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];

/**
 * Where a block came from: written by the AI ("ai"), written by the AI and then changed by the owner
 * ("ai-edited"), or made by a person ("human"). Absent means human, so every older page stays valid.
 * Feeds the machine-readable marking of AI content on public pages (AI Act Art. 50(2)).
 */
export const BLOCK_ORIGINS = ["ai", "ai-edited", "human"] as const;
export type BlockOrigin = (typeof BLOCK_ORIGINS)[number];

/** The name on the page: 1 to 60 characters. */
export const DISPLAY_NAME_MAX = 60;

/**
 * Profile texts an applied AI draft or proposal wrote. A field stays listed after the owner edits it
 * (the text started as AI output, like "ai-edited" blocks); only the next applied AI draft or
 * proposal replaces the list. Absent means a person wrote them.
 */
export const AI_PROFILE_FIELDS = ["displayName", "tagline", "bio"] as const;
export type AiProfileField = (typeof AI_PROFILE_FIELDS)[number];

/** What a search engine shows in full of a page's title and description (Settings › Sichtbarkeit). */
export const SEARCH_TITLE_MAX = 60;
export const SEARCH_DESCRIPTION_MAX = 160;
