import "server-only";

import type { Page } from "@linkyo/blocks";
import { pageLanguages } from "@linkyo/blocks/translations";

import { fanConfirm } from "@/features/email/templates/fan-confirm";
import type { EmailLocale, EmailT } from "@/features/email/templates/render";
import type { EmailMessage } from "@/features/email/types";

import { consentRecord, consentSentence, type MarkupT } from "../consent";
import { cleanFanEmail } from "../email";
import { FAN_CONFIRM_DAYS, FAN_LIST_CAP, FAN_PAGE_HOURLY, FAN_RESEND_MINUTES } from "../limits";
import { fanTokens, type FanTokens } from "../tokens";
import { isFanLocale, isPageHandle, isBlockId, type FanLocale, type SignUpState } from "../states";

/**
 * A visitor's sign-up (POST /api/fans/subscribe, ADR 0122), without the transport: the route parses the request and
 * counts its limits, this decides and answers one of the states the visitor may see (`SignUpState`).
 *
 * No enumeration: a new address, one still waiting for its link and one already on the list all answer "sent"; only
 * a new or waiting address (whose last e-mail is older than FAN_RESEND_MINUTES) gets an e-mail. A filled-in trap
 * field answers "sent" and stores nothing. A sample form (example pages, previews) answers "sample" before anything
 * else is read, so a typed address is never looked at.
 */

export interface SignUpInput {
  /** The page's address (its username). */
  page: string;
  /** The sign-up block's id. */
  block: string;
  /** What was typed, unchecked. */
  email: string;
  /** The page's language as the form knew it (for the answer when the page cannot be read). */
  locale: FanLocale;
  /** The trap field: people never see it, scripts fill it in. */
  trap: string;
  /** The form of an example or a preview: nothing is ever stored. */
  sample: boolean;
}

/** The fields of a posted form (or of the island's JSON) as a sign-up, every one checked for shape only. */
export function signUpInput(read: (name: string) => unknown): SignUpInput {
  const text = (name: string) => {
    const value = read(name);
    return typeof value === "string" ? value : "";
  };
  const locale = text("locale");
  return {
    page: text("page").trim().toLowerCase(),
    block: text("block").trim(),
    email: text("email"),
    locale: isFanLocale(locale) ? locale : "de",
    trap: text("website"),
    sample: text("sample") === "1",
  };
}

/** The page as a visitor sees it now (`loadPublicPage`), or null. */
export interface SignUpPage {
  page: Page;
  paused?: boolean | undefined;
}

export interface SubscribeRpcArgs {
  fan_handle: string;
  fan_block: string;
  fan_email: string;
  fan_locale: FanLocale;
  fan_consent_version: string;
  fan_consent_hash: string;
  fan_confirm_hash: string;
  fan_unsubscribe_hash: string;
  list_cap: number;
  page_hourly: number;
  confirm_days: number;
  resend_minutes: number;
}

export interface SubscribeDeps {
  enabled: () => boolean;
  loadPage: (handle: string) => Promise<SignUpPage | null>;
  rpc: (args: SubscribeRpcArgs) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;
  translator: (locale: EmailLocale) => Promise<EmailT & MarkupT>;
  /** Hands the e-mail to the transport; true when it went out. */
  deliver: (message: () => Promise<EmailMessage | null>) => Promise<boolean>;
  /** This site's origin ("https://linkyo.app"), for the links in the e-mail. */
  origin: () => string;
  tokens?: () => FanTokens;
  log: (line: Record<string, unknown>) => void;
}

export interface SignUpAnswer {
  state: SignUpState;
  /** The language to answer in: the page's own when it could be read. */
  locale: FanLocale;
}

/** A database without this migration answers "function not found": the list is not available there yet. */
export const missingFunction = (error: { code?: string } | null): boolean => error?.code === "PGRST202" || error?.code === "42883";

const answerOf = (value: unknown): { state: string; name: string } => {
  const record = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  return { state: typeof record.state === "string" ? record.state : "", name: typeof record.name === "string" ? record.name : "" };
};

export async function subscribe(input: SignUpInput, deps: SubscribeDeps): Promise<SignUpAnswer> {
  if (input.sample) return { state: "sample", locale: input.locale };
  if (input.trap.trim() !== "") {
    deps.log({ evt: "fan_trap" });
    return { state: "sent", locale: input.locale };
  }
  const email = cleanFanEmail(input.email);
  if (!email) return { state: "invalid", locale: input.locale };
  if (!deps.enabled() || !isPageHandle(input.page) || !isBlockId(input.block)) return { state: "unavailable", locale: input.locale };

  const shown = await deps.loadPage(input.page);
  const block = shown && !shown.paused ? shown.page.blocks.find((candidate) => candidate.type === "newsletter" && candidate.id === input.block) : undefined;
  if (!shown || !block) return { state: "unavailable", locale: input.locale };
  const { profile } = shown.page;
  // The language the visitor read the form in (ADR 0124): the consent sentence they saw, and the e-mail, are in it. Only
  // one of the page's own languages; anything else is the page's main language.
  const locale = input.locale !== profile.locale && pageLanguages(shown.page).includes(input.locale) ? input.locale : profile.locale;
  const name = profile.displayName.trim() || profile.username;

  const t = await deps.translator(locale);
  const consent = consentRecord(locale, consentSentence(t, name));
  const tokens = (deps.tokens ?? fanTokens)();
  const { data, error } = await deps.rpc({
    fan_handle: input.page,
    fan_block: input.block,
    fan_email: email,
    fan_locale: locale,
    fan_consent_version: consent.version,
    fan_consent_hash: consent.hash,
    fan_confirm_hash: tokens.confirmHash,
    fan_unsubscribe_hash: tokens.unsubscribeHash,
    list_cap: FAN_LIST_CAP,
    page_hourly: FAN_PAGE_HOURLY,
    confirm_days: FAN_CONFIRM_DAYS,
    resend_minutes: FAN_RESEND_MINUTES,
  });
  if (error) {
    deps.log({ evt: "fan_subscribe_failed", code: error.code ?? null });
    return { state: missingFunction(error) ? "unavailable" : "failed", locale };
  }
  const answer = answerOf(data);
  switch (answer.state) {
    case "mail": {
      const origin = deps.origin();
      const mailed = await deps.deliver(() =>
        Promise.resolve(
          fanConfirm(
            {
              to: email,
              locale,
              name: answer.name || name,
              page: `${new URL(origin).host}/${profile.username}`,
              confirmUrl: `${origin}/${locale}/fans/confirm?t=${tokens.confirm}`,
              unsubscribeUrl: `${origin}/${locale}/fans/unsubscribe?t=${tokens.unsubscribe}`,
              days: FAN_CONFIRM_DAYS,
            },
            t,
          ),
        ),
      );
      return { state: mailed ? "sent" : "failed", locale };
    }
    case "wait":
    case "listed":
      return { state: "sent", locale };
    case "full":
      return { state: "full", locale };
    case "busy":
      return { state: "busy", locale };
    default:
      return { state: "unavailable", locale };
  }
}
