"use client";

import { cn } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";

import { Link, usePathname } from "@/i18n/navigation";
import { internalPath, sitePath } from "@/i18n/pathnames";
import { routing } from "@/i18n/routing";

const names: Record<string, string> = { de: "DE", en: "EN", ar: "AR" };
const fullNames: Record<string, string> = { de: "Deutsch", en: "English", ar: "العربية" };

/**
 * The language, as a segmented control. "compact" (the header): DE · EN · AR; "touch" (the footer): the same, 44 px for a
 * finger (the header of /design has no room for that at 320 px). "full" (the phone menu): as wide as its place, each
 * language in its own name.
 */
export function LocaleSwitch({ variant = "compact" }: { variant?: "compact" | "touch" | "full" }) {
  const locale = useLocale();
  // The page's name, whatever its address is in this language ("/help" and "/hilfe" are one page).
  const pathname = internalPath(locale, usePathname());
  const t = useTranslations("common");
  const full = variant === "full";
  return (
    <nav
      aria-label={t("language")}
      className={cn(
        "items-stretch bg-canvas-muted",
        full ? "grid h-control-lg grid-cols-3 gap-1 rounded-full p-1" : cn("inline-flex h-control-sm gap-0.5 rounded-md p-0.5", variant === "touch" && "pointer-coarse:h-control-lg"),
      )}
    >
      {routing.locales.map((code) => (
        <Link
          key={code}
          href={sitePath(code, pathname)}
          locale={code}
          // Nobody changes the language ahead of time: nothing is fetched for it (ADR 0137).
          prefetch={false}
          lang={code}
          hrefLang={code}
          aria-current={code === locale ? "true" : undefined}
          className={cn(
            "inline-flex items-center justify-center border border-transparent font-medium text-fg-secondary",
            "transition-colors duration-micro hover:text-fg focus-visible:focus-ring",
            full ? "rounded-full px-3 text-small" : cn("min-w-8 rounded-sm px-2 text-caption", variant === "touch" && "pointer-coarse:min-w-touch-target"),
            code === locale && "border-line bg-surface-elevated text-fg",
            // Arabic's own name on a German or English page: the system's Arabic face, so the page downloads no Arabic file.
            full && code === "ar" && "font-arabic-island",
          )}
        >
          {full ? (
            fullNames[code]
          ) : (
            <>
              {names[code]}
              <span className={cn("sr-only", code === "ar" && "font-arabic-island")}> – {fullNames[code]}</span>
            </>
          )}
        </Link>
      ))}
    </nav>
  );
}
