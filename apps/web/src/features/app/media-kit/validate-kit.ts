import { mediaKitCollabSchema, mediaKitOfferSchema, mediaKitReachSchema, type MediaKitAudience, type MediaKitCollab, type MediaKitOffer, type MediaKitReach } from "@linkyo/blocks";
import { hasAudience } from "@linkyo/blocks/media-kit";
import { AGE_BANDS, defaultMetric, isKitEmail, MEDIA_KIT_LIMITS, type MEDIA_KIT_EXTRAS, type MediaKitMetric, type MediaKitPlatform } from "@linkyo/blocks/rules";
import type { z } from "zod";

import { zodFieldErrors, type FieldErrors } from "../validate";

import { parseAmount, parseCount, parseShare, parseYear } from "./parse-count";

/*
 * What the media kit's editor checks before it saves (ADR 0095). The schema is the rule (`mediaKitReachSchema`, the
 * same one every page passes); this reads its problems in the dashboard's words (`zodFieldErrors`) and adds what
 * a form needs on top: a number that does not read as one ("mediaKit.count"), and a number without the profile
 * where brands can check it ("mediaKit.urlForNumber"): the kit promises that every number links to its source.
 * Keys that start with "mediaKit." are under app.mediaKit.errors, the others under app.errors.
 */

type ExtraMetric = (typeof MEDIA_KIT_EXTRAS)[number];

/** An account as its sheet holds it: every field as typed. */
export interface ReachDraft {
  id: string;
  platform: MediaKitPlatform;
  handle: string;
  url: string;
  metric: MediaKitMetric;
  value: string;
  extraMetric: ExtraMetric;
  extra: string;
  group: string;
  note: string;
  /**
   * The handle the account came with (saved, or taken from the page's address) on its platform; null for a new
   * account. It is stored as it came: only a name the creator types is given its "@".
   */
  origin: { platform: MediaKitPlatform; handle: string } | null;
}

/** The platforms whose handles start with "@" (the sheet adds it when it is left out). */
const AT_PLATFORMS: ReadonlySet<MediaKitPlatform> = new Set(["instagram", "tiktok", "youtube", "x", "threads", "bluesky"]);

/**
 * Names on these platforms that are ids, not handles: a YouTube channel id ("UC" and 22 more) and a Bluesky DID
 * ("did:plc:…"). An "@" in front of one names an account that does not exist.
 */
const PLATFORM_IDS: Partial<Record<MediaKitPlatform, RegExp>> = { youtube: /^UC[0-9A-Za-z_-]{22}$/, bluesky: /^did:[a-z]+:/ };

/**
 * A handle as the platform writes it: "@name" where it has one. `kept`, the handle the account came with, stays as it
 * is: a YouTube address in its old form (/c/MilaHart, /user/milahart) gives a name that is not the "@" handle, and
 * Linkyo never guesses one. A platform's id is never given an "@" either.
 */
export function withAt(platform: MediaKitPlatform, handle: string, kept?: string): string {
  const trimmed = handle.trim();
  if (trimmed === "" || !AT_PLATFORMS.has(platform) || trimmed.startsWith("@") || trimmed === kept || PLATFORM_IDS[platform]?.test(trimmed)) return trimmed;
  return `@${trimmed}`;
}

/** A draft's handle as it will be stored: the one it came with as it is, a typed name with its "@" (`withAt`). */
export const draftHandle = (draft: Pick<ReachDraft, "platform" | "handle" | "origin">): string =>
  withAt(draft.platform, draft.handle, draft.origin?.platform === draft.platform ? draft.origin.handle : undefined);

/**
 * The longest handle its field takes: one less once it holds a bare name the sheet will add the "@" to (the stored
 * form counts it). Empty, the full limit, so a pasted "@name" of the full length is not cut short.
 */
export function handleMax(draft: Pick<ReachDraft, "platform" | "handle" | "origin">): number {
  return draftHandle(draft) === draft.handle.trim() ? MEDIA_KIT_LIMITS.handle : MEDIA_KIT_LIMITS.handle - 1;
}

