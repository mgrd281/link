"use client";

import { isBlockActive } from "@linkyo/blocks";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { Button, cn, Icon, icons, onHoldIcon } from "@linkyo/ui";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";

import { accountStore } from "@/features/account/store";
import { useAppMode } from "@/features/app-mode/use-app-mode";
import { PosterRenderer } from "@/features/directions/poster/renderer";
import { OwnerPreview, usePrivacyNoticeOpen } from "@/features/directions/shared/privacy";
import { externalProviders } from "@/features/directions/shared/providers";
import { Link } from "@/i18n/navigation";
import { pageUrl } from "@/lib/page-url";

import { dashboardOrigin, OwnerDesktopQr } from "./desktop-qr-lazy";
import type { DesktopQrMessages } from "./desktop-qr-messages";
import { ownerDesktopQr, ownerDesktopQrPossible } from "./desktop-qr-owner";
import { useBookingMerge } from "./booking-preview";
import { useFeedMerge } from "./event-feeds/feed-context";
import { useMyModeration } from "./moderation-state";
import { PreviewStrip } from "./publishing/preview-strip";
import { previewSearch, previewViewFrom, type PreviewView } from "./publishing/preview-view";
import { usePublishing } from "./publishing/publishing-context";
import { isReturnPath, LAST_APP_PATH_KEY } from "./routes";
import { useSite } from "./site-context";
import { useBrowserColor } from "./use-browser-color";

/** The dashboard screen the page was opened from (the shell remembers it), else Start. Also "Done" of the media kit's full view. */
export function readReturnPath(): string {
  try {
    const path = window.sessionStorage.getItem(LAST_APP_PATH_KEY);
    return isReturnPath(path) ? path : "/app";
  } catch {
    return "/app";
  }
}

/**
 * "View my page": the page exactly as visitors will see it, full screen, with a small floating bar:
 * "Done" (back where you were) or edit. The browser chrome takes the page color, like the public
 * page. While the page's privacy notice is open (it sits at the bottom), the bar waits at the top, so
 * neither covers the other.
 *
 * In the iPhone app the app's own toolbar (Done, Edit, Share) stands over the page instead: the bar is
 * hidden (`data-app-hide`) and the page keeps no room for it. The bar's `data-console` stays in the
 * page: it is what hides the page's "Made with Linkyo" credit inside the dashboard (styles/base.css).
 *
 * While manual publishing is on (ADR 0098) this is the private preview: a strip under the paused note switches
 * between the saved changes and "Live", what visitors see (`usePublishing().live`). The choice lives in the
 * address (`?show=live`), so the Published toast's "Ansehen" opens Live, also while this screen is already open.
 * A switch replaces the address with `history.replaceState(null, …)`, as the Design tabs do (`jump.ts`):
 * `router.replace` would fetch the route again each time.
 *
 * On a computer the page's QR code stands where visitors see it (ADR 0101, spec §3.3): beside the page or at its end,
 * in the page's language (`qrMessages`, from the route in every language). It holds the page's or the opened project's
 * public address, unmarked, and is drawn only while that address answers visitors (`ownerDesktopQr`: not for the demo,
 * a paused page or one the team took down, and not before the team's answer is in, `useMyModeration`).
 */
