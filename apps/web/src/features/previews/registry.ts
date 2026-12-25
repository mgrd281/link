import type { Page } from "@linkyo/blocks";
import { pageLanguages, shownPage, type PageLanguage } from "@linkyo/blocks/translations";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";

import { pageSchema } from "@linkyo/blocks";
import { creatorTokens } from "@linkyo/tokens";
import * as z from "zod";

import { EXAMPLES } from "@/features/examples/catalog";
import { isLook, LOOKS, type Look } from "@/features/examples/looks";
import { rollShows } from "@/features/examples/rolling-dates";

import { applicationSample } from "./application-sample";
import { CHILI_THEME, chiliAr, chiliDe, chiliEn } from "./chili";
import { ELIJAH_THEME, elijahAr, elijahDe, elijahEn } from "./elijah";
import { journalistAr, journalistDe, journalistEn } from "./journalist";
import { starPage } from "./stars";
import { STARS } from "./stars-data";
import { nizarAr, nizarDe } from "./nizar";
import { PREPARED } from "./prepared";
import { emailHash, privatePreviewDetails } from "./private";
import { SEVAG_SLUG, sevagContact, sevagDe } from "./sevag";
import { EXAMPLE_TRANSLATIONS, withExampleTranslations } from "./translated-examples";

/**
 * Private previews: a page prepared for one creator to see before they sign up. Reached only by an
 * unguessable link, never listed or indexed, always labelled as a preview, removed on request.
 */
export interface Preview {
  /** Who the preview is for, per language (shown in the label). */
  name: Partial<Record<"de" | "en" | "ar", string>>;
  /** Address the sign-up call to action pre-fills. */
  username: string;
  theme: CreatorThemeConfig;
  pages: Partial<Record<"de" | "en" | "ar", Page>>;
  /**
   * One page in several languages (ADR 0124): its main language first, then the others, each in `pages` as visitors
   * see it there. The page's footer offers them (the language switcher). Pages written apart per language (Elijah's,
   * the journalist's) leave it out.
   */
  languages?: readonly PageLanguage[];
  /** Fills in what depends on the day (e.g. tonight's live), run per request. */
  prepare?: (page: Page, now: Date) => Page;
  /**
   * Who may take this page over: SHA-256 of the email(s) the creator gave the Linkyo team. Signing
   * up with one of them opens an account with this page ready. Plain emails never enter the code.
   */
  invite?: { emailSha256: string[] };
  /** Verified by the team: the badge stays when the creator takes the page over. */
  verified?: boolean;
  /**
   * Built from details the person gave the team themselves (an application letter, a CV), not from
   * their public channels: the preview's note says so.
   */
  fromOwner?: boolean;
  /**
   * Shown as the person's own page: no Linkyo label over it and no Linkyo bar under it (the founder's
   * choice for an application page that goes to an employer). Still unlisted and not indexed.
   */
  bare?: boolean;
  /**
   * Motion-library clips (keys) the page takes turns with, its own first: a first visit opens with the
   * first, and every refresh with the next (the page names it in its address, `?clip=<key>`), each with
   * its first frame as the header picture (features/previews/rotation.ts). The page keeps its own clip
   * everywhere else (the link preview card, a claim).
   */
  motionRotation?: readonly string[];
  /** The preview shows example states (live now, the verified look) that are not carried over. */
  examples?: boolean;
  /**
   * No "Claim it" bar under the page: the team shows the page to the person and hands it over itself
   * (with the invite). The label and its note stay, so the page still says what it is.
   */
  noClaim?: boolean;
  /**
   * An example page for a kind of creator (a fictional person), sent to anyone of that kind. It is
   * labelled as an example, and its call to action starts a new account with that kind's template.
   */
  sample?: {
    kind: string;
    category?: string;
    look?: string;
    /** Who took the page's photographs (a portfolio shows pictures as work, so its example says whose they are). */
    credit?: string;
    /** Some pictures are original Linkyo drawings, which the note names as such. */
    drawings?: boolean;
  };
  /**
   * A concept for a well-known person: how their page could look, built from public facts with links
   * to their official channels. Labelled as a concept, never listed or indexed; `credit` names the
   * photo's author and licence (Wikimedia Commons).
   */
  concept?: { credit?: string };
}

/** The next hh:00 in Berlin (today, or tomorrow once it has passed), as an ISO timestamp. */
export function nextBerlinTime(hour: number, now: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Berlin",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  const day =
    Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) +
    (Number(parts.hour) >= hour ? 864e5 : 0);
  const berlinHour = (date: Date) =>
    Number(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Europe/Berlin",
        hour: "2-digit",
        hourCycle: "h23",
      }).format(date),
    );
  // Berlin is UTC+1 in winter and UTC+2 in summer: pick the offset that lands on the hour.
  const candidates = [1, 2].map((offset) => new Date(day + (hour - offset) * 36e5));
  return (
    candidates.find((date) => berlinHour(date) === hour) ??
    candidates[0] ??
    new Date(day)
  ).toISOString();
}

