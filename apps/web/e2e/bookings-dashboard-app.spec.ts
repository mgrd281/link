import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "@playwright/test";

import { AVV_NEWEST } from "../src/features/legal/avv-versions";
import { EXCEPTION_LAW } from "../src/features/legal/visitor-withdrawal";
import ar from "../src/messages/ar.json" with { type: "json" };
import de from "../src/messages/de.json" with { type: "json" };
import en from "../src/messages/en.json" with { type: "json" };

import { enterDemoCode } from "./auth";
import { bookingsOn } from "./bookings";
import { actions, atCard, closeSheet, CSV_COLUMNS, csvCells, detailSheet, exportedData, fillAdd, focusAgain, focusedOnScreen, fromMore, gaps, openAdd, openBooking, openDemo, PANE_PATH, PANES, PINNED, ready, rows, sideways, SKIP, smallTargets, toasts, unique, visibleButton, withoutAgreement } from "./bookings-dashboard";
import { opensBothTexts } from "./bookings-setup";
import { applyCell, axe, capture, MATRIX_LOCALES, MATRIX_SCHEMES, runningAnimations, settle, type Cell } from "./matrix";
import { realEnabled } from "./real";

/**
 * Buchungen in the dashboard (ADR 0110 §14; plan B6 items 1, 2 and 2a), with the demo's client: the sample of eight
 * bookings the demo draws around the first opening of the place, kept in this browser. The clock is pinned (Monday
 * 10 May 2027, 09:20 in Berlin), so every weekday, the holiday (Whit Monday, 17 May) and the sample's time off (Friday
 * 21 May) are known; a test moves it where it needs time to pass. The same acceptance with real accounts is in
 * e2e/bookings-dashboard-real-app.spec.ts. With bookings off (SA-7) the dashboard names no Buchungen and its four
 * panes answer 404.
 *
 * The sample (de): Lea Brandt today 11:00 (Beratung, studio, with e-mail and phone), Mia Schulz today 09:00 (started),
 * Jonas Meier tomorrow 10:00 (home visit, a request with address and note), Ali Rahman Wednesday 15:00 (a video
 * request that lapses at about 09:30), Sara Haddad Thursday 14:00 (Erstgespräch by video, from Dubai), Tom Becker 19 May 11:00
 * (added by the owner, no e-mail), Nora Weiss yesterday 16:00 (past), Yusuf Kaya three days ago (he withdrew from the
 * contract, so it is cancelled). Every appointment that costs something and that a visitor booked has what was agreed; a
 * second withdrawal names no booking for sure (ADR 0143).
 */

test.skip(realEnabled, "Demo accounts: the real build signs up through Supabase (e2e/bookings-dashboard-real-app.spec.ts).");

const BOOKINGS_ON = "Needs a build and a run with NEXT_PUBLIC_BOOKINGS=1.";

test.use({ locale: "de-DE", timezoneId: "Europe/Berlin" });

const TODAY = "2027-05-10";
const MINUTE = 60_000;
/** A Berlin wall clock in May 2027 (summer time, UTC+2) as the ISO instant the demo stores. */
const berlin = (day: string, time: string) => new Date(`${day}T${time}:00+02:00`).toISOString();

interface StoredBooking {
  id: string;
  reference: string;
  status: string;
  startsAt: string;
  visitorName: string | null;
  visitorEmail: string | null;
  visitorPhone: string | null;
  visitorAddress: string | null;
  visitorNote: string | null;
  cancelReason: string | null;
  reschedules: number;
  sequence: number;
  flagged: boolean;
  mailed: boolean;
  events: { action: string; actor: string }[];
  mails: { kind: string; state: string }[];
}

interface Stored {
  bookings: StoredBooking[];
  ownerMails: string[];
  settings: { timeZone: string; holidayRegion: string | null };
  calendar: { timeOff: { label: string | null; fromDay?: string; toDay?: string }[] };
}

/** The demo's Buchungen as this browser keeps them (features/app/bookings/demo-client.ts). */
function stored(page: Page): Promise<Stored> {
  return page.evaluate(() => {
    const demo = JSON.parse(localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session?: { accountId?: string } };
    return JSON.parse(localStorage.getItem(`linkyo.demoBookings.${demo.session?.accountId ?? ""}`) ?? "null") as Stored;
  });
}

async function storedBooking(page: Page, find: (booking: StoredBooking) => boolean): Promise<StoredBooking> {
  const found = (await stored(page)).bookings.find(find);
  if (!found) throw new Error("no such booking in the demo's storage");
  return found;
}
const named = (name: string) => (booking: StoredBooking) => booking.visitorName === name;

/** Five owner-added e-mails already went out today: the cap of a new account (ADR 0110 §10). */
async function fillMailCap(page: Page, day: string): Promise<void> {
  await page.evaluate((today) => {
    const demo = JSON.parse(localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session?: { accountId?: string } };
    const key = `linkyo.demoBookings.${demo.session?.accountId ?? ""}`;
    const data = JSON.parse(localStorage.getItem(key) ?? "{}") as { ownerMails: string[] };
    data.ownerMails = Array.from({ length: 5 }, () => today);
    localStorage.setItem(key, JSON.stringify(data));
  }, day);
}

