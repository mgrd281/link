"use client";

import { withoutStoredSources } from "@linkyo/blocks/feed-source";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { Button, Icon, icons } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { PosterRenderer } from "@/features/directions/poster/renderer";
import { Link } from "@/i18n/navigation";

import { usePublished } from "./data";
import { LoadFailed } from "./orders/load";
import { Unread } from "./prepared/unread";
import { usePreparedPage } from "./prepared/use-page";
import { useAdmin } from "./session";
import { LOCALES } from "./types";

/**
 * A prepared page full screen, exactly as the creator will see it, with a way back to the editor. A team member's
 * draft comes from this browser's storage unparsed, so a stored `source` (only a merge may set one, and with it the
 * offsale mark: ADR 0104) is dropped first, as on the creator's page (@linkyo/blocks/feed-source, which the Poster
 * brings anyway, never the merge).
 */
export function TeamPreviewScreen({ slug, lang }: { slug: string; lang: string | undefined }) {
  const t = useTranslations("admin.preview");
  const uiLocale = useLocale();
  const { db } = useAdmin();
  const published = usePublished(db.token);
  const { draft, status, retry } = usePreparedPage(slug);
  const known = status !== "ready" && db.drafts[slug] !== undefined;
  const source = draft ?? (published.status === "ready" && !known ? published.pages.find((page) => page.slug === slug) : undefined);
  const locale = LOCALES.find((code) => code === lang && source?.pages[code]) ?? LOCALES.find((code) => code === uiLocale && source?.pages[code]) ?? LOCALES.find((code) => source?.pages[code]);
  const page = locale ? source?.pages[locale] : undefined;
  const verified = source && "verified" in source ? source.verified : false;
  const theme = useMemo(() => (source ? resolveCreatorTheme(source.theme, { rtlScript: locale === "ar" }) : null), [source, locale]);

  return (
    <>
      {page && theme ? (
        <PosterRenderer page={{ ...page, profile: { ...page.profile, verified }, blocks: page.blocks.map(withoutStoredSources) }} theme={theme} preview />
      ) : status === "failed" || (status === "ready" && published.status === "error") ? (
        <div className="p-8">
          {status === "failed" ? <Unread onRetry={retry} /> : <LoadFailed onRetry={published.reload} />}
        </div>
      ) : (
        <p className="p-8 text-body text-fg-secondary">{status === "loading" || published.status === "loading" ? t("loading") : t("missing")}</p>
      )}
      <nav aria-label={t("label")} className="layer-sticky fixed inset-x-0 bottom-0 flex justify-center px-4 pb-[max(var(--spacing-4),env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-2 rounded-full border border-line bg-surface-elevated p-1 ps-4 text-fg">
          <span className="text-small font-medium">{t("badge")}</span>
          <Button asChild variant="primary" className="rounded-full">
            <Link href={`/admin/creators/${slug}`}>
              <Icon icon={icons.back} size="sm" />
              {t("back")}
            </Link>
          </Button>
        </div>
      </nav>
    </>
  );
}