export function OwnPageScreen({ qrMessages }: { qrMessages: DesktopQrMessages }) {
  const t = useTranslations("app.ownPage");
  const tVisibility = useTranslations("app.visibility");
  const app = useAppMode();
  const { previewPage, doc, account, site } = useSite();
  const publishing = usePublishing();
  const params = useSearchParams();
  const view = previewViewFrom(params.toString());
  // Live shows the page and the look visitors see; without manual publishing there is only the one page.
  const live = view === "live" ? (publishing?.live ?? null) : null;
  // Both views show the connected artists' shows merged in, as visitors see them (ADR 0104).
  const page = useBookingMerge(useFeedMerge(live?.page ?? previewPage), account.id);
  const shownTheme = live?.theme ?? doc.theme;
  const theme = useMemo(() => resolveCreatorTheme(shownTheme, { rtlScript: page.profile.locale === "ar" }), [shownTheme, page.profile.locale]);
  const noticeOpen = usePrivacyNoticeOpen(externalProviders(page.blocks.filter((block) => isBlockActive(block))).length > 0);
  // A page our team prepared is looked at now, whichever way its owner came: Home's notice has done its work.
  const prepared = site.prepared;
  useEffect(() => {
    if (prepared && !prepared.seen) accountStore.updateSite((current) => ({ ...current, prepared: { at: prepared.at, seen: true } }));
  }, [prepared]);
  // Whoever looks at the page goes on to the public one, or sends its address: what was just changed is told now.
  useEffect(() => void accountStore.refreshPublic(), []);
  // The bar waits at the top while the privacy notice is open: it is measured then, so the notes above the page
  // and a control reached by Tab stay clear of it (WCAG 2.4.11).
  const barTop = noticeOpen && !app;
  const bar = useRef<HTMLElement>(null);
  // Read once: this screen only renders in the browser (behind AppGate's splash).
  const [backTo] = useState(readReturnPath);
  // The page has no addresses of its own here: a project opens in place, its "Back" returns.
  const [opened, setOpened] = useState<string | null>(null);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [opened]);
  const show = (next: PreviewView) => {
    // A project open in one version may not exist in the other: both start from the page itself.
    setOpened(null);
    window.history.replaceState(null, "", `${window.location.pathname}${previewSearch(next)}`);
  };

  // The bar's height while it stands at the top, as `--owner-bar-h` on the document: the notes' wrapper keeps that
  // much room above them, and the document scrolls a focused control below it.
  useEffect(() => {
    const element = bar.current;
    if (!barTop || !element) return;
    const root = document.documentElement;
    const measure = () => root.style.setProperty("--owner-bar-h", `${element.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    root.style.setProperty("scroll-padding-top", "calc(var(--owner-bar-h) + var(--spacing-2))");
    return () => {
      observer.disconnect();
      root.style.removeProperty("--owner-bar-h");
      root.style.removeProperty("scroll-padding-top");
    };
  }, [barTop]);

  // The browser's bars and the overscroll take the page's background.
  useBrowserColor(theme.palette.bg);

  const paused = doc.profile.visibility?.paused === true;
  // The team's answer only matters while the box can show; until then nothing is asked (ADR 0101).
  const moderation = useMyModeration({ enabled: ownerDesktopQrPossible({ demo: accountStore.demo, profile: doc.profile }) });
  // The page's QR code on computers: the working copy's live settings (paused, switched off) decide whether it shows,
  // the page shown here what it holds. With manual publishing, an opened project must also be on the page visitors see.
  const qr = ownerDesktopQr({
    demo: accountStore.demo,
    origin: dashboardOrigin(),
    username: account.username,
    profile: doc.profile,
    shown: page,
    published: publishing?.live?.page ?? null,
    layout: theme.layout,
    opened,
    moderation,
    now: new Date(),
  });
  return (
    <>
      {paused || publishing?.manual ? (
        // While the bar waits at the top, the band it stands on is part of this chrome (black and grey).
        <div data-console="local" className={cn(barTop && "bg-surface pt-(--owner-bar-h)")}>
          {/* Paused (Settings › Sichtbarkeit): the owner still sees the page here, and is told visitors do not. */}
          {paused ? (
            <div data-console="local" data-paused-note className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-line bg-surface px-4 py-2 text-small text-fg">
              <span className="inline-flex items-center gap-2">
                <Icon icon={onHoldIcon} size="sm" className="shrink-0" />
                {tVisibility("ownPagePaused")}
              </span>
              <Link href="/app/settings/visibility" className="relative inline-flex items-center gap-1 rounded-sm font-semibold text-link transition-colors duration-micro before:absolute before:inset-x-0 before:-inset-y-3 hover:text-link-hover focus-visible:focus-ring pointer-fine:before:hidden">
                {tVisibility("title")}
                <Icon icon={icons.next} size="sm" className="shrink-0" />
              </Link>
            </div>
          ) : null}
          {/* Manual publishing: the saved changes or what visitors see (ADR 0098). */}
          <PreviewStrip view={view} onViewChange={show} />
        </div>
      ) : null}
      <OwnerPreview bar={!app} background={theme.palette.bg}>
        {/* The page's share button shares its public address, not this screen's (share-island.tsx). */}
        <div data-share-url={pageUrl(account.username)} className="contents">
          {/* "Made with Linkyo" as the owner switched it (ADR 0121; a live setting, so in both views): only Pro can switch it off. */}
          <PosterRenderer
            page={page}
            theme={theme}
            credit={doc.profile.visibility?.credit !== false}
            openProject={opened ? { id: opened, onBack: () => setOpened(null) } : undefined}
            onOpenProject={setOpened}
          />
        </div>
        {/* After the page, as on the public page, and before the owner bar's spacer (OwnerPreview's last child), so the
            band at a page's end is never under the bar. Its own landmark (an aside), in the page's colours. */}
        {qr ? <OwnerDesktopQr value={qr.value} fit={qr.fit} config={shownTheme} theme={theme} pageLocale={qr.pageLocale} qrMessages={qrMessages} /> : null}
      </OwnerPreview>
      {/* The bar is dashboard chrome (black and grey); the creator's page under it keeps its own colours (ADR 0062). */}
      <nav
        ref={bar}
        data-console="local"
        data-app-hide
        aria-label={t("label")}
        className={cn(
          // A full-width strip, so taps beside the bar reach the page under it; only the bar takes them.
          "pointer-events-none layer-sticky fixed inset-x-0 flex justify-center px-4",
          noticeOpen ? "top-0 pt-[max(var(--spacing-4),env(safe-area-inset-top))]" : "bottom-0 pb-[max(var(--spacing-4),env(safe-area-inset-bottom))]",
        )}
      >
        <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-line bg-surface-elevated p-1 text-fg">
          {/* "Done", as on iOS: back to the dashboard screen the page was opened from. */}
          <Button asChild variant="ghost" className="rounded-full">
            <Link href={backTo}>{t("back")}</Link>
          </Button>
          <Button asChild variant="primary" className="rounded-full">
            <Link href="/app/editor">
              <Icon icon={icons.edit} size="sm" />
              {t("edit")}
            </Link>
          </Button>
        </div>
      </nav>
    </>
  );
}
