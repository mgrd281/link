import { creatorTokens } from "@linkyo/tokens";
import { PAIRING_IDS, type ResolvedCreatorTheme } from "@linkyo/tokens/creator";
import type { CSSProperties } from "react";

import { nameEms } from "@/features/directions/poster/hero";
import { displayStyle } from "@/features/directions/poster/styles";
import { ltrIslands } from "@/features/directions/shared/ltr-islands";

/**
 * The page's own headline numbers on the kit's cover (ADR 0095): `profile.stats` exactly as the creator wrote
 * them, at most three, the value above its label, divided by hairlines (logical, so they mirror in Arabic).
 * Never links: a total has no single place to check it. Each account's own number, with its link, is in Reach.
 *
 * On a phone the three values share one line whatever their language ("161,9 Tsd. · 2,5 Mio. · 780 Tsd." is twice
 * as long as "161.9K · 2.5M · 780K"): each column is as wide as its value, and the values are set as large as the
 * line allows (estimated per character like the name, `nameEms`), at most `h2`, at least `body`. From
 * layout.prose they stand at their natural width, `h2`, and `h1` on the wide canvas.
 */
export function Headline({ items, theme, rtl }: { items: readonly { value: string; label: string }[]; theme: ResolvedCreatorTheme; rtl: boolean }) {
  if (items.length === 0) return null;
  const pairing = PAIRING_IDS.find((id) => creatorTokens.pairings[id] === theme.pairing) ?? "classic";
  const ems = items.reduce((sum, item) => sum + nameEms(item.value, pairing, rtl), 0);
  // The line less the gutters and the room either side of each divider.
  const room = `min(100cqi, var(--container-creator)) - 2 * var(--spacing-creator-gutter) - ${String(2 * (items.length - 1))} * var(--spacing-4)`;
  const fit = { "--figure-fit": `calc((${room}) / ${ems.toFixed(2)})` } as CSSProperties;
  return (
    <dl style={fit} className="grid w-full grid-flow-col divide-x divide-creator-line @prose:w-auto @prose:auto-cols-max">
      {items.map((item) => (
        <div key={`${item.value}-${item.label}`} className="flex min-w-0 flex-col-reverse justify-end gap-1 px-4 first:ps-0 last:pe-0 @prose:px-6">
          <dt className="text-caption text-balance text-creator-fg-muted">{ltrIslands(item.label)}</dt>
          <dd
            data-kit-figure
            className="font-creator-display text-[length:clamp(var(--text-body),var(--figure-fit),var(--text-h2))] leading-none whitespace-nowrap @prose:text-h2 @work:text-h1 print:text-h3"
            style={displayStyle}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
