"use client";

import { Button, IconButton, icons, Menu, Tabs, toast } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { usePathname, useRouter } from "@/i18n/navigation";
import { haptic } from "@/lib/haptics";
import { dayIn } from "@/lib/time/zoned";

import { Screen } from "../screen";

import { AddBookingSheet } from "./add-sheet";
import { bookingsCsv, CSV_COLUMNS, type CsvWords } from "./agenda";
import { BookingsProvider, useBookings } from "./context";
import { DetailSheet } from "./detail-sheet";
import { BOOKINGS_PANES, bookingsPaneHref, bookingsPaneOf, type BookingsPane } from "./panes";
import { exportedMails } from "./reminder-choice";
import { BookingSetup } from "./setup-sheet-lazy";
import { TimeOffSheet } from "./time-off-sheet";
import { mailWord, statusWord, saveFile } from "./ui";
import { useBookingWords } from "./words";

/*
 * Buchungen (ADR 0110 §14, plan B6): one place with four panes, Übersicht · Leistungen · Zeiten · Optionen. The panes
 * are routes (the section panel lists them from `lg`); the tabs above the pane reach them at every width, so a phone
 * or a folded panel never leaves one out of reach. The state is read once for all panes (context.tsx), the sheets any
 * pane opens live here, and a polite live region says what changed (a booking made elsewhere, an expired request).
 * The place takes its addresses from panes.ts and the account from the dashboard's site context, and loads the account
 * store only when it opens (context.tsx): imported here, they would re-cut the dashboard's shared chunks and grow
 * `/app`'s first load (plan B6 budgets).
 */

/**
 * `reminders` and `help`: `siteState().bookingReminders` and `.bookings` as the layout read them (the reminder settings
 * and e-mails, and the way to the calendars' help article, show only then).
 */
export function BookingsPlace({ children, reminders, help }: { children: ReactNode; reminders: boolean; help: boolean }) {
  const t = useTranslations("app.bookings");
  const onFresh = useCallback((count: number) => t("fresh.arrived", { count }), [t]);
  return (
    <BookingsProvider onFresh={onFresh} reminders={reminders} help={help}>
      <Place>{children}</Place>
    </BookingsProvider>
  );
}

function Place({ children }: { children: ReactNode }) {
  const t = useTranslations("app.bookings");
  const tNav = useTranslations("app.nav");
  const pathname = usePathname();
  const router = useRouter();
  const pane = bookingsPaneOf(pathname) ?? "overview";
  const { sheet, open, spoken, refresh } = useBookings();
  // Home's card opens a booking (`?booking=<id>`) and its empty state the setup (`?setup=1`); the address is cleaned.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const booking = params.get("booking");
    if (booking) open({ kind: "detail", id: booking });
    else if (params.get("setup") === "1") open({ kind: "setup" });
    else return;
    params.delete("booking");
    params.delete("setup");
    const rest = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
  }, [open]);

  return (
    <Screen title={tNav("bookings")} grow actions={<PlaceActions pane={pane} />}>
      <div className="grid min-w-0 grid-cols-1 gap-6" data-bookings-place={pane}>
        <Tabs<BookingsPane>
          label={t("panes.label")}
          value={pane}
          onValueChange={(next) => {
            if (next === pane) return;
            // The arrow keys show each pane they pass: those are not steps "Zurück" should take one by one. A press is.
            const byKey = document.activeElement?.matches(`[data-tab="${next}"]:focus-visible`);
            if (byKey) router.replace(bookingsPaneHref(next));
            else router.push(bookingsPaneHref(next));
          }}
          tabs={BOOKINGS_PANES.map((value) => ({ value, label: t(`panes.${value}`) }))}
        >
          {() => children}
        </Tabs>
      </div>
      {/* What changed without a click here: a booking made elsewhere, a request that expired meanwhile. */}
      <p role="status" aria-live="polite" className="sr-only" data-bookings-live>
        {spoken}
      </p>
      <DetailSheet id={sheet?.kind === "detail" ? sheet.id : null} onClose={() => open(null)} />
      <AddBookingSheet open={sheet?.kind === "add"} onClose={() => open(null)} />
      <TimeOffSheet open={sheet?.kind === "timeOff"} onClose={() => open(null)} />
      {sheet?.kind === "setup" ? (
        <BookingSetup
          onClose={() => {
            open(null);
            refresh();
          }}
        />
      ) : null}
    </Screen>
  );
}

