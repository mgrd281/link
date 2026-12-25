"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";

import type { ManageScreen } from "./model";
import { ManageView, type ManageGlyphs } from "./view";

export interface ManageIslandProps {
  /** `manageAction` bound to the address's language (actions.ts). */
  action: (previous: ManageScreen | null, form: FormData) => Promise<ManageScreen | null>;
  /** The code form (or the form "Vertrag widerrufen"), as the server drew it: what shows without JavaScript or without a fragment. */
  initial: ManageScreen;
  /** "Dein Termin wird geladen …", shown in the code form's place while the fragment's token is sent. */
  loading: string;
  /** The screens' glyphs, drawn on the server by the kit's `Icon` (view.tsx). */
  glyphs: ManageGlyphs;
}

/**
 * The manage page's island (ADR 0110 §9): one form whose answer is the next screen, made by the server action as data
 * (so it can travel back as the action's previous state without JavaScript) and drawn by view.tsx. With a fragment
 * (`#<token>`) it POSTs the token once on load (never a GET, never in an address); the inline script in the page has
 * already hidden the code form then, so it does not flash. The language links keep the fragment.
 */
/** The fragment's token, written into the language links so a switch keeps it. */
function keepHash(): string {
  const token = location.hash.slice(1);
  for (const link of document.querySelectorAll<HTMLAnchorElement>("a[data-keep-hash]")) link.hash = token;
  return token;
}

/** The form that opens a booking by its link's token (a POST, never an address), or its withdrawal where the page is that form. */
function opening(token: string, initial: ManageScreen): FormData {
  const form = new FormData();
  form.set("token", decodeURIComponent(token));
  form.set("op", initial.kind === "revoke" ? "revoke" : "open");
  if (initial.kind === "revoke") form.set("handle", initial.handle);
  return form;
}

export function ManageIsland({ action, initial, loading, glyphs }: ManageIslandProps) {
  const [screen, dispatch, pending] = useActionState<ManageScreen | null, FormData>(action, initial);
  const root = useRef<HTMLDivElement>(null);
  const sent = useRef(false);

  useEffect(() => {
    const token = keepHash();
    if (sent.current || screen !== initial) return;
    sent.current = true;
    if (token === "") {
      root.current?.removeAttribute("data-hash");
      return;
    }
    startTransition(() => dispatch(opening(token, initial)));
  }, [dispatch, initial, screen]);

  // A link pasted into the open page changes only the fragment (no load): it opens its booking all the same.
  useEffect(() => {
    const changed = () => {
      const token = keepHash();
      if (token !== "") startTransition(() => dispatch(opening(token, initial)));
    };
    addEventListener("hashchange", changed);
    return () => removeEventListener("hashchange", changed);
  }, [dispatch, initial]);

  useEffect(() => {
    if (screen !== initial) {
      root.current?.removeAttribute("data-hash");
      // The new screen's heading takes the focus, so a screen reader hears where it is; what is missing comes before it.
      const start = document.getElementById("manage-errors") ?? document.getElementById("manage-title");
      start?.focus();
      // A shorter screen than the one before can leave it under the page's header.
      start?.scrollIntoView({ block: "nearest" });
    }
  }, [screen, initial]);

  return (
    <div id="manage" ref={root} className="group/manage" aria-busy={pending || undefined} suppressHydrationWarning>
      <p role="status" className="hidden text-body text-fg-secondary group-data-hash/manage:block">
        {loading}
      </p>
      <form action={dispatch} noValidate className="group-data-hash/manage:hidden">
        {screen ? <ManageView screen={screen} glyphs={glyphs} pending={pending} /> : null}
      </form>
    </div>
  );
}
