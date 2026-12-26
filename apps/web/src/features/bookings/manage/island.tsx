"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";

import { tokenIn, unsent, type ManageScreen, type UnsentWords } from "./model";
import { ManageView, type ManageGlyphs } from "./view";

type ManageAction = (previous: ManageScreen | null, form: FormData) => Promise<ManageScreen | null>;

export interface ManageIslandProps {
  /** `manageAction` bound to the address's language (actions.ts). */
  action: ManageAction;
  /** The code form (or the form "Vertrag widerrufen"), as the server drew it: what shows without JavaScript or without a fragment. */
  initial: ManageScreen;
  /** "Dein Termin wird geladen …", shown in the code form's place while the fragment's token is sent. */
  loading: string;
  /** What a screen says when its form got no answer (`unsent`). */
  unanswered: UnsentWords;
  /** The screens' glyphs, drawn on the server by the kit's `Icon` (view.tsx). */
  glyphs: ManageGlyphs;
}

/** The fragment's token, written into the language links so a switch keeps it; any other fragment leaves them as they are. */
function keepHash(): string {
  const token = tokenIn(location.hash);
  if (token !== "") for (const link of document.querySelectorAll<HTMLAnchorElement>("a[data-keep-hash]")) link.hash = token;
  return token;
}

/** The form that opens a booking by its link's token (a POST, never an address), or its withdrawal where the page is that form. */
function opening(token: string, page: ManageScreen | null): FormData {
  const form = new FormData();
  form.set("token", token);
  form.set("op", page?.kind === "revoke" ? "revoke" : "open");
  if (page?.kind === "revoke") form.set("handle", page.handle);
  return form;
}

/**
 * The manage page's island (ADR 0110 §9): one form whose answer is the next screen, made by the server action as data
 * (so it can travel back as the action's previous state without JavaScript) and drawn by view.tsx. With a fragment
 * (`#<token>`) it POSTs the token once on load (never a GET, never in an address); the inline script in the page has
 * already hidden the code form then, so it does not flash. The language links keep the fragment.
 */
export function ManageIsland({ action, initial, loading, unanswered, glyphs }: ManageIslandProps) {
  // On the server the action itself, which React writes into the form for a browser without JavaScript. In the browser a
  // form that gets no answer keeps its screen: without this it would give way to the site's error page.
  const answered: ManageAction = typeof window === "undefined" ? action : (previous, form) => action(previous, form).catch(() => previous && unsent(previous, form, unanswered));
  const [screen, dispatch, pending] = useActionState<ManageScreen | null, FormData>(answered, initial);
  const root = useRef<HTMLDivElement>(null);
  /** The token sent last; null before the first look at the address. */
  const sent = useRef<string | null>(null);

  useEffect(() => {
    const token = keepHash();
    if (sent.current !== null || screen !== initial) return;
    sent.current = token;
    if (token === "") {
      root.current?.removeAttribute("data-hash");
      return;
    }
    startTransition(() => dispatch(opening(token, initial)));
  }, [dispatch, initial, screen]);

  // A link pasted into the open page changes only the fragment (no load): it opens its booking all the same. An entry of
  // the error summary and the skip link change it too: the page stays as it is, and its address keeps the link's token.
  useEffect(() => {
    const changed = () => {
      const token = keepHash();
      if (token === "" && sent.current) history.replaceState(history.state, "", `#${sent.current}`);
      if (token === "" || token === sent.current) return;
      sent.current = token;
      startTransition(() => dispatch(opening(token, initial)));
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

  /** The link once more, as it was opened: the words that it is loading take the screen's place. */
  const again = () => {
    root.current?.setAttribute("data-hash", "");
    startTransition(() => dispatch(opening(sent.current ?? "", screen)));
  };

  return (
    <div id="manage" ref={root} className="group/manage" aria-busy={pending || undefined} suppressHydrationWarning>
      <p role="status" className="hidden text-body text-fg-secondary group-data-hash/manage:block">
        {loading}
      </p>
      <form action={dispatch} noValidate className="group-data-hash/manage:hidden">
        {screen ? <ManageView screen={screen} glyphs={glyphs} pending={pending} again={again} /> : null}
      </form>
    </div>
  );
}
