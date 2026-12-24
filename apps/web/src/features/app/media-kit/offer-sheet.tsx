"use client";

import { MEDIA_KIT_LIMITS, type CURRENCIES } from "@linkyo/blocks/rules";
import { Segmented } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { price } from "@/features/media-kit/format";
import type { Locale } from "@/i18n/routing";

import { TextAreaInput, TextInput } from "../form";
import { useSite } from "../site-context";
import type { FieldErrors } from "../page-rules";

import { PageWords } from "./kit-preview";
import { isolated, newKitId, useKitEntries, withEntry } from "./kit-list";
import { pagePart } from "./kit-words";
import { KitSheet, SEGMENTS_FILL, useKitDraft } from "./kit-sheet";
import { parseAmount } from "./parse-count";
import { useFocusFirstError, useKitErrorText } from "./kit-errors";
import { emptyOfferDraft, offerDraft, offerFromDraft, type OfferDraft } from "./validate-kit";

/** Which service a sheet edits: a new one, or one of the kit's by id. */
export type OfferEditing = { kind: "create" } | { kind: "edit"; id: string };

/** "€", "$", "£", "CHF": the sign a price is written with in the dashboard's language, beside the amount. */
export function currencySign(currency: (typeof CURRENCIES)[number], locale: Locale): string {
  return new Intl.NumberFormat(locale === "ar" ? "ar-u-nu-latn" : locale, { style: "currency", currency }).formatToParts(0).find((part) => part.type === "currency")?.value ?? currency;
}

/**
 * A service's sheet (ADR 0095): its title, a short description, and its rate: on request, or "from" an amount in
 * the kit's currency, shown back as the kit will write it in the page's language ("ab 1.200 €"). A rate on request
 * stores no amount. The kit beside it shows the draft live; saving is one undo step.
 */
export function OfferSheet({ editing, onDone }: { editing: OfferEditing; onDone: () => void }) {
  const t = useTranslations("app.mediaKit.offer");
  const locale = useLocale() as Locale;
  const errorText = useKitErrorText();
  const { doc } = useSite();
  const { entries, save, remove } = useKitEntries("offers");
  const currency = doc.profile.mediaKit?.currency ?? "EUR";
  const source = editing.kind === "edit" ? entries.find((offer) => offer.id === editing.id) : undefined;
  const [draft, setDraft] = useState<OfferDraft>(() => (source ? offerDraft(source) : emptyOfferDraft(newKitId("offer"))));
  const [initial] = useState(draft);
  const [tries, setTries] = useState(0);
  useFocusFirstError(tries);
  const result = useMemo(() => offerFromDraft(draft), [draft]);
  const errors: FieldErrors = tries > 0 ? (result.errors ?? {}) : {};
  const set = (patch: Partial<OfferDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const shown = result.offer;
  useKitDraft(shown ? { offers: withEntry(entries, shown) } : null);

  const onSave = () => {
    if (!result.offer) {
      setTries((count) => count + 1);
      return;
    }
    save(result.offer);
    onDone();
  };
  // The amount as the kit will show it, as soon as it reads as one (the title may still be missing).
  const amount = draft.rate === "from" ? (parseAmount(draft.amount) ?? undefined) : undefined;

  return (
    <KitSheet
      title={source ? t("editTitle") : t("addTitle")}
      form="offer"
      dirty={JSON.stringify(draft) !== JSON.stringify(initial)}
      errorCount={Object.keys(errors).length}
      onSave={onSave}
      onDone={onDone}
      remove={
        source
          ? {
              label: t("remove"),
              onRemove: () => {
                onDone();
                remove(source, t("removed", { name: isolated(source.title) }));
              },
            }
          : undefined
      }
    >
      <TextInput label={t("title")} hint={t("titleHint")} value={draft.title} onValue={(title) => set({ title })} maxLength={MEDIA_KIT_LIMITS.offerTitle} error={errorText(errors.title)} />
      <TextAreaInput label={t("detail")} value={draft.detail} onValue={(detail) => set({ detail })} max={MEDIA_KIT_LIMITS.offerDetail} rows={2} error={errorText(errors.detail)} />
      <div className="grid grid-cols-1 gap-2">
        {/* The words as the eye reads them; the segmented control carries them as its own name. */}
        <p aria-hidden className="text-small text-fg">
          {t("rate")}
        </p>
        <Segmented
          label={t("rate")}
          value={draft.rate}
          onValueChange={(rate) => set({ rate })}
          options={[
            { value: "onRequest", label: t("onRequest") },
            { value: "from", label: t("from") },
          ]}
          className={SEGMENTS_FILL}
        />
      </div>
      {draft.rate === "from" ? (
        <PageWords>
          {(words) => (
            <TextInput
              label={t("amount")}
              // How the kit will write it, in the page's own language and marked with it: "ab 1.200 €" on a German page.
              // A note, not the live message: read with the field, not on every keystroke.
              note={amount === undefined ? undefined : t.rich("amountHint", { price: words("offer.from", { price: price(amount, currency, doc.profile.locale) }), page: pagePart(doc.profile.locale) })}
              value={draft.amount}
              onValue={(typed) => set({ amount: typed })}
              leading={currencySign(currency, locale)}
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="done"
              ltr
              error={errorText(errors.from)}
            />
          )}
        </PageWords>
      ) : null}
    </KitSheet>
  );
}
