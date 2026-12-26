"use client";

import { Banner, Button, icons, Select, Sheet, toast } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { EMAIL } from "@/features/bookings/email-rule";
import { formatMinutes, zoneLabel } from "@/features/bookings/format";
import { haptic } from "@/lib/haptics";
import { dayIn, wallToInstant } from "@/lib/time/zoned";

import { TextAreaInput, TextInput } from "../form";

import { agreementGaps, type AgreementGap } from "./agreement";
import { useBookings } from "./context";
import { toFirstInvalid } from "./first-invalid";
import { PlaceLink } from "./place-link";
import { firstCard, missingHref } from "./to-missing";
import { errorCode, type Offer, type OwnerLocale, type OwnerWarning } from "./types";
import { minutesOf, newKey } from "./ui";
import { useDiscard } from "./use-discard";
import { useBookingWords } from "./words";

/*
 * "Buchung eintragen" (ADR 0110 §14, §5): a booking made by phone or at the door. Only the overlap and the buffers are
 * hard; the other rules come back as warnings, saved with "Trotzdem eintragen". A visitor e-mail is optional, and the
 * e-mails to addresses the owner typed are capped a day (§10): over the cap the booking stands without its e-mail,
 * and the toast says so.
 *
 * It enters somebody else's details, so it waits for the contract for data processing and the health answer "no"
 * (§17): until then the sheet says what is missing and leads to Optionen, where both are given, instead of the form.
 * If one of them goes missing while something is typed (another tab, a new version of the contract), the form stays with
 * what was typed and says it above; what was typed is there again after the way to Optionen.
 */

interface Draft {
  optionId: string;
  date: string;
  time: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  note: string;
  locale: OwnerLocale;
}

/** What is missing, and the way to where it is given: the contract and the health question, or nothing after a "yes". */
function Missing({ gaps, onLeave }: { gaps: readonly AgreementGap[]; onLeave: () => void }) {
  const t = useTranslations("app.bookings");
  return (
    <div className="grid gap-1" data-agreement={gaps.join(" ")}>
      {gaps.includes("healthYes") ? null : (
        <>
          <p>{t("agreement.entry")}</p>
          <ul className="grid list-disc gap-0.5 ps-5">
            {gaps.map((gap) => (gap === "healthYes" ? null : <li key={gap}>{t(`agreement.${gap}`)}</li>))}
          </ul>
        </>
      )}
      <PlaceLink href={missingHref(firstCard(gaps))} icon={icons.settings} onClick={onLeave}>
        {t("gate.toOptions")}
      </PlaceLink>
    </div>
  );
}