/** The pane's own actions in the toolbar: Übersicht adds a booking or time off and exports; Zeiten adds time off. */
function PlaceActions({ pane }: { pane: BookingsPane }) {
  const t = useTranslations("app.bookings");
  const { open } = useBookings();
  const exportCsv = useExport();
  if (pane === "hours") {
    return (
      <>
        <Button variant="secondary" icon={icons.holiday} className="max-sm:hidden" onClick={() => open({ kind: "timeOff" })}>
          {t("actions.timeOff")}
        </Button>
        <IconButton icon={icons.holiday} label={t("actions.timeOff")} variant="secondary" className="sm:hidden" onClick={() => open({ kind: "timeOff" })} />
      </>
    );
  }
  if (pane !== "overview") return null;
  return (
    <>
      <Button variant="primary" icon={icons.add} className="max-sm:hidden" onClick={() => open({ kind: "add" })} data-add-booking-button>
        {t("actions.add")}
      </Button>
      <IconButton icon={icons.add} label={t("actions.add")} variant="primary" className="sm:hidden" onClick={() => open({ kind: "add" })} />
      <Menu
        trigger={<IconButton icon={icons.more} label={t("actions.more")} />}
        items={[
          { label: t("actions.timeOff"), icon: icons.holiday, onSelect: () => open({ kind: "timeOff" }) },
          { label: t("actions.csv"), icon: icons.download, onSelect: () => void exportCsv() },
        ]}
      />
    </>
  );
}

/** CSV of every booking of the account (Art. 15 and 20 GDPR), named in the dashboard's language. */
function useExport() {
  const t = useTranslations("app.bookings");
  const tStatus = useTranslations("booking.status");
  const tPlace = useTranslations("booking.block.places");
  const tPrice = useTranslations("app.bookings.services.priceModes");
  const words = useBookingWords();
  const { client, zone, lang, reminders } = useBookings();
  const [busy, setBusy] = useState(false);
  return async () => {
    if (!client || busy) return;
    setBusy(true);
    try {
      const [all, agreements] = await Promise.all([client.exportRows(), client.agreements()]);
      const rows = all.map((row) => ({ ...row, mails: exportedMails(row.mails, reminders) }));
      const languages = new Intl.DisplayNames([lang], { type: "language" });
      const now = Date.now();
      const csvWords: CsvWords = {
        header: Object.fromEntries(CSV_COLUMNS.map((column) => [column, t(`csv.columns.${column}`)])) as CsvWords["header"],
        status: (status) => tStatus(statusWord(status)),
        source: (source) => t(`csv.source.${source}`),
        place: (kind) => tPlace(kind),
        price: (mode) => tPrice(mode),
        language: (code) => languages.of(code) ?? code,
        event: (event, time) => {
          const { what, actor } = words.history(event, time, t("csv.byVisitor"));
          return `${what} · ${actor}`;
        },
        mail: (mail) => `${words.mailKind(mail.kind)} · ${t(`mail.state.${mailWord(mail, now)}`)}`,
      };
      saveFile(bookingsCsv(rows, zone, csvWords, agreements), `${t("csv.file")}-${dayIn(zone, new Date())}.csv`, "text/csv;charset=utf-8");
      haptic();
      toast({ title: t("csv.saved", { count: rows.length }) });
    } catch (error) {
      toast({ title: words.errorText(error), tone: "danger" });
    } finally {
      setBusy(false);
    }
  };
}
