import { z } from "zod";

import {
  AGE_BANDS,
  BAR_ACTION_MAX,
  BAR_LABEL_MAX,
  BOOKING_SERVICES_MAX,
  BOOKING_TITLE_MAX,
  CURRENCIES,
  EVENT_FEED_HIDDEN_MAX,
  EVENT_FEED_ID,
  EVENT_FEED_NAME_MAX,
  EVENT_FEED_PROVIDERS,
  KIT_EMAIL,
  KIT_EMAIL_MAX,
  LINK_CODE,
  LINK_CODE_MAX,
  MAX_EVENT_DATES,
  MAX_GALLERY_IMAGES,
  MAX_PROJECTS,
  MEDIA_KIT_EXTRAS,
  MEDIA_KIT_LIMITS,
  MEDIA_KIT_METRICS,
  MEDIA_KIT_PLATFORMS,
  SECTION_ACTION_LABEL_MAX,
  PLATFORMS,
  PROJECT_SLUG,
  PROJECT_SLUG_MAX,
  PROJECT_SLUG_MIN,
  RESERVED_PROJECT_SLUGS,
  USERNAME_MAX,
  USERNAME_MIN,
  USERNAME_PATTERN,
  VAT_NOTES,
} from "./rules";

/**
 * Block schemas — shared by the editor, the renderer and the API (and mirrored in Swift).
 * `config` lives in Postgres as jsonb and is validated with these schemas on every write.
 */

/** The platform list itself is in ./rules (`PLATFORMS`), so the browser can read it without Zod. */
export const platformSchema = z.enum(PLATFORMS);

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
export type Platform = z.infer<typeof platformSchema>;

const url = z.url({ protocol: /^(https?|mailto|tel)$/ });
const image = z
  .object({
    src: z.string().min(1),
    alt: z.string().max(300),
    /** Focal point 0–1 for auto-cropping. */
    focal: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).optional(),
    /** Dominant luminance, measured at upload. Lets a page match its mode and tone the photo. */
    tone: z.enum(["light", "dark"]).optional(),
    /**
     * The colour along the picture's top edge (#RRGGBB). On a hero photo that opens the page edge to edge on a phone,
     * the browser's own top area (status bar, address bar) takes it, so the photo runs on into it (ADR 0094).
     */
    top: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
    /**
     * How a hero photo fades into the page on a phone: "short" fades only its last band (a photo whose lower part
     * matters: crossed arms, hands). Absent: the template's long fade.
     */
    fade: z.enum(["short"]).optional(),
    /** Intrinsic size of the stored file in px, measured at upload. Both or neither. */
    w: z.number().int().min(1).max(8192).optional(),
    h: z.number().int().min(1).max(8192).optional(),
  })
  .superRefine((value, context) => {
    // A width without a height says nothing about the ratio: such a picture does not parse.
    if ((value.w === undefined) !== (value.h === undefined)) {
      context.addIssue({ code: "custom", path: [value.w === undefined ? "w" : "h"], message: "w and h come together" });
    }
  });

/** A project's address part (rules.ts): made by code from the title, unique on the page. */
const slug = z.string().min(PROJECT_SLUG_MIN).max(PROJECT_SLUG_MAX).regex(PROJECT_SLUG);
const year = z.number().int().min(1950).max(2100);
/** One year, a range, or "since" (`to: "now"`). */
const years = z.object({ from: year, to: z.union([year, z.literal("now")]).optional() });
/** A result in the owner's words: "9 → 3", "weeks to wait". */
const figure = z.object({ value: z.string().min(1).max(12), label: z.string().min(1).max(24) });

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

/** Paid or commission links must be labelled as advertising (DE: UWG § 5a, MStV § 22). */
const affiliate = z.boolean().optional();

/**
 * Where a block came from: written by the AI ("ai"), written by the AI and then changed by the owner
 * ("ai-edited"), or made by a person ("human"). Absent means human, so every older page stays valid.
 * Feeds the machine-readable marking of AI content on public pages (AI Act Art. 50(2)).
 */
export const BLOCK_ORIGINS = ["ai", "ai-edited", "human"] as const;
export type BlockOrigin = (typeof BLOCK_ORIGINS)[number];

const base = z.object({
  id: z.string().min(1),
  visible: z.boolean().default(true),
  schedule: z
    .object({ from: z.iso.datetime().optional(), until: z.iso.datetime().optional() })
    .optional(),
  highlight: z.boolean().default(false),
  origin: z.enum(BLOCK_ORIGINS).optional(),
});

