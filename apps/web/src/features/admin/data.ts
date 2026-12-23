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

export type Published = { status: "loading" } | { status: "ready"; pages: PublishedPage[] } | { status: "error" };

const LOADING: Published = { status: "loading" };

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
      .then(async (response) => (response.ok ? ((await response.json()) as { pages: PublishedPage[] }) : Promise.reject(new Error(String(response.status)))))
      .then(
        (data) => alive && setState({ token, version, value: { status: "ready", pages: data.pages } }),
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

/** One row per creator: a local draft, a published page, or both (a draft that updates a published page). */
export interface CreatorRow {
  slug: string;
  name: Partial<Record<Locale, string>>;
  username: string;
  page: Page | undefined;
  draft: PreparedDraft | undefined;
  published: PublishedPage | undefined;
  status: "draft" | "ready" | "published";
  verified: boolean;
  invites: number;
  updatedAt: string | undefined;
}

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
          status: draft ? draft.status : "published",
          verified: draft ? draft.verified : (server?.verified ?? false),
          invites: draft ? draft.invites.length + (draft.publishedInvites ?? 0) : (server?.invites ?? 0),
          updatedAt: draft?.updatedAt,
        };
      })
      .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || a.slug.localeCompare(b.slug));
  }, [db.drafts, published]);
}
