import { useTranslations } from "next-intl";

import { platformName } from "@/features/directions/shared/creator-kit";

import type { InviteItem } from "./view";

/**
 * A prepared kit's one quiet line for the person it was prepared for (ADR 0095, preview mode only): what they still
 * add once they take the page over ("○ Subscribers on YouTube  ○ Audience facts  ○ Services and rates"). Brands
 * see a complete kit without gaps; nothing is marked missing inline. Never on paper.
 */
export function KitInvite({ items }: { items: readonly InviteItem[] }) {
  const t = useTranslations("mediaKit");
  if (items.length === 0) return null;
  return (
    <div data-kit-invite className="grid gap-2 rounded-creator-card border border-creator-line p-5 @prose:p-6 print:hidden">
      <p className="text-title font-semibold">{t("fill.invite.title")}</p>
      {/* Each item has its own mark, an open ring (still to do), so a wrapped line never starts with a separator. */}
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-small text-creator-fg-muted">
        {items.map((item, index) => (
          <li key={item.kind === "number" ? `${item.platform}-${item.metric}-${String(index)}` : item.words} className="flex min-w-0 items-start gap-2">
            <span aria-hidden className="flex h-lh shrink-0 items-center">
              <span className="block size-2 rounded-full border border-current" />
            </span>
            <span className="min-w-0">{item.kind === "number" ? t("fill.invite.number", { metric: t(`metricName.${item.metric}`), platform: platformName(item.platform) }) : t(item.words)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
