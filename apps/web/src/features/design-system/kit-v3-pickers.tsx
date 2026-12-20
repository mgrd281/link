"use client";

import {
  AddToCalendar,
  Button,
  Calendar,
  Combobox,
  SelectionSummary,
  Stepper,
  TimeSlotGroup,
} from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Specimen, SubSection } from "./section";
import { useAddToCalendarSample, useCalendarSample, useTimeSample } from "./kit-v3-samples";

const CITIES = [
  "berlin",
  "hamburg",
  "munich",
  "cologne",
  "vienna",
  "zurich",
  "cairo",
  "alexandria",
  "dubai",
  "amman",
  "beirut",
  "casablanca",
] as const;
const STEPS = ["service", "time", "details"] as const;
/** The time chosen first in the sample (a wall clock in Berlin). */
export const SAMPLE_TIME = "10:30";

/** The combobox: a city, found in any of the page's scripts (ADR 0127, D2.2). Nothing booking: shown in every build. */
export function ComboboxSpecimen() {
  const t = useTranslations("design.kitV3.combobox");
  const [city, setCity] = useState<string | undefined>(undefined);
  return (
    <SubSection title={t("title")} note={t("note")}>
      {/* One column of the fields' grid above, so its edge lines up with the name field. */}
      <div className="grid gap-6 md:grid-cols-2">
        <div data-kit-piece="combobox">
          <Combobox
            label={t("label")}
            hint={t("hint")}
            placeholder={t("placeholder")}
            options={CITIES.map((id) => ({
              value: id,
              label: t(`cities.${id}.label`),
              keywords: t(`cities.${id}.also`).split(" "),
            }))}
            value={city}
            onValueChange={setCity}
            emptyLabel={t("empty")}
            resultsLabel={(count) => t("results", { count })}
            name="city"
          />
        </div>
      </div>
    </SubSection>
  );
}

/**
 * The booking pickers (ADR 0110 §8, §13 and §18): steps with the summary line, the calendar, the times and "add to
 * calendar". Rendered only in a build with bookings on (`kit-v3.tsx`): off until live.
 */
export function BookingPickersSpecimen() {
  const steps = useTranslations("design.kitV3.steps");
  const times = useTranslations("design.kitV3.times");
  const calendarWords = useTranslations("design.kitV3.calendar");
  const addWords = useTranslations("design.kitV3.addToCalendar");
  const [current, setCurrent] = useState(1);
  const calendar = useCalendarSample();
  const [time, setTime] = useState(SAMPLE_TIME);
  const periods = useTimeSample(calendar.selected);
  const calendarItems = useAddToCalendarSample(calendar.selected, time);
  return (
    <>
      <SubSection title={steps("title")} note={steps("note")}>
        <div
          data-kit-piece="stepper"
          className="border-line bg-surface grid max-w-prose gap-3 rounded-lg border p-4 sm:p-5"
        >
          <Stepper
            label={steps("label")}
            steps={STEPS.map((step) => steps(`step.${step}`))}
            current={current}
            doneLabel={steps("done")}
          />
          {current > 0 ? (
            <SelectionSummary
              label={steps("chosen")}
              value={steps("service")}
              action={{
                label: steps("change"),
                accessibleLabel: steps("changeLabel"),
                onClick: () => setCurrent(0),
              }}
            />
          ) : null}
          <div className="flex justify-end pt-1">
            {current < STEPS.length - 1 ? (
              <Button variant="primary" onClick={() => setCurrent((step) => step + 1)}>
                {steps("next")}
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => setCurrent(0)}>
                {steps("restart")}
              </Button>
            )}
          </div>
        </div>
      </SubSection>
      <SubSection title={calendarWords("title")} note={calendarWords("note")}>
        {/* On a phone the month runs from edge to edge, so seven days of 44 px fit from a 320 px screen. */}
        <div
          data-kit-piece="calendar"
          className="border-line bg-surface -mx-5 border-y py-4 sm:mx-0 sm:max-w-prose sm:rounded-lg sm:border sm:p-5"
        >
          <Calendar {...calendar} />
        </div>
      </SubSection>
      <SubSection title={times("title")} note={times("note")}>
        <div
          data-kit-piece="times"
          className="border-line bg-surface -mx-5 border-y px-5 py-4 sm:mx-0 sm:max-w-prose sm:rounded-lg sm:border sm:p-5"
        >
          <TimeSlotGroup
            key={calendar.selected}
            name="time"
            legend={times("legend")}
            note={times("zone")}
            periods={periods}
            value={time}
            onChange={setTime}
          />
        </div>
      </SubSection>
      <SubSection title={addWords("title")} note={addWords("note")}>
        <Specimen>
          <div data-kit-piece="add-to-calendar">
            <AddToCalendar label={addWords("label")} items={calendarItems} />
          </div>
        </Specimen>
      </SubSection>
    </>
  );
}
