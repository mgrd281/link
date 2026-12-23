"use client";

import { useLayoutEffect } from "react";

import { THEME_STORAGE_KEY } from "./theme-script";

let done = false;

/**
 * Runs the inline script of a language's `<head>` (app/[locale]/layout.tsx) in a document the browser drew itself.
 *
 * Where a page answers "not found" or fails before the server has sent anything, Next.js sends an empty document
 * (`<html id="__next_error__">`) and React fills it in the browser. It creates the layout's script there but does not
 * run it, so the page, and every page reached from it by a link, would miss the chosen look, the browser's bars, the
 * other tabs' choices and the dashboard's folded panel. The script has run where the head's `theme-color` metas carry
 * its mark (`data-scheme`); where the head holds no such script (creator pages under /u and /b) there is nothing to run.
 */
export function runHeadScript(): void {
  if (done || document.querySelector('meta[name="theme-color"][data-scheme]')) return;
  const text = [...document.head.querySelectorAll("script:not([src])")].map((script) => script.textContent).find((content) => content.includes(THEME_STORAGE_KEY));
  if (!text) return;
  done = true;
  // Only a script element made by `createElement` runs when it enters the document.
  const script = Object.assign(document.createElement("script"), { textContent: text });
  document.head.append(script);
  script.remove();
}

/** For the not-found and error pages (they load when they are shown, so no other page carries this): before the paint. */
export function useHeadScript(): void {
  useLayoutEffect(runHeadScript, []);
}
