import { mediaKitReachSchema, type MediaKitReach } from "@linkyo/blocks";
import { defaultMetric, isKitEmail, type MEDIA_KIT_EXTRAS, type MediaKitMetric, type MediaKitPlatform } from "@linkyo/blocks/rules";

import { zodFieldErrors, type FieldErrors } from "../validate";

import { parseCount } from "./parse-count";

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
}

/** The platforms whose handles start with "@" (the sheet adds it when it is left out). */
const AT_PLATFORMS: ReadonlySet<MediaKitPlatform> = new Set(["instagram", "tiktok", "youtube", "x", "threads", "bluesky"]);

/** A handle as the platform writes it: "@name" where it has one. */
export function withAt(platform: MediaKitPlatform, handle: string): string {
  const trimmed = handle.trim();
  if (trimmed === "" || !AT_PLATFORMS.has(platform) || trimmed.startsWith("@")) return trimmed;
  return `@${trimmed}`;
}

/** A count as the sheet shows it to be edited: plain digits, never a rounded "83.1K". */
const typedCount = (value: number | undefined): string => (value === undefined ? "" : String(value));

/** A new, empty account: the platform's own metric, nothing filled in for the creator. */
export function emptyReachDraft(id: string, platform: MediaKitPlatform = "instagram"): ReachDraft {
  return { id, platform, handle: "", url: "", metric: defaultMetric(platform), value: "", extraMetric: "likes", extra: "", group: "", note: "" };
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
    handle: withAt(draft.platform, draft.handle),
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
 * account without its profile address gets no number (the kit promises a way to check each one).
 */
export function updatedCount(typed: string, account: Pick<MediaKitReach, "url">): { value: number | undefined } | { error: string } {
  const trimmed = typed.trim();
  if (trimmed === "") return { value: undefined };
  const value = parseCount(trimmed);
  if (value === null) return { error: "mediaKit.count" };
  if (account.url === undefined) return { error: "mediaKit.urlForNumber" };
  return { value };
}

/** The business e-mail as typed: fine when empty (the page's own is used) or well formed; else the error to show. */
export const contactEmailError = (typed: string): string | null => (typed.trim() === "" || isKitEmail(typed.trim()) ? null : "invalidEmail");
