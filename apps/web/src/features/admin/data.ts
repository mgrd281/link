"use client";

import type { Page } from "@linkyo/blocks";
import type { CreatorThemeConfig } from "@linkyo/tokens/creator";
import { useCallback, useEffect, useMemo, useState } from "react";

import { accessToken } from "@/lib/supabase/access-token";

import type { AdminDb, Locale, PreparedDraft } from "./types";

/** A prepared page that is live on the server (from /api/admin/prepared; invites only as a count). */
export interface PublishedPage {
  slug: string;
  username: string;
  name: Partial<Record<Locale, string>>;
  theme: CreatorThemeConfig;
  pages: Partial<Record<Locale, Page>>;
  invites: number;
  verified: boolean;
  examples: boolean;
}

/** `taken`: every link the code uses, examples and earlier links with it; no page of the team can go online under one. */
export type Published = { status: "loading" } | { status: "ready"; pages: PublishedPage[]; taken: readonly string[] } | { status: "error" };

const LOADING: Published = { status: "loading" };

/** A server from before the list of links still names its pages. */
const linksOf = ({ pages, taken }: { pages: PublishedPage[]; taken?: unknown }): string[] =>
  Array.isArray(taken) ? taken.filter((link) => typeof link === "string") : pages.map((page) => page.slug);

/** The published pages, and `reload`, which asks the server once more: until it answers they are `loading` again. */
export function usePublished(token: string | undefined): Published & { reload: () => void } {
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{ token: string | undefined; version: number; value: Published }>({ token, version, value: LOADING });
  useEffect(() => {
    let alive = true;
    // Demo: the team token from the code entered in this browser. Real accounts: the member's own
    // session; the server checks the role (admin_me) before it lists anything.
    accessToken()
      .then((session) => token ?? session)
      .then((bearer) => fetch("/api/admin/prepared", { headers: bearer ? { Authorization: `Bearer ${bearer}` } : {}, cache: "no-store" }))
      .then(async (response) => (response.ok ? ((await response.json()) as { pages: PublishedPage[]; taken?: unknown }) : Promise.reject(new Error(String(response.status)))))
      .then(
        (data) => alive && setState({ token, version, value: { status: "ready", pages: data.pages, taken: linksOf(data) } }),
        () => alive && setState({ token, version, value: { status: "error" } }),
      );
    return () => {
      alive = false;
    };
  }, [token, version]);
  const reload = useCallback(() => setVersion((current) => current + 1), []);
  const value = state.token === token && state.version === version ? state.value : LOADING;
  return useMemo(() => ({ ...value, reload }), [value, reload]);
}

/** One row per page: a page of the team, a draft of this browser, a page of the code, or a draft that updates one of those. */
export interface CreatorRow {
  slug: string;
  name: Partial<Record<Locale, string>>;
  username: string;
  page: Page | undefined;
  draft: PreparedDraft | undefined;
  /** The page of the code. A page of the team says in `draft.server` whether it is online. */
  published: PublishedPage | undefined;
  status: "draft" | "ready" | "published";
  verified: boolean;
  invites: number;
  updatedAt: string | undefined;
}

/** Made in this browser: no page of the team, and no copy of a page of the code (that one may never go to the team). */
export const madeHere = (draft: PreparedDraft): boolean => !draft.server && draft.publishedInvites === undefined;

/** A page of the team that is online exactly as it stands here. */
export const onlineAsIs = (draft: PreparedDraft): boolean => Boolean(draft.server?.online) && draft.server?.changed === false;

export function useCreatorRows(db: AdminDb, published: Published): CreatorRow[] {
  return useMemo(() => {
    const live = published.status === "ready" ? published.pages : [];
    const slugs = [...new Set([...Object.keys(db.drafts), ...live.map((page) => page.slug)])];
    return slugs
      .map((slug): CreatorRow => {
        const draft = db.drafts[slug];
        const server = live.find((page) => page.slug === slug);
        const source = draft ?? server;
        const pages = source?.pages ?? {};
        return {
          slug,
          name: source?.name ?? {},
          username: source?.username ?? slug,
          page: Object.values(pages)[0],
          draft,
          published: server,
          status: draft && !onlineAsIs(draft) ? draft.status : "published",
          verified: draft ? draft.verified : (server?.verified ?? false),
          invites: draft ? (draft.server?.invites.length ?? draft.invites.length + (draft.publishedInvites ?? 0)) : (server?.invites ?? 0),
          updatedAt: draft?.updatedAt,
        };
      })
      .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || a.slug.localeCompare(b.slug));
  }, [db.drafts, published]);
}