/** A count as the sheet shows it to be edited: plain digits, never a rounded "83.1K". */
const typedCount = (value: number | undefined): string => (value === undefined ? "" : String(value));

/** A new, empty account: the platform's own metric, nothing filled in for the creator. */
export function emptyReachDraft(id: string, platform: MediaKitPlatform = "instagram"): ReachDraft {
  return { id, platform, handle: "", url: "", metric: defaultMetric(platform), value: "", extraMetric: "likes", extra: "", group: "", note: "", origin: null };
}

/** A saved account as its sheet edits it. */
export function reachDraft(account: MediaKitReach): ReachDraft {
  return {
    id: account.id,
    platform: account.platform,
    handle: account.handle,
    url: account.url ?? "",
    metric: account.metric,
    value: typedCount(account.value),
    extraMetric: account.extra?.metric ?? "likes",
    extra: typedCount(account.extra?.value),
    group: account.group ?? "",
    note: account.note ?? "",
    origin: { platform: account.platform, handle: account.handle },
  };
}

/** A typed text as stored: trimmed, and absent when nothing is left. */
const text = (value: string): string | undefined => {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
};

/**
 * The account a draft makes, and what stands in its way: the field errors by path (null when it can be saved).
 * A number that does not read as a whole number, a number without the profile where it can be checked, and the
 * schema's own problems (a handle too long, an address that is not http(s)).
 */
export function reachFromDraft(draft: ReachDraft): { account: MediaKitReach | null; errors: FieldErrors | null } {
  const errors: FieldErrors = {};
  const valueText = text(draft.value);
  const extraText = text(draft.extra);
  const value = valueText === undefined ? undefined : parseCount(valueText);
  const extra = extraText === undefined ? undefined : parseCount(extraText);
  if (value === null) errors.value = "mediaKit.count";
  if (extra === null) errors["extra.value"] = "mediaKit.count";
  const url = text(draft.url);
  const candidate = {
    id: draft.id,
    platform: draft.platform,
    handle: draftHandle(draft),
    ...(url === undefined ? {} : { url }),
    ...(text(draft.group) === undefined ? {} : { group: text(draft.group) }),
    metric: draft.metric,
    ...(value === undefined || value === null ? {} : { value }),
    ...(extra === undefined || extra === null ? {} : { extra: { metric: draft.extraMetric, value: extra } }),
    ...(text(draft.note) === undefined ? {} : { note: text(draft.note) }),
  };
  if ((candidate.value !== undefined || candidate.extra !== undefined) && url === undefined) errors.url = "mediaKit.urlForNumber";
  const parsed = mediaKitReachSchema.safeParse(candidate);
  if (!parsed.success) {
    zodFieldErrors(
      parsed.error.issues.map((issue) => ({
        path: issue.path,
        code: issue.code,
        origin: "origin" in issue ? String(issue.origin) : undefined,
        format: "format" in issue ? String(issue.format) : undefined,
      })),
      errors,
    );
    // A web address is all the schema takes for a profile: a "mailto:" or "javascript:" one reads as "check the address".
    if (errors.url === "invalid") errors.url = "url";
    for (const path of ["value", "extra.value"]) if (errors[path] && errors[path] !== "mediaKit.count") errors[path] = "mediaKit.count";
  }
  const problems = Object.keys(errors).length > 0 ? errors : null;
  return { account: problems || !parsed.success ? null : parsed.data, errors: problems };
}

/** The field errors of a reach draft, or null: what the sheet shows once a save was tried. */
export const validateReach = (draft: ReachDraft): FieldErrors | null => reachFromDraft(draft).errors;

/**
 * A number typed in "Update numbers": the count it reads as (undefined: left empty), or the error to show. An
 * account without its profile address (saved, or typed in the same form) gets no number: the kit promises a way to
 * check each one.
 */
export function updatedCount(typed: string, account: Pick<MediaKitReach, "url">): { value: number | undefined } | { error: string } {
  const trimmed = typed.trim();
  if (trimmed === "") return { value: undefined };
  const value = parseCount(trimmed);
  if (value === null) return { error: "mediaKit.count" };
  if (account.url === undefined) return { error: "mediaKit.urlForNumber" };
  return { value };
}