/** One show of an events block. `source` is set only when Linkyo merges a provider's show in (never stored). */
export const eventItemSchema = z.object({
  date: z.iso.date(),
  city: z.string().max(80),
  venue: z.string().max(120),
  url,
  status: z.enum(["onsale", "few", "soldout"]),
  image: image.optional(),
  /** Show title ("Open Mic", "Release night"); the city is used when absent. */
  name: z.string().max(120).optional(),
  /** Doors/start, local time "HH:MM". */
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  /** Where a merged-in show came from (provider and its show id, ADR 0104). Public pages strip it from stored items. */
  source: z.object({ provider: z.enum(EVENT_FEED_PROVIDERS), id: z.string().regex(EVENT_FEED_ID) }).optional(),
});

/** A show as a provider lists it (ADR 0104): stored in public.event_feeds.items, never in the page document. */
export const feedShowSchema = eventItemSchema.omit({ image: true, source: true }).extend({
  id: z.string().regex(EVENT_FEED_ID),
  /** IANA zone of the venue (kept for a later end-of-show rule; not used in wave 1). */
  timezone: z.string().regex(/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/).max(64).optional(),
  /** ISO 3166-1 alpha-2. */
  country: z.string().regex(/^[A-Z]{2}$/).optional(),
});

export const blockSchema = z.discriminatedUnion("type", [
  base.extend({
    type: z.literal("link"),
    title: z.string().min(1).max(120),
    url,
    /** A short second line ("20 min · free", "Reply within 2 hours"); the address is shown otherwise. */
    subtitle: z.string().max(80).optional(),
    icon: z.enum(LINK_ICONS).optional(),
    thumbnail: image.optional(),
    badge: z.string().max(16).optional(),
    /**
     * A code visitors copy beside the button (a discount or member code; ADR 0094): stored trimmed, 1–32
     * Latin letters, digits, "-" and "_". The page draws it as a chip with a copy button outside the link.
     */
    code: z.string().trim().min(1).max(LINK_CODE_MAX).regex(LINK_CODE).optional(),
    /**
     * The link's own short words for the page's compact bar ("Shop"), when the profile names it there
     * (`profile.barAction`; ADR 0094): stored trimmed, 1–16 characters. Without them the bar shows the title.
     * A value that does not parse is dropped on its own, so it never takes the link down.
     */
    barLabel: z.string().trim().min(1).max(BAR_LABEL_MAX).optional().catch(undefined),
    affiliate,
  }),
  base.extend({
    type: z.literal("card"),
    title: z.string().min(1).max(120),
    description: z.string().max(240).optional(),
    url,
    image,
    affiliate,
  }),
  base.extend({
    type: z.literal("header"),
    title: z.string().min(1).max(80),
    /**
     * The section's one action (ADR 0094, audit item 25): a way to see more where the section ends ("All
     * products" to the shop, "YouTube channel"). Words stored trimmed, 1–40 characters, and an address. One per
     * section at most, since a section is what a title opens. The page draws it at the end of the title's row on
     * the wide canvas and as a full-width button under the section's content elsewhere.
     */
    action: z.object({ label: z.string().trim().min(1).max(SECTION_ACTION_LABEL_MAX), url }).optional(),
  }),
  base.extend({
    type: z.literal("text"),
    text: z.string().min(1).max(2000),
    /** Small print (a caption under a film, a note under prices, a map's credit): set in the small size. Absent: body text. */
    size: z.enum(["small"]).optional(),
  }),
  base.extend({ type: z.literal("divider") }),
  base.extend({
    type: z.literal("socials"),
    items: z.array(z.object({ platform: platformSchema, url })).max(12),
  }),
  base.extend({
    type: z.literal("image"),
    image,
    url: url.optional(),
    /**
     * A moving picture (ADR 0024): a short silent loop served by Linkyo ("sample:motion-<key>", public/media/motion/<key>.mp4)
     * that plays over the picture, muted and looped, only while it is in view. The picture is its first frame: the still
     * for reduced motion and data saver, and the one that carries the description (`image.alt`). A button pauses and plays
     * it (WCAG 2.2.2). Public pages keep only Linkyo's own clips; a new picture in the editor drops the clip.
     */
    motion: z.object({ src: z.string().min(1).max(2048) }).optional(),
  }),
  base.extend({ type: z.literal("gallery"), title: z.string().max(80).optional(), images: z.array(image).min(1).max(MAX_GALLERY_IMAGES) }),
  base.extend({
    type: z.literal("video"),
    title: z.string().min(1).max(120),
    provider: z.enum(["youtube", "vimeo", "tiktok", "instagram", "upload"]),
    url,
    poster: image,
    /** Seconds. */
    duration: z.number().int().positive().optional(),
    /**
     * After the tap: play the whole video on the page (default), play a short preview and then send
     * visitors to the creator's channel, or open the platform right away.
     */
    playback: z.enum(VIDEO_PLAYBACK).optional(),
  }),
  base.extend({
    type: z.literal("shorts"),
    title: z.string().max(80).optional(),
    items: z
      .array(
        z.object({
          title: z.string().max(120),
          url,
          poster: image,
          views: z.number().int().nonnegative().optional(),
          /**
           * The creator's own clip (ADR 0094): a short silent loop served by Linkyo ("sample:motion-<key>"), which
           * plays in its place, muted and looped, where the short would load its platform's player. The poster is
           * its first frame, and `url` is where its words lead (the product it shows).
           */
          motion: z.object({ src: z.string().min(1).max(2048) }).optional(),
        }),
      )
      .min(1)
      .max(12),
  }),
  base.extend({
    type: z.literal("music"),
    title: z.string().min(1).max(120),
    artist: z.string().min(1).max(120),
    kind: z.enum(["single", "ep", "album", "playlist"]),
    cover: image,
    releaseDate: z.iso.date().optional(),
    /**
     * The creator says the links lead to pre-save pages: until the release date the page offers them for pre-saving
     * ("Pre-save on Spotify", "Where do you want to pre-save?"). No effect without an upcoming date. Off by default.
     */
    presave: z.boolean().optional(),
    links: z.array(z.object({ platform: platformSchema, url })).min(1).max(10),
  }),
  base
    .extend({
      type: z.literal("events"),
      title: z.string().max(80).optional(),
      /**
       * Dates taken from a ticket provider (ADR 0104): which artist. The shows themselves live in public.event_feeds
       * and are merged in at render (`@linkyo/blocks/event-feeds`); no job ever writes them into the page. One feed per
       * block; a later `feeds` array reads a stored `feed` as `[feed]` (ADR 0104), so stored pages never change.
       */
      feed: z
        .object({
          provider: z.enum(EVENT_FEED_PROVIDERS),
          id: z.string().regex(EVENT_FEED_ID),
          /** The artist's name as the provider writes it, shown in the editor before the shows are loaded. */
          name: z.string().trim().min(1).max(EVENT_FEED_NAME_MAX),
          /** Show ids the owner took off the page. */
          hidden: z.array(z.string().regex(EVENT_FEED_ID)).max(EVENT_FEED_HIDDEN_MAX).optional(),
        })
        .optional(),
      /** The owner's own shows: at least one without a feed, none needed with one. */
      items: z.array(eventItemSchema).max(MAX_EVENT_DATES),
    })
    .superRefine((value, context) => {
      if (value.items.length === 0 && value.feed === undefined) {
        context.addIssue({ code: "custom", path: ["items"], message: "an events block without a feed needs a show" });
      }
    }),
  base.extend({
    type: z.literal("product"),
    title: z.string().min(1).max(120),
    price: z.number().nonnegative(),
    currency: z.enum(CURRENCIES),
    url,
    image,
    affiliate,
  }),
  base.extend({
    type: z.literal("newsletter"),
    title: z.string().min(1).max(80),
    description: z.string().max(200).optional(),
  }),
  base.extend({
    type: z.literal("brands"),
    title: z.string().max(80).optional(),
    /**
     * Partners, sponsors, teams, clients: logo tiles. Two columns show the role, three show logos
     * only. A logo is optional: a block without any logo is a list of names (a portfolio's clients).
     */
    columns: z.union([z.literal(2), z.literal(3)]).default(3),
    items: z.array(z.object({ name: z.string().min(1).max(80), role: z.string().max(80).optional(), logo: image.optional(), url: url.optional() })).min(1).max(24),
  }),
  base.extend({
    /**
     * An app, for creators who show apps in their videos ("the app is in my link"). One button opens
     * the visitor's own store (App Store on an iPhone, Google Play on Android); the other stores stay
     * one tap away. Details come from the store when the link is pasted.
     */
    type: z.literal("app"),
    title: z.string().min(1).max(80),
    /** Who makes it. */
    developer: z.string().max(80).optional(),
    /** One line in the creator's words: what it does, or why they like it. */
    description: z.string().max(140).optional(),
    icon: image,
    /** The store's average rating, 0–5. */
    rating: z.number().min(0).max(5).optional(),
    category: z.string().max(40).optional(),
    pricing: z.enum(APP_PRICING).optional(),
    stores: z.array(z.object({ store: z.enum(APP_STORES), url })).min(1).max(3),
    /** A promo code visitors can copy. */
    code: z.string().max(32).optional(),
    affiliate,
  }),
  base.extend({
    /**
     * A GitHub repository, or a skill: a folder with a SKILL.md for AI agents. Visitors copy the
     * install command in one tap; stars, language and license come from GitHub when it is pasted.
     */
    type: z.literal("repo"),
    title: z.string().min(1).max(80),
    description: z.string().max(240).optional(),
    url,
    owner: z.string().min(1).max(39),
    repo: z.string().min(1).max(100),
    /** The folder inside the repository, when the link points at one skill. */
    path: z.string().max(240).optional(),
    kind: z.enum(["skill", "repo"]),
    stars: z.number().int().nonnegative().optional(),
    language: z.string().max(40).optional(),
    license: z.string().max(40).optional(),
    /** What visitors copy to install it, e.g. "npx skills add owner/repo". */
    install: z.string().max(200).optional(),
  }),
  base.extend({
    type: z.literal("live"),
    platform: z.enum(["twitch", "youtube", "kick", "tiktok", "instagram"]),
    channel: z.string().min(1).max(80),
    url,
    isLive: z.boolean(),
    title: z.string().max(140).optional(),
    viewers: z.number().int().nonnegative().optional(),
    /** Next scheduled live, with its UTC offset; visitors see it in their own time zone. */
    startsAt: z.iso.datetime({ offset: true }).optional(),
  }),
  base
    .extend({
      /**
       * One piece of work. The page shows what is filled: a card everywhere, and a page of its own
       * (/<username>/<slug>) once there is more to read than the card holds (`hasDetail`, ./project).
       * `highlight` is not offered for projects: the first project of a run leads.
       */
      type: z.literal("project"),
      /** Address part: /<username>/<slug>. Made by code from the title; unique on the page; not reserved. */
      slug,
      /** Earlier addresses of this project. They redirect here. */
      was: z.array(slug).max(3).optional(),
      title: z.string().min(1).max(60),
      /** The one sentence on every card and the standfirst of the project page. */
      summary: z.string().min(1).max(140),
      /** "For": a client, an employer or a publication. */
      client: z.string().max(60).optional(),
      /** Show "Confidential client" in place of a name. Then `client` must be absent: page JSON is public. */
      confidential: z.boolean().optional(),
      role: z.string().max(60).optional(),
      year: years.optional(),
      /** Topics, discipline or stack. */
      tags: z.array(z.string().min(1).max(24)).max(5).optional(),
      cover: image.optional(),
      /** Up to three figures in the owner's words ("9 → 3", "weeks to wait"). */
      results: z.array(figure).max(3).optional(),
      story: z
        .object({ about: z.string().max(600), problem: z.string().max(600), solution: z.string().max(600), result: z.string().max(600) })
        .partial()
        .optional(),
      /** Plain pictures that follow the story, laid out by ratio. One without a description waits in the editor. */
      pictures: z
        .array(z.object({ image, decorative: z.boolean().optional(), caption: z.string().max(120).optional() }))
        .max(20)
        .optional(),
      /** Where the work can be seen, read or heard. The label is derived from the address when absent. */
      links: z.array(z.object({ url, label: z.string().max(30).optional() })).max(2).optional(),
      /** Repository facts, read once from GitHub's API when the link was pasted. Same fields as the repo block. */
      source: z
        .object({
          owner: z.string().min(1).max(39),
          repo: z.string().min(1).max(100),
          stars: z.number().int().nonnegative().optional(),
          language: z.string().max(40).optional(),
          license: z.string().max(40).optional(),
          install: z.string().max(200).optional(),
          readAt: z.iso.date().optional(),
        })
        .optional(),
      /** A short sample: at most 30 lines (the editor checks). Shown left to right in the monospace face. */
      code: z.object({ text: z.string().min(1).max(2400), lang: z.enum(CODE_LANGS).optional(), file: z.string().max(80).optional() }).optional(),
    })
    .superRefine((value, context) => {
      if (typeof value.year?.to === "number" && value.year.to < value.year.from) {
        context.addIssue({ code: "custom", path: ["year", "to"], message: "the end is before the start" });
      }
      // Page JSON is world-readable: a confidential client's name is never stored.
      if (value.confidential === true && value.client !== undefined && value.client.trim() !== "") {
        context.addIssue({ code: "custom", path: ["client"], message: "a confidential client has no stored name" });
      }
    }),
  base.extend({
    type: z.literal("about"),
    title: z.string().max(80).optional(),
    text: z.string().min(1).max(1000),
    portrait: image.optional(),
    /** "Based in · Leipzig", "Languages · German, English". */
    facts: z.array(z.object({ label: z.string().min(1).max(24), value: z.string().min(1).max(40) })).max(4).optional(),
  }),
  base.extend({
    type: z.literal("tools"),
    title: z.string().max(80).optional(),
    /** One flat list of chips. A second group is a second block with its own title. */
    items: z.array(z.string().min(1).max(32)).min(1).max(12),
  }),
  base.extend({
    type: z.literal("timeline"),
    title: z.string().max(80).optional(),
    items: z
      .array(z.object({ role: z.string().min(1).max(60), org: z.string().max(60).optional(), years, note: z.string().max(120).optional(), url: url.optional() }))
      .min(1)
      .max(6),
  }),
  base.extend({
    type: z.literal("quotes"),
    title: z.string().max(80).optional(),
    items: z
      .array(
        z.object({
          text: z.string().min(1).max(280),
          /** A name or initials ("M. K."). */
          name: z.string().min(1).max(60),
          /** Required: a quote without context proves nothing. */
          role: z.string().min(1).max(80),
          photo: image.optional(),
          /** The owner confirmed they may publish it. The item cannot be saved without. */
          consent: z.literal(true),
          /** Block id of the project this quote is about. Unknown ids are ignored. */
          project: z.string().max(80).optional(),
        }),
      )
      .min(1)
      .max(6),
  }),
  base.extend({
    /**
     * Appointments (ADR 0110 §7): the page document holds only this block; services, places, hours and prices are live
     * data, read at render (`withBookingOffer` in `@linkyo/blocks/booking-merge`) and never stored here. A page has at most one.
     * It is content: under manual publishing it waits for "Veröffentlichen".
     */
    type: z.literal("booking"),
    /** The section's own title ("Termine"); without one the rows stand in the section before them. */
    title: z.string().max(BOOKING_TITLE_MAX).optional(),
    /** Which services the rows show, in this order (service ids); absent: every active service. */
    services: z.array(z.uuid()).max(BOOKING_SERVICES_MAX).optional(),
    /** Also draw the weekly hours ("Mo–Fr 9–13 und 14–20"), even while nobody can book. */
    hours: z.boolean().optional(),
  }),
  base.extend({
    /** How to reach the owner. A page has at most one; its `primary` is the page's one primary action. */
    type: z.literal("contact"),
    /** The closing line, set large. */
    title: z.string().min(1).max(80),
    text: z.string().max(160).optional(),
    /** Availability in the owner's words ("Frei ab März 2027"). */
    status: z.string().max(40).optional(),
    /** After this day the status is no longer shown. */
    statusUntil: z.iso.date().optional(),
    /** The page's one primary action. */
    primary: z.object({ label: z.string().min(1).max(40), url, icon: z.enum(LINK_ICONS).optional() }),
    links: z.array(z.object({ kind: z.enum(CONTACT_KINDS), label: z.string().max(40).optional(), url })).max(3).optional(),
    /** What happens after the first message, in up to three short steps. */
    steps: z.array(z.string().min(1).max(80)).max(3).optional(),
  }),
]);

