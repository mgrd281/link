import { cn, LogoGlyph } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { ClaimForm } from "./claim-form";
import { container } from "./section";

/**
 * The last word, in the brand color: a Linkyo Teal card with the Linkyo y as a large, quiet mark
 * in its corner, the promise, and the address field. `wide` on the home page; the site pages keep their column.
 */
export function FinalCta({ wide = false }: { wide?: boolean }) {
  const t = useTranslations("marketing");
  return (
    <section id="start" aria-labelledby="final-title" className={cn(container(wide), "scroll-mt-24")}>
      <div className="mk-reveal relative isolate grid justify-items-center gap-6 overflow-hidden rounded-xl bg-primary px-5 py-16 text-center text-primary-fg md:px-10 md:py-24">
        {/* The Linkyo y, large and tone on tone, leaning out of the top corner. Painted first and the words
            positioned after it, so it stays behind them. */}
        <LogoGlyph className="pointer-events-none absolute -end-12 -top-12 h-auto w-2/5 rotate-12 text-primary-hover md:-end-16 md:-top-20 md:w-1/4 rtl:-rotate-12" />
        <h2 id="final-title" className="relative text-h1 tracking-tight text-balance md:text-display">
          {t("final.title")}
        </h2>
        <p className="relative max-w-prose text-body-lg text-pretty">{t("final.lead")}</p>
        <ClaimForm id="final-claim" tone="brand" className="relative w-full max-w-prose text-start" />
      </div>
    </section>
  );
}
