import type { Page } from "@linkyo/blocks";
import type { ReactNode } from "react";

import studio from "./chili.module.css";

export const studioPrefix = "studio-";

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
