"use client";

import dynamic from "next/dynamic";

import { AppSplash } from "../gate";

/*
 * The two full-screen tasks of AI assistants (ADR 0126, "Budgets"), the consent and the review of a suggestion, as one
 * client entry that both pages import. With an entry each, the consent's own mix of the dashboard's modules made
 * Turbopack regroup the chunks every dashboard route shares (373 B more gzip on /[locale]/app for about 30 B of code);
 * with one, the grouping stays. Measure /[locale]/app with scripts/check-route-budgets.mjs before splitting it.
 */
export { ConnectScreen } from "./connect-screen";

/** The review draws a whole page and checks each change with Zod: it loads when a suggestion is opened, never with the consent (ADR 0137). */
export const SuggestionScreen = dynamic(() => import("./suggestion-screen").then((module) => module.SuggestionScreen), { loading: () => <AppSplash /> });
