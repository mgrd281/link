import "server-only";

import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { revokeHref } from "./model";

export interface RevokeLink {
  href: string;
  label: ReactNode;
}

/**
 * The way to the form "Vertrag widerrufen", in exactly the law's words (§ 356a (1) BGB). In Arabic the German words stand
 * after the Arabic ones, set apart. `site` is Linkyo's own origin for a page that may be served from another one.
 */
export async function revokeLink(lang: string, username = "", site = ""): Promise<RevokeLink> {
  const t = await getTranslations({ locale: lang, namespace: "booking.revoke" });
  const german = (words: ReactNode) => (
    <bdi key="german" lang="de">
      {words}
    </bdi>
  );
  // One piece, so a link that lays its parts out in a row keeps the words together.
  return { href: `${site}${revokeHref(lang, username)}`, label: <span>{t.rich("link", { bdi: german })}</span> };
}
