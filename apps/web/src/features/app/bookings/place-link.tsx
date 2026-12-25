"use client";

import { Icon } from "@linkyo/ui";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Link } from "@/i18n/navigation";

/** A dashboard link: body-coloured, bold, with an icon (ADR 0062). */
export function PlaceLink({ href, icon, onClick, children }: { href: string; icon: LucideIcon; onClick?: () => void; children: ReactNode }) {
  return (
    <Link
      href={href}
      {...(onClick ? { onClick } : {})}
      className="min-h-touch-target text-small text-fg duration-micro hover:text-link-hover focus-visible:focus-ring inline-flex items-center gap-2 justify-self-start font-semibold transition-colors"
    >
      <Icon icon={icon} size="sm" />
      {children}
    </Link>
  );
}
