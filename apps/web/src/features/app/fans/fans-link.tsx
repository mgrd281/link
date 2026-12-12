"use client";

import { cn, Icon } from "@linkyo/ui";
import { HeartHandshake } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";

import { useFanListAvailable } from "./availability";
import { FANS_HREF } from "./href";

/**
 * The way to the Fans screen from Stats and from the sign-up block's form (ADR 0122): a link as the dashboard draws
 * one (body coloured, bold, an icon, `hover:text-link-hover`), on its own line. Shown once the fan list is available
 * (always in the demo, whose list is samples).
 */
export function FansLink({ className }: { className?: string | undefined }) {
  const t = useTranslations("app.fans");
  const available = useFanListAvailable();
  if (available !== true) return null;
  return (
    <Link
      href={FANS_HREF}
      className={cn(
        "relative inline-flex items-center gap-2 justify-self-start rounded-sm text-small font-semibold text-link transition-colors duration-micro hover:text-link-hover focus-visible:focus-ring",
        "before:absolute before:inset-x-0 before:-inset-y-3 pointer-fine:before:hidden",
        className,
      )}
    >
      <Icon icon={HeartHandshake} size="sm" className="shrink-0" />
      {t("open")}
    </Link>
  );
}