export type Block = z.infer<typeof blockSchema>;
export type BlockType = Block["type"];
export type BlockOf<T extends BlockType> = Extract<Block, { type: T }>;
/** An events block's reference to a provider's artist (ADR 0104): provider, id, name and the hidden show ids. */
export type EventFeedRef = NonNullable<BlockOf<"events">["feed"]>;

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

/**
 * Who sees the page and how search engines and link cards name it (Settings › Sichtbarkeit, D-09).
 * Every field is optional, and absent is today's default: the page is on, search engines may show it,
 * and the name and the creator's own line are its title and description. These are settings, not
 * content: the AI never writes them, and applying a draft, a proposal or an imported page keeps the
 * page's own (`siteReducer`). A field that does not parse is dropped on its own, so a bad value never
 * takes the whole page down.
 */
export const visibilitySchema = z.object({
  /** The page is offline: visitors see a calm page with the name and photo only, and nothing is indexed. */
  paused: z.boolean().optional().catch(undefined),
  /** false: search engines are asked not to index the page or follow its links. Absent means shown. */
  search: z.boolean().optional().catch(undefined),
  /** The title in search results and on link cards; empty means the name. */
  title: z.string().max(SEARCH_TITLE_MAX).optional().catch(undefined),
  /** The description in search results and on link cards; empty means the tagline, else the bio. */
  description: z.string().max(SEARCH_DESCRIPTION_MAX).optional().catch(undefined),
  /**
   * false: computers show no QR code of the page (ADR 0101). Absent means shown. A setting, not content:
   * the AI never writes it and applying a draft, a proposal or an imported page keeps the page's own (`withSettings`).
   */
  desktopQr: z.boolean().optional().catch(undefined),
});
export type Visibility = z.infer<typeof visibilitySchema>;

