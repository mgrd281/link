"use client";

import { Banner, Button, Sheet, toast } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { zoneLabel } from "@/features/bookings/format";
import { haptic } from "@/lib/haptics";
import { dayIn, wallToInstant } from "@/lib/time/zoned";

import { TextInput } from "../form";

import { SwitchRow } from "../switch-row";
import { useBookings } from "./context";
import { toFirstInvalid } from "./first-invalid";
import { errorCode } from "./types";
import { minutesOf } from "./ui";
import { useDiscard } from "./use-discard";
import { useBookingWords } from "./words";

/*
 * "Abwesenheit eintragen" (ADR 0110 §14, §1's word): whole days, both included, or a span on one day. Visitors can book
 * nothing in it; bookings already there stay (the week view shows both). Saved with the settings' revision, so a change
 * made meanwhile in another tab is never overwritten: that answer reads the place again and asks once more.
 */

export function TimeOffSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("app.bookings.timeOff");
  const tEdit = useTranslations("app.edit");
  const words = useBookingWords();
  const { client, zone, locale, revision, setRevision, refresh } = useBookings();
  const today = dayIn(zone, new Date());
  const [whole, setWhole] = useState(true);
  const [fromDay, setFromDay] = useState<string>(today);
  const [toDay, setToDay] = useState<string>(today);
  const [fromTime, setFromTime] = useState("09:00");
  const [toTime, setToTime] = useState("12:00");
  const [label, setLabel] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const typed = !whole || fromDay !== today || toDay !== today || label.trim() !== "";
  const { close, question } = useDiscard(typed, onClose);

  // A sheet that opens again starts empty, at today.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setWhole(true);
      setFromDay(today);
      setToDay(today);
      setFromTime("09:00");
      setToTime("12:00");
      setLabel("");
      setErrors({});
      setProblem(null);
    }
  }

  const instant = (day: string, minute: number) => {
    const [year = 0, month = 0, date = 0] = day.split("-").map(Number);
    const wall = wallToInstant(zone, year, month, date, Math.floor(minute / 60), minute % 60);
    return (wall.status === "overlap" ? wall.earlier : wall.instant).toISOString();
  };

  async function save() {
    if (!client || busy) return;
    const found: Record<string, string> = {};
    const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
    if (!isDay(fromDay)) found.fromDay = t("errors.date");
    if (whole) {
      if (!isDay(toDay)) found.toDay = t("errors.date");
      else if (isDay(fromDay) && toDay < fromDay) found.toDay = t("errors.order");
    } else {
      const start = minutesOf(fromTime);
      const end = minutesOf(toTime);
      if (start === null) found.fromTime = t("errors.time");
      if (end === null) found.toTime = t("errors.time");
      else if (start !== null && end <= start) found.toTime = t("errors.timeOrder");
    }
    if (label.trim().length > 80) found.label = t("errors.label");
    setErrors(found);
    if (Object.keys(found).length > 0) {
      toFirstInvalid();
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const entry = whole
        ? { fromDay, toDay }
        : { from: instant(fromDay, minutesOf(fromTime) ?? 0), to: instant(fromDay, minutesOf(toTime) ?? 0) };
      const answer = await client.saveTimeOff(entry, label.trim() || null, revision);
      setRevision(answer.revision);
      haptic();
      toast({ title: t("saved") });
      refresh();
      onClose();
    } catch (error) {
      if (errorCode(error) === "conflict") refresh();
      setProblem(words.errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next) close();
        }}
        title={t("title")}
        description={t("lead")}
        closeLabel={tEdit("close")}
        confirm={{ label: t("save"), onConfirm: () => void save(), busy }}
        cancel={{ label: tEdit("cancel"), onCancel: close }}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              {tEdit("cancel")}
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void save()}>
              {t("save")}
            </Button>
          </>
        }
      >
        <form
          noValidate
          data-time-off-form
          className="grid grid-cols-1 gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          {problem ? <Banner status="danger" title={problem} announce="assertive" /> : null}
          <SwitchRow label={t("whole")} description={t("wholeHint")} checked={whole} onChecked={setWhole} />
          {whole ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextInput label={t("from")} type="date" value={fromDay} onValue={setFromDay} error={errors.fromDay} required />
              <TextInput label={t("to")} type="date" value={toDay} min={fromDay} onValue={setToDay} error={errors.toDay} required />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <TextInput label={t("day")} type="date" value={fromDay} onValue={setFromDay} error={errors.fromDay} required />
              <TextInput label={t("fromTime")} type="time" step={300} value={fromTime} onValue={setFromTime} error={errors.fromTime} required />
              <TextInput label={t("toTime")} type="time" step={300} value={toTime} onValue={setToTime} error={errors.toTime} required />
            </div>
          )}
          <p className="text-small text-fg-secondary">{t("zone", { zone: zoneLabel(locale, zone, new Date()) })}</p>
          <TextInput label={t("label")} hint={t("labelHint")} value={label} onValue={setLabel} error={errors.label} maxLength={80} />
          <p className="text-small text-fg-secondary">{t("existing")}</p>
          <button type="submit" hidden aria-hidden tabIndex={-1} />
        </form>
      </Sheet>
      {question}
    </>
  );
}
