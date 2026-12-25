import "server-only";

import { hasImage, NO_IMAGE } from "@linkyo/blocks/rules";
import { creatorTokens } from "@linkyo/tokens";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";

import { redactContacts } from "@/features/ai/server/bundle";

import { sha256Hex } from "./oauth";

/**
 * The page as an assistant sees it (ADR 0126): texts with e-mail addresses and phone numbers hidden ([E-Mail],
 * [Telefon]: the rule for every text that leaves for an AI provider), pictures as references instead of addresses
 * (no photo goes to an AI provider, and an assistant can only point at pictures already on the page), no legal notice,
 * no settings (visibility, media kit), no provenance.
 */

/** A picture on the page, as an assistant names it. The reference is stable: a hash of the stored address. */
export interface LibraryImage {
  ref: string;
  /** The stored picture (address, size, tone), copied when an assistant uses the reference. */
  image: Record<string, unknown>;
  alt: string;
  where: string;
}

const refOf = (src: string): string => `img:${sha256Hex(src).slice(0, 12)}`;

/** Places that hold no picture of the page's own (the moving clip, the media kit). */
const SKIPPED = new Set(["motion", "mediaKit", "visibility"]);

/** Every picture of the working copy and the published copy, by reference: the pictures an assistant may reuse. */
export function imageLibrary(sources: readonly unknown[]): Map<string, LibraryImage> {
  const found = new Map<string, LibraryImage>();
  const walk = (value: unknown, where: string) => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        walk(item, `${where}[${String(index)}]`);
      });
      return;
    }
    if (!value || typeof value !== "object") return;
    const record = value as Record<string, unknown>;
    if (typeof record.src === "string") {
      // Pictures kept inside the page (the demo's data URLs) are no library pictures of a real account.
      if (hasImage({ src: record.src }) && !record.src.startsWith("data:")) {
        const ref = refOf(record.src);
        if (!found.has(ref)) found.set(ref, { ref, image: record, alt: typeof record.alt === "string" ? record.alt : "", where });
      }
      return;
    }
    for (const [key, inner] of Object.entries(record)) if (!SKIPPED.has(key)) walk(inner, where ? `${where}.${key}` : key);
  };
  sources.forEach((source) => {
    walk(source, "");
  });
  return found;
}

/** Hosts whose addresses carry a phone number in their path (a chat link). */
const PHONE_HOSTS = new Set(["wa.me", "api.whatsapp.com", "whatsapp.com", "signal.me"]);
const EMAIL_IN_URL = /[^\s/?#&=:]+@[^\s/?#&=]+\.[a-z]{2,}/gi;

/** A web address as an assistant sees it: mail and phone addresses hidden, the rest as it is. */
export function redactUrl(value: string): string {
  const lower = value.toLowerCase();
  if (lower.startsWith("mailto:")) return "mailto:[E-Mail]";
  if (lower.startsWith("tel:") || lower.startsWith("sms:")) return "tel:[Telefon]";
  try {
    const url = new URL(value);
    if (PHONE_HOSTS.has(url.hostname.replace(/^www\./, ""))) return `${url.origin}/[Telefon]`;
  } catch {
    return redactContacts(value);
  }
  return value.replace(EMAIL_IN_URL, "[E-Mail]");
}

/** Block fields an assistant never sees: provenance, a provider's artist (its own data), stored-only details. */
const HIDDEN = new Set(["origin", "feed", "was"]);

/** A block, or any value inside one, as an assistant sees it. */
export function viewValue(value: unknown, key = ""): unknown {
  if (typeof value === "string") return key === "url" ? redactUrl(value) : redactContacts(value);
  if (Array.isArray(value)) return value.map((item) => viewValue(item, key));
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  if (typeof record.src === "string") {
    const alt = typeof record.alt === "string" ? redactContacts(record.alt) : "";
    return { src: hasImage({ src: record.src }) && !record.src.startsWith("data:") ? refOf(record.src) : NO_IMAGE, alt };
  }
  return Object.fromEntries(Object.entries(record).flatMap(([inner, field]) => (HIDDEN.has(inner) ? [] : [[inner, viewValue(field, inner)]])));
}

/** The look as words: the template's id and name, and the accent's name (or its hex, or "template"). */
export function themeView(theme: CreatorThemeConfig): Record<string, unknown> {
  const template = theme.template && theme.template in creatorTokens.templates ? theme.template : null;
  const accent = theme.accent?.toUpperCase();
  const named = accent ? Object.entries(creatorTokens.swatches as Record<string, string>).find(([, hex]) => hex.toUpperCase() === accent)?.[0] : undefined;
  return {
    template,
    templateName: template ? creatorTokens.templates[template].label : null,
    accent: !accent ? "template" : (named ?? accent),
  };
}

export interface PageView {
  address: string;
  language: string;
  publishing: "automatic" | "manual";
  profile: Record<string, unknown>;
  theme: Record<string, unknown>;
  blocks: unknown[];
  images: { ref: string; alt: string; where: string }[];
}

/** get_page's answer, from the stored working copy (and the published copy's pictures). */
export function pageView(page: { profile?: Record<string, unknown>; blocks?: unknown[] }, theme: CreatorThemeConfig, origin: string, library: Map<string, LibraryImage>, manual: boolean): PageView {
  const profile = page.profile ?? {};
  const username = typeof profile.username === "string" ? profile.username : "";
  const text = (key: string) => (typeof profile[key] === "string" ? redactContacts(profile[key]) : undefined);
  return {
    address: `${origin}/${username}`,
    language: typeof profile.locale === "string" ? profile.locale : "de",
    publishing: manual ? "manual" : "automatic",
    profile: {
      displayName: text("displayName"),
      tagline: text("tagline"),
      bio: text("bio"),
      location: text("location"),
      avatar: profile.avatar ? viewValue(profile.avatar) : null,
      ...(Array.isArray(profile.stats) ? { stats: viewValue(profile.stats) } : {}),
    },
    theme: themeView(theme),
    blocks: (page.blocks ?? []).map((block) => viewValue(block)),
    images: [...library.values()].map(({ ref, alt, where }) => ({ ref, alt: redactContacts(alt), where })),
  };
}
