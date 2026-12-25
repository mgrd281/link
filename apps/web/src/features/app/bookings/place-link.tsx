"use client";

import { Icon } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Link } from "@/i18n/navigation";

/** The look of a dashboard link that stands on its own. */
export const PLACE_LINK_LOOK = "min-h-touch-target text-small text-fg duration-micro hover:text-link-hover focus-visible:focus-ring inline-flex items-center gap-2 justify-self-start font-semibold transition-colors";

/**
 * A dashboard link: body-coloured, bold, with an icon (ADR 0062). `external`: one of Linkyo's own pages outside the
 * dashboard, opened in a new tab, which screen readers hear (`app.newTab`).
 */
export function PlaceLink({ href, icon, onClick, external = false, children }: { href: string; icon: LucideIcon; onClick?: () => void; external?: boolean; children: ReactNode }) {
  const locale = useLocale();
  if (external)
    return (
      <a href={`/${locale}${href}`} target="_blank" rel="noopener noreferrer" className={PLACE_LINK_LOOK}>
        <Icon icon={icon} size="sm" />
        <span>
          {children}
          <NewTabNote />
        </span>
      </a>
    );
  return (
    <Link href={href} {...(onClick ? { onClick } : {})} className={PLACE_LINK_LOOK}>
      <Icon icon={icon} size="sm" />
      {children}
    </Link>
  );
}

function NewTabNote() {
  const t = useTranslations("app");
  return <span className="sr-only"> {t("newTab")}</span>;
}