// ─── The media kit (ADR 0095) ─────────────────────────────────────────────────────────────────

/** An address a kit links to: http(s) only (a profile, a piece of work), never mailto or javascript. */
const kitUrl = z.url({ protocol: /^https?$/ }).max(MEDIA_KIT_LIMITS.url);
const kitId = z.string().min(1).max(64);
const count = z.number().int().min(0).max(MEDIA_KIT_LIMITS.count);
const percent = z.number().min(0).max(100);

/** The entries of `raw` that parse, without later duplicates (by `key`), at most `max`. */
function parsedEntries<T extends z.ZodType>(raw: readonly unknown[], item: T, max: number, key?: (value: z.output<T>) => string): z.output<T>[] {
  const seen = new Set<string>();
  return raw
    .flatMap((entry) => {
      const parsed = item.safeParse(entry);
      if (!parsed.success) return [];
      const k = key?.(parsed.data);
      if (k !== undefined) {
        if (seen.has(k)) return [];
        seen.add(k);
      }
      return [parsed.data];
    })
    .slice(0, max);
}

/** A list whose bad entries drop themselves; later duplicates (by `key`) drop; a longer list keeps its first `max`. Not a list: absent. */
function lenientList<T extends z.ZodType>(item: T, max: number, key?: (value: z.output<T>) => string) {
  return z
    .array(z.unknown())
    .transform((raw): z.output<T>[] => parsedEntries(raw, item, max, key))
    .optional()
    .catch(undefined);
}

