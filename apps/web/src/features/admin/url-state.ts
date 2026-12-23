"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from "react";

import { usePathname } from "@/i18n/navigation";

import { withTeam } from "./live";

/**
 * The address is the state (D6): a screen's filters, order, tab and page stand in its query, so the browser's Back, a
 * reload and a copied link show the same place. Every change replaces the entry, so Back still leaves the screen.
 *
 * What somebody typed never goes there: names, e-mail and IP addresses would land in histories and server logs. The
 * address says only that somebody searched (`q=1`); the text lives in this tab until a sign-out or a reload.
 *
 * A changed value is on screen a moment later, not in the same frame: Next hands the new address to `useSearchParams`
 * in a transition. Whatever depends on the changed screen (focus, scrolling) waits in an effect on the value, never in
 * a `requestAnimationFrame`. A screen that reads the address needs a `<Suspense>` in its `page.tsx`.
 */

/** Methods, not arrow properties: only so does a `Field<"open" | "decided">` fit into a record of `Field<unknown>` (strictFunctionTypes). */
export interface Field<T> {
  /** The value for what the address says; anything unknown is the fallback. */
  read(raw: string | null): T;
  /** What the address says for a value; null leaves the parameter out. */
  write(value: T): string | null;
}

/** One word of a list; the fallback is not written. */
export const oneOf = <const V extends string>(values: readonly V[], fallback: NoInfer<V>): Field<V> => ({
  read: (raw) => values.find((value) => value === raw) ?? fallback,
  write: (value) => (value === fallback ? null : value),
});

/** Several words of a list ("free,pro"), always in the list's order; none is not written. */
export const someOf = <const V extends string>(values: readonly V[]): Field<readonly V[]> => ({
  read: (raw) => {
    const chosen = raw?.split(",") ?? [];
    return values.filter((value) => chosen.includes(value));
  },
  write: (chosen) => values.filter((value) => chosen.includes(value)).join(",") || null,
});

const COUNTRY = /^[A-Z]{2}$/;
/** A country's code ("DE"), "" for none. */
export const countryCode: Field<string> = {
  read: (raw) => (raw !== null && COUNTRY.test(raw) ? raw : ""),
  write: (code) => (COUNTRY.test(code) ? code : null),
};

const PAGE = /^[1-9]\d{0,3}$/;
/** `?page=2` is index 1; the first page is not written. A page past the end is the screen's to show as the last one. */
export const pageNumber: Field<number> = {
  read: (raw) => (raw !== null && PAGE.test(raw) ? Number(raw) - 1 : 0),
  write: (index) => (index > 0 && PAGE.test(String(index + 1)) ? String(index + 1) : null),
};

type Fields = Record<string, Field<unknown>>;
export type Values<F extends Fields> = { [K in keyof F]: ReturnType<F[K]["read"]> };

/** A list in the address stays readable ("free,pro", not "free%2Cpro"): a comma means nothing else in a query. */
const written = (params: URLSearchParams) => params.toString().replaceAll("%2C", ",");

/** The query after a change: the patched fields, and every parameter it does not know as it was. */
export function nextQuery<F extends Fields>(search: string, fields: F, patch: Partial<Values<F>>): string {
  const params = new URLSearchParams(search);
  for (const [name, value] of Object.entries(patch)) {
    const raw = fields[name]?.write(value) ?? null;
    if (raw === null) params.delete(name);
    else params.set(name, raw);
  }
  return written(params);
}

const valuesOf = <F extends Fields>(fields: F, params: { get: (name: string) => string | null }) =>
  Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, field.read(params.get(name))])) as Values<F>;

/**
 * What changes: the new values, or how they follow from those in the address. What depends on the value before (the next
 * page, one more status) has to be the second: the address is there at once, the screen is drawn a moment later, and a
 * second quick press on "Weiter" would ask for the same page again.
 */
export type Change<F extends Fields> = Partial<Values<F>> | ((now: Values<F>) => Partial<Values<F>>);

/** The query after a change. */
export const changedQuery = <F extends Fields>(search: string, fields: F, change: Change<F>): string =>
  nextQuery(search, fields, typeof change === "function" ? change(valuesOf(fields, new URLSearchParams(search))) : change);

