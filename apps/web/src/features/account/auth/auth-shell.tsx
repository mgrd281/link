import { Logo } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { LegalLinks } from "@/features/legal/legal-links";
import { IntentLink } from "@/features/marketing/intent-link";

import { AuthWall } from "./auth-wall";

/**
 * Sign-up and sign-in share one frame: the logo, the form on white, and on wide screens a tilted
 * wall of example pages, so people see what they are about to make. Nothing else but the legal pages
 * at the foot: language and light/dark live on the homepage (the language comes along in the address).
 * Inside Linkyo's iPhone app (app mode, `data-app-hide`) neither the logo's link to the homepage and
 * its prices nor the legal foot with its contract links shows: the app signs in natively and comes
 * here only for a moment, when the web view's session has ended.
 */
export function AuthShell({ children }: { children: ReactNode }) {
  const t = useTranslations("auth");
  return (
    <div className="grid min-h-dvh grid-cols-1 bg-canvas lg:grid-cols-2">
      <div className="flex min-w-0 flex-col px-5 pt-5 pb-6 md:px-12 lg:px-16">
        <header className="flex items-center">
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:rounded-sm focus:bg-surface-elevated focus:px-3 focus:py-2 focus:focus-ring"
          >
            {t("skip")}
          </a>
          <IntentLink href="/" data-app-hide className="rounded-xs focus-visible:focus-ring" aria-label={t("home")}>
            <Logo className="h-8" title="Linkyo" />
          </IntentLink>
        </header>
        <main id="main" className="grid flex-1 place-items-center py-12">
          <div className="grid w-full max-w-creator grid-cols-1 gap-6">{children}</div>
        </main>
        {/* The legal pages, as at the foot of the website (named, or links once the company details are in). */}
        <footer data-app-hide className="text-small text-fg-secondary md:text-caption">
          <LegalLinks />
        </footer>
      </div>
      <AuthWall />
    </div>
  );
}
