"use client";

import { creatorTokens } from "@linkyo/tokens";
import { resolveCreatorTheme, TEMPLATE_IDS } from "@linkyo/tokens/creator";
import { AddToCalendar, Banner, Button, Calendar, EmptyState, icons, RadioCard, SelectionSummary, Skeleton, Stepper, TextField, TimeSlotGroup } from "@linkyo/ui";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";

import { themeStyle } from "@/features/creator/theme";
import { isRtl } from "@/i18n/routing";
import { bookingsEnabled } from "@/lib/flags";

import { useAddToCalendarSample, useCalendarSample, useTimeSample } from "./kit-v3-samples";

type TemplateId = (typeof TEMPLATE_IDS)[number];
const MODES = ["light", "dark", "vivid"] as const;
type Mode = (typeof MODES)[number];
const SIZES = ["m", "l"] as const;
const STEPS = ["service", "time", "details"] as const;
/** The afternoon's time chosen first in each look. */
const AFTERNOON_TIME = "15:00";

/**
 * Every piece that can appear on a creator page, in its creator tone, inside each of the 17 templates' `themeStyle`,
 * light, dark and vivid (ADR 0127, D2.2; ADR 0110 §18): 51 looks. The booking pickers join only in a build with
 * bookings on (off until live). Loaded in the browser only (`creator-tone-lazy.tsx`): neither /design's first load
 * nor its HTML carries it.
 */
export function CreatorToneGallery() {
  return (
    <div className="grid gap-6 md:grid-cols-2">
      {TEMPLATE_IDS.flatMap((template) => MODES.map((mode) => <CreatorLook key={`${template}-${mode}`} template={template} mode={mode} />))}
    </div>
  );
}

function CreatorLook({ template, mode }: { template: TemplateId; mode: Mode }) {
  const t = useTranslations("design.creatorTone");
  const locale = useLocale();
  const theme = useMemo(() => resolveCreatorTheme({ template, mode }, { rtlScript: isRtl(locale) }), [template, mode, locale]);
  // Where the accent is faint on the surface, a chosen item's 2 px edge takes the text colour (ADR 0127).
  const edge = theme.palette.accentEdge !== theme.palette.accent;
  // The separator is a word too: Arabic takes "،" (ADR 0127).
  const name = t("lookName", { template: (creatorTokens.templates as Record<TemplateId, { label: string }>)[template].label, mode: t(`mode.${mode}`) });
  return (
    <figure data-creator-look={`${template}-${mode}`} className="grid min-w-0 content-start gap-2">
      <figcaption className="flex flex-wrap items-baseline gap-x-2 text-small font-medium text-fg">
        {name}
        {edge ? <span className="text-caption font-regular text-fg-secondary">{t("edge")}</span> : null}
      </figcaption>
      <div style={themeStyle(theme)} className="grid min-w-0 gap-5 rounded-xl border border-line bg-creator-bg p-4 font-creator-body text-creator-fg sm:p-5">
        {bookingsEnabled ? <BookingPieces /> : null}
        <SizeChoices />
        <TextField tone="creator" type="email" label={t("email")} hint={t("emailHint")} size="auto" ltr />
        <div className="flex flex-wrap gap-2">
          <Button tone="creator" variant="primary">
            {t("subscribe")}
          </Button>
          <Button tone="creator" variant="secondary">
            {t("later")}
          </Button>
        </div>
        <Banner tone="creator" status="warning" title={t("bannerTitle")} announce="off">
          {t("bannerBody")}
        </Banner>
        <EmptyState tone="creator" framed icon={icons.link} headingLevel={4} title={t("emptyTitle")} description={t("emptyBody")} />
        <div className="grid gap-2" aria-hidden>
          <Skeleton tone="creator" className="h-4 w-2/3" />
          <Skeleton tone="creator" className="h-4 w-1/3" />
        </div>
      </div>
    </figure>
  );
}

/** A shirt's sizes, one sold out (said in words). */
function SizeChoices() {
  const t = useTranslations("design.kitV3.radio");
  const name = useId();
  const [value, setValue] = useState<(typeof SIZES)[number]>("m");
  return (
    <fieldset className="grid gap-2">
      <legend className="pb-2 text-small font-semibold text-creator-fg">{t("legend")}</legend>
      {SIZES.map((option) => (
        <RadioCard
          key={option}
          tone="creator"
          name={name}
          value={option}
          checked={value === option}
          onChange={() => setValue(option)}
          label={t(`option.${option}.label`)}
          hint={t(`option.${option}.hint`)}
          unavailableLabel={option === "l" ? t("soldOut") : undefined}
        />
      ))}
    </fieldset>
  );
}

/** The booking pickers in the creator tone: steps and summary, the month, the morning's times, "add to calendar". */
function BookingPieces() {
  const steps = useTranslations("design.kitV3.steps");
  const times = useTranslations("design.kitV3.times");
  const addWords = useTranslations("design.kitV3.addToCalendar");
  const calendar = useCalendarSample();
  const [time, setTime] = useState(AFTERNOON_TIME);
  // "Ändern" goes back to the first step; choosing a day or a time comes forward again.
  const [current, setCurrent] = useState(1);
  const periods = useTimeSample(calendar.selected, "afternoon");
  const items = useAddToCalendarSample(calendar.selected, time);
  const name = useId();
  return (
    <>
      <div className="grid gap-3">
        <Stepper tone="creator" label={steps("label")} steps={STEPS.map((step) => steps(`step.${step}`))} current={current} doneLabel={steps("done")} />
        {current > 0 ? (
          <SelectionSummary
            tone="creator"
            label={steps("chosen")}
            value={steps("service")}
            action={{ label: steps("change"), accessibleLabel: steps("changeLabel"), onClick: () => setCurrent(0) }}
          />
        ) : null}
      </div>
      <Calendar
        tone="creator"
        {...calendar}
        onSelect={(day) => {
          calendar.onSelect?.(day);
          setCurrent(1);
        }}
      />
      <TimeSlotGroup
        tone="creator"
        key={calendar.selected}
        name={name}
        legend={times("legend")}
        note={times("zone")}
        periods={periods}
        value={time}
        onChange={(value) => {
          setTime(value);
          setCurrent(1);
        }}
      />
      <AddToCalendar tone="creator" label={addWords("label")} items={items} />
    </>
  );
}