export function AddBookingSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("app.bookings.add");
  const tBookings = useTranslations("app.bookings");
  const tEdit = useTranslations("app.edit");
  const words = useBookingWords();
  const { client, state, zone, locale, lang, refresh, ownRow } = useBookings();
  const blank = useMemo<Draft>(() => ({ optionId: "", date: dayIn(zone, new Date()), time: "10:00", name: "", email: "", phone: "", address: "", note: "", locale: lang }), [zone, lang]);
  const [draft, setDraft] = useState<Draft>(blank);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [warnings, setWarnings] = useState<OwnerWarning[] | null>(null);
  const [key, setKey] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Left for Optionen with something typed: the next opening goes on with it.
  const [kept, setKept] = useState(false);
  // The form stood with something typed when a gap appeared: it stays for this opening, emptied fields or not.
  const [stays, setStays] = useState(false);

  // A sheet that opens again starts empty, with a key of its own.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      if (kept) setKept(false);
      else setDraft(blank);
      setStays(false);
      setErrors({});
      setWarnings(null);
      setProblem(null);
      setKey(newKey());
    }
  }

  // The service chosen for a new entry is not something anybody typed.
  const typed = JSON.stringify({ ...draft, optionId: "" }) !== JSON.stringify(blank);
  const gaps = agreementGaps(state);
  if (open && typed && gaps.length > 0 && !stays) setStays(true);
  const waits = gaps.length > 0 && !typed && !stays;

  useEffect(() => {
    if (!open || !client || waits) return undefined;
    let live = true;
    client.offer().then(
      (next) => {
        if (!live) return;
        setOffer(next);
        const firstOption = next.services.find((service) => service.active && service.options.length > 0)?.options[0]?.id ?? "";
        setDraft((current) => ({ ...current, optionId: current.optionId || firstOption }));
      },
      (error: unknown) => {
        if (live) setProblem(words.errorText(error));
      },
    );
    return () => {
      live = false;
    };
  }, [open, client, waits, blank, words]);

  const options = useMemo(
    () =>
      (offer?.services ?? [])
        .filter((service) => service.active)
        .flatMap((service) =>
          service.options.map((option) => {
            const place = offer?.places.find((entry) => entry.id === option.placeId);
            return { value: option.id, label: `${service.title} · ${formatMinutes(locale, option.minutes)} · ${place?.label ?? ""}`, kind: place?.kind ?? "studio" };
          }),
        ),
    [offer, locale],
  );
  const chosen = options.find((option) => option.value === draft.optionId);
  const { close, question } = useDiscard(typed, onClose);

  /**
   * A change of any field is a different entry: its warnings and the answer to the last save go, and it gets a key of
   * its own. A sheet whose offer did not load keeps saying so.
   */
  const change = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setWarnings(null);
    setProblem((current) => (offer ? null : current));
    setKey(newKey());
  };

  function validate(): { startsAt: string } | null {
    const found: Partial<Record<keyof Draft, string>> = {};
    if (!draft.optionId) found.optionId = t("errors.option");
    const minute = minutesOf(draft.time);
    const [year = 0, month = 0, date = 0] = draft.date.split("-").map(Number);
    let startsAt: string | null = null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) found.date = t("errors.date");
    else if (minute === null) found.time = t("errors.time");
    else {
      const wall = wallToInstant(zone, year, month, date, Math.floor(minute / 60), minute % 60);
      if (wall.status === "gap") found.time = t("errors.gap");
      else startsAt = (wall.status === "overlap" ? wall.earlier : wall.instant).toISOString();
    }
    const name = draft.name.trim();
    if (name.length === 0) found.name = t("errors.name");
    else if (name.length > 80) found.name = t("errors.nameLong");
    if (draft.email.trim() && !EMAIL.test(draft.email.trim())) found.email = t("errors.email");
    setErrors(found);
    return Object.keys(found).length === 0 && startsAt ? { startsAt } : null;
  }

  async function save(override: boolean) {
    if (!client || busy) return;
    const valid = validate();
    if (!valid) {
      toFirstInvalid();
      return;
    }
    setBusy(true);
    setProblem(null);
    const email = draft.email.trim();
    try {
      const answer = await client.add({
        optionId: draft.optionId,
        startsAt: valid.startsAt,
        name: draft.name.trim(),
        email: email || undefined,
        phone: draft.phone.trim() || undefined,
        address: chosen?.kind === "visit" ? draft.address.trim() || undefined : undefined,
        note: draft.note.trim() || undefined,
        locale: email ? draft.locale : undefined,
        override,
        key,
      });
      if (!answer.saved) {
        setWarnings(answer.warnings);
        return;
      }
      haptic();
      ownRow(answer.id);
      const name = draft.name.trim();
      toast({ title: t("saved"), description: answer.mailed ? tBookings("toast.mailed", { name }) : email ? t("capped", { name }) : tBookings("toast.noMail", { name }) });
      refresh();
      onClose();
    } catch (error) {
      setProblem(words.errorText(error));
      // Another tab changed it, or the time to accept a new version ran out: read again, the form names what is missing.
      if (errorCode(error) === "agreement") refresh();
    } finally {
      setBusy(false);
    }
  }

  if (waits) {
    return (
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        title={t("title")}
        closeLabel={tEdit("close")}
      >
        <Banner status="warning" title={gaps.includes("healthYes") ? tBookings("errors.agreementHealthYes") : tBookings("agreement.title")} announce="off">
          <Missing gaps={gaps} onLeave={onClose} />
        </Banner>
      </Sheet>
    );
  }

  const anyway = Boolean(warnings?.length);
  const confirmLabel = anyway ? t("anyway") : t("save");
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
        confirm={{ label: confirmLabel, onConfirm: () => void save(anyway), busy }}
        cancel={{ label: tEdit("cancel"), onCancel: close }}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              {tEdit("cancel")}
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void save(anyway)}>
              {confirmLabel}
            </Button>
          </>
        }
      >
        <form
          noValidate
          data-add-booking
          className="grid grid-cols-1 gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            void save(anyway);
          }}
        >
          {problem || gaps.length > 0 ? (
            <Banner
              status={problem ? "danger" : "warning"}
              title={gaps.includes("healthYes") ? tBookings("errors.agreementHealthYes") : (problem ?? tBookings("agreement.title"))}
              announce={problem ? "assertive" : "polite"}
            >
              {gaps.length > 0 ? (
                <Missing
                  gaps={gaps}
                  onLeave={() => {
                    setKept(true);
                    onClose();
                  }}
                />
              ) : null}
            </Banner>
          ) : null}
          {warnings && warnings.length > 0 ? (
            <Banner status="warning" title={t("warningsTitle")}>
              <p>{words.warningsText(warnings)}</p>
              <p>{t("warningsBody")}</p>
            </Banner>
          ) : null}
          {offer && options.length === 0 ? (
            <p className="text-small text-fg-secondary">{t("noServices")}</p>
          ) : (
            <Select size="auto" label={t("option")} value={draft.optionId} onValueChange={(optionId) => change({ optionId })} options={options} error={errors.optionId} />
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextInput label={t("date")} type="date" value={draft.date} onValue={(date) => change({ date })} error={errors.date} required />
            <TextInput label={t("time")} type="time" step={300} value={draft.time} onValue={(time) => change({ time })} error={errors.time} hint={t("zone", { zone: zoneLabel(locale, zone, new Date()) })} required />
          </div>
          <TextInput label={t("name")} value={draft.name} onValue={(name) => change({ name })} error={errors.name} autoComplete="off" maxLength={80} required />
          <TextInput label={t("email")} type="email" ltr value={draft.email} onValue={(email) => change({ email })} error={errors.email} hint={t("emailHint")} autoComplete="off" />
          {draft.email.trim() ? (
            <Select
              size="auto"
              label={t("mailLanguage")}
              value={draft.locale}
              onValueChange={(value) => change({ locale: value })}
              options={[
                { value: "de", label: "Deutsch" },
                { value: "en", label: "English" },
                { value: "ar", label: "العربية" },
              ]}
            />
          ) : null}
          <TextInput label={t("phone")} type="tel" ltr value={draft.phone} onValue={(phone) => change({ phone })} autoComplete="off" />
          {chosen?.kind === "visit" ? <TextInput label={t("address")} value={draft.address} onValue={(address) => change({ address })} autoComplete="off" /> : null}
          <TextAreaInput label={t("note")} value={draft.note} onValue={(note) => change({ note })} max={2000} rows={3} />
          <button type="submit" hidden aria-hidden tabIndex={-1} />
        </form>
      </Sheet>
      {question}
    </>
  );
}
