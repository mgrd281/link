import { Button, Logo } from "@linkyo/ui";
import { useEffect, useLayoutEffect } from "react";

import { fontVariables } from "@/fonts";
import type { Locale } from "@/i18n/routing";
import { errorReportsEnabled } from "@/lib/flags";

import { wayOut, type GLOBAL_COPY } from "./global-copy";

type Copy = (typeof GLOBAL_COPY)[keyof typeof GLOBAL_COPY];

/**
 * The page `app/global-error.tsx` shows when the root layout itself failed: Linkyo's logo, one
 * sentence, "try again" and the way home (a plain link: the router may be what failed); inside the
 * iPhone app the way back to the dashboard instead (`wayOut`). Loaded only then, so the UI kit it
 * draws with is not sent with every page (ADR 0008). It brings the names of the typefaces; its classes are in the
 * sheet of every page (globals.css, creator.css), and `global-error-styled.tsx` is for a page that has none.
 */
export function GlobalErrorScreen({ copy, locale, retry, app, error }: { copy: Copy; locale: Locale; retry: () => void; app: boolean; error: unknown }) {
  useLayoutEffect(() => {
    document.documentElement.className = fontVariables;
  }, []);
  useEffect(() => {
    // Only the dashboard and the team area report. Checked before the import, so no other page loads anything more.
    if (!errorReportsEnabled || !/^\/(?:(?:de|en|ar)\/)?(?:app|admin)(?:\/|$)/.test(location.pathname)) return;
    import("./client-error/report").then((module) => { module.report("root", error); }).catch(() => undefined);
  }, [error]);
  const out = wayOut(locale, app);
  return (
    <main id="main" className="grid min-h-dvh place-items-center px-4 pt-16 pb-16">
      <div className="grid w-full max-w-prose justify-items-center gap-8 text-center">
        <Logo className="h-8" />
        <div className="grid gap-3">
          <h1 className="text-h2 font-semibold text-balance">{copy.title}</h1>
          <p className="text-body text-pretty text-fg-secondary">{copy.body}</p>
        </div>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:justify-center">
          <Button variant="primary" size="cta" className="w-full sm:w-auto" onClick={retry}>
            {copy.retry}
          </Button>
          <Button asChild variant="tinted" size="cta" className="w-full sm:w-auto">
            <a href={out.href} {...(out.appHide ? { "data-app-hide": "" } : {})}>
              {out.label}
            </a>
          </Button>
        </div>
      </div>
    </main>
  );
}
