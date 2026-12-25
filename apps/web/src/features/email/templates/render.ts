import { tokens } from "@linkyo/tokens";
import { createTranslator } from "next-intl";

import { COMPANY } from "@/features/legal/company";
import type { LegalDoc } from "@/features/legal/texts";

import type { EmailMessage, EmailTag } from "../types";

/**
 * What every Linkyo e-mail is made of: a list of blocks, rendered twice, as plain text and as simple
 * HTML (inline layout only: no images, no tracking pixels, no remote fonts; one stylesheet in the head, the dark block,
 * which only recolours). Templates
 * are pure `(data, t) => EmailMessage`; `t` comes from next-intl's `createTranslator` for the
 * e-mail's locale (contract e-mails: the order's locale, German in phase 1).
 *
 * The date and time helpers are shared with the screens that show the same moment (a withdrawal's
 * receipt on screen and in the e-mail must read the same), so they stay free of server code.
 */

export type EmailLocale = "de" | "en" | "ar";

/** A translator over all messages (keys with their namespace, e.g. "email.order.subject"). */
export interface EmailT {
  (key: string, values?: Record<string, string | number | Date>): string;
  raw(key: string): unknown;
}

/** next-intl's translator for one locale's messages, loosely typed for templates. */
export function emailTranslator(locale: EmailLocale, messages: Record<string, unknown>): EmailT {
  return createTranslator({ locale, messages }) as unknown as EmailT;
}

/** The zone every date is shown in unless a caller names another (contract e-mails: Berlin). */
export const TIME_ZONE = "Europe/Berlin";

/** Western digits in every locale (Arabic included), in `timeZone` (Berlin unless given). */
const options = (extra: Intl.DateTimeFormatOptions, timeZone: string): Intl.DateTimeFormatOptions => ({ timeZone, numberingSystem: "latn", ...extra });

/** "Montag, 30. November 2026" — a due date. */
export function longDate(at: Date, locale: EmailLocale, timeZone: string = TIME_ZONE): string {
  return new Intl.DateTimeFormat(locale, options({ weekday: "long", day: "numeric", month: "long", year: "numeric" }, timeZone)).format(at);
}

/** "22.11.2026" — when a declaration arrived (receipts and subjects). */
export function shortDate(at: Date, locale: EmailLocale, timeZone: string = TIME_ZONE): string {
  return new Intl.DateTimeFormat(locale, options({ day: "2-digit", month: "2-digit", year: "numeric" }, timeZone)).format(at);
}

/** "18:00" — always 24 hours. */
export function clockTime(at: Date, locale: EmailLocale, timeZone: string = TIME_ZONE): string {
  return new Intl.DateTimeFormat(locale, options({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }, timeZone)).format(at);
}

/** "Freitag, 27. November, 12:00 Uhr" — a deadline inside a sentence (the briefing). */
export function deadline(at: Date, locale: EmailLocale, timeZone: string = TIME_ZONE): string {
  const day = new Intl.DateTimeFormat(locale, options({ weekday: "long", day: "numeric", month: "long" }, timeZone)).format(at);
  return `${day}, ${clockTime(at, locale, timeZone)}${locale === "de" ? " Uhr" : ""}`;
}

