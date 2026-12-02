"use client";

import { AGE_BANDS, MEDIA_KIT_PLATFORMS, type MediaKitPlatform } from "@linkyo/blocks/rules";
import { Button, Icon, IconButton } from "@linkyo/ui";
import { CircleAlert, Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState, type ReactNode } from "react";

import { berlinDay } from "@/features/analytics/days";
import { platformName } from "@/features/directions/shared/platforms";
import { COUNTRY_CODES } from "@/features/media-kit/countries";
import { ageBand, countryName } from "@/features/media-kit/format";
import type { Locale } from "@/i18n/routing";

import { SelectField, TextInput } from "../form";
import type { FieldErrors } from "../validate";

import { KitSheet, useKitDraft } from "./kit-sheet";
import { useFocusFirstError, useKitErrorText } from "./reach-sheet";
import { useKitChange } from "./status-panel";
import { audienceDraft, audienceFromDraft, type AudienceDraft } from "./validate-kit";

const MAX_COUNTRIES = 5;

/** A group's own problem (its shares add up to more than 100 %), said under its fields. */
function GroupError({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-small text-danger-strong">
      <Icon icon={CircleAlert} size="sm" className="mt-0.5 shrink-0" />
      {children}
    </p>
  );
}

/** A titled part of the sheet: a fieldset with its legend as a small heading, and an optional line under it. */
function Part({ title, hint, error, children }: { title: string; hint?: string; error?: string | undefined; children: ReactNode }) {
  return (
    <fieldset className="grid min-w-0 grid-cols-1 gap-4 border-t border-line pt-6">
      <legend className="float-start grid w-full gap-1">
        <span className="text-body font-semibold">{title}</span>
        {hint ? <span className="text-small font-regular text-fg-secondary">{hint}</span> : null}
      </legend>
      {children}
      {/* A polite live region from the start, so a sum that goes over is read out when it appears. */}
      <div aria-live="polite" className="empty:hidden">
        {error ? <GroupError>{error}</GroupError> : null}
      </div>
    </fieldset>
  );
}

/**
 * The audience facts' sheet (ADR 0095): where the figures come from and the day they are from, the top countries
 * (five at most), the age groups, women and men, and the engagement rate, each a share in percent as the platform's
 * statistics show it ("42,5 %" is read too). A group's shares may add up to 100 % at most. The kit beside it shows
 * the bars as they will look; saving is one undo step. A new audience starts with today's date and the platform of
 * the kit's first account.
 */
export function AudienceSheet({ onDone }: { onDone: () => void }) {
  const t = useTranslations("app.mediaKit.audience");
  const tForm = useTranslations("app.form");
  const locale = useLocale() as Locale;
  const errorText = useKitErrorText();
  const { kit, change } = useKitChange();
  const exists = kit.audience !== undefined;
  const [draft, setDraft] = useState<AudienceDraft>(() => audienceDraft(kit.audience, { platform: kit.reach?.[0]?.platform, today: berlinDay() }));
  const [initial] = useState(draft);
  const [tries, setTries] = useState(0);
  useFocusFirstError(tries);
  const result = useMemo(() => audienceFromDraft(draft), [draft]);
  const errors: FieldErrors = tries > 0 ? (result.errors ?? {}) : {};
  const set = (patch: Partial<AudienceDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const setCountry = (index: number, patch: Partial<AudienceDraft["countries"][number]>) =>
    setDraft((current) => ({ ...current, countries: current.countries.map((row, i) => (i === index ? { ...row, ...patch } : row)) }));

  // Every country in the dashboard's language, in its alphabetical order.
  const countries = useMemo(() => {
    const collator = new Intl.Collator(locale);
    return COUNTRY_CODES.map((code) => ({ value: code, label: countryName(code, locale) })).sort((a, b) => collator.compare(a.label, b.label));
  }, [locale]);

  useKitDraft(result.audience ? { audience: result.audience } : null);

  const onSave = () => {
    if (result.errors) {
      setTries((count) => count + 1);
      return;
    }
    // A sheet left without a fact takes the audience out of the kit.
    change({ audience: result.audience ?? undefined });
    onDone();
  };

  const share = (path: string, label: string, value: string, onValue: (value: string) => void, className?: string) => (
    <TextInput label={label} value={value} onValue={onValue} inputMode="decimal" autoComplete="off" enterKeyHint="done" ltr className={className} error={errorText(errors[path])} />
  );

  return (
    <KitSheet
      title={exists ? t("edit") : t("add")}
      description={t("hint")}
      form="audience"
      dirty={JSON.stringify(draft) !== JSON.stringify(initial)}
      errorCount={Object.keys(errors).length}
      onSave={onSave}
      onDone={onDone}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SelectField<MediaKitPlatform | "">
          label={t("source")}
          value={draft.platform}
          options={[{ value: "", label: t("sourceNone") }, ...MEDIA_KIT_PLATFORMS.map((platform) => ({ value: platform, label: platformName(platform) }))]}
          onValue={(platform) => set({ platform })}
        />
        <TextInput label={t("asOf")} type="date" value={draft.asOf} onValue={(asOf) => set({ asOf })} error={errorText(errors.asOf)} />
      </div>

      <Part title={t("countries")} error={errorText(errors.countries)}>
        {draft.countries.map((row, index) => {
          const name = row.code === "" ? t("country") : countryName(row.code, locale);
          return (
            <div key={index} data-kit-country={index} className="flex min-w-0 items-end gap-3">
              <SelectField
                label={t("country")}
                value={row.code}
                options={[{ value: "", label: t("chooseCountry") }, ...countries]}
                onValue={(code) => setCountry(index, { code })}
                className="min-w-0 flex-1"
                error={errorText(errors[`countries.${String(index)}.code`])}
              />
              {share(`countries.${String(index)}.share`, t("share"), row.share, (value) => setCountry(index, { share: value }), "w-24 shrink-0")}
              {/* Level with the fields: their boxes are 48 px on touch screens, the button 40. */}
              <IconButton
                icon={Trash2}
                label={tForm("removeItem", { name })}
                onClick={() => setDraft((current) => ({ ...current, countries: current.countries.filter((_, i) => i !== index) }))}
                className="mb-1 shrink-0 text-danger-strong lg:pointer-fine:mb-0"
              />
            </div>
          );
        })}
        {draft.countries.length < MAX_COUNTRIES ? (
          <Button icon={Plus} onClick={() => set({ countries: [...draft.countries, { code: "", share: "" }] })} className="justify-self-start">
            {t("addCountry")}
          </Button>
        ) : null}
      </Part>

      <Part title={t("ages")} hint={t("agesHint")} error={errorText(errors.ages)}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {AGE_BANDS.map((band) => share(`ages.${band}`, ageBand(band), draft.ages[band], (value) => set({ ages: { ...draft.ages, [band]: value } })))}
        </div>
      </Part>

      <Part title={t("gender")} error={errorText(errors.gender)}>
        <div className="grid grid-cols-2 gap-4">
          {share("women", t("inPercent", { label: t("women") }), draft.women, (women) => set({ women }))}
          {share("men", t("inPercent", { label: t("men") }), draft.men, (men) => set({ men }))}
        </div>
      </Part>

      <Part title={t("engagement")}>
        <div className="grid grid-cols-2 gap-4">{share("engagement", t("inPercent", { label: t("engagement") }), draft.engagement, (engagement) => set({ engagement }))}</div>
      </Part>
    </KitSheet>
  );
}