const tonightAt =
  (hour: number) =>
  (page: Page, now: Date): Page => ({
    ...page,
    blocks: page.blocks.map((block) =>
      block.id === "live-youtube" && block.type === "live"
        ? { ...block, startsAt: nextBerlinTime(hour, now) }
        : block,
    ),
  });

/**
 * Sevag's application page. His phone number, e-mail and invite come from the server's environment
 * (./private); without them the page shows without the contact band and nobody can take it over by
 * e-mail. Verified as soon as he takes it over (the founder's rule for pages the team prepared).
 */
/** The clips Sevag's page takes turns with, the page's own first. */
export const SEVAG_ROTATION = ["palette-packen", "lagerarbeit", "ware-scannen"] as const;

function sevagPreview(): Preview {
  const own = privatePreviewDetails()[SEVAG_SLUG] ?? {};
  const contact = sevagContact(own);
  return {
    name: { de: "Sevag Ghazarian" },
    username: "sevag-ghazarian",
    // Black and grey, easy on the eyes (the founder found the dark page tiring): a soft light grey
    // ground, near-black text, black buttons with white text, untinted greys.
    theme: { template: "laufbahn", mode: "light", accent: creatorTokens.swatches.ink, tint: 0 },
    // The founder's wish: a different video on every refresh, drawn clips only (no real footage): the
    // library's three drawn warehouse clips (packing and wrapping a pallet with the scanner and its
    // EAN, the reach truck at the rack, scanning on the conveyor).
    motionRotation: SEVAG_ROTATION,
    pages: { de: contact ? { ...sevagDe, blocks: [...sevagDe.blocks, contact] } : sevagDe },
    ...(own.invite?.length ? { invite: { emailSha256: own.invite.map(emailHash) } } : {}),
    verified: true,
    fromOwner: true,
    bare: true,
  };
}

const HAND_MADE: Record<string, Preview> = {
  nizar: {
    name: { de: "Nizar", ar: "نزار" },
    username: "nizarals9",
    theme: { template: "nocturne" },
    pages: { de: nizarDe, ar: nizarAr },
    prepare: tonightAt(21),
    // The business email from his public TikTok profile; add the one he gives you with prepare-page.
    invite: { emailSha256: ["f162f82de536c27fc25ee9575813959d7f7ddbbd4603cdbc383112a487af2647"] },
    examples: true,
  },
  // Built from Elijah Buchan's public channels and his brand's shop (./elijah.ts), in place of his Linktree.
  // The business e-mail from his newest YouTube descriptions; add the one he gives you with prepare-page.
  elijahbuchan: {
    name: { en: "Elijah Buchan", de: "Elijah Buchan", ar: "Elijah Buchan" },
    username: "elijahbuchan",
    // Pilot of the canvas desktop layout (ADR 0093): the portfolio's division on the wide canvas from layout.work.
    // On the registry entry only, so "Use this template" (looks.ts) does not carry the pilot.
    theme: { ...ELIJAH_THEME, desktop: "canvas" },
    pages: { en: elijahEn, de: elijahDe, ar: elijahAr },
    invite: { emailSha256: ["b59e6879b227138a5a64cea3ff5f197599380de658cda76689fc18784fd9c5ee"] },
    examples: true,
    // The founder's choice for this client: no "Claim it" bar; the team hands the page over.
    noClaim: true,
  },
  // Built from Chili Massage's own public listings (./chili.ts): his booking profile on yipi, his Google Maps listing
  // and his two Instagram handles. No invite yet: add the e-mail he gives you with prepare-page.
  chilimassage: {
    name: { de: "Chili Massage", en: "Chili Massage", ar: "Chili Massage" },
    username: "chilimassage",
    // Atelier like Elijah Buchan's page (./chili.ts), with its canvas desktop layout (ADR 0093): on a computer his
    // words stand beside his photo and every section runs across the canvas. Set here, not in CHILI_THEME, as for Elijah.
    // His links as one list (`links: "list"`): the price rows read as a studio's menu, every line whole, and the hero
    // keeps the booking filled with calling him and the way there as a quiet pair of buttons.
    theme: { ...CHILI_THEME, desktop: "canvas", links: "list" },
    // A studio, not an application: his pages' profile says `documents: false` (./chili.ts), so no generated
    // Lebenslauf or Anschreiben here, under its address, or on his own page once he claims it.
    pages: { de: chiliDe, en: chiliEn, ar: chiliAr },
  },
  // An application page from the letter Sevag gave the team; a placeholder warehouse picture until he sends his own.
  // Laufbahn in navy, the blue of the picture's pallet racks.
  [SEVAG_SLUG]: sevagPreview(),
  journalist: {
    name: { de: "Lea Hartmann", en: "Lea Hartmann", ar: "ليا هارتمان" },
    username: "lea-hartmann",
    theme: { template: "atelier", pairing: "editorial" },
    pages: { de: journalistDe, en: journalistEn, ar: journalistAr },
    sample: { kind: "journalist", category: "careers", look: "journalist" },
  },
  // A fictional applicant for the Laufbahn template, with the PDFs of an application (./application-sample.ts):
  // the surface for the template's screenshots and the documents' tests. Labelled as an example; not in the gallery.
  "jonas-brandt": {
    name: { de: "Jonas Brandt", en: "Jonas Brandt" },
    username: "jonas-brandt",
    theme: { template: "laufbahn" },
    pages: { de: applicationSample("de"), en: applicationSample("en") },
    sample: { kind: "warehouse", category: "careers", drawings: true },
  },
  "karim-nasser": {
    name: { ar: "كريم ناصر" },
    username: "karim-nasser",
    theme: { template: "laufbahn" },
    pages: { ar: applicationSample("ar") },
    sample: { kind: "warehouse", category: "careers", drawings: true },
  },
  // Concepts for well-known people: unlisted, labelled, official links only (see stars.ts).
  ...Object.fromEntries(
    STARS.map((star): [string, Preview] => [
      star.slug,
      {
        name: star.name,
        username: star.slug,
        theme: star.theme,
        pages: { de: starPage(star, "de"), en: starPage(star, "en"), ar: starPage(star, "ar") },
        concept: star.credit ? { credit: star.credit } : {},
      },
    ]),
  ),
  // The example gallery (/templates): one fictional person or business per kind of page.
  ...Object.fromEntries(
    Object.entries(EXAMPLES).flatMap(([slug, page]): [string, Preview][] => {
      if (!isLook(slug)) return [];
      const look: Look = LOOKS[slug];
      const sample = { kind: look.kind, category: look.category, look: slug, ...(look.credit ? { credit: look.credit } : {}), ...("drawings" in look ? { drawings: true } : {}) };
      // An example in several languages (ADR 0124): the main page with its translations, and each other language as
      // visitors see it at its own address.
      const translations = Object.hasOwn(EXAMPLE_TRANSLATIONS, slug) ? EXAMPLE_TRANSLATIONS[slug] : undefined;
      const main = translations ? withExampleTranslations(page, translations) : page;
      const languages = translations ? pageLanguages(main) : [look.locale];
      const pages = Object.fromEntries(languages.map((language) => [language, language === look.locale ? main : shownPage(main, language)]));
      const name = Object.fromEntries(languages.map((language) => [language, page.profile.displayName]));
      return [[slug, { name, username: slug, theme: look.theme, pages, sample, ...(languages.length > 1 ? { languages } : {}) }]];
    }),
  ),
};

