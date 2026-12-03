import type { Locale } from "@/i18n/routing";
import { desktopQrBase } from "@/lib/page-url";

/*
 * What the dashboard's QR codes of the owner's page hold (ADR 0101, spec §2.6). Pure on purpose: the screens pass the
 * origin they run at (`location.origin`), so the rules are tested without a browser. No code here is ever marked
 * `?src=qr`: the owner's own test scans must not add "QR-Code" visits to the page's statistics.
 */

/**
 * The code in Settings › Sichtbarkeit's preview. A real account: the page's own address (`desktopQrBase`, the
 * canonical one once the creator domain is configured, else this deployment's), unmarked. A demo account has no
 * public page and a demo build serves no `/<username>`, so its code leads to Linkyo's start page in the dashboard's
 * language: a scan never ends on "not found".
 */
export function previewQrValue({ demo, origin, username, dashboardLocale }: { demo: boolean; origin: string; username: string; dashboardLocale: Locale }): string {
  return demo ? `${origin}/${dashboardLocale}` : desktopQrBase(origin, username);
}
