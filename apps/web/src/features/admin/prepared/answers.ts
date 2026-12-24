import { blockSchema, profileSchema, type Page } from "@linkyo/blocks";

import { blankPreparedPage } from "../store";
import { LOCALES, type PreparedDraft } from "../types";

/*
 * What the database says about the team's prepared pages, read field by field. This file brings the rule book of the
 * blocks (Zod): it is loaded with `await import("./answers")` when a read has its answer, never at the top of a file.
 */
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
const moment = (value: unknown): string | null => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null);

/**
 * What was read, and beside it what only a newer version of this app knows: the page is saved again as a whole, and a
 * field we have no name for must not be lost with it.
 */
function beside(read: unknown, raw: unknown): unknown {
  if (Array.isArray(read)) return Array.isArray(raw) && raw.length === read.length ? read.map((item, index) => beside(item, raw[index])) : read;
  if (!isRecord(read) || !isRecord(raw)) return read;
  return { ...raw, ...Object.fromEntries(Object.entries(read).map(([key, value]) => [key, beside(value, raw[key])])) };
}

/** One language's document; null when anything in it does not read. */
function readPage(raw: unknown): Page | null {
  if (!isRecord(raw) || !Array.isArray(raw.blocks)) return null;
  const profile = profileSchema.safeParse(raw.profile);
  if (!profile.success) return null;
  const blocks = raw.blocks.map((block) => blockSchema.safeParse(block));
  if (blocks.some((block) => !block.success)) return null;
  return beside({ profile: profile.data, blocks: blocks.map((block) => block.data) }, raw) as Page;
}

function readInvites(raw: unknown): { id: string; at: string; by: string | null }[] | null {
  if (!Array.isArray(raw)) return null;
  const invites = raw.map((invite) => {
    const id = isRecord(invite) ? text(invite.id) : null;
    const at = isRecord(invite) ? moment(invite.at) : null;
    return id !== null && at !== null && isRecord(invite) ? { id, at, by: text(invite.by) } : null;
  });
  return invites.every((invite) => invite !== null) ? invites : null;
}

/**
 * A row of `admin_prepared_pages()` or `admin_prepared_page()` as the console keeps it. Null when it does not read. A
 * document with one block that does not read is not opened at all: without the block, the next save would delete it for
 * everybody. In the list, which is never written back, a profile that does not read has the page's name and no picture:
 * one page must not take all the others from the team.
 */
export function readPrepared(raw: unknown): PreparedDraft | null {
  if (!isRecord(raw)) return null;
  const { slug, username, name, theme, pages, status, version, published } = raw;
  const updatedAt = moment(raw.updatedAt);
  const invites = readInvites(raw.invites);
  if (typeof slug !== "string" || typeof username !== "string" || !isRecord(name) || !isRecord(theme) || !isRecord(pages)) return null;
  if ((status !== "draft" && status !== "ready") || typeof version !== "number" || !Number.isInteger(version) || updatedAt === null || invites === null) return null;
  let online: NonNullable<PreparedDraft["server"]>["online"] = null;
  if (published !== null && published !== undefined) {
    const at = isRecord(published) ? moment(published.at) : null;
    if (!isRecord(published) || at === null) return null;
    online = { at, by: text(published.by), username: text(published.username) ?? username };
  }
  const read: PreparedDraft["pages"] = {};
  const whole = raw.whole === true;
  for (const locale of LOCALES) {
    if (pages[locale] === undefined) continue;
    const page = readPage(pages[locale]) ?? (whole ? null : blankPreparedPage(text(name[locale]) ?? username, username, locale));
    if (page === null) return null;
    read[locale] = page;
  }
  if (Object.keys(read).length === 0) return null;
  return {
    slug,
    username,
    name: Object.fromEntries(LOCALES.flatMap((locale) => (typeof name[locale] === "string" ? [[locale, name[locale]]] : []))),
    theme: theme as unknown as PreparedDraft["theme"],
    pages: read,
    // The addresses the team was given are kept as checksums: none of them ever comes back (`server.invites`).
    invites: [],
    verified: raw.verified === true,
    status,
    createdBy: text(raw.createdBy) ?? "",
    updatedAt,
    server: { version, read: version, whole, changed: raw.changed === true, online, invites },
  };
}

/** The list. Null when it is no list, or when a row does not read: a page never goes missing without a word. */
export function readList(raw: unknown): PreparedDraft[] | null {
  if (!Array.isArray(raw)) return null;
  const drafts = raw.map(readPrepared);
  return drafts.every((draft) => draft !== null) ? drafts : null;
}
