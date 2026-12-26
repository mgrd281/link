import { missingLegalFields } from "../legal";

import type { BookingsClient, OwnerLocale } from "./types";

/**
 * Buchungen's client for the signed-in account: the demo's in a demo build or a demo account, the real one otherwise
 * (ADR 0110 §14). Loaded only when something of bookings opens (the place, Home's card, the setup sheet, the editor's
 * preview), so neither reaches a first load. The account is read from the store here and not imported by the callers'
 * code: a static import of the store (or of the site context around it) re-cuts the dashboard's shared chunks and grows
 * their first load (plan B6 budgets). One client per account and language: every caller shares it, so the demo's data stays one.
 */
const loaded = new Map<string, Promise<BookingsClient>>();

export async function loadBookingsClient(lang: OwnerLocale): Promise<BookingsClient> {
  const [{ accountStore }, { supabaseEnabled }] = await Promise.all([import("@/features/account/store"), import("@/lib/supabase/config")]);
  const signedIn = accountStore.getSnapshot();
  if (signedIn.status !== "signedIn") throw new Error("signed out");
  const demo = !supabaseEnabled || accountStore.demo;
  const key = `${demo ? "demo" : "real"}:${signedIn.account.id}:${lang}`;
  const known = loaded.get(key);
  if (known) return known;
  const client = (async (): Promise<BookingsClient> => {
    if (demo) {
      const { createDemoClient } = await import("./demo-client");
      // The gate reads the page as the database would: its legal notice and whether it is paused.
      const site = () => {
        const snapshot = accountStore.getSnapshot();
        if (snapshot.status !== "signedIn") return null;
        const { legal, page } = snapshot.site;
        return { legalMissing: missingLegalFields(legal).length > 0, paused: page.profile.visibility?.paused === true, notice: { name: legal.name, address: legal.address, phone: legal.phone, email: legal.email } };
      };
      return createDemoClient({ account: signedIn.account.id, locale: lang, site });
    }
    const { realClient } = await import("./real-client");
    return realClient;
  })();
  loaded.set(key, client);
  // A failed load is tried again by the next caller.
  client.catch(() => loaded.delete(key));
  return client;
}
