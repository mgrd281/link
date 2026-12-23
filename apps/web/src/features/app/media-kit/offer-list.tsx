"use client";

import { CURRENCIES, MEDIA_KIT_LIMITS, VAT_NOTES } from "@linkyo/blocks/rules";
import { Coins, Plus, Receipt, Tag } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { price } from "@/features/media-kit/format";
import type { Locale } from "@/i18n/routing";

import { ListGroup, ListRow, PickerRow } from "../list";
import { NAV_ANCHORS } from "../routes";

import { Tile } from "../tile";
import { isolated, KitItemRow, useKitEntries } from "./kit-list";
import type { OfferEditing } from "./offer-sheet";
import { useKitChange } from "./status-panel";

type Currency = (typeof CURRENCIES)[number];
type VatNote = (typeof VAT_NOTES)[number];

const VAT_WORDS = { plus: "vatPlus", incl: "vatIncl", none: "vatNone" } as const satisfies Record<VatNote, string>;

/** "Euro (EUR)" in the dashboard's language. */
function currencyName(currency: Currency, locale: Locale): string {
  try {
    const name = new Intl.DisplayNames(locale, { type: "currency" }).of(currency);
    return name ? `${name} (${currency})` : currency;
  } catch {
    return currency;
  }
}

/**
 * Services (ADR 0095): a row per service with its rate ("from €1,200" or "On request"), in the creator's order (the
 * ⋯ menu moves and removes), and a new one. Once a service has a price, the currency and how VAT is noted follow
 * (the kit prints its VAT line only then); the footer says the prices read as guide prices.
 */
export function OfferList({ onEdit }: { onEdit: (editing: OfferEditing) => void }) {
  const t = useTranslations("app.mediaKit");
  const tApp = useTranslations("app");
  const locale = useLocale() as Locale;
  const { kit, change } = useKitChange();
  const { entries, move, remove } = useKitEntries("offers");
  const currency = kit.currency ?? "EUR";
  const priced = entries.some((offer) => offer.from !== undefined);

  return (
    <ListGroup title={t("sections.offer")} titleId={NAV_ANCHORS.kitOffer} footer={t("offer.footer")}>
      {entries.length === 0 ? <li className="px-4 py-3 text-small font-regular text-fg-secondary">{t("offer.empty")}</li> : null}
      {entries.map((offer, index) => (
        <KitItemRow
          key={offer.id}
          data={`offer-${offer.id}`}
          leading={<Tile icon={Tag} />}
          title={<bdi dir="auto">{offer.title}</bdi>}
          subtitle={offer.detail === undefined ? undefined : <bdi dir="auto">{offer.detail}</bdi>}
          value={
            offer.from === undefined ? (
              t("offer.onRequest")
            ) : (
              // The price runs left to right inside the sentence ("ابتداءً من €1,200").
              <span className="font-semibold text-fg tabular-nums">{t("offer.fromPrice", { price: isolated(price(offer.from, currency, locale)) })}</span>
            )
          }
          menuLabel={tApp("editor.more", { title: offer.title })}
          removeLabel={t("offer.remove")}
          first={index === 0}
          last={index === entries.length - 1}
          onEdit={() => onEdit({ kind: "edit", id: offer.id })}
          onMove={(delta) => move(index, delta, offer.title)}
          onRemove={() => remove(offer, t("offer.removed", { name: isolated(offer.title) }))}
        />
      ))}
      {entries.length < MEDIA_KIT_LIMITS.offers ? <ListRow icon={Plus} title={t("offer.add")} onClick={() => onEdit({ kind: "create" })} accessory="none" /> : null}
      {priced ? (
        <>
          <PickerRow<Currency>
            icon={Coins}
            label={t("offer.currency")}
            value={currency}
            options={CURRENCIES.map((code) => ({ value: code, label: currencyName(code, locale) }))}
            onValue={(next) => change({ currency: next })}
          />
          <PickerRow<VatNote>
            icon={Receipt}
            label={t("offer.vat")}
            value={kit.vat ?? "plus"}
            options={VAT_NOTES.map((note) => ({ value: note, label: t(`offer.${VAT_WORDS[note]}`) }))}
            onValue={(next) => change({ vat: next })}
          />
        </>
      ) : null}
    </ListGroup>
  );
}
