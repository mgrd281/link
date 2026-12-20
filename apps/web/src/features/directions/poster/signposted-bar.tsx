"use client";

import dynamic from "next/dynamic";

/**
 * Laufbahn's islands (programme phase L, ADR 0069): the only parts of a signposted page that run in the browser. The
 * page itself (its head, sections, blocks, documents and Kontakt band) is drawn by server components; these four need
 * a browser API and come from `./laufbahn-index.tsx`. A client module, so the imports below split them off into a
 * chunk of their own: rendered on the server as part of the page, their code comes with Laufbahn's pages only and
 * never with the pages of other templates (ADR 0008's page budget; a client module a server module imports directly
 * is in the client entry of every creator page).
 *
 * - `SectionSwitcher`: the app bar's title, which names the section being read and opens the contents as a sheet;
 * - `BarReveal`: shows the app bar once the name has passed under it (an IntersectionObserver);
 * - `AppDownloads`: inside the iPhone app the page's PDFs go to the app (a web view performs no `<a download>`, ADR 0087);
 * - `IndexList`: the section index (tablet chips), which marks the section being read.
 */
export const SectionSwitcher = dynamic(() => import("./laufbahn-index").then((module) => module.SectionSwitcher));
export const BarReveal = dynamic(() => import("./laufbahn-index").then((module) => module.BarReveal));
export const AppDownloads = dynamic(() => import("./laufbahn-index").then((module) => module.AppDownloads));
export const IndexList = dynamic(() => import("./laufbahn-index").then((module) => module.IndexList));