/** As `lenientList`, and dropped whole when its shares add up to more than 100.5 (a typing slip, not a rounding); empty: absent. */
function shareList<T extends z.ZodType<{ share: number }>>(item: T, max: number, key: (value: z.output<T>) => string) {
  return z
    .array(z.unknown())
    .transform((raw): z.output<T>[] | undefined => {
      const list = parsedEntries(raw, item, max, key);
      const sum = list.reduce((total, entry) => total + entry.share, 0);
      return list.length === 0 || sum > 100.5 ? undefined : list;
    })
    .optional()
    .catch(undefined);
}

/** One account in the kit's reach: the creator's own, or one they speak for (`group`, a brand they founded). */
export const mediaKitReachSchema = z.object({
  id: kitId,
  platform: z.enum(MEDIA_KIT_PLATFORMS),
  /** As the platform shows it ("@elijah_buchan"). */
  handle: z.string().trim().min(1).max(MEDIA_KIT_LIMITS.handle),
  /** The profile, where the number can be checked. */
  url: kitUrl.optional(),
  /** Accounts that are not the creator's own (a brand they founded): "BUCHAN". Ungrouped accounts are the creator's. */
  group: z.string().trim().min(1).max(MEDIA_KIT_LIMITS.group).optional(),
  metric: z.enum(MEDIA_KIT_METRICS),
  /** Absent: not filled in yet. Never shown publicly. Always the creator's own figure: Linkyo never computes one. */
  value: count.optional(),
  /** A second number of the same account ("2.5M likes"). */
  extra: z.object({ metric: z.enum(MEDIA_KIT_EXTRAS), value: count }).optional(),
  /** A short line under the number. */
  note: z.string().trim().min(1).max(MEDIA_KIT_LIMITS.note).optional(),
});
export type MediaKitReach = z.infer<typeof mediaKitReachSchema>;