/** The query after somebody typed: that they searched, never for what, from the first page. */
export function searchQuery(search: string, text: string): string {
  const params = new URLSearchParams(search);
  if (text) params.set("q", "1");
  else params.delete("q");
  params.delete("page");
  return written(params);
}

const searched = () => new URLSearchParams(window.location.search).get("q") === "1";

// ── What this tab remembers, by the screen's path (without the language) ─────────────────────────

const addresses = new Map<string, string>();
const texts = new Map<string, string>();
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
// Nobody else at this computer finds the names the member before them looked for.
withTeam({
  refresh: () => Promise.resolve(),
  forget: () => {
    addresses.clear();
    texts.clear();
    tell();
  },
});

export const searchText = (path: string): string => texts.get(path) ?? "";

/** Puts a text into a screen's search before a link with `?q=1` leads there. */
export function rememberSearch(path: string, text: string): void {
  if (text) texts.set(path, text);
  else texts.delete(path);
  tell();
}

export function keepAddress(path: string, search: string): void {
  addresses.set(path, search);
}

/** The way back to a list as somebody left it: its path and its query. */
export const lastAddress = (path: string): string => `${path}${addresses.get(path) ?? ""}`;

/**
 * Where the way back from the sign-in leads: the screen, and its filters as this module writes them (`safeNext` in
 * account/auth/shared.tsx lets exactly those through). A query with anything else in it is left out, not the screen.
 */
export const returnPath = (path: string, search: string): string => (/^\?[\w=&,-]+$/.test(search) ? `${path}${search}` : path);

/**
 * Load-bearing: the state is `null`, and it is not `router.replace` (features/app/jump.ts says why). The same query is
 * not written again: Safari refuses more than 100 replaces in half a minute, and a text is typed letter by letter.
 *
 * Known limit: a link that was pressed and whose screen is still on its way is dropped by a replace, as by any newer
 * navigation. Whoever presses "Kunden" and then goes on typing into this screen's search stays on this screen.
 */
function replaceQuery(path: string, query: string): void {
  const search = query ? `?${query}` : "";
  if (search !== window.location.search) window.history.replaceState(null, "", search || window.location.pathname);
  keepAddress(path, search);
}

// ── The hooks ────────────────────────────────────────────────────────────────────────────────────

/** A screen's filters, order, tab and page. `fields` is a constant of the module. */
export function useUrlState<F extends Fields>(fields: F): [Values<F>, (change: Change<F>) => void] {
  const path = usePathname();
  const params = useSearchParams();
  const values = useMemo(() => valuesOf(fields, params), [fields, params]);
  useEffect(() => {
    keepAddress(path, window.location.search);
  }, [path, params]);
  // Onto the address as it stands now, not as it was drawn: two changes in one moment both stay.
  const set = useCallback(
    (change: Change<F>) => {
      replaceQuery(path, changedQuery(window.location.search, fields, change));
    },
    [fields, path],
  );
  return [values, set];
}

/**
 * What somebody typed into the search of a screen. A link to the screen without `q=1` (the navigation's, also pressed
 * on the screen itself) starts a fresh list; Back to a searched one finds its text again.
 */
export function useSearchText(): [string, (text: string) => void] {
  const path = usePathname();
  const q = useSearchParams().get("q");
  const text = useSyncExternalStore(
    subscribe,
    () => searchText(path),
    () => "",
  );
  // Before the browser paints: Next writes the address in an insertion effect of the same commit.
  useLayoutEffect(() => {
    if (!searched()) rememberSearch(path, "");
  }, [path, q]);
  // After a reload the text is gone: `q=1` alone is no search. A moment later, because on a first load this effect runs
  // before the one in which Next's router learns of a changed address.
  useEffect(() => {
    queueMicrotask(() => {
      if (searched() && !searchText(path)) replaceQuery(path, written(withoutSearch()));
    });
  }, [path, q]);
  const setText = useCallback(
    (next: string) => {
      rememberSearch(path, next);
      replaceQuery(path, searchQuery(window.location.search, next));
    },
    [path],
  );
  return [text, setText];
}

/** The address without `q`; the page somebody was on stays. */
function withoutSearch(): URLSearchParams {
  const params = new URLSearchParams(window.location.search);
  params.delete("q");
  return params;
}
