import { cn } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { pageSide } from "@/features/directions/poster/styles";

import { price, type KitLocale } from "./format";
import { ISLAND_MARK, islandIn } from "./island";
import type { OfferView } from "./view";

/**
 * Services (ADR 0095): what the creator offers brands, three across from layout.work. Where any service has a
 * price, each says "from {price}" or "Rate on request", and one caption follows the list: the VAT note and that the
 * prices are guide prices. Where none has, no price line and no caption (the section's meta says "Rates on request").
 */
export function KitOffer({ offer, locale }: { offer: OfferView; locale: KitLocale }) {
  const t = useTranslations("mediaKit");
  return (
    <div className="grid min-w-0 gap-4">
      <ul className="grid min-w-0 gap-x-6 @prose:grid-cols-2 @work:grid-cols-3 print:grid-cols-3">
        {offer.items.map((item) => (
          <li key={item.id} className="grid min-w-0 content-start gap-2 border-t border-creator-line py-4 print:break-inside-avoid print:py-3">
            <span dir="auto" className={cn(pageSide, "text-title leading-snug font-semibold break-words")}>
              {item.title}
            </span>
            {item.detail ? (
              <span dir="auto" className={cn(pageSide, "text-small text-creator-fg-muted print:text-caption")}>
                {item.detail}
              </span>
            ) : null}
            {item.rate?.kind === "from" ? (
              // The price runs left to right inside the page's sentence ("ابتداءً من €1,200").
              <span className="text-body font-semibold tabular-nums">{islandIn(t("offer.from", { price: ISLAND_MARK }), <bdi dir="ltr">{price(item.rate.amount, offer.currency, locale)}</bdi>)}</span>
            ) : item.rate?.kind === "onRequest" ? (
              <span className="text-body font-semibold text-creator-fg-muted">{t("offer.onRequest")}</span>
            ) : null}
          </li>
        ))}
      </ul>
      {offer.caption ? <p className="text-caption text-creator-fg-muted">{`${t(offer.caption.vat)} ${t("offer.guide")}`}</p> : null}
    </div>
  );
}