/** A past collaboration: the brand or partner, what it was, the year, and where the work can be seen. */
export const mediaKitCollabSchema = z.object({
  id: kitId,
  brand: z.string().trim().min(1).max(MEDIA_KIT_LIMITS.brand),
  work: z.string().trim().min(1).max(MEDIA_KIT_LIMITS.collabWork).optional(),
  year: year.optional(),
  /** Proof of the work (a video, a post, a press article). */
  url: kitUrl.optional(),
});
export type MediaKitCollab = z.infer<typeof mediaKitCollabSchema>;

/** A service a brand can book. */
export const mediaKitOfferSchema = z.object({
  id: kitId,
  title: z.string().trim().min(1).max(MEDIA_KIT_LIMITS.offerTitle),
  detail: z.string().trim().min(1).max(MEDIA_KIT_LIMITS.offerDetail).optional(),
  /** "from {from}" in the kit's currency, whole units; absent: on request. A rate not shown is never stored. */
  from: z.number().int().min(0).max(MEDIA_KIT_LIMITS.amount).optional(),
});
export type MediaKitOffer = z.infer<typeof mediaKitOfferSchema>;

/**
 * Audience facts, copied by the creator from a platform's own statistics, with their source and date. Each
 * part drops on its own: a list whose shares add up to more than 100 %, and women and men together over 100 %.
 */
export const mediaKitAudienceSchema = z
  .object({
    platform: z.enum(MEDIA_KIT_PLATFORMS).optional().catch(undefined),
    asOf: z.iso.date().optional().catch(undefined),
    /** ISO 3166-1 alpha-2 codes. */
    countries: shareList(z.object({ code: z.string().regex(/^[A-Z]{2}$/), share: percent }), MEDIA_KIT_LIMITS.countries, (country) => country.code),
    ages: shareList(z.object({ band: z.enum(AGE_BANDS), share: percent }), AGE_BANDS.length, (age) => age.band),
    women: percent.optional().catch(undefined),
    men: percent.optional().catch(undefined),
    engagement: percent.optional().catch(undefined),
  })
  .transform((audience): typeof audience => {
    if (audience.women === undefined || audience.men === undefined || audience.women + audience.men <= 100.5) return audience;
    const { women: _women, men: _men, ...rest } = audience;
    return rest;
  });
export type MediaKitAudience = z.infer<typeof mediaKitAudienceSchema>;

