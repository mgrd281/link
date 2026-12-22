"use client";

import { icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { ListGroup, PickerRow } from "../list";

import { spanText } from "./span";
import { REMINDER_PRESETS, reminderSlots, withReminder } from "./reminder-choice";

/** A choice that keeps a stored value that is not among the presets. */
const withCurrent = (current: number | null) => [...new Set(current === null ? REMINDER_PRESETS : [...REMINDER_PRESETS, current])].sort((a, b) => a - b);

/**
 * Erinnerungen in Optionen (ADR 0110 §12): the first reminder and, once there is one, a second, each a lead time
 * before the start or none. The first row offers only times earlier than the second, the second only times closer to
 * the start than the first, so a choice never makes the rows swap; "Keine" in the first row removes both, and the
 * footer says so while there are two (B5 review F11). Drawn only while `siteState().bookingReminders` is on (the pane
 * decides); `onSave` gets the whole list to store as `reminderMinutes`.
 */
export function RemindersGroup({ minutes, locale, onSave }: { minutes: readonly number[]; locale: string; onSave: (list: number[]) => void }) {
  const t = useTranslations("app.bookings.options.reminders");
  const [first, second] = reminderSlots(minutes);
  const choices = (current: number | null, keep: (value: number) => boolean) => [
    { value: "none", label: t("none") },
    ...withCurrent(current)
      .filter((value) => value === current || keep(value))
      .map((value) => ({ value: String(value), label: t("before", { span: spanText(locale, value) }) })),
  ];
  const pick = (value: string) => (value === "none" ? null : Number(value));
  const footer = second === null ? t("footer") : `${t("footer")} ${t("noneBoth")}`;
  return (
    <div data-reminders>
      <ListGroup title={t("title")} footer={footer}>
        <PickerRow
          icon={icons.notifications}
          label={t("first")}
          value={first === null ? "none" : String(first)}
          options={choices(first, (value) => second === null || value > second)}
          onValue={(value) => onSave(withReminder(minutes, 0, pick(value)))}
        />
        {first === null ? null : (
          <PickerRow
            icon={icons.notifications}
            label={t("second")}
            value={second === null ? "none" : String(second)}
            options={choices(second, (value) => value < first)}
            onValue={(value) => onSave(withReminder(minutes, 1, pick(value)))}
          />
        )}
      </ListGroup>
    </div>
  );
}
