"use client";

import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { Button, Icon } from "@linkyo/ui";
import { Pencil } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { accountStore } from "@/features/account/store";
import { MediaKitPage } from "@/features/media-kit/page";
import { paperStyle } from "@/features/media-kit/paper";
import { Link } from "@/i18n/navigation";
import { kitAddress, pageUrl } from "@/lib/page-url";

import { readReturnPath } from "../own-page-screen";
import { MEDIA_KIT_HREF } from "../routes";
import { useSite } from "../site-context";

import { kitLive } from "./kit-live";
import type { KitMessages } from "./kit-messages";
import { KitMessagesContext, KitWords } from "./kit-preview";
import { useKitModeration } from "./moderation";

/**
 * The owner's full view of the media kit (`/app/preview/media-kit`, ADR 0095), modelled on "View my page": the kit
 * exactly as brands see it (`mode="public"`: no placeholders, the creator's own disclaimer), in the page's language,
 * with a working "Save as PDF" in the page's paper. Above it a small dashboard bar (black and grey, never on paper)
 * with "Done", back where the owner came from, and what this is. No Share: this address is the dashboard's.
 *
 * The kit's way back leads to the page: the public page of a real account, the owner's own view of it in the demo.
 * Real accounts print the kit's public address while brands can open it (`kitLive`: switched on, the page not
 * paused, not hidden by the team); any other kit, and the demo, print none: a PDF never carries an address that
 * leads to "not found". Until the team's answer is in, the address waits too.
 */
export function OwnerKitScreen({ kitMessages }: { kitMessages: KitMessages }) {
  const t = useTranslations("app");
  const locale = useLocale();
  const { previewPage, doc, account, site } = useSite();
  const pageLocale = previewPage.profile.locale;
  const theme = useMemo(() => resolveCreatorTheme(doc.theme, { rtlScript: pageLocale === "ar" }), [doc.theme, pageLocale]);
  const team = useKitModeration();
  const address = !accountStore.demo && team.known && kitLive(doc.profile, team.hidden) ? kitAddress(account.username) : undefined;
  const paper = useMemo(() => paperStyle(doc.theme, pageLocale, address), [doc.theme, pageLocale, address]);
  const base = accountStore.demo ? `/${locale}/app/preview` : pageUrl(account.username);
  // Read once: this screen only renders in the browser (behind AppGate's splash).
  const [backTo] = useState(readReturnPath);

  // The browser's bars and the overscroll take the kit's background, as on the page's own view.
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]') ?? document.head.appendChild(Object.assign(document.createElement("meta"), { name: "theme-color" }));
    const previous = meta.content;
    meta.content = theme.palette.bg;
    document.documentElement.style.backgroundColor = theme.palette.bg;
    return () => {
      meta.content = previous;
      document.documentElement.style.backgroundColor = "";
    };
  }, [theme.palette.bg]);

  return (
    <KitMessagesContext.Provider value={kitMessages}>
      {/* Dashboard chrome over the kit: black and grey (ADR 0062), never on paper. It scrolls away; the kit's own bar stays. */}
      <nav
        data-console="local"
        data-app-hide
        aria-label={t("mediaKit.preview.owner")}
        className="flex min-h-16 items-center gap-3 border-b border-line bg-surface ps-[max(var(--spacing-2),env(safe-area-inset-left))] pe-[max(var(--spacing-3),env(safe-area-inset-right))] text-fg print:hidden"
      >
        {/* "Done", as on iOS: back to the dashboard screen the kit was opened from. */}
        <Button asChild variant="ghost">
          <Link href={backTo}>{t("ownPage.back")}</Link>
        </Button>
        {/* Two lines at most on a phone, never cut off. */}
        <p className="line-clamp-2 min-w-0 flex-1 text-center text-small font-medium text-balance text-fg-secondary">{t("mediaKit.preview.owner")}</p>
        <Button asChild variant="primary">
          <Link href={MEDIA_KIT_HREF}>
            <Icon icon={Pencil} size="sm" />
            {t("ownPage.edit")}
          </Link>
        </Button>
      </nav>
      <KitWords locale={pageLocale}>
        <MediaKitPage page={previewPage} theme={theme} mode="public" base={base} printAddress={address} updatedAt={site.updatedAt} paper={paper} share={false} />
      </KitWords>
    </KitMessagesContext.Provider>
  );
}
