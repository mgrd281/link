"use client";

import { Banner, Button, Icon, icons, Sheet, toast } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { haptic } from "@/lib/haptics";

import { Disclosure } from "../disclosure";
import { TextInput } from "../form";

import {
  addressProblem,
  isIcloudAddress,
  MAX_LABEL,
  readCalendarAddress,
  withSchemes,
} from "./calendar-address";
import { useBookings } from "./context";
import { toFirstInvalid } from "./first-invalid";
import { errorCode, type BookingsError } from "./types";
import { useDiscard } from "./use-discard";
import { useBookingWords } from "./words";

/*
 * "Kalender hinzufügen" (ADR 0110 §13, §14): a calendar's secret iCal address and a name for it. The address goes to
 * the account's own function and nowhere else: it is not kept here once the sheet closes, and nothing shows it again.
 * An address that cannot work is refused before it is sent; what the database refuses is said at the field it is about.
 */

export function CalendarAddSheet({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: (id: string) => void;
}) {
  const t = useTranslations("app.bookings.options.calendars");
  const tEdit = useTranslations("app.edit");
  const words = useBookingWords();
  const { client, lang, revision, setRevision, refresh } = useBookings();
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [errors, setErrors] = useState<{ url?: string; label?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { close, question } = useDiscard(url.trim() !== "" || label.trim() !== "", onClose);

  // Empty when it opens, and nothing left of the address when it closes.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    setUrl("");
    setLabel("");
    setErrors({});
    setProblem(null);
  }

  /** Why the typed address cannot be taken, whoever refused it: this sheet or the database. */
  const urlProblem = () => withSchemes(lang, t(`sheet.errors.${addressProblem(url)}`));
  const refuse = (error: unknown) => {
    const code = errorCode(error);
    const detail = code === "invalid" || code === "limit" ? (error as BookingsError).detail : null;
    if (code === "invalid" && detail === "label") setErrors({ label: t("sheet.labelHelp") });
    else if (code === "invalid") setErrors({ url: urlProblem() });
    else if (code === "conflict") setErrors({ url: t("sheet.errors.duplicate") });
    else if (detail === "calendars") setProblem(t("max"));
    else if (detail === "calendar_adds") setProblem(t("sheet.errors.limit"));
    else setProblem(words.errorText(error));
    // The contract or the health answer went missing meanwhile: the pane shows what to do once it is read again.
    if (code === "agreement") refresh();
    toFirstInvalid();
  };

  async function add() {
    if (!client || busy) return;
    setProblem(null);
    if (!readCalendarAddress(url)) {
      setErrors({ url: urlProblem() });
      toFirstInvalid();
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const added = await client.addCalendar(url.trim(), label.trim() || null);
      // The database counted the settings' revision up; the next read brings its own.
      setRevision(revision + 1);
      haptic();
      toast({ title: t("added") });
      refresh();
      onAdded(added.id);
      onClose();
    } catch (error) {
      refuse(error);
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
        // Between the two buttons of a 320 px screen the German title's longest word only fits a size smaller.
        title={<span className="max-xs:text-small max-xs:font-semibold">{t("sheet.title")}</span>}
        closeLabel={tEdit("close")}
        confirm={{ label: t("sheet.submit"), onConfirm: () => void add(), busy }}
        cancel={{ label: tEdit("cancel"), onCancel: close }}
        onDragClose={haptic}
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              {tEdit("cancel")}
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void add()}>
              {t("sheet.submit")}
            </Button>
          </>
        }
      >
        <form
          noValidate
          data-calendar-add
          className="grid grid-cols-1 gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
        >
          {problem ? <Banner status="danger" title={problem} announce="assertive" /> : null}
          <TextInput
            label={t("sheet.url")}
            hint={withSchemes(lang, t("sheet.urlHelp"))}
            value={url}
            onValue={setUrl}
            error={errors.url}
            type="url"
            inputMode="url"
            ltr
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
          {isIcloudAddress(url) ? <Banner status="warning" title={t("sheet.icloudWarning")} /> : null}
          <Disclosure summary={t("sheet.where")} className="gap-2">
            {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari (VoiceOver) drops the list semantics without it */}
            <ul role="list" className="text-small text-fg-secondary grid gap-3 text-pretty">
              <li>{t("sheet.whereGoogle")}</li>
              <li>{t("sheet.whereOutlook")}</li>
              <li>{t("sheet.whereIcloud")}</li>
            </ul>
          </Disclosure>
          <TextInput
            label={t("sheet.label")}
            hint={t("sheet.labelHelp")}
            value={label}
            onValue={setLabel}
            error={errors.label}
            maxLength={MAX_LABEL}
            autoComplete="off"
          />
          <p className="text-small text-fg-secondary flex items-start gap-2 text-pretty">
            <Icon icon={icons.locked} size="sm" className="mt-0.5 shrink-0" />
            {t("sheet.secretNote")}
          </p>
          <button type="submit" hidden aria-hidden tabIndex={-1} />
        </form>
      </Sheet>
      {question}
    </>
  );
}