/** Pages the team prepared with scripts/prepare-page.mjs (checked with the page schema at start). */
const preparedFile = z.object({
  slug: z.string().regex(/^[a-z0-9-]{3,64}$/),
  name: z.partialRecord(z.enum(["de", "en", "ar"]), z.string()),
  username: z.string(),
  theme: z.record(z.string(), z.union([z.string(), z.number()])),
  pages: z.partialRecord(z.enum(["de", "en", "ar"]), pageSchema),
  invite: z.object({ emailSha256: z.array(z.string().regex(/^[0-9a-f]{64}$/)) }),
  verified: z.boolean().optional(),
});

/**
 * A page the team edited in the team area and published replaces the built-in one with the same
 * address; invites already given stay valid (the team area never sees them, only their count).
 */
export const PREVIEWS: Record<string, Preview> = {
  ...HAND_MADE,
  ...Object.fromEntries(
    PREPARED.map((raw) => preparedFile.parse(raw)).map((file) => {
      const before = HAND_MADE[file.slug];
      const invites = new Set([...(before?.invite?.emailSha256 ?? []), ...file.invite.emailSha256]);
      return [
        file.slug,
        {
          name: file.name,
          username: file.username,
          theme: file.theme,
          pages: file.pages,
          invite: { emailSha256: [...invites] },
          verified: file.verified ?? false,
          ...(before?.examples ? { examples: true } : {}),
        },
      ];
    }),
  ),
};

export { PREVIEW_ALIASES } from "./aliases";

/**
 * A preview's page in a language, as it shows at `now` (a route passes its one `now` to this and to the renderer). An
 * example (`sample`: the gallery's fictional people, the journalist, the Laufbahn applicants) has its show dates
 * rolled forward by whole weeks, so it never runs out of shows and every weekday in its titles stays true
 * (features/examples/rolling-dates.ts, ADR 0097). Real people's pages (prepared, concept, hand-made) keep their dates:
 * they are facts.
 */
export const previewPage = (slug: string, locale: string, now = new Date()) => {
  // Own entries only: "constructor", "toString" or "__proto__" name no prepared page.
  const preview = Object.hasOwn(PREVIEWS, slug) ? PREVIEWS[slug] : undefined;
  const page = preview?.pages && Object.hasOwn(preview.pages, locale) ? preview.pages[locale as "de" | "en" | "ar"] : undefined;
  if (!preview || !page) return null;
  const prepared = preview.prepare ? preview.prepare(page, now) : page;
  return { preview, page: preview.sample ? rollShows(prepared, now, "week") : prepared };
};
