/*
 * Which version "View my page" shows while manual publishing is on (ADR 0098): the creator's private preview with
 * their saved changes ("Mit Änderungen"), or what visitors see ("Live"). The address carries the choice as
 * `?show=live`, so the Published toast's "Ansehen" opens Live directly; the preview without changes has no query.
 */

export type PreviewView = "changes" | "live";

/** The view an address asks for: Live only for exactly `show=live` (with or without the leading "?"). */
export function previewViewFrom(search: string): PreviewView {
  return new URLSearchParams(search).get("show") === "live" ? "live" : "changes";
}

/** The query that keeps a view in the address: "?show=live" for Live, nothing for the preview with changes. */
export function previewSearch(view: PreviewView): string {
  return view === "live" ? "?show=live" : "";
}