/** A date given as a calendar day (YYYY-MM-DD, e.g. "cancel as of"), shown as that day. */
export function calendarDay(day: string, locale: EmailLocale): string {
  return new Intl.DateTimeFormat(locale, { timeZone: "UTC", numberingSystem: "latn", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(`${day}T12:00:00Z`));
}

export type EmailBlock =
  | { kind: "heading"; text: string }
  | { kind: "text"; text: string }
  | { kind: "lines"; lines: readonly string[] }
  | { kind: "list"; items: readonly string[] }
  /** Words the customer agreed to, repeated verbatim. */
  | { kind: "quote"; text: string }
  /** A link that looks like a button (the main action of an e-mail). */
  | { kind: "button"; label: string; href: string }
  /** A plain link in a line of its own, bold and coloured, never underlined (ADR 0041): "Videolink: meet.example.com". */
  | { kind: "link"; label: string; href: string; before?: string | undefined }
  /** A quiet line with a link at its end (an unsubscribe link): small text, the link in bold. */
  | { kind: "quietLink"; text: string; label: string; href: string }
  /** A highlighted note (test mode). */
  | { kind: "note"; text: string }
  /** One of our legal texts (features/legal/texts.ts), in full. */
  | { kind: "legal"; doc: LegalDoc };

const escape = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

// Inline styles from the design tokens (e-mail clients read no stylesheet and no CSS variables). Body text
// reads at leading.normal (1.55): the product's text-body tightened to 1.5 for interface rows in v3 (ADR
// 0127), and an e-mail is reading text, so every template stays byte-identical.
const color = tokens.color;
const px = (value: number) => `${String(value)}px`;
const STYLE = {
  body: `margin:0;padding:${px(tokens.spacing[6])} ${px(tokens.spacing[4])};background:${color.white};color:${color.ink}`,
  column: `max-width:${px(tokens.layout.prose)};margin:0 auto`,
  heading: `margin:${px(tokens.spacing[6])} 0 ${px(tokens.spacing[2])};font-size:${px(tokens.text.h3.fontSize)};line-height:${String(tokens.text.h3.lineHeight)};font-weight:${String(tokens.text.h3.fontWeight)}`,
  text: `margin:0 0 ${px(tokens.spacing[3])};font-size:${px(tokens.text.body.fontSize)};line-height:${String(tokens.leading.normal)}`,
  small: `margin:0 0 ${px(tokens.spacing[2])};font-size:${px(tokens.text.small.fontSize)};line-height:${String(tokens.text.small.lineHeight)};color:${color.gray["600"]}`,
  quote: `margin:0 0 ${px(tokens.spacing[3])};padding:${px(tokens.spacing[3])} ${px(tokens.spacing[4])};border:${px(tokens.borderWidth.hairline)} solid ${color.gray["200"]};border-radius:${px(tokens.radius.md)};font-size:${px(tokens.text.body.fontSize)};line-height:${String(tokens.leading.normal)}`,
  note: `margin:0 0 ${px(tokens.spacing[4])};padding:${px(tokens.spacing[3])} ${px(tokens.spacing[4])};background:${color.teal["50"]};border-radius:${px(tokens.radius.md)};font-weight:${String(tokens.font.weight.semibold)}`,
  link: `color:${color.teal["700"]};font-weight:${String(tokens.font.weight.semibold)};text-decoration:none`,
  button: `display:inline-block;margin:${px(tokens.spacing[2])} 0 ${px(tokens.spacing[4])};padding:${px(tokens.spacing[3])} ${px(tokens.spacing[5])};background:${color.teal["700"]};color:${color.white};border-radius:${px(tokens.radius.full)};font-weight:${String(tokens.font.weight.semibold)};text-decoration:none`,
  footer: `margin:${px(tokens.spacing[8])} 0 0;padding-top:${px(tokens.spacing[4])};border-top:${px(tokens.borderWidth.hairline)} solid ${color.gray["200"]};font-size:${px(tokens.text.small.fontSize)};color:${color.gray["600"]}`,
  /** The preheader: read by the inbox and the lock screen as the preview, never shown in the e-mail itself. */
  preheader: "display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all",
} as const;

/**
 * After the preheader, zero-width non-joiners and no-break spaces fill the rest of the preview, so a client does not
 * go on with the body's first lines (a discreet booking e-mail keeps the service out of the preview, ADR 0110 §11).
 */
const PREHEADER_FILL = "&zwnj;&nbsp;".repeat(120);

/**
 * The shell's dark block (ADR 0110 §11): mail clients that honour `prefers-color-scheme` get the tokens' dark colours,
 * so the e-mail is never light text on a light fill or the reverse. Inline styles win over a stylesheet, hence
 * `!important`; the elements carry no classes, so the rules find them by element and by their inline style: the
 * secondary text (small print, footer) is the only paragraph with its own colour, the note the only one with a fill.
 * The button keeps its white on teal, which holds 4.5:1 on either background.
 */
const DARK = [
  "@media (prefers-color-scheme: dark){",
  `body{background:${color.night["0"]}!important;color:${color.paper}!important}`,
  `p[style*="color:"]{color:${color.gray["300"]}!important}`,
  `p[style*="border-top"],blockquote{border-color:${color.night["400"]}!important}`,
  `p[style*="background"]{background:${color.teal["950"]}!important;color:${color.paper}!important}`,
  `a[style^="color:"]{color:${color.teal["350"]}!important}`,
  "}",
].join("");

/** What the shell adds to every e-mail's head: both colour schemes are supported, and the dark block. */
export const SHELL_HEAD_ADDITIONS = {
  colorScheme: '<meta name="color-scheme" content="light dark">',
  supportedColorSchemes: '<meta name="supported-color-schemes" content="light dark">',
  darkBlock: `<style>${DARK}</style>`,
} as const;

function legalText(doc: LegalDoc): string[] {
  return doc.flatMap((block) => {
    switch (block.kind) {
      case "h2":
      case "h3":
        return [block.text, ""];
      case "p":
        return [block.text, ""];
      case "list":
        return [...block.items.map((item) => `- ${item}`), ""];
      case "lines":
        return [...block.lines, ""];
    }
  });
}

function legalHtml(doc: LegalDoc): string {
  return doc
    .map((block) => {
      switch (block.kind) {
        case "h2":
          return `<h3 style="${STYLE.heading}">${escape(block.text)}</h3>`;
        case "h3":
          return `<p style="${STYLE.text}"><strong>${escape(block.text)}</strong></p>`;
        case "p":
          return `<p style="${STYLE.text}">${escape(block.text)}</p>`;
        case "list":
          return `<ul style="${STYLE.text}">${block.items.map((item) => `<li>${escape(item)}</li>`).join("")}</ul>`;
        case "lines":
          return `<p style="${STYLE.text}">${block.lines.map(escape).join("<br>")}</p>`;
      }
    })
    .join("\n");
}

function blockText(block: EmailBlock): string[] {
  switch (block.kind) {
    case "heading":
      return ["", block.text, ""];
    case "text":
    case "note":
      return [block.text, ""];
    case "lines":
      return [...block.lines, ""];
    case "list":
      return [...block.items.map((item) => `- ${item}`), ""];
    case "quote":
      return [`„${block.text}“`, ""];
    case "button":
      return [`${block.label}: ${block.href}`, ""];
    case "link":
      return [`${block.before ?? ""}${block.label}${block.label === block.href ? "" : ` (${block.href})`}`, ""];
    case "quietLink":
      return [`${block.text} ${block.label}: ${block.href}`, ""];
    case "legal":
      return legalText(block.doc);
  }
}

function blockHtml(block: EmailBlock): string {
  switch (block.kind) {
    case "heading":
      return `<h2 style="${STYLE.heading}">${escape(block.text)}</h2>`;
    case "text":
      return `<p style="${STYLE.text}">${escape(block.text)}</p>`;
    case "note":
      return `<p style="${STYLE.note}">${escape(block.text)}</p>`;
    case "lines":
      return `<p style="${STYLE.text}">${block.lines.map(escape).join("<br>")}</p>`;
    case "list":
      return `<ul style="${STYLE.text}">${block.items.map((item) => `<li>${escape(item)}</li>`).join("")}</ul>`;
    case "quote":
      return `<blockquote style="${STYLE.quote}">${escape(block.text)}</blockquote>`;
    case "button":
      return `<p style="${STYLE.text}"><a href="${escape(block.href)}" style="${STYLE.button}">${escape(block.label)}</a></p>`;
    case "link":
      return `<p style="${STYLE.text}">${escape(block.before ?? "")}<a href="${escape(block.href)}" style="${STYLE.link}">${escape(block.label)}</a></p>`;
    case "quietLink":
      return `<p style="${STYLE.small}">${escape(block.text)} <a href="${escape(block.href)}" style="${STYLE.link}">${escape(block.label)}</a></p>`;
    case "legal":
      return legalHtml(block.doc);
  }
}

/** The closing lines every e-mail shares: the signature, then who we are and how to reach us. */
export function closing(t: EmailT): { signature: string; footer: string } {
  return { signature: t("email.common.signature"), footer: t("email.common.footer", { address: COMPANY.address, email: COMPANY.email }) };
}

export function greeting(t: EmailT, name: string | null | undefined): string {
  const clean = name?.trim();
  return clean ? t("email.common.greeting", { name: clean }) : t("email.common.greetingNoName");
}

/** Text and HTML of one e-mail from its blocks (the test-mode note first when set). */
export function renderEmail(input: {
  to: string;
  subject: string;
  locale: EmailLocale;
  tag: EmailTag;
  blocks: readonly EmailBlock[];
  t: EmailT;
  testMode?: boolean;
  /** The closing line in place of "Dein Linkyo-Team" (booking e-mails: on whose behalf Linkyo sends). */
  signature?: string | undefined;
  /**
   * The inbox and lock-screen preview, hidden in the e-mail (a discreet booking e-mail: its lead). The text part needs
   * no copy: it starts with the same lead.
   */
  preheader?: string | undefined;
  /** The sender's display name (`EmailMessage.fromName`); cleaned by `senderName`. */
  fromName?: string | undefined;
}): EmailMessage {
  const closed = closing(input.t);
  const signature = input.signature ?? closed.signature;
  const { footer } = closed;
  const blocks: EmailBlock[] = [...(input.testMode ? [{ kind: "note", text: input.t("email.common.testMode") } as const] : []), ...input.blocks];
  const text = [...blocks.flatMap(blockText), signature, "", "--", footer].join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const dir = input.locale === "ar" ? "rtl" : "ltr";
  const html = [
    "<!doctype html>",
    `<html lang="${input.locale}" dir="${dir}">`,
    `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${SHELL_HEAD_ADDITIONS.colorScheme}${SHELL_HEAD_ADDITIONS.supportedColorSchemes}<title>${escape(input.subject)}</title>${SHELL_HEAD_ADDITIONS.darkBlock}</head>`,
    `<body style="${STYLE.body}">`,
    // lang and dir again on the first wrapper (MAIL-2): Gmail drops the <html> element's, so an Arabic e-mail would read
    // left to right there. The hidden preheader, when there is one, comes first and carries them too.
    ...(input.preheader === undefined ? [] : [`<div lang="${input.locale}" dir="${dir}" style="${STYLE.preheader}">${escape(input.preheader)}${PREHEADER_FILL}</div>`]),
    `<div lang="${input.locale}" dir="${dir}" style="${STYLE.column}">`,
    ...blocks.map(blockHtml),
    `<p style="${STYLE.text}">${escape(signature)}</p>`,
    `<p style="${STYLE.footer}">${escape(footer)}</p>`,
    "</div>",
    "</body>",
    "</html>",
  ].join("\n");
  const fromName = input.fromName === undefined ? "" : senderName(input.fromName);
  return { to: input.to, subject: input.subject, text: `${text}\n`, html, locale: input.locale, tag: input.tag, ...(fromName ? { fromName } : {}) };
}

/**
 * A display name a mail header can carry: no line breaks or other control characters, none of the characters that
 * end a name in a header (quotes, angle brackets, a backslash), spaces collapsed, at most 64 characters.
 */
export function senderName(name: string): string {
  const unsafe = (char: string) => {
    const code = char.codePointAt(0) ?? 0;
    return code < 0x20 || code === 0x7f || char === '"' || char === "<" || char === ">" || char === "\\";
  };
  return Array.from(name, (char) => (unsafe(char) ? " " : char))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 64)
    .trim();
}
