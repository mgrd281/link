import type { ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import type { Legal } from "@/features/account/types";
import { legalStatus } from "@/features/app/legal";
import { themeStyle } from "@/features/creator/theme";

/** The creator's own legal notice is shown (and linked from the footer) only once it is complete. */
export const hasCreatorLegal = (legal: Legal): boolean => legalStatus(legal) === "complete";

/**
 * The creator's Impressum (§ 5 DDG) at the foot of their public page, in the page's colors and
 * language. Only a complete notice is shown: an untouched one would publish the account's e-mail.
 */
export async function CreatorLegal({ legal, theme, locale, before }: { legal: Legal; theme: ResolvedCreatorTheme; locale: string; before?: ReactNode }) {
  // `before`: what stands right above the imprint and belongs with it (the fan list's privacy notice, ADR 0122),
  // so the imprint stays the page's last part.
  if (!hasCreatorLegal(legal)) return before ?? null;
  const t = await getTranslations({ locale, namespace: "creator" });
  const lines = [legal.name, ...legal.address.split("\n"), legal.email, legal.phone].map((line) => line.trim()).filter(Boolean);
  return (
    <>
      {before}
      <section
        id="imprint"
        aria-labelledby="imprint-title"
        lang={locale}
        dir={locale === "ar" ? "rtl" : "ltr"}
        style={themeStyle(theme)}
        className="bg-creator-bg font-creator-body text-creator-fg-muted px-creator-gutter pb-16"
      >
        <div className="border-creator-line text-caption mx-auto grid max-w-creator gap-2 border-t pt-8">
          <h2 id="imprint-title" className="text-small text-creator-fg font-semibold">
            {t("legalTitle")}
          </h2>
          <address className="grid gap-1 not-italic">
            {lines.map((line, index) => (
              // Each line aligns with the page (right in Arabic); <bdi> keeps an address, e-mail or number in
              // its own order inside it.
              <span key={index}>
                <bdi>{line}</bdi>
              </span>
            ))}
          </address>
        </div>
      </section>
    </>
  );
}