/** The fields of "Update numbers" by account id, as typed. */
export type TypedNumbers = Record<string, { value: string; extra: string; url: string }>;

/** "Update numbers" as it opens: each saved number as digits, the address empty (it shows only where none is saved). */
export const typedNumbers = (accounts: readonly MediaKitReach[]): TypedNumbers =>
  Object.fromEntries(
    accounts.map((account) => [account.id, { value: account.value === undefined ? "" : String(account.value), extra: account.extra === undefined ? "" : String(account.extra.value), url: "" }]),
  );

/**
 * The accounts with their numbers as the sheet's fields make them, and the errors by field ("<id>.value",
 * "<id>.extra", "<id>.url"). Null accounts while any field is in error. An account saved without its profile takes
 * the address here, so it can be given a number in the same save (the kit links each one); a number without it is
 * said at the address, the field that fixes it.
 */
export function updatedReach(accounts: readonly MediaKitReach[], typed: TypedNumbers): { reach: MediaKitReach[] | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const reach = accounts.map((account): MediaKitReach => {
    const fields = typed[account.id];
    if (!fields) return account;
    const typedUrl = account.url === undefined ? fields.url.trim() : "";
    const url = account.url ?? (typedUrl === "" ? undefined : typedUrl);
    // The schema's own rule for a profile (http(s), at most 2048): a "mailto:" reads as "check the address".
    if (account.url === undefined && url !== undefined && !mediaKitReachSchema.shape.url.safeParse(url).success) errors[`${account.id}.url`] = "url";
    const value = updatedCount(fields.value, { url });
    const extra = account.extra ? updatedCount(fields.extra, { url }) : { value: undefined };
    for (const [key, counted] of [
      ["value", value],
      ["extra", extra],
    ] as const) {
      if (!("error" in counted)) continue;
      if (counted.error === "mediaKit.urlForNumber") errors[`${account.id}.url`] ??= counted.error;
      else errors[`${account.id}.${key}`] = counted.error;
    }
    const { value: _value, extra: _extra, url: _url, ...rest } = account;
    return {
      ...rest,
      ...(url === undefined ? {} : { url }),
      ...("value" in value && value.value !== undefined ? { value: value.value } : {}),
      ...(account.extra && "value" in extra && extra.value !== undefined ? { extra: { metric: account.extra.metric, value: extra.value } } : {}),
    };
  });
  return { reach: Object.keys(errors).length > 0 ? null : reach, errors };
}

/** The business e-mail as typed: fine when empty (the page's own is used) or well formed; else the error to show. */
export const contactEmailError = (typed: string): string | null => (typed.trim() === "" || isKitEmail(typed.trim()) ? null : "invalidEmail");

/** A schema's problems as the dashboard words them (`zodFieldErrors`), the path inside the entry. */
function schemaProblems(issues: readonly z.core.$ZodIssue[], errors: FieldErrors): FieldErrors {
  return zodFieldErrors(
    issues.map((issue) => ({
      path: issue.path,
      code: issue.code,
      origin: "origin" in issue ? String(issue.origin) : undefined,
      format: "format" in issue ? String(issue.format) : undefined,
    })),
    errors,
  );
}

const problemsOf = (errors: FieldErrors): FieldErrors | null => (Object.keys(errors).length > 0 ? errors : null);

// ─── Past collaborations ──────────────────────────────────────────────────────────────────────

/** A collaboration as its sheet holds it: every field as typed. */
export interface CollabDraft {
  id: string;
  brand: string;
  work: string;
  year: string;
  url: string;
}

export const emptyCollabDraft = (id: string): CollabDraft => ({ id, brand: "", work: "", year: "", url: "" });

export const collabDraft = (collab: MediaKitCollab): CollabDraft => ({
  id: collab.id,
  brand: collab.brand,
  work: collab.work ?? "",
  year: collab.year === undefined ? "" : String(collab.year),
  url: collab.url ?? "",
});

