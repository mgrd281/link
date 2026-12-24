"use client";

import { usePathname } from "next/navigation";
import { lazy, Suspense, useState } from "react";

import { useAppMode, useKeepAppSignal } from "@/features/app-mode/use-app-mode";
import { GLOBAL_COPY, localeOfPath, wayOut } from "@/features/errors/global-copy";
import { isRtl, type Locale } from "@/i18n/routing";

type Copy = (typeof GLOBAL_COPY)[keyof typeof GLOBAL_COPY];

/**
 * The same words and ways out without the UI kit: what shows while the full screen loads, and for
 * good when it cannot load (offline, or the failure was a missing file).
 */
function PlainScreen({ copy, locale, retry, app }: { copy: Copy; locale: Locale; retry: () => void; app: boolean; error?: unknown }) {
  const out = wayOut(locale, app);
  return (
    <main id="main" className="grid min-h-dvh place-items-center px-4 pt-16 pb-16">
      <div className="grid w-full max-w-prose justify-items-center gap-8 text-center">
        <div className="grid gap-3">
          <h1 className="text-h2 font-semibold text-balance">{copy.title}</h1>
          <p className="text-body text-pretty text-fg-secondary">{copy.body}</p>
        </div>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:justify-center">
          <button type="button" onClick={retry} className="min-h-touch-target rounded-full px-4 font-semibold text-link hover:text-fg focus-visible:focus-ring">
            {copy.retry}
          </button>
          <a
            href={out.href}
            data-app-hide={out.appHide ? "" : undefined}
            className="inline-flex items-center justify-center min-h-touch-target rounded-full px-4 font-semibold text-link hover:text-fg focus-visible:focus-ring"
          >
            {out.label}
          </a>
        </div>
      </div>
    </main>
  );
}

// Linkyo's screen (logo and buttons) loads only once the root layout has failed, with the style sheet and the
// typefaces: neither they nor the UI kit it draws with are sent with every page (ADR 0008; a creator page asks for no
// other sheet than its own). If it cannot load, the plain screen stays.
const Screen = lazy(() =>
  import("@/features/errors/global-error-screen").then(
    (module) => ({ default: module.GlobalErrorScreen }),
    () => ({ default: PlainScreen }),
  ),
);

/** What the failed layout wrote on <html> (the typefaces' names), read while it still stands. Empty: it failed on the server. */
const oldFaces = () => (typeof document === "undefined" ? undefined : document.documentElement.className);

/**
 * The root layout itself failed: this replaces the whole document, so it brings its own <html> in
 * the address's language. Linkyo's logo, one sentence, "try again" and the way home (a plain link: the
 * router may be what failed). A page that was drawn keeps its style sheet and its typefaces, so the
 * plain screen stands at once; one that failed on the server has neither and waits for the full screen,
 * which brings them. Inside Linkyo's iPhone app (ADR 0087) the new <html> has lost the app's `data-app`:
 * it is put back before the browser paints, and the only way out is back to the dashboard (or "try
 * again"), never the website. This file comes with every page, so both screens take one props object:
 * the error costs the creator pages nothing (their ratchet, ADR 0110 §24).
 */
export default function GlobalError(props: { error: unknown; retry: () => void }) {
  const locale = localeOfPath(usePathname());
  const copy = GLOBAL_COPY[locale];
  useKeepAppSignal();
  const [faces] = useState(oldFaces);
  const screen = { copy, locale, app: useAppMode(), ...props };
  return (
    <html lang={locale} dir={isRtl(locale) ? "rtl" : "ltr"} className={faces}>
      <body className="min-h-dvh bg-canvas text-fg">
        <title>{copy.title}</title>
        <Suspense fallback={faces === "" ? null : <PlainScreen {...screen} />}>
          <Screen {...screen} />
        </Suspense>
      </body>
    </html>
  );
}