/** A piece of work shown in the kit, by reference: a block on the page, never a copy of it. */
export const mediaKitWorkSchema = z.object({
  /** A block id on the page: video, shorts, project or card. Unknown or inactive ids are ignored. */
  block: z.string().min(1).max(BAR_ACTION_MAX),
  /** In a shorts block: the address of the one item meant. */
  item: kitUrl.optional(),
});
export type MediaKitWork = z.infer<typeof mediaKitWorkSchema>;

/**
 * The media kit for brands (ADR 0095): a page of its own at /<username>/media-kit, in the page's look, with the
 * creator's reach, past collaborations, selected work, services and business contact. Settings and the creator's
 * own figures live here; the photo, name, bio, videos and projects are read from the page, never copied.
 * Every part is tolerant: a bad entry of a list drops itself, a bad field drops itself, and a kit that is not
 * an object drops the kit, so nothing here can fail the profile (which would take the whole page down).
 * Absent is the default everywhere (`storedKit`, ./media-kit, stores only what differs from it).
 */
export const mediaKitSchema = z.object({
  /** Shown to visitors. Absent: off. A handover drops it, an import never sets it: only the owner switches it on. */
  on: z.boolean().optional().catch(undefined),
  /** Absent: the page's footer links to the kit. */
  footerLink: z.boolean().optional().catch(undefined),
  /** Absent: the cover repeats the page's own headline numbers (`profile.stats`). */
  headline: z.boolean().optional().catch(undefined),
  /** The kit's introduction for brands. Absent or empty: the bio. */
  intro: z.string().trim().max(MEDIA_KIT_LIMITS.intro).optional().catch(undefined),
  topics: lenientList(z.string().trim().min(1).max(MEDIA_KIT_LIMITS.topic), MEDIA_KIT_LIMITS.topics, (topic) => topic.toLowerCase()),
  /** ISO 639-1 codes of the languages the creator makes content in. */
  languages: lenientList(z.string().regex(/^[a-z]{2}$/), MEDIA_KIT_LIMITS.languages, (language) => language),
  /** The day the reach numbers were last changed (Berlin). */
  reachAsOf: z.iso.date().optional().catch(undefined),
  reach: lenientList(mediaKitReachSchema, MEDIA_KIT_LIMITS.reach, (account) => account.id),
  audience: mediaKitAudienceSchema.optional().catch(undefined),
  collabs: lenientList(mediaKitCollabSchema, MEDIA_KIT_LIMITS.collabs, (collab) => collab.id),
  work: lenientList(mediaKitWorkSchema, MEDIA_KIT_LIMITS.work, (work) => `${work.block} ${work.item ?? ""}`),
  offers: lenientList(mediaKitOfferSchema, MEDIA_KIT_LIMITS.offers, (offer) => offer.id),
  /** Absent: EUR. */
  currency: z.enum(CURRENCIES).optional().catch(undefined),
  /** Absent: prices plus VAT. */
  vat: z.enum(VAT_NOTES).optional().catch(undefined),
  /** The id of a quotes block on the page, shown as the kit's testimonials. */
  quotes: z.string().min(1).max(BAR_ACTION_MAX).optional().catch(undefined),
  /** The business e-mail. Absent: the page's own (`kitEmail`, ./media-kit). */
  email: z.email({ pattern: KIT_EMAIL }).max(KIT_EMAIL_MAX).optional().catch(undefined),
  /** "Bookings via {agency}". */
  representedBy: z.string().trim().max(MEDIA_KIT_LIMITS.represented).optional().catch(undefined),
  /** The reply time, in the creator's words. */
  reply: z.string().trim().max(MEDIA_KIT_LIMITS.reply).optional().catch(undefined),
  /** Availability, in the creator's words ("Booking for March 2027"), shown until `statusUntil`. */
  status: z.string().trim().max(MEDIA_KIT_LIMITS.status).optional().catch(undefined),
  statusUntil: z.iso.date().optional().catch(undefined),
});
export type MediaKit = z.infer<typeof mediaKitSchema>;