/**
 * The collaboration a draft makes, and what stands in its way: a brand is needed; the year, when given, is four
 * digits from 1950 to 2100 ("mediaKit.year"); the link to the work, when given, a web address.
 */
export function collabFromDraft(draft: CollabDraft): { collab: MediaKitCollab | null; errors: FieldErrors | null } {
  const errors: FieldErrors = {};
  const yearText = text(draft.year);
  const year = yearText === undefined ? undefined : parseYear(yearText);
  if (year === null) errors.year = "mediaKit.year";
  const candidate = {
    id: draft.id,
    brand: draft.brand.trim(),
    ...(text(draft.work) === undefined ? {} : { work: text(draft.work) }),
    ...(year === undefined || year === null ? {} : { year }),
    ...(text(draft.url) === undefined ? {} : { url: text(draft.url) }),
  };
  const parsed = mediaKitCollabSchema.safeParse(candidate);
  if (!parsed.success) {
    schemaProblems(parsed.error.issues, errors);
    if (errors.url === "invalid") errors.url = "url";
  }
  const problems = problemsOf(errors);
  return { collab: problems || !parsed.success ? null : parsed.data, errors: problems };
}

export const validateCollab = (draft: CollabDraft): FieldErrors | null => collabFromDraft(draft).errors;

// ─── Services ─────────────────────────────────────────────────────────────────────────────────

/** A service as its sheet holds it: "On request" or "From" an amount, typed. */
export interface OfferDraft {
  id: string;
  title: string;
  detail: string;
  rate: "onRequest" | "from";
  amount: string;
}

export const emptyOfferDraft = (id: string): OfferDraft => ({ id, title: "", detail: "", rate: "onRequest", amount: "" });

export const offerDraft = (offer: MediaKitOffer): OfferDraft => ({
  id: offer.id,
  title: offer.title,
  detail: offer.detail ?? "",
  rate: offer.from === undefined ? "onRequest" : "from",
  amount: offer.from === undefined ? "" : String(offer.from),
});

/**
 * The service a draft makes: a title is needed; "From" needs a whole amount ("1200", "1.200", "€1,200"; at most
 * 1,000,000: "mediaKit.amount"). A rate on request stores no amount at all (a rate not shown is never stored).
 */
export function offerFromDraft(draft: OfferDraft): { offer: MediaKitOffer | null; errors: FieldErrors | null } {
  const errors: FieldErrors = {};
  const amountText = text(draft.amount);
  const from = draft.rate === "from" ? (amountText === undefined ? undefined : parseAmount(amountText)) : undefined;
  if (draft.rate === "from") {
    if (amountText === undefined) errors.from = "required";
    else if (from === null) errors.from = "mediaKit.amount";
  }
  const candidate = {
    id: draft.id,
    title: draft.title.trim(),
    ...(text(draft.detail) === undefined ? {} : { detail: text(draft.detail) }),
    ...(from === undefined || from === null ? {} : { from }),
  };
  const parsed = mediaKitOfferSchema.safeParse(candidate);
  if (!parsed.success) schemaProblems(parsed.error.issues, errors);
  const problems = problemsOf(errors);
  return { offer: problems || !parsed.success ? null : parsed.data, errors: problems };
}

export const validateOffer = (draft: OfferDraft): FieldErrors | null => offerFromDraft(draft).errors;

// ─── Audience ─────────────────────────────────────────────────────────────────────────────────

type AgeBand = (typeof AGE_BANDS)[number];

/** The audience as its sheet holds it: every share as typed, a country as its code ("" while none is chosen). */
export interface AudienceDraft {
  /** "" for none named. */
  platform: MediaKitPlatform | "";
  asOf: string;
  countries: { code: string; share: string }[];
  ages: Record<AgeBand, string>;
  women: string;
  men: string;
  engagement: string;
}

const typedShare = (share: number | undefined): string => (share === undefined ? "" : String(share));

/**
 * The audience as its sheet edits it. A new one names the platform of the kit's first account (the creator can
 * change it) and today's date: the day the figures are copied.
 */
