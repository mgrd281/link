import { KINDS, type ErrorKind } from "@/features/errors/client-error/shape";

/** What `admin_client_errors()` answers (20261224110000_client_errors.sql), read field by field. Pure. */

const LOCALES = ["de", "en", "ar"] as const;

/** One kind of failure over the days asked for: as last seen, with every browser and device of the range. */
export interface ClientErrorRow {
  kind: ErrorKind;
  /** The page's pattern ("/app/orders/:id"), never an address. */
  route: string;
  name: string;
  message: string;
  /** At most five frames of our own files, one a line; empty where there were none. */
  stack: string;
  digest: string | null;
  release: string | null;
  locale: (typeof LOCALES)[number];
  browsers: string[];
  devices: string[];
  hits: number;
  firstAt: string;
  lastAt: string;
}

export interface ClientErrorsAnswer {
  /** `capped`: 200 kinds came today, new ones are not kept before tomorrow. */
  today: { kinds: number; hits: number; capped: boolean };
  total: { kinds: number; hits: number };
  /** The kinds seen last, newest first. */
  rows: ClientErrorRow[];
}

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : null);
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
const isText = (value: unknown): value is string => typeof value === "string";
const isTextOrNull = (value: unknown): value is string | null => value === null || isText(value);
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
const isTime = (value: unknown): value is string => isText(value) && Number.isFinite(Date.parse(value));

function readRow(value: unknown): ClientErrorRow | null {
  const { kind: k, route, name, message, stack, digest, release, locale: l, browsers, devices, hits, firstAt, lastAt } = fields(value) ?? {};
  const kind = KINDS.find((known) => known === k);
  const locale = LOCALES.find((known) => known === l);
  if (kind === undefined || locale === undefined) return null;
  if (!isText(route) || !isText(name) || !isText(message) || !isText(stack) || !isTextOrNull(digest) || !isTextOrNull(release)) return null;
  if (!isTexts(browsers) || !isTexts(devices) || !isCount(hits) || hits === 0 || !isTime(firstAt) || !isTime(lastAt)) return null;
  return { kind, route, name, message, stack, digest, release, locale, browsers, devices, hits, firstAt, lastAt };
}

/** The panel's answer; a row it cannot read is left out, and without the counts there is no answer. */
export function parseClientErrors(json: unknown): ClientErrorsAnswer | null {
  const { today, total, rows } = fields(json) ?? {};
  const { kinds, hits, capped } = fields(today) ?? {};
  const { kinds: allKinds, hits: allHits } = fields(total) ?? {};
  if (!isCount(kinds) || !isCount(hits) || typeof capped !== "boolean" || !isCount(allKinds) || !isCount(allHits) || !Array.isArray(rows)) return null;
  return { today: { kinds, hits, capped }, total: { kinds: allKinds, hits: allHits }, rows: rows.map(readRow).filter((row) => row !== null) };
}
