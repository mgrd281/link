import type { Page } from "@linkyo/blocks";
import { cn, downIcon, Icon } from "@linkyo/ui";
import type { ReactNode } from "react";

import { pressable } from "@/features/directions/poster/styles";

import studio from "./chili.module.css";

export const studioPrefix = "studio-";

const priceLabel = { de: "Preise", en: "Prices", ar: "الأسعار" };

export function ChiliPriceShortcut({ page }: { page: Page }) {
  if (!page.blocks.some((block) => block.id === "treatments" && block.visible)) return null;
  return (
    <a data-price-shortcut href={`#${studioPrefix}treatments`} className={cn(studio.priceShortcut, pressable)}>
      {priceLabel[page.profile.locale]}
      <Icon icon={downIcon} size="sm" />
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