export function audienceDraft(audience: MediaKitAudience | undefined, { platform, today }: { platform: MediaKitPlatform | undefined; today: string }): AudienceDraft {
  const ages = Object.fromEntries(AGE_BANDS.map((band) => [band, typedShare(audience?.ages?.find((age) => age.band === band)?.share)])) as Record<AgeBand, string>;
  if (!audience) return { platform: platform ?? "", asOf: today, countries: [{ code: "", share: "" }], ages, women: "", men: "", engagement: "" };
  return {
    platform: audience.platform ?? "",
    asOf: audience.asOf ?? today,
    countries: (audience.countries ?? []).map((country) => ({ code: country.code, share: typedShare(country.share) })),
    ages,
    women: typedShare(audience.women),
    men: typedShare(audience.men),
    engagement: typedShare(audience.engagement),
  };
}

/** The shares of one group may add up to 100 and a little more (rounded figures): the schema's own limit. */
const SHARES_MAX = 100.5;

/**
 * The audience a draft makes (null when it holds no fact: the kit then has none), and what stands in its way, by
 * field: each share from 0 to 100 ("mediaKit.share"), a country chosen for a share and listed once, the shares of
 * the countries, of the age groups and of women and men each at most 100 % together ("mediaKit.sharesOver" on
 * "countries", "ages" or "gender"), and the date the figures are from. A row left empty is no fact.
 */
export function audienceFromDraft(draft: AudienceDraft): { audience: MediaKitAudience | null; errors: FieldErrors | null } {
  const errors: FieldErrors = {};
  const share = (path: string, typed: string): number | undefined => {
    const trimmed = typed.trim();
    if (trimmed === "") return undefined;
    const value = parseShare(trimmed);
    if (value === null) errors[path] = "mediaKit.share";
    return value ?? undefined;
  };

  const seen = new Set<string>();
  const countries = draft.countries.flatMap((row, index) => {
    const value = share(`countries.${String(index)}.share`, row.share);
    if (row.code === "") {
      if (row.share.trim() !== "") errors[`countries.${String(index)}.code`] = "required";
      return [];
    }
    if (seen.has(row.code)) errors[`countries.${String(index)}.code`] = "mediaKit.countryTwice";
    seen.add(row.code);
    if (value === undefined) {
      if (!errors[`countries.${String(index)}.share`]) errors[`countries.${String(index)}.share`] = "required";
      return [];
    }
    return [{ code: row.code, share: value }];
  });
  const ages = AGE_BANDS.flatMap((band) => {
    const value = share(`ages.${band}`, draft.ages[band]);
    return value === undefined ? [] : [{ band, share: value }];
  });
  const women = share("women", draft.women);
  const men = share("men", draft.men);
  const engagement = share("engagement", draft.engagement);

  const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
  if (sum(countries.map((country) => country.share)) > SHARES_MAX) errors.countries = "mediaKit.sharesOver";
  if (sum(ages.map((age) => age.share)) > SHARES_MAX) errors.ages = "mediaKit.sharesOver";
  if ((women ?? 0) + (men ?? 0) > SHARES_MAX) errors.gender = "mediaKit.sharesOver";

  const audience: MediaKitAudience = {
    ...(draft.platform === "" ? {} : { platform: draft.platform }),
    ...(draft.asOf === "" ? {} : { asOf: draft.asOf }),
    ...(countries.length > 0 ? { countries } : {}),
    ...(ages.length > 0 ? { ages } : {}),
    ...(women === undefined ? {} : { women }),
    ...(men === undefined ? {} : { men }),
    ...(engagement === undefined ? {} : { engagement }),
  };
  const facts = hasAudience(audience);
  // Brands read the figures with their date: a fact without one is not saved.
  if (facts && !/^\d{4}-\d{2}-\d{2}$/.test(draft.asOf)) errors.asOf = "required";
  const problems = problemsOf(errors);
  return { audience: problems || !facts ? null : audience, errors: problems };
}

export const validateAudience = (draft: AudienceDraft): FieldErrors | null => audienceFromDraft(draft).errors;