test.describe("Buchungen with the demo's sample", () => {
  test.skip(!bookingsOn, BOOKINGS_ON);

  test("DG11: Verschieben is a view pushed in the same sheet, with live times without its own and the visitor's zone line; Back at each level on a phone and from lg", async ({ page, isMobile }) => {
    await openDemo(page);
    const sizes = isMobile ? [null] : [{ width: 390, height: 844 }, { width: 1024, height: 768 }];
    for (const size of sizes) {
      if (size) await page.setViewportSize(size);
      const where = size ? `${String(size.width)} px` : "phone";
      const sheet = await openBooking(page, "Sara Haddad");
      // Dubai is two hours ahead of Berlin in May: the detail gives her time too.
      await expect(sheet.locator("[data-visitor-zone]"), where).toContainText("Für Sara Haddad: ");
      await actions(sheet).getByRole("button", { name: "Verschieben" }).click();
      const view = sheet.locator("[data-move-view]");
      await expect(view, where).toBeVisible();
      await expect(sheet.getByRole("heading", { name: "Verschieben" })).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(1);
      await expect(view.locator("[data-visitor-zone]")).toHaveText(/^Sara Haddad sieht die Zeiten in der Zeitzone .+\.$/);
      // Her Thursday's live times, without her own 14:00.
      const times = view.locator('input[name="move-times"]');
      await expect(times.first()).toBeAttached();
      const values = await times.evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
      expect(values, where).not.toContain(berlin("2027-05-13", "14:00"));
      expect(values, where).toContain(berlin("2027-05-13", "14:30"));
      expect(values, where).toContain(berlin("2027-05-13", "09:00"));
      // Lunch (12–13) is no time to offer.
      expect(values, where).not.toContain(berlin("2027-05-13", "12:00"));
      // A chosen time is named in her zone as well.
      await view.locator("label").filter({ has: page.locator(`input[value="${berlin("2027-05-13", "15:00")}"]`) }).click();
      await expect(view.locator("[data-visitor-zone]")).toHaveText(/^Für Sara Haddad: 17:00 \(/);
      // "Datum wählen" opens the month inline, in the same sheet.
      await view.getByRole("button", { name: "Datum wählen" }).click();
      await expect(view.locator("[data-move-calendar]")).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(1);
      // Phones: "‹ Zurück" as text where Cancel was; from lg: the round button before the title.
      const back = visibleButton(sheet, "Zurück");
      if (size?.width === 390 || isMobile) await expect(back).toHaveText("Zurück");
      else await expect(back).toHaveText("");
      // Back at each level: the month first, then the view.
      await back.click();
      await expect(view.locator("[data-move-calendar]")).toBeHidden();
      await expect(view).toBeVisible();
      await visibleButton(sheet, "Zurück").click();
      await expect(sheet.locator("[data-move-view]")).toBeHidden();
      await expect(actions(sheet)).toBeVisible();
      await expect(sheet.getByRole("heading", { name: "Sara Haddad" })).toBeVisible();
      // Nothing moved.
      expect((await storedBooking(page, named("Sara Haddad"))).startsAt).toBe(berlin("2027-05-13", "14:00"));
      await closeSheet(sheet);
    }
  });

  for (const locale of ["de", "ar"] as const) {
    test(`Verschieben's seven days take a finger's 44 px at 320 and 360 (${locale}; the row scrolls below 360)`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await openDemo(page, { locale });
      const sheet = await openBooking(page, { de: "Lea Brandt", ar: "ليلى منصور" }[locale]);
      await actions(sheet).getByRole("button", { name: { de: "Verschieben", ar: "غيّر الموعد" }[locale], exact: true }).click();
      const days = sheet.locator("[data-move-days] button");
      await expect(days).toHaveCount(7);
      for (const width of [320, 360]) {
        await page.setViewportSize({ width, height: 700 });
        await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
        const sides = await days.evaluateAll((buttons) => buttons.map((button) => Math.round(Math.min(button.getBoundingClientRect().width, button.getBoundingClientRect().height))));
        for (const side of sides) expect(side, `${locale} at ${String(width)}: ${sides.join(", ")}`).toBeGreaterThanOrEqual(44);
        // The window itself never scrolls sideways.
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${locale} at ${String(width)}`).toBeLessThanOrEqual(0);
      }
    });
  }

  test("the last evening of a week is offered outside the hours too, though the appointment would end in the next week", async ({ page }) => {
    await openDemo(page);
    const sheet = await openBooking(page, "Lea Brandt");
    await actions(sheet).getByRole("button", { name: "Verschieben" }).click();
    const view = sheet.locator("[data-move-view]");
    await expect(view.locator('input[name="move-times"]').first()).toBeAttached();
    await view.getByRole("switch", { name: /^Auch außerhalb meiner Zeiten/ }).click();
    await view.locator("[data-move-days] button").last().click();
    await expect(view.locator('input[name="move-times-outside"]')).not.toHaveCount(0);
    const last = await view.locator('input[name="move-times-outside"]').last().getAttribute("value");
    expect(new Date(last ?? 0).toLocaleString("en-GB", { timeZone: "Europe/Berlin", weekday: "short", hour: "2-digit", minute: "2-digit" })).toMatch(/^Sun,? 23:45$/);
    await expect(page.getByText("Diese Ansicht ließ sich nicht laden")).toHaveCount(0);
  });

  test("a move outside the hours saves after its warning; the toast names the person; the visitor's reschedules stay unchanged", async ({ page }) => {
    await openDemo(page);
    const sheet = await openBooking(page, "Lea Brandt");
    await actions(sheet).getByRole("button", { name: "Verschieben" }).click();
    const view = sheet.locator("[data-move-view]");
    await expect(view.locator('input[name="move-times"]').first()).toBeAttached();
    // 19:00 is after the hours: offered only behind the switch.
    const late = berlin(TODAY, "19:00");
    await expect(view.locator(`input[value="${late}"]`)).toHaveCount(0);
    await view.getByRole("switch", { name: /^Auch außerhalb meiner Zeiten/ }).click();
    await view.locator("label").filter({ has: page.locator(`input[name="move-times-outside"][value="${late}"]`) }).click();
    await visibleButton(sheet, "Verschieben").click();
    // The warning first; nothing is saved yet.
    await expect(view.getByText("Außerhalb deiner Zeiten")).toBeVisible();
    await expect(view.getByText("Du kannst den Termin trotzdem verschieben.")).toBeVisible();
    expect((await storedBooking(page, named("Lea Brandt"))).startsAt).toBe(berlin(TODAY, "11:00"));
    await visibleButton(sheet, "Trotzdem verschieben").click();
    await expect(toasts(page).filter({ hasText: "Verschoben" })).toContainText("Lea Brandt wird per E-Mail informiert.");
    // Back on the detail, which says the time is outside the hours and how it moved.
    await expect(actions(sheet)).toBeVisible();
    await expect(sheet.getByText("Außerhalb deiner Zeiten")).toBeVisible();
    await expect(sheet.locator("[data-history] li").last()).toContainText(/^Verschoben: .+11:00 → .+19:00 · von dir/);
    const lea = await storedBooking(page, named("Lea Brandt"));
    expect(lea.startsAt).toBe(late);
    expect(lea.reschedules).toBe(0);
    expect(lea.sequence).toBe(1);
    expect(lea.flagged).toBe(true);
    expect(lea.mails.map((mail) => `${mail.kind}:${mail.state}`)).toEqual(["confirmation:queued", "updated:queued"]);
  });

  test("Absagen asks in a ConfirmDialog; the toast says who tells the person, and offers no Undo", async ({ page }) => {
    await openDemo(page);
    let sheet = await openBooking(page, "Lea Brandt");
    await actions(sheet).getByRole("button", { name: "Absagen", exact: true }).click();
    let dialog = page.getByRole("alertdialog", { name: "Buchung absagen?" });
    await expect(dialog).toContainText("Lea Brandt wird per E-Mail informiert. Die Zeit wird wieder frei.");
    await dialog.getByLabel("Nachricht an Lea Brandt (optional)").fill("Ich bin leider krank.");
    await dialog.getByRole("button", { name: "Absagen", exact: true }).click();
    let toast = toasts(page).filter({ hasText: "Abgesagt" });
    await expect(toast).toContainText("Lea Brandt wird per E-Mail informiert.");
    // Its only button closes it: a cancellation is told at once, so there is nothing to undo.
    await expect(toast.locator("button")).toHaveCount(1);
    await expect(sheet.locator("[data-status=cancelled_owner]")).toBeVisible();
    // As booking_owner_cancel: her confirmation, still waiting, is replaced by the cancellation; the message goes with
    // it, and the reason stays hers to give.
    const lea = await storedBooking(page, named("Lea Brandt"));
    expect(lea.status).toBe("cancelled_owner");
    expect(lea.cancelReason).toBeNull();
    expect(lea.mails.map((mail) => `${mail.kind}:${mail.state}`)).toEqual(["confirmation:superseded", "cancelled:queued"]);
    await closeSheet(sheet);

    // Tom Becker was added by hand, without an address: the owner tells him.
    sheet = await openBooking(page, "Tom Becker");
    await actions(sheet).getByRole("button", { name: "Absagen", exact: true }).click();
    dialog = page.getByRole("alertdialog", { name: "Buchung absagen?" });
    await expect(dialog).toContainText("Ohne E-Mail-Adresse: Bitte informiere Tom Becker selbst. Die Zeit wird wieder frei.");
    await expect(dialog.getByRole("textbox")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Absagen", exact: true }).click();
    toast = toasts(page).filter({ hasText: "Ohne E-Mail" });
    await expect(toast).toContainText("Abgesagt");
    await expect(toast).toContainText("Ohne E-Mail · bitte Tom Becker selbst informieren");
    expect((await storedBooking(page, named("Tom Becker"))).status).toBe("cancelled_owner");
  });

  test("Absagen cancels once however often it is confirmed, and says honestly what a booking changed elsewhere came to", async ({ page }) => {
    await openDemo(page);
    /** Sets a booking's status behind the open sheet, as another tab or the person would. */
    const elsewhere = (visitorName: string, status: string) =>
      page.evaluate(
        ([who, next]) => {
          const demo = JSON.parse(localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session?: { accountId?: string } };
          const key = `linkyo.demoBookings.${demo.session?.accountId ?? ""}`;
          const data = JSON.parse(localStorage.getItem(key) ?? "{}") as { bookings: { visitorName: string; status: string; sequence: number }[] };
          const found = data.bookings.find((booking) => booking.visitorName === who);
          if (!found) throw new Error("no such booking in the sample");
          found.status = next;
          found.sequence += 1;
          localStorage.setItem(key, JSON.stringify(data));
        },
        [visitorName, status] as const,
      );

    // Two taps on the dialog's Absagen within one moment (before the dialog has closed): one cancellation, one e-mail,
    // one toast.
    let sheet = await openBooking(page, "Lea Brandt");
    await actions(sheet).getByRole("button", { name: "Absagen", exact: true }).click();
    await page
      .getByRole("alertdialog", { name: "Buchung absagen?" })
      .getByRole("button", { name: "Absagen", exact: true })
      .evaluate((button: HTMLElement) => {
        button.click();
        button.click();
      });
    await expect(toasts(page).filter({ hasText: "Abgesagt" })).toHaveCount(1);
    await expect(sheet.locator("[data-status=cancelled_owner]")).toBeVisible();
    const lea = await storedBooking(page, named("Lea Brandt"));
    expect(lea.events.filter((event) => event.action === "cancelled")).toHaveLength(1);
    expect(lea.mails.filter((mail) => mail.kind === "cancelled")).toHaveLength(1);
    await closeSheet(sheet);

    // Sara cancelled herself while her sheet was open: the refusal is said, and the sheet shows how it stands now.
    sheet = await openBooking(page, "Sara Haddad");
    await elsewhere("Sara Haddad", "cancelled_visitor");
    await actions(sheet).getByRole("button", { name: "Absagen", exact: true }).click();
    await page.getByRole("alertdialog", { name: "Buchung absagen?" }).getByRole("button", { name: "Absagen", exact: true }).click();
    await expect(sheet.getByText("Diese Buchung hat sich inzwischen geändert.")).toBeVisible();
    await expect(sheet.locator("[data-status=cancelled_visitor]")).toBeVisible();
    await expect(toasts(page).filter({ hasText: "Sara Haddad" })).toHaveCount(0);
    expect((await storedBooking(page, named("Sara Haddad"))).events.filter((event) => event.action === "cancelled")).toHaveLength(0);
    await closeSheet(sheet);

    // Tom's was already cancelled by the owner in another tab: that is what happened, so it says Abgesagt, and nothing
    // is cancelled a second time.
    sheet = await openBooking(page, "Tom Becker");
    await elsewhere("Tom Becker", "cancelled_owner");
    await actions(sheet).getByRole("button", { name: "Absagen", exact: true }).click();
    await page.getByRole("alertdialog", { name: "Buchung absagen?" }).getByRole("button", { name: "Absagen", exact: true }).click();
    await expect(toasts(page).filter({ hasText: "Ohne E-Mail · bitte Tom Becker selbst informieren" })).toBeVisible();
    await expect(sheet.locator("[data-status=cancelled_owner]")).toBeVisible();
    await expect(sheet.getByText("Diese Buchung hat sich inzwischen geändert.")).toHaveCount(0);
    expect((await storedBooking(page, named("Tom Becker"))).events.filter((event) => event.action === "cancelled")).toHaveLength(0);
  });

  test("Annehmen and Ablehnen answer a request, with the toast naming the person", async ({ page }) => {
    await openDemo(page);
    // Two open requests, counted in the filter.
    await page.getByRole("radio", { name: /^Anfragen/ }).click();
    await expect(page.getByRole("radio", { name: /^Anfragen/ })).toContainText("2");
    await expect(rows(page)).toHaveCount(2);
    let sheet = await openBooking(page, "Jonas Meier");
    await expect(sheet).toContainText("Antworte bis");
    await actions(sheet).getByRole("button", { name: "Annehmen", exact: true }).click();
    await expect(toasts(page).filter({ hasText: "Angenommen" })).toContainText("Jonas Meier wird per E-Mail informiert.");
    await expect(sheet.locator("[data-status=confirmed]")).toBeVisible();
    await expect(actions(sheet).getByRole("button", { name: "Annehmen", exact: true })).toHaveCount(0);
    await closeSheet(sheet);

    sheet = await openBooking(page, "Ali Rahman");
    await actions(sheet).getByRole("button", { name: "Ablehnen", exact: true }).click();
    const dialog = page.getByRole("alertdialog", { name: "Anfrage ablehnen?" });
    await expect(dialog).toContainText("Ali Rahman wird per E-Mail informiert.");
    await dialog.getByRole("button", { name: "Ablehnen", exact: true }).click();
    await expect(toasts(page).filter({ hasText: "Abgelehnt" })).toContainText("Ali Rahman wird per E-Mail informiert.");
    await expect(sheet.locator("[data-status=declined]")).toBeVisible();
    await closeSheet(sheet);
    // No request left.
    await expect(page.getByText("Keine offenen Anfragen")).toBeVisible();
    expect((await storedBooking(page, named("Jonas Meier"))).status).toBe("confirmed");
    expect((await storedBooking(page, named("Ali Rahman"))).status).toBe("declined");
  });

  test("EG7: a request that lapsed while its sheet was open answers „inzwischen abgelaufen“, in the sheet and to screen readers", async ({ page }) => {
    await openDemo(page);
    const sheet = await openBooking(page, "Ali Rahman");
    await expect(sheet).toContainText(/Antworte bis 10\. Mai, 9:3\d, sonst läuft die Anfrage ab\./);
    // 09:40: the request has lapsed, and the place has not read it since.
    await page.clock.setSystemTime(new Date(PINNED.getTime() + 20 * MINUTE));
    await actions(sheet).getByRole("button", { name: "Annehmen", exact: true }).click();
    await expect(sheet.getByText("Diese Anfrage ist inzwischen abgelaufen.")).toBeVisible();
    await expect(page.locator("[data-bookings-live]")).toHaveText("Diese Anfrage ist inzwischen abgelaufen.");
    // One live region says it, once: the sheet's banner is the visible record and stays silent (Radix keeps every
    // [aria-live] region reachable while the sheet is open, so a second polite status would be read twice).
    const speaking = await page.evaluate((sentence) => {
      const live = [...document.querySelectorAll<HTMLElement>("[aria-live], [role=status], [role=alert], output")].filter((region) => {
        const mode = region.getAttribute("aria-live") ?? (region.getAttribute("role") === "alert" ? "assertive" : "polite");
        return mode !== "off" && region.textContent.includes(sentence);
      });
      return live.map((region) => region.closest("[role=dialog]") ? "in the sheet" : "in the place");
    }, "Diese Anfrage ist inzwischen abgelaufen.");
    expect(speaking).toEqual(["in the place"]);
    await expect(sheet.locator("[data-status=expired]")).toBeVisible();
    await expect(actions(sheet).getByRole("button", { name: "Annehmen", exact: true })).toHaveCount(0);
    await expect(toasts(page).filter({ hasText: "Angenommen" })).toHaveCount(0);
    const ali = await storedBooking(page, named("Ali Rahman"));
    expect(ali.status).toBe("expired");
    expect(ali.events.map((event) => `${event.action}:${event.actor}`)).toEqual(["created:visitor", "expired:system"]);
  });

  test("Nicht erschienen only once the booking has started", async ({ page }) => {
    await openDemo(page);
    let sheet = await openBooking(page, "Mia Schulz");
    await expect(actions(sheet).getByRole("button", { name: "Nicht erschienen" })).toBeVisible();
    await closeSheet(sheet);
    sheet = await openBooking(page, "Lea Brandt");
    await expect(actions(sheet).getByRole("button", { name: "Absagen", exact: true })).toBeVisible();
    await expect(actions(sheet).getByRole("button", { name: "Nicht erschienen" })).toHaveCount(0);
    // Five past eleven: the place reads again when the window gets the focus back, and the action is there.
    await page.clock.setSystemTime(new Date(berlin(TODAY, "11:05")));
    await focusAgain(page);
    const noShow = actions(sheet).getByRole("button", { name: "Nicht erschienen" });
    await expect(noShow).toBeVisible();
    await noShow.click();
    const dialog = page.getByRole("alertdialog", { name: "Als nicht erschienen markieren?" });
    await expect(dialog).toContainText("Lea Brandt bekommt dazu keine Nachricht.");
    await dialog.getByRole("button", { name: "Nicht erschienen", exact: true }).click();
    await expect(toasts(page).filter({ hasText: "Als nicht erschienen markiert" })).toBeVisible();
    await expect(sheet.locator("[data-status=no_show]").first()).toBeVisible();
    expect((await storedBooking(page, named("Lea Brandt"))).status).toBe("no_show");
  });

  test("Buchung eintragen: the overlap and the buffers are hard, the other rules warn with „Trotzdem eintragen“; over the day's e-mail cap the toast says so", async ({ page }) => {
    await openDemo(page);
    let sheet = await openAdd(page);
    // Inside Lea's 11:00–12:00.
    await fillAdd(sheet, { service: "Beratung", place: "Studio", day: TODAY, time: "11:30", name: "Eva Klein" });
    await visibleButton(sheet, "Eintragen").click();
    const taken = sheet.getByText("Diese Zeit überschneidet sich mit einer Buchung oder deren Puffer.");
    await expect(taken).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Trotzdem eintragen" })).toHaveCount(0);
    // After her, inside her 15 minutes of buffer: as hard.
    await sheet.getByLabel("Uhrzeit").fill("12:05");
    await expect(taken).toBeHidden();
    await visibleButton(sheet, "Eintragen").click();
    await expect(taken).toBeVisible();
    expect((await stored(page)).bookings.some(named("Eva Klein"))).toBe(false);
    // In the evening: only a warning, saved with "Trotzdem eintragen".
    await sheet.getByLabel("Uhrzeit").fill("20:00");
    await visibleButton(sheet, "Eintragen").click();
    await expect(sheet.getByText("Außerhalb deiner Zeiten")).toBeVisible();
    await expect(sheet.getByText("Du kannst die Buchung trotzdem eintragen.")).toBeVisible();
    await visibleButton(sheet, "Trotzdem eintragen").click();
    await expect(toasts(page).filter({ hasText: "Buchung eingetragen" })).toContainText("Ohne E-Mail · bitte Eva Klein selbst informieren");
    await expect(sheet).toBeHidden();
    // Its own row is no news here.
    const eva = rows(page).filter({ hasText: "Eva Klein" });
    await expect(eva).toBeVisible();
    await expect(eva).not.toContainText("Neu");
    const stored1 = await storedBooking(page, named("Eva Klein"));
    expect(stored1).toMatchObject({ status: "confirmed", startsAt: berlin(TODAY, "20:00"), flagged: true, mailed: false });

    // With an address: told by e-mail, while the day's five are not used up.
    sheet = await openAdd(page);
    await fillAdd(sheet, { service: "Erstgespräch", place: "Video", day: "2027-05-11", time: "15:00", name: "Paul Neumann", email: "paul.neumann@example.org" });
    await expect(sheet.getByLabel("Sprache der E-Mail")).toHaveValue("de");
    await visibleButton(sheet, "Eintragen").click();
    await expect(toasts(page).filter({ hasText: "Paul Neumann" })).toContainText("Paul Neumann wird per E-Mail informiert.");
    await expect(sheet).toBeHidden();

    await fillMailCap(page, TODAY);
    sheet = await openAdd(page);
    await fillAdd(sheet, { service: "Erstgespräch", place: "Video", day: "2027-05-11", time: "16:00", name: "Rita Sommer", email: "rita.sommer@example.org" });
    await visibleButton(sheet, "Eintragen").click();
    await expect(toasts(page).filter({ hasText: "Rita Sommer" })).toContainText("Keine E-Mail: Das Tageslimit ist erreicht · bitte Rita Sommer selbst informieren");
    const rita = await storedBooking(page, named("Rita Sommer"));
    expect(rita).toMatchObject({ status: "confirmed", mailed: false, visitorEmail: "rita.sommer@example.org" });
    expect(rita.mails).toEqual([]);
  });

  test("Abwesenheit eintragen blocks the time: the move offers nothing that day, the week shows it", async ({ page, isMobile }) => {
    await openDemo(page);
    await fromMore(page, "Abwesenheit eintragen");
    const sheet = page.getByRole("dialog", { name: "Abwesenheit eintragen" });
    await expect(sheet.locator("[data-time-off-form]")).toBeVisible();
    await sheet.getByLabel("Von", { exact: true }).fill("2027-05-12");
    await sheet.getByLabel("Bis", { exact: true }).fill("2027-05-12");
    await sheet.getByLabel(/^Bezeichnung/).fill("Zahnarzt");
    await visibleButton(sheet, "Eintragen").click();
    await expect(toasts(page).filter({ hasText: "Abwesenheit eingetragen" })).toBeVisible();
    await expect(sheet).toBeHidden();
    expect((await stored(page)).calendar.timeOff).toContainEqual(expect.objectContaining({ label: "Zahnarzt", fromDay: "2027-05-12", toDay: "2027-05-12" }));

    // Ali's request lies in it and stays; moving it, that day offers nothing, the day before does.
    const detail = await openBooking(page, "Ali Rahman");
    await actions(detail).getByRole("button", { name: "Verschieben" }).click();
    const view = detail.locator("[data-move-view]");
    await expect(view.getByText("An diesem Tag ist keine Zeit frei.")).toBeVisible();
    await expect(view.getByRole("button", { name: /^Mi\.?\s*12 Mai, geschlossen$/ })).toHaveAttribute("aria-pressed", "true");
    await view.getByRole("button", { name: /^Di\.?\s*11 Mai, / }).click();
    await expect(view.locator('input[name="move-times"]').first()).toBeAttached();
    // Back to the detail (a phone shows Back where the X was), then closed: nothing moved.
    await visibleButton(detail, "Zurück").click();
    await expect(actions(detail)).toBeVisible();
    await closeSheet(detail);

    // The week (from lg) names it.
    if (!isMobile) await expect(page.locator("[data-time-grid] [data-cell=timeOff]").filter({ hasText: "Abwesenheit: Zahnarzt" })).toBeVisible();
  });

  test("Zeiten: a Bundesland with its partial holidays in Germany; outside Germany no Bundesland, the note and its way to Abwesenheit", async ({ page }) => {
    await openDemo(page, { pane: "hours" });
    const region = page.getByRole("combobox", { name: "Bundesland" });
    await expect(region).toHaveValue("DE-BE");
    await expect(page.locator('[data-holiday="2027-05-17"]')).toContainText("Pfingstmontag");
    // Bavaria: Mariä Himmelfahrt holds only in parts of it, and asks.
    await region.selectOption({ label: "Bayern" });
    await expect(toasts(page).filter({ hasText: "Bundesland gespeichert" })).toBeVisible();
    const partial = page.locator('[data-holiday="2027-08-15"]');
    await expect(partial).toContainText("nur in Teilen des Landes");
    await expect(partial.getByRole("switch")).toHaveAccessibleName(/^Hier geschlossen\? Mariä Himmelfahrt/);

    const zone = page.getByRole("combobox", { name: "Stadt oder Zeitzone" });
    await zone.fill("New York");
    await page.getByRole("option", { name: /New York/ }).first().click();
    await expect(toasts(page).filter({ hasText: "Zeitzone gespeichert" })).toBeVisible();
    const elsewhere = page.locator("[data-holidays-elsewhere]");
    await expect(elsewhere).toContainText("Feiertage für Vereinigte Staaten berechnen wir noch nicht · freie Tage unter Abwesenheit eintragen");
    await expect(page.getByRole("combobox", { name: "Bundesland" })).toHaveCount(0);
    await expect(page.locator("[data-holidays]")).toHaveCount(0);
    expect((await stored(page)).settings).toMatchObject({ timeZone: "America/New_York", holidayRegion: null });
    await elsewhere.getByRole("button", { name: "Abwesenheit eintragen" }).click();
    await expect(page.getByRole("dialog", { name: "Abwesenheit eintragen" })).toBeVisible();
  });

  test("CSV: 26 named columns, one row per booking, and a name starting with = written as text", async ({ page }) => {
    await openDemo(page);
    const formula = '=HYPERLINK("https://example.com/x","Klick")';
    const sheet = await openAdd(page);
    await fillAdd(sheet, { service: "Erstgespräch", place: "Video", day: "2027-05-11", time: "16:00", name: formula });
    await visibleButton(sheet, "Eintragen").click();
    await expect(sheet).toBeHidden();

    const download = page.waitForEvent("download");
    await fromMore(page, "Als CSV exportieren");
    const file = await download;
    expect(file.suggestedFilename()).toBe("buchungen-2027-05-10.csv");
    const text = await readFile(await file.path(), "utf8");
    // A byte-order mark, so spreadsheets read UTF-8; lines end in CRLF.
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const lines = text.slice(1).split("\r\n");
    expect(csvCells(lines[0] ?? "")).toEqual([...CSV_COLUMNS]);
    expect(lines).toHaveLength(1 + 9);
    for (const line of lines) expect(csvCells(line), line).toHaveLength(CSV_COLUMNS.length);
    // The formula stays text: an apostrophe in front, its quotes doubled.
    expect(text).toContain(`"'=HYPERLINK(""https://example.com/x"",""Klick"")"`);
    const lea = lines.map(csvCells).find((cells) => cells[13] === "Lea Brandt");
    expect(lea?.slice(1, 13)).toEqual(["Bestätigt", "Buchungsseite", "2027-05-10 11:00", "2027-05-10 12:00", "Europe/Berlin", "60", "Beratung", "Studio", "Studio", "Festpreis", "90.00", "EUR"]);
    // How she booked: her language and zone, what happened, and the proof of each e-mail.
    expect(lea?.slice(22, 24)).toEqual(["Deutsch", "Europe/Berlin"]);
    expect(lea?.[24]).toMatch(/^2027-05-\d{2} \d{2}:\d{2} · Gebucht · von der buchenden Person$/);
    expect(lea?.[25]).toMatch(/^2027-05-\d{2} \d{2}:\d{2} · Bestätigung · Wartet$/);
    // The own entry: no e-mail went out for it.
    const own = lines.map(csvCells).find((cells) => cells[13]?.includes("HYPERLINK"));
    expect(own?.[24]).toMatch(/ · Gebucht · von dir$/);
    expect(own?.[25]).toBe("");
    await expect(toasts(page).filter({ hasText: "9 Buchungen exportiert" })).toBeVisible();
  });

  test("Meine Daten exportieren carries the bookings, and of a connected calendar no address (§17)", async ({ page }) => {
    await openDemo(page, { pane: "options" });
    const words = de.app.bookings.options.calendars;
    const group = page.locator("#kalender");
    await group.getByRole("button", { name: words.add, exact: true }).click();
    const sheet = page.getByRole("dialog", { name: words.sheet.title });
    await sheet.getByRole("textbox", { name: words.sheet.url }).fill("https://calendar.google.com/calendar/ical/mila/private-a1b2c3/basic.ics");
    await sheet.getByRole("textbox", { name: words.sheet.label }).fill("Privat");
    await visibleButton(sheet, words.sheet.submit).click();
    await expect(group.locator("[data-calendar]")).toHaveAttribute("data-calendar-status", "read");
    const text = await exportedData(page);
    const data = JSON.parse(text) as { site: unknown; bookings: { settings: { timeZone: string }; acceptances: unknown[]; services: { title: string }[]; calendars: Record<string, unknown>[]; busyTimes: unknown[]; bookings: { visitorName: string | null; events: unknown[] }[] } };
    expect(data.site).toBeTruthy();
    expect(data.bookings.settings.timeZone).toBe("Europe/Berlin");
    expect(data.bookings.acceptances).toHaveLength(1);
    expect(data.bookings.services.map((service) => service.title)).toContain("Beratung");
    expect(data.bookings.bookings).toHaveLength(8);
    expect(data.bookings.bookings.find((booking) => booking.visitorName === "Lea Brandt")?.events).toHaveLength(1);
    expect(data.bookings.calendars.map((calendar) => Object.keys(calendar))).toEqual([["label", "createdAt", "lastReadAt", "lastOkAt"]]);
    expect(data.bookings.calendars[0]?.label).toBe("Privat");
    // The demo draws its calendar's weeks as far as somebody looks.
    expect(data.bookings.busyTimes).not.toEqual([]);
    expect(text).not.toMatch(/private-a1b2c3|calendar\.google/);
  });

  test("Meine Daten exportieren says that it is at work, and a second tap meanwhile makes no second file", async ({ page }) => {
    await openDemo(page);
    await page.goto("/de/app/settings");
    const row = page.getByRole("button", { name: "Meine Daten exportieren", exact: true });
    await expect(row).toBeVisible();
    let files = 0;
    page.on("download", () => (files += 1));
    // The bookings' part of the file is loaded with the first tap: that takes its time here.
    await page.route(/\/_next\/static\/chunks\//, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    const download = page.waitForEvent("download");
    await row.click();
    await expect(row).toHaveAttribute("aria-busy", "true");
    await row.click({ force: true });
    await download;
    await expect(row).not.toHaveAttribute("aria-busy", "true");
    await page.waitForTimeout(2000);
    expect(files).toBe(1);
  });

  test("search by name and by booking number; Gehe zu Datum starts the list at that day, or ends it there for a past day", async ({ page }) => {
    await openDemo(page);
    const search = page.getByRole("searchbox", { name: "Buchungen durchsuchen" });
    await search.fill("haddad");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Sara Haddad");
    const reference = (await storedBooking(page, named("Tom Becker"))).reference;
    await search.fill(reference.toLowerCase());
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Tom Becker");
    await search.fill("Niemand");
    await expect(page.getByText("Nichts gefunden für „Niemand“")).toBeVisible();
    await search.fill("");
    await expect(rows(page)).toHaveCount(6);

    await page.getByRole("button", { name: "Gehe zu Datum" }).click();
    let sheet = page.getByRole("dialog", { name: "Gehe zu Datum" });
    await sheet.locator('[data-day="2027-05-19"]').click();
    await expect(sheet).toBeHidden();
    await expect(page.locator('[data-go-to="2027-05-19"]')).toHaveText("Ab Mittwoch, 19. Mai");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText("Tom Becker");
    // A past day: the past bookings, up to that day.
    await page.getByRole("button", { name: "Gehe zu Datum" }).click();
    sheet = page.getByRole("dialog", { name: "Gehe zu Datum" });
    await sheet.locator('[data-day="2027-05-09"]').click();
    await expect(page.getByRole("radio", { name: "Vergangen" })).toHaveAttribute("aria-checked", "true");
    await expect(page.locator('[data-go-to="2027-05-09"]')).toHaveText("Bis Sonntag, 9. Mai");
    await expect(rows(page).first()).toContainText("Nora Weiss");
    await page.getByRole("button", { name: "Datum entfernen" }).click();
    await expect(page.locator("[data-go-to]")).toHaveCount(0);
  });

  test("a booking made in another tab appears here on focus, marked Neu, and is announced", async ({ page, context }) => {
    await openDemo(page);
    await expect(page.locator("[data-bookings-live]")).toHaveText("");
    const other = await context.newPage();
    await other.goto("/de/app/bookings");
    await ready(other, "overview");
    const sheet = await openAdd(other);
    await fillAdd(sheet, { service: "Erstgespräch", place: "Video", day: "2027-05-11", time: "17:00", name: "Nina Berg" });
    await visibleButton(sheet, "Eintragen").click();
    await expect(toasts(other).filter({ hasText: "Buchung eingetragen" })).toBeVisible();
    // The tab that made it says nothing about it; this one has not read it yet.
    await expect(other.locator("[data-bookings-live]")).toHaveText("");
    await expect(rows(page).filter({ hasText: "Nina Berg" })).toHaveCount(0);

    await page.bringToFront();
    await focusAgain(page);
    const row = rows(page).filter({ hasText: "Nina Berg" });
    await expect(row).toBeVisible();
    await expect(row).toContainText("Neu");
    await expect(page.locator("[data-bookings-live]")).toHaveText("Eine neue Buchung ist eingegangen.");
    await other.close();
  });

  test("EG1: the detail shows Gebucht von (a tap copies) and the status history; the e-mails read Wartet", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openDemo(page);
    let sheet = await openBooking(page, "Jonas Meier");
    const person = sheet.getByRole("region", { name: "Gebucht von" });
    for (const value of ["Jonas Meier", "jonas.meier@example.com", "+49 170 5550101", "Lindenstraße 4, 10969 Berlin", "Bitte klingeln bei Meier, 2. Stock."]) await expect(person).toContainText(value);
    await person.getByRole("button", { name: "E-Mail kopieren: jonas.meier@example.com" }).click();
    await expect(toasts(page).filter({ hasText: "E-Mail kopiert" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("jonas.meier@example.com");
    const history = sheet.locator("[data-history] li");
    await expect(history).toHaveCount(1);
    await expect(history.first()).toContainText("Gebucht · Jonas Meier");
    const mails = sheet.locator("[data-mails] li");
    await expect(mails).toHaveCount(1);
    await expect(mails.first()).toContainText("Anfrage erhalten · an Jonas Meier");
    await expect(mails.first().locator("[data-mail-state]")).toHaveText("Wartet");
    // Accepting writes the next line and the next e-mail, waiting too until the sender is there (plan B5).
    await actions(sheet).getByRole("button", { name: "Annehmen", exact: true }).click();
    await expect(history).toHaveCount(2);
    await expect(history.nth(1)).toContainText("Angenommen · von dir");
    await expect(mails).toHaveCount(2);
    await expect(mails.nth(1)).toContainText("Bestätigung · an Jonas Meier");
    await expect(sheet.locator("[data-mails] [data-mail-state=queued]")).toHaveCount(2);
    await closeSheet(sheet);

    // A booking the owner added says so, and that no e-mail goes out without an address.
    sheet = await openBooking(page, "Tom Becker");
    await expect(sheet).toContainText("Von dir eingetragen");
    await expect(sheet.locator("[data-history] li").first()).toContainText("Gebucht · von dir");
    await expect(sheet).toContainText("Ohne E-Mail-Adresse gehen keine E-Mails raus.");
  });

  test("MAIL-1: each e-mail says where it is in plain words; an unclear one asks to check and is never offered again", async ({ page }) => {
    await openDemo(page);
    // The demo sends nothing, so its e-mails only wait or are replaced. Here the states the sender writes (plan B5) are
    // put into the store as my_booking_notifications would answer them, to see every word the owner can meet.
    await page.evaluate(([stamp, old]) => {
      const demo = JSON.parse(localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session?: { accountId?: string } };
      const key = `linkyo.demoBookings.${demo.session?.accountId ?? ""}`;
      const data = JSON.parse(localStorage.getItem(key) ?? "{}") as { bookings: { visitorName: string; startsAt: string; mails: unknown[] }[] };
      const lea = data.bookings.find((booking) => booking.visitorName === "Lea Brandt");
      if (!lea) throw new Error("no Lea in the sample");
      const mail = (id: string, kind: string, recipient: string, state: string, delivery: string | null, at = stamp) => ({ id, kind, recipient, state, delivery, sequence: 0, createdAt: at, expiresAt: state === "expired" ? stamp : lea.startsAt, dueAt: at, sentAt: state === "sent" ? at : null });
      lea.mails = [
        mail("m-accepted", "confirmation", "visitor", "sent", "accepted"),
        mail("m-delivered", "updated", "visitor", "sent", "delivered"),
        mail("m-late", "request_received", "visitor", "expired", null),
        mail("m-failed", "declined", "visitor", "failed", null),
        mail("m-unknown", "cancelled", "visitor", "unknown", null),
        mail("m-owner", "owner_new", "owner", "unknown", null),
        // Sent three days ago and no final word since: past the 48 hours the job asks, so "Gesendet", not "Unterwegs" (F9).
        mail("m-old", "link_resend", "visitor", "sent", "accepted", old),
      ];
      localStorage.setItem(key, JSON.stringify(data));
    }, [new Date(PINNED.getTime() - 60 * MINUTE).toISOString(), new Date(PINNED.getTime() - 72 * 60 * MINUTE).toISOString()]);
    await page.reload();
    await ready(page, "overview");
    const sheet = await openBooking(page, "Lea Brandt");
    const mails = sheet.locator("[data-mails] li");
    await expect(mails.locator("[data-mail-state]")).toHaveText(["Unterwegs", "Zugestellt", "Nicht gesendet (zu spät)", "Fehlgeschlagen", "Unklar", "Unklar", "Gesendet"]);
    await expect(mails.nth(0).locator("[data-mail-state]")).toHaveAttribute("data-mail-state", "accepted");
    // A sent row shows when it went out (F10).
    await expect(mails.nth(0)).toContainText("gesendet am");
    // Unclear: it may have gone out, so nothing offers to send it again; the owner is told what to do.
    const unclear = mails.filter({ hasText: "Absage" });
    await expect(unclear.locator("[data-mail-hint]")).toHaveText("Ob diese E-Mail rausging, lässt sich nicht sicher sagen. Sie wird nicht noch einmal gesendet. Frag am besten bei Lea Brandt nach.");
    await expect(unclear.getByRole("button")).toHaveCount(0);
    await expect(mails.filter({ hasText: "an dich" }).locator("[data-mail-hint]")).toHaveText(/Schau am besten in dein Postfach\.$/);
    // A failed one can go again; one on its way or delivered cannot.
    await expect(sheet.getByRole("button", { name: "Erneut senden" })).toHaveCount(1);
    await expect(mails.filter({ hasText: "Ablehnung" }).getByRole("button", { name: "Erneut senden" })).toBeVisible();
    await expect(sheet).not.toContainText(/TEM|Outbox|Postausgang/);
  });

  test("F3: a booking the person cancelled shows the reason they gave, as the manage page promised them; the creator e-mail's ?booking= opens it", async ({ page }) => {
    await openDemo(page);
    const id = await page.evaluate(() => {
      const demo = JSON.parse(localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session?: { accountId?: string } };
      const key = `linkyo.demoBookings.${demo.session?.accountId ?? ""}`;
      const data = JSON.parse(localStorage.getItem(key) ?? "{}") as { bookings: { id: string; visitorName: string; status: string; cancelReason: string | null }[] };
      const lea = data.bookings.find((booking) => booking.visitorName === "Lea Brandt");
      if (!lea) throw new Error("no Lea in the sample");
      lea.status = "cancelled_visitor";
      lea.cancelReason = "Ich bin leider krank.";
      localStorage.setItem(key, JSON.stringify(data));
      return lea.id;
    });
    // A cancelled booking leaves the agenda; the creator's e-mail links to it (`?booking=`, B5 review F12).
    await page.goto(`/de/app/bookings?booking=${encodeURIComponent(id)}`);
    const sheet = detailSheet(page);
    await expect(sheet.getByRole("heading", { name: "Lea Brandt", exact: true })).toBeVisible();
    await expect(sheet.locator("[data-status=cancelled_visitor]")).toBeVisible();
    const reason = sheet.locator("[data-cancel-reason]");
    await expect(reason).toContainText("Grund der Absage");
    await expect(reason).toContainText("Ich bin leider krank.");
  });

  test("Honest reminders: the demo has no job, so Optionen offers no reminder and the detail lists no reminder e-mail", async ({ page }) => {
    await openDemo(page, { pane: "options" });
    await expect(page.locator("[data-accept]")).toBeVisible();
    await expect(page.locator("[data-reminders]")).toHaveCount(0);
    await expect(page.locator("[data-bookings-options]")).not.toContainText(/Erinnerung/);
    // A reminder row the store keeps (the database writes one for every confirmed booking) is not shown either.
    await page.evaluate((stamp) => {
      const demo = JSON.parse(localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session?: { accountId?: string } };
      const key = `linkyo.demoBookings.${demo.session?.accountId ?? ""}`;
      const data = JSON.parse(localStorage.getItem(key) ?? "{}") as { bookings: { visitorName: string; startsAt: string; mails: unknown[] }[] };
      const lea = data.bookings.find((booking) => booking.visitorName === "Lea Brandt");
      if (!lea) throw new Error("no Lea in the sample");
      lea.mails.push({ id: "m-reminder", kind: "reminder", recipient: "visitor", state: "queued", delivery: null, sequence: 0, createdAt: stamp, expiresAt: lea.startsAt });
      localStorage.setItem(key, JSON.stringify(data));
    }, PINNED.toISOString());
    await page.goto("/de/app/bookings");
    await ready(page, "overview");
    const sheet = await openBooking(page, "Lea Brandt");
    await expect(sheet.locator("[data-mails] li")).toHaveCount(1);
    await expect(sheet.locator("[data-mails]")).toContainText("Bestätigung");
    await expect(sheet).not.toContainText(/Erinnerung/);
  });

  test("EG18a: Angaben löschen clears one booking or all of the person's, never one still to come", async ({ page }) => {
    await openDemo(page);
    let sheet = await openBooking(page, "Lea Brandt");
    await expect(actions(sheet).getByRole("button", { name: "Angaben löschen" })).toHaveCount(0);
    await closeSheet(sheet);

    await page.getByRole("radio", { name: "Vergangen" }).click();
    const reference = (await storedBooking(page, named("Nora Weiss"))).reference;
    sheet = await openBooking(page, "Nora Weiss");
    await actions(sheet).getByRole("button", { name: "Angaben löschen" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Angaben löschen?" });
    await expect(dialog).toContainText("Name, E-Mail, Telefon, Adresse und Notiz von Nora Weiss werden gelöscht.");
    await dialog.getByRole("switch", { name: /^Auch bei allen anderen Buchungen von Nora Weiss/ }).click();
    await dialog.getByRole("button", { name: "Löschen", exact: true }).click();
    await expect(toasts(page).filter({ hasText: "Angaben gelöscht" })).toBeVisible();
    await expect(sheet.getByRole("region", { name: "Gebucht von" })).toContainText("Die Angaben zur Person sind gelöscht.");
    await expect(sheet.locator("[data-history] li").last()).toContainText("Angaben gelöscht · von dir");
    // The proofs of her e-mails go with her details.
    await expect(sheet.locator("[data-mails]")).toHaveCount(0);
    await expect(sheet.getByRole("region", { name: "E-Mails" })).toContainText("Mit den Angaben der Person wurden auch die Nachweise über E-Mails gelöscht.");
    await expect(actions(sheet).getByRole("button", { name: "Angaben löschen" })).toHaveCount(0);
    const nora = await storedBooking(page, (booking) => booking.reference === reference);
    expect(nora).toMatchObject({ visitorName: null, visitorEmail: null, visitorPhone: null, visitorAddress: null, visitorNote: null, status: "confirmed", mailed: false, mails: [] });
  });

  test("§17: without the contract and the health answer, Buchung eintragen names both and leads to Optionen; with both given the form is there", async ({ page }) => {
    await openDemo(page);
    await withoutAgreement(page);
    await page.reload();
    await ready(page, "overview");
    const open = async () => {
      await visibleButton(page.locator("#main"), "Buchung eintragen").click();
      const sheet = page.getByRole("dialog", { name: "Buchung eintragen" });
      await expect(sheet).toBeVisible();
      return sheet;
    };
    let sheet = await open();
    await expect(gaps(sheet)).toHaveAttribute("data-agreement", "dpa health");
    await expect(sheet.getByRole("listitem")).toHaveText(["Vertrag zur Auftragsverarbeitung (AVV) akzeptieren", "Frage nach Gesundheit und Schweigepflicht beantworten"]);
    await expect(sheet.locator("[data-add-booking]")).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: "Eintragen", exact: true })).toHaveCount(0);

    // The way there closes the sheet and goes to the first of the two: the legal notice's card stands above it, and on a
    // phone it alone would fill the screen.
    await sheet.getByRole("link", { name: "Zu den Optionen" }).click();
    await ready(page, "options");
    await expect(sheet).toBeHidden();
    await expect(page.locator("[data-gate-reason]").first()).toHaveAttribute("data-gate-reason", "legal");
    await atCard(page, "dpa");
    await expect(page).toHaveURL(/\/app\/bookings\/options$/);
    await page.locator("[data-gate-reason=dpa]").getByRole("button", { name: "Akzeptieren", exact: true }).click();
    await expect(page.locator("[data-gate-reason=dpa]")).toHaveCount(0);
    // Its button is gone with the card: the focus goes on to the next one.
    await expect(page.locator("[data-gate-reason=health] h3")).toBeFocused();

    // One of the two is not enough, and only what is missing is named.
    await page.getByRole("tab", { name: "Übersicht" }).click();
    await ready(page, "overview");
    sheet = await open();
    await expect(gaps(sheet)).toHaveAttribute("data-agreement", "health");
    await sheet.getByRole("link", { name: "Zu den Optionen" }).click();
    await ready(page, "options");
    await atCard(page, "health");
    const question = page.locator("[data-gate-reason=health]");
    await question.getByRole("radio", { name: "Ja" }).click();
    await expect(toasts(page).filter({ hasText: "Antwort gespeichert" })).toBeVisible();

    // "Yes" is an answer: nobody is asked again, and the sheet says why there is no form.
    await page.getByRole("tab", { name: "Übersicht" }).click();
    await ready(page, "overview");
    sheet = await open();
    await expect(sheet).toContainText("Für Gesundheitsdaten, andere besonders geschützte Angaben und Berufe mit Schweigepflicht sind Buchungen zurzeit nicht verfügbar.");
    await expect(sheet.getByRole("listitem")).toHaveCount(0);
    await sheet.getByRole("link", { name: "Zu den Optionen" }).click();
    await ready(page, "options");
    await question.getByRole("radio", { name: "Nein" }).click();
    await expect(question).toHaveCount(0);

    await page.getByRole("tab", { name: "Übersicht" }).click();
    await ready(page, "overview");
    const form = await openAdd(page);
    await fillAdd(form, { service: "Erstgespräch", place: "Video", day: "2027-05-11", time: "16:00", name: "Paul Neumann" });
    await visibleButton(form, "Eintragen").click();
    await expect(form).toBeHidden();
    await expect(rows(page).filter({ hasText: "Paul Neumann" })).toHaveCount(1);
  });

  test("§17: what is typed stays when the contract or the answer goes missing meanwhile, on the way to Optionen and back too", async ({ page }) => {
    await openDemo(page);
    const sheet = await openAdd(page);
    await fillAdd(sheet, { service: "Erstgespräch", place: "Video", day: "2027-05-11", time: "16:00", name: "Paul Neumann", email: "paul@example.com" });
    const name = sheet.getByLabel("Name", { exact: true });
    await name.focus();
    // Another tab, a new version of the contract: the place reads it when the window gets the focus back.
    await withoutAgreement(page);
    await focusAgain(page);
    const news = sheet.getByRole("status").filter({ has: page.locator("[data-agreement]") });
    await expect(news).toContainText("Das fehlt noch");
    await expect(gaps(sheet)).toHaveAttribute("data-agreement", "dpa health");
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("Paul Neumann");
    // Emptied, the form stands all the same: it does not go while somebody writes in it.
    await name.fill("");
    await expect(name).toBeFocused();
    await name.fill("Paul Neumann");

    // Saved anyway, it is refused in words, and nothing is lost.
    await visibleButton(sheet, "Eintragen").click();
    await expect(sheet.getByRole("alert")).toContainText("Akzeptiere zuerst in den Optionen die aktuelle Fassung des Vertrags zur Auftragsverarbeitung (AVV).");
    await expect(gaps(sheet)).toHaveAttribute("data-agreement", "dpa health");
    await expect(name).toHaveValue("Paul Neumann");

    // To Optionen without a question, for it is all there again afterwards.
    await sheet.getByRole("link", { name: "Zu den Optionen" }).click();
    await ready(page, "options");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await page.locator("[data-gate-reason=dpa]").getByRole("button", { name: "Akzeptieren", exact: true }).click();
    await page.locator("[data-gate-reason=health]").getByRole("radio", { name: "Nein" }).click();
    await expect(page.locator("[data-gate-reason=health]")).toHaveCount(0);
    await page.getByRole("tab", { name: "Übersicht" }).click();
    await ready(page, "overview");
    const again = await openAdd(page);
    await expect(gaps(again)).toHaveCount(0);
    await expect(again.getByRole("alert")).toHaveCount(0);
    await expect(again.getByLabel("Name", { exact: true })).toHaveValue("Paul Neumann");
    await expect(again.getByLabel("E-Mail (optional)")).toHaveValue("paul@example.com");
    await expect(again.getByLabel("Datum")).toHaveValue("2027-05-11");
    // The other ways out still ask before anything typed is thrown away, and then it is gone.
    await page.keyboard.press("Escape");
    await page.getByRole("alertdialog").getByRole("button", { name: "Verwerfen", exact: true }).click();
    await expect(again).toBeHidden();
    await openAdd(page);
    await expect(again.getByLabel("Name", { exact: true })).toHaveValue("");
  });

  test("§17: a contract accepted in an earlier version whose time is over is asked for as the new version it is", async ({ page }) => {
    await openDemo(page);
    await withoutAgreement(page, "2025-01-01");
    await page.reload();
    await ready(page, "overview");
    await visibleButton(page.locator("#main"), "Buchung eintragen").click();
    const sheet = page.getByRole("dialog", { name: "Buchung eintragen" });
    await expect(sheet.getByRole("listitem").first()).toHaveText("Neue Fassung des Vertrags zur Auftragsverarbeitung (AVV) akzeptieren");
    await sheet.getByRole("link", { name: "Zu den Optionen" }).click();
    await ready(page, "options");
    await atCard(page, "dpa");
    await expect(page.locator("[data-gate-reason=dpa] h3")).toHaveText("Neue Fassung der AVV nicht akzeptiert");
    // The row under "Rechtliches" says the same: that one was accepted, and that it is the new one that is missing.
    const row = page.locator("[data-bookings-options] li").filter({ hasText: "Auftragsverarbeitung (AVV)Akzeptiert" });
    await expect(row).toContainText(/Akzeptiert · Fassung \u20662025-01-01\u2069 · Neue Fassung der AVV nicht akzeptiert$/);
  });

  for (const [lang, words] of [["de", de], ["en", en], ["ar", ar]] as const) {
    test(`ADR 0142, ${lang}: Optionen names both texts and what accepting means, opens each beside it, and its row then leads to the accepted version; axe 0`, async ({ page }) => {
      const { dpa } = words.app.bookings.options;
      await openDemo(page, { locale: lang });
      await withoutAgreement(page);
      await page.goto(`/${lang}/app/bookings/options`);
      await ready(page, "options");
      const card = page.locator("[data-gate-reason=dpa]");
      await expect(card.locator("[data-dpa-agree]")).toContainText(AVV_NEWEST);
      await expect(card.locator("[data-dpa-agree]")).toContainText(dpa.agree.split("{company}")[0]?.trim() ?? "-");
      for (const sentence of [dpa.points.processors, dpa.save, dpa.german]) await expect(card).toContainText(sentence);
      await opensBothTexts(page, card, words, lang);
      await expect(card).toBeVisible();
      await settle(page);
      expect(await axe(page)).toEqual([]);
      expect(await smallTargets(page)).toEqual([]);
      expect(await sideways(page)).toEqual({ page: false, sheet: false });

      await card.getByRole("button", { name: dpa.accept, exact: true }).click();
      await expect(card).toHaveCount(0);
      await expect(toasts(page).filter({ hasText: dpa.accepted })).toBeVisible();
      const row = page.locator(`[data-bookings-options] a[href="/${lang}/avv/${AVV_NEWEST}"]`);
      await expect(row).toBeVisible();
      await expect(row).toHaveAttribute("target", "_blank");
      await settle(page);
      expect(await axe(page)).toEqual([]);
    });
  }

  test("Leistungen: a price says what it means, once under the rows and on every price that is one", async ({ page }) => {
    await openDemo(page, { pane: "services" });
    const words = de.app.bookings.services;
    await visibleButton(page.locator("#main"), words.add).click();
    const sheet = page.getByRole("dialog", { name: words.new });
    const price = sheet.getByLabel(words.price, { exact: true });
    const hint = sheet.locator("[data-price-hint]");
    await expect(price).toHaveValue("free");
    await expect(hint).toHaveCount(0);
    await expect(price.locator("option")).toHaveText([words.priceModes.fixed, words.priceModes.free]);
    await price.selectOption("fixed");
    await expect(hint).toHaveText(words.priceHint);
    await expect(price).toHaveAccessibleDescription(words.priceHint);
    await visibleButton(sheet, words.addOption).click();
    await price.nth(1).selectOption("fixed");
    await expect(hint).toHaveCount(1);
    await expect(price.nth(1)).toHaveAccessibleDescription(words.priceHint);
    await settle(page);
    expect(await axe(page)).toEqual([]);
    for (const at of [0, 1]) await price.nth(at).selectOption("free");
    await expect(hint).toHaveCount(0);
    await expect(price.first()).not.toHaveAttribute("aria-describedby");
  });

  test("Leistungen: with a price the creator says whether the contract can be withdrawn from; an exception shows the law, and the choice is kept (ADR 0143)", async ({ page }) => {
    await openDemo(page, { pane: "services" });
    const words = de.app.bookings.services;
    const open = async (title: string) => {
      await page.locator(`[data-service="${title}"]`).getByRole("button").first().click();
      const sheet = page.getByRole("dialog").filter({ has: page.locator("[data-withdrawal]") });
      await expect(sheet).toBeVisible();
      return sheet;
    };
    let sheet = await open("Beratung");
    const right = sheet.getByLabel(words.withdrawal.label, { exact: true });
    await expect(right).toHaveValue("standard");
    await expect(right.locator("option")).toHaveText([words.withdrawal.standard, words.withdrawal.leisure]);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    // The urgent repair is there only for a paid home visit.
    sheet = await open("Hausbesuch");
    await expect(right).toHaveValue("standard");
    await expect(right.locator("option")).toHaveText([words.withdrawal.standard, words.withdrawal.leisure, words.withdrawal.urgent]);
    await expect(right).toHaveAccessibleDescription(words.withdrawal.standardHint);
    await expect(sheet.locator("[data-withdrawal-law]")).toHaveCount(0);
    for (const kind of ["urgent", "leisure"] as const) {
      await right.selectOption(kind);
      await expect(right).toHaveAccessibleDescription(words.withdrawal[`${kind}Hint`]);
      await expect(sheet.locator("[data-withdrawal-law]")).toHaveText(EXCEPTION_LAW[kind]);
      await expect(sheet.locator("[data-withdrawal-warn]")).toHaveText(words.withdrawal.warn);
    }
    await settle(page);
    expect(await axe(page)).toEqual([]);
    expect(await sideways(page)).toEqual({ page: false, sheet: false });
    await visibleButton(sheet, de.app.edit.save).click();
    await expect(sheet).toBeHidden();
    const kept = await page.evaluate(() => {
      const demo = JSON.parse(localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session?: { accountId?: string } };
      const data = JSON.parse(localStorage.getItem(`linkyo.demoBookings.${demo.session?.accountId ?? ""}`) ?? "{}") as { services: { title: string; withdrawal: string }[] };
      return data.services.find((entry) => entry.title === "Hausbesuch")?.withdrawal;
    });
    expect(kept).toBe("leisure");
    sheet = await open("Hausbesuch");
    await expect(sheet.getByLabel(words.withdrawal.label, { exact: true })).toHaveValue("leisure");
    // Without a price there is no contract that costs something, and nothing to choose.
    const prices = sheet.getByLabel(words.price, { exact: true });
    for (let at = 0; at < (await prices.count()); at++) await prices.nth(at).selectOption("free");
    await expect(sheet.locator("[data-withdrawal]")).toHaveCount(0);
  });

  for (const [lang, words] of [["de", de], ["en", en], ["ar", ar]] as const) {
    test(`Leistungen, ${lang}: whichever answer about the right to withdraw is chosen stands in its field in full, at 320 px too (ADR 0143)`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 720 });
      await openDemo(page, { pane: "services", locale: lang });
      await page.locator("[data-service]").nth(2).getByRole("button").first().click();
      const right = page.getByRole("dialog").getByLabel(words.app.bookings.services.withdrawal.label, { exact: true });
      await expect(right.locator("option")).toHaveCount(3);
      const cut = await right.evaluate((field: HTMLSelectElement) => {
        const style = getComputedStyle(field);
        const room = field.clientWidth - parseFloat(style.paddingInlineStart) - parseFloat(style.paddingInlineEnd);
        const ruler = document.createElement("span");
        Object.assign(ruler.style, { position: "absolute", whiteSpace: "pre", font: style.font, letterSpacing: style.letterSpacing });
        document.body.append(ruler);
        const over = [...field.options].flatMap((option) => {
          ruler.textContent = option.label;
          const width = ruler.getBoundingClientRect().width;
          return width > room ? [`${option.label}: ${String(Math.ceil(width))} of ${String(Math.floor(room))}`] : [];
        });
        ruler.remove();
        return over;
      });
      expect(cut).toEqual([]);
    });
  }

  test("ADR 0143: what a paid service still waits for stands on Übersicht and Leistungen, and the way leads to it", async ({ page }) => {
    await openDemo(page);
    const words = de.app.bookings;
    const patch = (legalPhone: string, paymentNote: string) =>
      page.evaluate(
        ([phone, note]) => {
          const demo = JSON.parse(localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session?: { accountId?: string }; sites: Record<string, Record<string, unknown>> };
          const id = demo.session?.accountId ?? "";
          demo.sites[id] = { ...demo.sites[id], legal: { name: "Mira Anders", address: "Lindenstraße 4, 10969 Berlin", email: "mira@example.com", phone } };
          localStorage.setItem("linkyo.demo.v1", JSON.stringify(demo));
          const key = `linkyo.demoBookings.${id}`;
          const data = JSON.parse(localStorage.getItem(key) ?? "{}") as { settings: { paymentNote: string } };
          data.settings.paymentNote = note;
          localStorage.setItem(key, JSON.stringify(data));
        },
        [legalPhone, paymentNote] as const,
      );
    const note = page.locator("[data-paid-note]");
    await patch("", "Bar oder mit Karte.");
    for (const pane of ["overview", "services"] as const) {
      await page.goto(`/de/app/bookings${PANE_PATH[pane]}`);
      await ready(page, pane);
      await expect(note).toContainText(words.gate.paid.phone);
      await expect(note.getByRole("link")).toHaveAttribute("href", "/de/app/settings/legal");
    }
    await settle(page);
    expect(await axe(page)).toEqual([]);

    await patch("+49 30 1234567", "");
    await page.goto("/de/app/bookings");
    await ready(page, "overview");
    await expect(note).toContainText(words.gate.paid.payment);
    await note.getByRole("link", { name: words.options.reasons.toTexts }).click();
    await ready(page, "options");
    const field = page.getByLabel(words.options.texts.payment, { exact: true });
    await expect(field).toBeFocused();
    await expect(field).toBeInViewport();
    await expect(page).toHaveURL(/\/app\/bookings\/options$/);

    await patch("+49 30 1234567", "Bar oder mit Karte.");
    await page.goto("/de/app/bookings");
    await ready(page, "overview");
    await expect(note).toHaveCount(0);
  });

  for (const [lang, words] of [["de", de], ["en", en], ["ar", ar]] as const) {
    test(`ADR 0143, ${lang}: Übersicht holds the withdrawals until each is marked as done; the booking says what was agreed; axe 0`, async ({ page }) => {
      const { withdrawals, detail } = words.app.bookings;
      await openDemo(page, { locale: lang });
      const card = page.locator("[data-withdrawals]");
      const open = card.locator("[data-withdrawal]:not([data-withdrawals-done] *)");
      await expect(card.getByRole("heading", { level: 2 })).toHaveText(withdrawals.title);
      await expect(open).toHaveCount(2);
      const sure = card.locator("[data-withdrawal=cancelled]");
      const unsure = card.locator("[data-withdrawal=unmatched]");
      await expect(unsure).toContainText(withdrawals.unsure);
      await expect(unsure.getByRole("button", { name: withdrawals.open })).toHaveCount(0);
      await expect(sure.getByRole("link", { name: withdrawals.answer })).toHaveAttribute("href", /^mailto:[^?]+@example\.com$/);
      await settle(page);
      expect(await axe(page)).toEqual([]);
      expect(await smallTargets(page)).toEqual([]);
      expect(await sideways(page)).toEqual({ page: false, sheet: false });

      await sure.getByRole("button", { name: withdrawals.open }).click();
      const sheet = detailSheet(page);
      await expect(sheet.locator("[data-withdrawn]")).toHaveText(detail.withdrawn);
      // Booked on 2 May: the fourteenth day is a Sunday and the next one Whit Monday, so the period ends with the 18th.
      await expect(sheet.locator("[data-withdraw-until]")).toContainText("18");
      await expect(sheet.locator("[data-withdrawn-at]")).toContainText(detail.withdrawnAt);
      await expect(sheet.locator("[data-early]")).toContainText(detail.early);
      await expect(sheet.locator("[data-agreed] dt")).toHaveText(detail.agreed);
      await expect(sheet.locator("[data-agreed] dd")).not.toBeEmpty();
      await settle(page);
      expect(await axe(page)).toEqual([]);
      expect(await sideways(page)).toEqual({ page: false, sheet: false });
      await page.keyboard.press("Escape");
      await expect(sheet).toBeHidden();

      // Done: the focus goes on to the next one, and it can be taken back.
      await sure.getByRole("button", { name: withdrawals.done }).click();
      await expect(open).toHaveCount(1);
      await expect(unsure.getByRole("heading")).toBeFocused();
      await toasts(page).getByRole("button", { name: withdrawals.reopen }).click();
      await expect(open).toHaveCount(2);
      await sure.getByRole("button", { name: withdrawals.done }).click();
      await card.getByRole("button", { name: withdrawals.showDone }).click();
      await expect(card.locator("[data-withdrawals-done]").getByRole("button", { name: withdrawals.reopen })).toBeVisible();
      // The news of it lies over the page for a moment.
      await expect(toasts(page)).toHaveCount(0, { timeout: 15_000 });
      // From the top: scrolled, the bar up there may lie across a target.
      await page.evaluate(() => window.scrollTo(0, 0));
      await settle(page);
      expect(await axe(page)).toEqual([]);
      // None open any more: the card is gone, and the focus is on the list.
      await unsure.getByRole("button", { name: withdrawals.done }).click();
      await expect(card).toHaveCount(0);
      await expect(page.locator("#bookings-list")).toBeFocused();
    });
  }

  test("ADR 0143: Übersicht draws five open withdrawals and the rest on demand; the focus goes on to the sixth", async ({ page }) => {
    await openDemo(page);
    await page.evaluate(() => {
      const demo = JSON.parse(localStorage.getItem("linkyo.demo.v1") ?? "{}") as { session?: { accountId?: string } };
      const key = `linkyo.demoBookings.${demo.session?.accountId ?? ""}`;
      const data = JSON.parse(localStorage.getItem(key) ?? "{}") as { withdrawals: { id: string; name: string; sure: boolean }[] };
      const unsure = data.withdrawals.find((entry) => !entry.sure);
      if (!unsure) throw new Error("no withdrawal without a booking");
      data.withdrawals = Array.from({ length: 7 }, (_, at) => ({ ...unsure, id: `w-${String(at)}`, name: `Person ${String(at + 1)}` }));
      localStorage.setItem(key, JSON.stringify(data));
    });
    await page.reload();
    await ready(page, "overview");
    const card = page.locator("[data-withdrawals]");
    const heads = card.getByRole("heading", { level: 3 });
    await expect(heads).toHaveCount(5);
    const more = card.getByRole("button", { name: de.app.bookings.more, exact: true });
    await more.focus();
    await page.keyboard.press("Enter");
    await expect(heads).toHaveCount(7);
    await expect(more).toHaveCount(0);
    await expect(heads.nth(5)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(card.locator("[data-withdrawal]").nth(5).getByRole("button").first()).toBeFocused();
  });

  test("§17: Home's task calls a new version one too, and each of its links ends at the card it stands on", async ({ page }) => {
    await openDemo(page);
    await withoutAgreement(page, "2025-01-01");
    const waiting = page.locator('[data-setup-done="waiting"]');
    const toCard = async (reason: "dpa" | "health") => {
      await page.goto("/de/app");
      const { action, title } = de.app.bookings.home.waitingTask;
      await page.getByRole("button", { name: new RegExp(`^(${action}|${title})$`) }).first().click();
      await expect(waiting.locator("[data-gate-reason=dpa]")).toContainText("Neue Fassung der AVV nicht akzeptiert");
      await waiting.locator(`[data-gate-reason=${reason}]`).getByRole("link", { name: "Zu den Optionen" }).click();
      await ready(page, "options");
      await atCard(page, reason);
      await expect(page).toHaveURL(/\/app\/bookings\/options$/);
    };
    await toCard("dpa");
    await toCard("health");

    // "Yes" with no contract that counts: the sheet speaks of the answer alone, and its link goes to the answer.
    await page.locator("[data-gate-reason=health]").getByRole("radio", { name: "Ja" }).click();
    await expect(toasts(page).filter({ hasText: "Antwort gespeichert" })).toBeVisible();
    await page.getByRole("tab", { name: "Übersicht" }).click();
    await ready(page, "overview");
    await visibleButton(page.locator("#main"), "Buchung eintragen").click();
    const sheet = page.getByRole("dialog", { name: "Buchung eintragen" });
    await expect(sheet).toContainText("Für Gesundheitsdaten, andere besonders geschützte Angaben und Berufe mit Schweigepflicht sind Buchungen zurzeit nicht verfügbar.");
    await sheet.getByRole("link", { name: "Zu den Optionen" }).click();
    await ready(page, "options");
    await atCard(page, "health");
  });

  test("§17: on a slow processor the card keeps the focus that the sheet gives back only afterwards", async ({ page }) => {
    await openDemo(page);
    await withoutAgreement(page);
    await page.reload();
    await ready(page, "overview");
    await visibleButton(page.locator("#main"), "Buchung eintragen").click();
    const sheet = page.getByRole("dialog", { name: "Buchung eintragen" });
    await expect(gaps(sheet)).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await sheet.getByRole("link", { name: "Zu den Optionen" }).click();
    await expect(page.locator("[data-gate-reason=dpa] h3")).toBeFocused();
    // Whoever takes the focus from it does so in the moment after; nothing tells when that is over.
    await page.waitForTimeout(500);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await atCard(page, "dpa");
  });

  for (const width of [320, 412]) {
    test(`§17: on a phone (${String(width)} px) the title that gets the focus once a card is done is on the screen, at the last one too`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 839 });
      await openDemo(page);
      await withoutAgreement(page);
      await page.goto("/de/app/bookings/options");
      await ready(page, "options");
      await page.locator("[data-gate-reason=health]").getByRole("radio", { name: "Nein" }).click();
      await expect(page.locator("[data-gate-reason=health]")).toHaveCount(0);
      await atCard(page, "dpa");
      // Each step's own toast is up while the title is looked at; nobody reads and types so fast that they pile up.
      const alone = () => expect(toasts(page)).toHaveCount(0, { timeout: 15_000 });
      await alone();
      const notice = page.locator("[data-legal-fix]");
      await notice.getByLabel("Name").fill("Mira Anders");
      await notice.getByLabel("Anschrift").fill("Lindenstraße 4, 10969 Berlin");
      await notice.getByRole("button", { name: "Speichern" }).click();
      await expect(page.locator("[data-gate-reason=legal]")).toHaveCount(0);
      await atCard(page, "dpa");
      await alone();
      await page.locator("[data-gate-reason=dpa]").getByRole("button", { name: "Akzeptieren", exact: true }).click();
      await expect(page.locator("[data-gate-reason]")).toHaveCount(0);
      await expect(toasts(page)).toHaveCount(1);
      // The switch above says whether somebody can book now.
      await focusedOnScreen(page.locator("#bookings-accept"));
      await expect(page.getByRole("switch", { name: "Buchungen annehmen" })).toBeInViewport();
    });
  }

  test("§17: meanwhile the bookings that are there are read, moved and deleted as before", async ({ page }) => {
    await openDemo(page);
    await withoutAgreement(page);
    await page.reload();
    await ready(page, "overview");
    let sheet = await openBooking(page, "Lea Brandt");
    for (const name of ["Verschieben", "Absagen"]) await expect(actions(sheet).getByRole("button", { name })).toBeEnabled();
    await closeSheet(sheet);
    await page.getByRole("radio", { name: "Vergangen" }).click();
    sheet = await openBooking(page, "Nora Weiss");
    await actions(sheet).getByRole("button", { name: "Angaben löschen" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Löschen", exact: true }).click();
    await expect(toasts(page).filter({ hasText: "Angaben gelöscht" })).toBeVisible();
  });

  for (const locale of MATRIX_LOCALES) {
    test(`§17 ${locale}: the sheet that waits, on a small phone and a desk: axe 0, 24 px targets, no sideways scroll`, async ({ page, isMobile }) => {
      test.skip(isMobile, "the test sets its own sizes; the desktop project runs it once");
      const words = { de, en, ar }[locale].app.bookings;
      await openDemo(page, { locale });
      await withoutAgreement(page);
      for (const size of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
        for (const scheme of MATRIX_SCHEMES) {
          const cell: Cell = { ...size, locale, scheme, motion: "reduce" };
          await applyCell(page, cell);
          await page.goto(`/${locale}/app/bookings`);
          await ready(page, "overview");
          await visibleButton(page.locator("#main"), words.actions.add).click();
          const sheet = page.getByRole("dialog", { name: words.add.title });
          await expect(gaps(sheet)).toContainText(words.agreement.dpa);
          await settle(page);
          await capture(page, "b6", "bookings-add-waits", cell, { fullPage: false });
          expect(await axe(page), `${String(size.width)} ${scheme}`).toEqual([]);
          expect(await smallTargets(page), `${String(size.width)} ${scheme}`).toEqual([]);
          if (size.width === 320) expect(await sideways(page)).toEqual({ page: false, sheet: false });
        }
      }
    });
  }
});

/** The phone first, the tablet both ways, then the desks (SA-2; 1024 × 768 is the 768 tablet in landscape). */
const SIZES = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;

test.describe("Buchungen's screens (SA-2, SA-3, SA-4)", () => {
  test.skip(!bookingsOn, BOOKINGS_ON);
  test.skip(({ isMobile }) => isMobile, "the matrix sets its own sizes; the desktop project runs it once");

  for (const locale of MATRIX_LOCALES) {
    for (const scheme of MATRIX_SCHEMES) {
      test(`${locale} ${scheme}: the four panes, the detail and the move view at every width: captured, axe 0 with motion both ways, 24 px targets, no sideways scroll`, async ({ page }) => {
        test.setTimeout(15 * 60_000);
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        await openDemo(page, { locale });
        for (const size of SIZES) {
          const cell: Cell = { ...size, locale, scheme, motion: "reduce" };
          await applyCell(page, cell);
          for (const pane of PANES) {
            await page.goto(`/${locale}/app/bookings${PANE_PATH[pane]}`);
            await ready(page, pane);
            if (pane === "overview" && size.width >= 1024) await expect(page.locator("[data-time-grid]")).toBeVisible();
            await settle(page);
            expect(await runningAnimations(page), `${pane} ${cell.width ?? ""}`).toEqual([]);
            await capture(page, "b6", `bookings-${pane}`, cell);
            expect(await axe(page), `${pane} at ${String(size.width)}`).toEqual([]);
            expect(await smallTargets(page), `${pane} at ${String(size.width)}`).toEqual([]);
            if (size.width === 320) expect(await sideways(page), pane).toEqual({ page: false, sheet: false });
            // SA-3's second pass, with motion.
            if (size.width === 390 || size.width === 1440) {
              await page.emulateMedia({ reducedMotion: "no-preference" });
              await settle(page);
              expect(await axe(page), `${pane} at ${String(size.width)} with motion`).toEqual([]);
              await page.emulateMedia({ reducedMotion: "reduce" });
            }
          }
          // The detail and the move view pushed inside it.
          await page.goto(`/${locale}/app/bookings`);
          await ready(page, "overview");
          await rows(page).nth(4).click();
          const sheet = detailSheet(page);
          await expect(actions(sheet)).toBeVisible();
          await settle(page);
          await capture(page, "b6", "bookings-detail", cell, { fullPage: false });
          expect(await axe(page), `detail at ${String(size.width)}`).toEqual([]);
          expect(await smallTargets(page), `detail at ${String(size.width)}`).toEqual([]);
          if (size.width === 320) expect(await sideways(page), "detail").toEqual({ page: false, sheet: false });
          await actions(sheet).locator("button").nth(0).click();
          await expect(sheet.locator("[data-move-view] input[name=move-times]").first()).toBeAttached();
          await settle(page);
          await capture(page, "b6", "bookings-move", cell, { fullPage: false });
          expect(await axe(page), `move at ${String(size.width)}`).toEqual([]);
          expect(await smallTargets(page), `move at ${String(size.width)}`).toEqual([]);
          if (size.width === 320) expect(await sideways(page), "move").toEqual({ page: false, sheet: false });
          await page.keyboard.press("Escape");
          await expect(sheet).toBeHidden();
        }
      });
    }
  }

  test("SA-4: in forced colours the chips keep their glyph and word, the chosen filter and day their frame, the week its words", async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemo(page);
    // Status chips: a glyph and a word, never a fill alone.
    const chips = page.locator("[data-agenda] [data-status]");
    await expect(chips.first()).toBeVisible();
    for (const chip of await chips.all()) {
      await expect(chip.locator("svg")).toHaveCount(1);
      expect(((await chip.textContent()) ?? "").trim()).not.toBe("");
    }
    // The chosen filter keeps a frame (outline) in forced colours.
    const chosen = page.getByRole("radio", { name: "Anstehend" });
    await expect(chosen).toHaveAttribute("aria-checked", "true");
    expect(await chosen.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid");
    expect(await page.getByRole("radio", { name: "Vergangen" }).evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("none");
    // The week: every cell says what it is in words.
    const cells = page.locator("[data-time-grid] [data-cell]");
    await expect(cells.first()).toBeVisible();
    for (const cell of await cells.all()) expect(((await cell.textContent()) ?? "").trim(), await cell.getAttribute("data-cell") ?? "").not.toBe("");
    for (const booking of await page.locator("[data-time-grid] [data-grid-booking]").all()) {
      await expect(booking.locator("svg")).toHaveCount(1);
      await expect(booking).toContainText(/Bestätigt|Anfrage/);
    }
    await capture(page, "b6", "bookings-overview-forced", { width: 1440, height: 900, locale: "de", scheme: "light", motion: "reduce", forcedColors: true });
    // The move view's chosen day: a frame of its own.
    const sheet = await openBooking(page, "Sara Haddad");
    await actions(sheet).getByRole("button", { name: "Verschieben" }).click();
    const day = sheet.getByRole("button", { name: /^Do\.?\s*13 Mai, / });
    await expect(day).toHaveAttribute("aria-pressed", "true");
    expect(await day.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid");
    expect(await sheet.getByRole("button", { name: /^Fr\.?\s*14 Mai, / }).evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("none");
    await capture(page, "b6", "bookings-move-forced", { width: 1440, height: 900, locale: "de", scheme: "light", motion: "reduce", forcedColors: true }, { fullPage: false });
    expect(await axe(page)).toEqual([]);
  });
});

test.describe("SA-7: no Buchungen with bookings off", () => {
  test.skip(bookingsOn, "Needs a build without NEXT_PUBLIC_BOOKINGS.");

  // The owner's route answers 404 in every demo build (it needs real accounts); e2e/production-shape.spec.ts proves it
  // with real accounts and the flag off.
  test("the dashboard names no Buchungen and its four panes answer 404", async ({ page }) => {
    await page.clock.install({ time: PINNED });
    const name = `bk-${unique()}`;
    await page.goto(`/de/signup?name=${name}`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByText(`linkyo.app/${name}`)).toBeVisible();
    await page.locator("#signup-email").fill(`${name}@example.com`);
    await page.locator("form button[type=submit]").click();
    await enterDemoCode(page);
    await page.waitForURL("**/de/app/welcome");
    await page.getByRole("button", { name: SKIP.de }).click();
    await page.waitForURL("**/de/app");
    await expect(page.locator("#main")).toBeVisible();
    // No place in the rail (wide screens) or anywhere else on Home, and no word for it.
    await expect(page.locator("a[href*='/app/bookings']")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Buchungen" })).toHaveCount(0);
    for (const pane of PANES) {
      const answer = await page.goto(`/de/app/bookings${PANE_PATH[pane]}`);
      expect(answer?.status(), pane).toBe(404);
      await expect(page.locator("[data-bookings-place]")).toHaveCount(0);
    }
    // Nor does "Meine Daten exportieren" (§17).
    const data = JSON.parse(await exportedData(page)) as Record<string, unknown>;
    expect(data.site).toBeTruthy();
    expect(data).not.toHaveProperty("bookings");
  });
});
