import type { Page } from "@linkyo/blocks";
import { cn, Icon } from "@linkyo/ui";
import { ArrowDown } from "lucide-react";
import type { ReactNode } from "react";

import { pressable } from "@/features/directions/poster/styles";

import studio from "./chili.module.css";

export const studioPrefix = "studio-";

const priceLabel = { de: "Preise", en: "Prices", ar: "الأسعار" };

/** Reuse the localised starting price from the desktop figures, including currency and direction. */
export function ChiliPriceShortcut({ page }: { page: Page }) {
  const from = page.profile.stats?.[0]?.value;
  if (!from || !page.blocks.some((block) => block.id === "treatments" && block.visible)) return null;
  return (
    <a data-price-shortcut href={`#${studioPrefix}treatments`} className={cn(studio.priceShortcut, pressable)}>
      <bdi>{from}</bdi>
      <span>
        {priceLabel[page.profile.locale]}
        <Icon icon={ArrowDown} size="xs" />
      </span>
    </a>
  );
}

/** The canvas has room for direct links to the three sections. Use the same titles in every locale. */
export function ChiliHeader({ page, children }: { page: Page; children: ReactNode }) {
  return (
    <div className={studio.masthead}>
      <span className={studio.brand} dir="ltr" aria-hidden="true">
        {page.profile.displayName}
      </span>
      <nav className={studio.menu} aria-label={page.profile.displayName}>
        {page.blocks.map((block) =>
          block.visible && (block.type === "header" || block.type === "about") && block.title ? (
            <a key={block.id} href={`#${studioPrefix}${block.id}`} className="focus-visible:focus-ring">
              {block.title}
            </a>
          ) : null,
        )}
      </nav>
      {children}
    </div>
  );
}
