import type { ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { themeStyle } from "@/features/creator/theme";
import { FAN_CONFIRM_DAYS } from "@/features/fans/limits";

const bdi = (chunks: ReactNode) => <bdi>{chunks}</bdi>;

/**
 * The page's own notice on its fan list (ADR 0122, Art. 13 DSGVO), above the imprint, where the sign-up form's
 * privacy link leads (`#fan-privacy`): who keeps the list (the creator, named in the imprint below) and who runs it
 * for them (Linkyo, a processor), what is stored, what for, how long, and how to leave. Drawn on the server in the
 * page's colors and language; only on pages whose fan list takes sign-ups.
 */
export async function FanPrivacy({ name, theme, locale, privacyHref }: { name: string; theme: ResolvedCreatorTheme; locale: string; privacyHref: string }) {
  const t = await getTranslations({ locale, namespace: "creator.fans.privacy" });
  const lines = [
    t.rich("controller", { creator: name, name: bdi }),
    t("stored"),
    t.rich("purpose", { creator: name, name: bdi }),
    t.rich("retention", { creator: name, name: bdi, days: FAN_CONFIRM_DAYS }),
    t("leave"),
  ];
  return (
    <section
      id="fan-privacy"
      aria-labelledby="fan-privacy-title"
      lang={locale}
      dir={locale === "ar" ? "rtl" : "ltr"}
      style={themeStyle(theme)}
      className="bg-creator-bg font-creator-body text-creator-fg-muted px-creator-gutter pb-8"
    >
      <div className="border-creator-line text-caption mx-auto grid max-w-creator justify-items-start gap-2 border-t pt-8">
        <h2 id="fan-privacy-title" className="text-small text-creator-fg font-semibold">
          {t("title")}
        </h2>
        {lines.map((line, index) => (
          <p key={index} className="text-pretty">
            {line}
          </p>
        ))}
        <a
          href={privacyHref}
          className="min-h-touch-target text-creator-accent-text hover:text-creator-fg focus-visible:focus-ring -mx-2 inline-flex items-center rounded-xs px-2 font-semibold transition-colors duration-micro motion-reduce:transition-none"
        >
          {t("more")}
        </a>
      </div>
    </section>
  );
}