export const profileSchema = z.object({
  username: z.string().min(USERNAME_MIN).max(USERNAME_MAX).regex(USERNAME_PATTERN, "lowercase letters, numbers and dashes"),
  displayName: z.string().min(1).max(60),
  bio: z.string().max(160),
  location: z.string().max(60).optional(),
  avatar: image,
  hero: image.optional(),
  /**
   * A moving picture: a short silent clip (a few seconds, MP4) that loops in place of the hero photo.
   * The photo stays the poster, and the still picture for visitors who prefer reduced motion.
   */
  motion: z.object({ src: z.string().min(1).max(2048) }).optional(),
  /** Logo or wordmark (transparent PNG/SVG); templates with a logo hero show it instead of the name. */
  logo: image.optional(),
  /** One line under the name ("DJ & producer · Berlin"). */
  tagline: z.string().max(80).optional(),
  /** Up to three headline numbers under the name ("2.3M followers"), each optionally linked. */
  stats: z
    .array(z.object({ value: z.string().min(1).max(12), label: z.string().min(1).max(24), url: url.optional() }))
    .max(3)
    .optional(),
  verified: z.boolean().default(false),
  locale: z.enum(["de", "en", "ar"]),
  aiFields: z.array(z.enum(AI_PROFILE_FIELDS)).max(3).optional(),
  /** Pause, search engines, search title and description, the QR code on computers (`visibilitySchema`). */
  visibility: visibilitySchema.optional().catch(undefined),
  /**
   * The link the page's compact bar offers once the hero has scrolled away (ADR 0094, audit item 21): the id of a
   * link block on the page. Chosen, never guessed: a highlighted link is not promoted on its own. When it names no
   * active link, the bar falls back to the contact block's action (`barLink`, `primaryAction`). A value that does
   * not parse is dropped on its own.
   */
  barAction: z.string().trim().min(1).max(BAR_ACTION_MAX).optional().catch(undefined),
  /** The media kit for brands (ADR 0095): settings and the creator's own figures. Dropped on its own when it does not parse. */
  mediaKit: mediaKitSchema.optional().catch(undefined),
  /**
   * `false`: the page offers no generated Lebenslauf or Anschreiben (ADR 0089), even on a signposted template. A
   * business set on Laufbahn (a studio, a shop) is never an application. Set by the team on a page it prepares, and
   * carried with the page wherever it goes (the preview, the claim, the public page and their PDF addresses all ask
   * documents/offer.ts `documentEligibility`, which reads it), and an applied AI draft or proposal never removes it
   * (apps/web features/app/site-context.tsx `withSettings`). An own CV file the owner links in the contact block stays
   * theirs to offer. Absent means the usual rule. A value that does not parse is dropped on its own.
   */
  documents: z.literal(false).optional().catch(undefined),
});
export type Profile = z.infer<typeof profileSchema>;

/**
 * The page rules (at most 24 projects, every project address distinct and not reserved, one contact
 * block, no block id in the profile's own ids) guard examples, imports and tests. They do not repair:
 * whoever builds a page (the editor's "Duplicate", the welcome flow, the AI mapper) fixes duplicates
 * before it parses, because one failed parse there loses a whole draft. Saved pages are read block by
 * block and never pass through here.
 */
export const pageSchema = z.object({ profile: profileSchema, blocks: z.array(blockSchema).max(200) }).superRefine((page, context) => {
  let projects = 0;
  let contacts = 0;
  let bookings = 0;
  const taken = new Set<string>();
  page.blocks.forEach((block, index) => {
    // "profile.mediaKit" names the media kit where the team hides content (moderation, ADR 0095): no block may share it.
    if (block.id.startsWith("profile.")) context.addIssue({ code: "custom", path: ["blocks", index, "id"], message: "this id is reserved" });
    if (block.type === "booking") {
      bookings += 1;
      if (bookings > 1) context.addIssue({ code: "custom", path: ["blocks", index], message: "a page has one booking block" });
      return;
    }
    if (block.type === "contact") {
      contacts += 1;
      if (contacts > 1) context.addIssue({ code: "custom", path: ["blocks", index], message: "a page has one contact block" });
      return;
    }
    if (block.type !== "project") return;
    projects += 1;
    if (projects > MAX_PROJECTS) context.addIssue({ code: "custom", path: ["blocks", index], message: `a page holds at most ${String(MAX_PROJECTS)} projects` });
    if (RESERVED_PROJECT_SLUGS.has(block.slug)) context.addIssue({ code: "custom", path: ["blocks", index, "slug"], message: "this address is reserved" });
    [block.slug, ...(block.was ?? [])].forEach((address, position) => {
      if (taken.has(address)) {
        context.addIssue({ code: "custom", path: position === 0 ? ["blocks", index, "slug"] : ["blocks", index, "was", position - 1], message: "this address is taken on the page" });
      }
      taken.add(address);
    });
  });
});

export type Page = z.infer<typeof pageSchema>;

/** Blocks that should render now (visible + inside schedule). */
export function isBlockActive(block: Block, now: Date = new Date()): boolean {
  if (!block.visible) return false;
  const from = block.schedule?.from ? new Date(block.schedule.from) : null;
  const until = block.schedule?.until ? new Date(block.schedule.until) : null;
  return (!from || from <= now) && (!until || until > now);
}

/**
 * True when the page carries AI-written content: a block from an AI draft (edited or not) or profile
 * text an AI draft wrote. Used for the public page's marking and for how a proposal names its maker.
 */
export function hasAiContent(page: Page): boolean {
  return (page.profile.aiFields?.length ?? 0) > 0 || page.blocks.some((block) => block.origin === "ai" || block.origin === "ai-edited");
}
