import type { Page } from "@linkyo/blocks";

/**
 * A stand-in for the functions of 20261231110000_prepared_pages.sql, for the tests of this folder: versions, refusals and
 * the shapes of its answers, with made-up pages.
 */
/** The version a new page starts in: the database counts from a moment in the past, never from 1. */
export const START = 30_931_200;
type Row = Record<string, unknown> & { slug: string; version: number; status: string; pages: Record<string, Page> };
interface Answer {
  data: unknown;
  error: { message: string; code?: string } | null;
}

export const pageWith = (bio: string, username = "mira"): Page => ({
  profile: { username, displayName: "Mira Feld", bio, avatar: { src: "none:", alt: "" }, verified: false, locale: "de" },
  blocks: [{ id: "a1", type: "link", title: "Werkstatt", url: "https://example.com/", visible: true, highlight: false }],
});

export const rowOf = (slug: string, change: Record<string, unknown> = {}): Row => ({
  slug,
  username: slug,
  name: { de: "Mira Feld" },
  theme: { template: "nocturne" },
  status: "draft",
  verified: false,
  version: START,
  changed: true,
  whole: true,
  pages: { de: pageWith("Keramik", slug) },
  createdBy: "mara@example.com",
  updatedAt: "2026-12-24T09:00:00+00:00",
  updatedBy: "mara@example.com",
  published: null,
  invites: [],
  ...change,
});

const light = (row: Row) => ({ ...row, whole: false, pages: Object.fromEntries(Object.entries(row.pages).map(([locale, page]) => [locale, { profile: page.profile, blocks: [] }])) });
const refuse = (word: string): Answer => ({ data: null, error: { message: `linkyo:${word}` } });

export function teamDatabase() {
  const rows = new Map<string, Row>();
  /** The last save of each page as it was sent: sent again after a lost answer, it is answered like the first time. */
  const last = new Map<string, string>();
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  /**
   * What the next call of a function answers instead, once each: "lost" does the work and loses the answer, "never" does
   * the work and does not answer at all, until the caller has had enough.
   */
  const instead: { name: string; answer: Answer | Promise<Answer> | "lost" | "never" }[] = [];
  const world = {
    /** The member may not publish: a change ends an approval. */
    mayPublish: true,
    /** The most pages the team may have. */
    room: 500,
    /** Runs while a function is on its way. */
    during: (_name: string): void => undefined,
  };

  const put = (row: Row) => rows.set(row.slug, row);
  const change = (slug: string, next: Partial<Row>) => {
    const row = rows.get(slug);
    if (row) put({ ...row, ...next });
  };

  const work: Record<string, (args: Record<string, unknown>) => Answer> = {
    admin_prepared_pages: () => ({ data: [...rows.values()].map(light), error: null }),
    admin_prepared_page: ({ page_slug }) => ({ data: rows.get(String(page_slug)) ?? null, error: null }),
    admin_prepared_create: ({ draft }) => {
      const { invites, ...row } = draft as Row & { invites: string[] };
      if (rows.has(row.slug)) return refuse("slugTaken");
      if (rows.size >= world.room) return refuse("limit");
      put(rowOf(row.slug, { ...row, invites: invites.map((_, index) => ({ id: `i${String(index)}`, at: "2026-12-24T09:00:00+00:00", by: "mara@example.com" })) }));
      return { data: rows.get(row.slug), error: null };
    },
    admin_prepared_save: ({ page_slug, expected, changes }) => {
      const row = rows.get(String(page_slug));
      if (!row) return refuse("notFound");
      const asked = JSON.stringify(changes);
      if (row.version - 1 === expected && last.get(row.slug) === asked) return { data: { version: row.version, status: row.status, updatedAt: row.updatedAt }, error: null };
      if (row.version !== expected) return refuse("conflict");
      last.set(row.slug, asked);
      const next = { ...row, ...(changes as object), version: row.version + 1, changed: true, status: world.mayPublish ? row.status : "draft", updatedAt: `2026-12-24T09:00:${String(row.version - START).padStart(2, "0")}+00:00` };
      put(next);
      return { data: { version: next.version, status: next.status, updatedAt: next.updatedAt }, error: null };
    },
    admin_prepared_status: ({ page_slug, expected, next_status }) => {
      const row = rows.get(String(page_slug));
      if (!row) return refuse("notFound");
      if (row.version !== expected) return refuse("conflict");
      change(row.slug, { status: String(next_status) });
      return { data: null, error: null };
    },
    admin_prepared_verify: ({ page_slug, expected, is_verified }) => {
      const row = rows.get(String(page_slug));
      if (!row) return refuse("notFound");
      if (row.version !== expected) return refuse("conflict");
      if (row.verified === is_verified) return { data: { version: row.version }, error: null };
      last.delete(row.slug);
      put({ ...row, verified: is_verified, version: row.version + 1, changed: true });
      return { data: { version: row.version + 1 }, error: null };
    },
    admin_prepared_invite: ({ page_slug, email_sha256 }) => {
      const invites = (rows.get(String(page_slug))?.invites ?? []) as { id: string }[];
      if (invites.some(({ id }) => id === email_sha256)) return refuse("alreadyDone");
      if (invites.length >= 20) return refuse("limit");
      change(String(page_slug), { invites: [...invites, { id: String(email_sha256), at: "2026-12-24T09:00:00+00:00", by: "mara@example.com" }] });
      return { data: null, error: null };
    },
    admin_prepared_uninvite: ({ page_slug, invite_id }) => {
      const invites = (rows.get(String(page_slug))?.invites ?? []) as { id: string }[];
      if (!invites.some(({ id }) => id === invite_id)) return refuse("notFound");
      change(String(page_slug), { invites: invites.filter(({ id }) => id !== invite_id) });
      return { data: null, error: null };
    },
  };

  const run = async (name: string, args: Record<string, unknown> = {}): Promise<Answer> => {
    // As it was sent: what the caller changes afterwards is not in it.
    calls.push({ name, args: structuredClone(args) });
    world.during(name);
    await Promise.resolve();
    const at = instead.findIndex((one) => one.name === name);
    const other = at >= 0 ? instead.splice(at, 1)[0] : undefined;
    if (other && typeof other.answer !== "string") return other.answer;
    const answer = work[name]?.(args) ?? { data: null, error: { message: `no function ${name}` } };
    if (other?.answer === "never") return new Promise<never>(() => undefined);
    return other ? { data: null, error: { message: "Failed to fetch" } } : structuredClone(answer);
  };
  return {
    rows,
    calls,
    instead,
    world,
    put,
    change,
    /** How often a function was asked. */
    asked: (name: string) => calls.filter((call) => call.name === name).map((call) => call.args),
    rpc: (name: string, args?: Record<string, unknown>) => {
      const answer = run(name, args);
      return Object.assign(answer, { abortSignal: () => answer });
    },
  };
}
