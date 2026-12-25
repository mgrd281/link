import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import ar from "@/messages/ar.json";
import de from "@/messages/de.json";
import en from "@/messages/en.json";

import { createDemoClient } from "./demo-client";
import { exportedMails, REMINDER_PRESETS, reminderSlots, shownMails, validReminders, withReminder } from "./reminder-choice";
import { RemindersGroup } from "./reminders-group";
import type { BookingMail } from "./types";

// The list rows' module links with next-intl's navigation, which needs Next's router; no row here is a link.
vi.mock("@/i18n/navigation", () => ({ Link: () => null, useRouter: () => ({ push: () => undefined }), usePathname: () => "/" }));

/*
 * The reminder settings (ADR 0110 §12, honest reminders; plan B5 item 6 after the merge with B6): two rows in Optionen
 * that store `reminder_minutes` as the database's constraint allows it, drawn only while siteState().bookingReminders is
 * on, and the reminder e-mails of a booking hidden while it is off. The pane's switch is proven in
 * e2e/bookings-dashboard-app.spec.ts (off) and -real-app.spec.ts (on and off).
 */

const render = (minutes: number[], messages: typeof de = de, locale = "de") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Berlin">
      <RemindersGroup minutes={minutes} locale={locale} onSave={() => undefined} />
    </NextIntlClientProvider>,
  );

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("the reminders' lead times", () => {
  it("passes what reminder_minutes_valid passes and nothing else", () => {
    for (const list of [[], [30], [1440], [10080, 60], [1440, 120]]) expect(validReminders(list), JSON.stringify(list)).toBe(true);
    for (const list of [[29], [10081], [60, 60], [1440, 60, 30], [90.5]]) expect(validReminders(list), JSON.stringify(list)).toBe(false);
    for (const minutes of REMINDER_PRESETS) expect(validReminders([minutes])).toBe(true);
  });

  it("shows the earlier reminder first", () => {
    expect(reminderSlots([60, 1440])).toEqual([1440, 60]);
    expect(reminderSlots([1440])).toEqual([1440, null]);
    expect(reminderSlots([])).toEqual([null, null]);
  });

  it("saves the whole list after one row changed: none first means none at all, the same twice means once", () => {
    expect(withReminder([1440], 0, 120)).toEqual([120]);
    expect(withReminder([1440], 1, 60)).toEqual([1440, 60]);
    expect(withReminder([1440, 60], 1, 2880)).toEqual([2880, 1440]);
    expect(withReminder([1440, 60], 1, null)).toEqual([1440]);
    expect(withReminder([1440, 60], 0, null)).toEqual([]);
    expect(withReminder([1440, 60], 0, 60)).toEqual([60]);
    expect(withReminder([], 1, 60)).toEqual([60]);
    expect(withReminder([], 0, 30)).toEqual([30]);
  });
});

describe("Erinnerungen in Optionen", () => {
  it("offers the first reminder, and a second only once there is a first", () => {
    const off = text(render([]));
    expect(off).toContain("Erinnerungen");
    expect(off).toContain("Erinnerung per E-Mail");
    expect(off).not.toContain("Zweite Erinnerung");
    const one = render([1440]);
    expect(text(one)).toContain("Zweite Erinnerung");
    expect(one).toMatch(/<option value="1440" selected="">1 Tag vorher<\/option>/);
    expect(one).toContain('<option value="none">Keine</option>');
  });

  it("offers the second row only times closer to the start, and the first only earlier ones, so the rows never swap (F11)", () => {
    const values = (html: string) => [...html.matchAll(/<option value="(\d+)"/g)].map((match) => Number(match[1]));
    const one = render([1440]);
    const secondOfOne = one.slice(one.lastIndexOf("<select"));
    expect(values(secondOfOne).length).toBeGreaterThan(0);
    expect(values(secondOfOne).every((minutes) => minutes < 1440), values(secondOfOne).join()).toBe(true);
    const two = render([1440, 60]);
    const firstOfTwo = two.slice(two.indexOf("<select"), two.lastIndexOf("<select"));
    expect(values(firstOfTwo).every((minutes) => minutes > 60), values(firstOfTwo).join()).toBe(true);
    expect(values(firstOfTwo)).toContain(1440);
    expect(values(two.slice(two.lastIndexOf("<select"))).every((minutes) => minutes < 1440)).toBe(true);
  });

  it("says that Keine in the first row removes both, once there are two (F11)", () => {
    expect(text(render([1440, 60]))).toContain("„Keine“ bei der ersten Erinnerung entfernt beide.");
    expect(text(render([1440]))).not.toContain("entfernt beide");
    for (const [messages, locale] of [[en, "en"], [ar, "ar"]] as const) expect(text(render([1440, 60], messages, locale))).toContain(messages.app.bookings.options.reminders.noneBoth);
  });

  it("does not offer the first reminder's time as the second", () => {
    const html = render([1440]);
    const second = html.slice(html.lastIndexOf("<select"));
    expect(second).not.toContain('value="1440"');
    expect(second).toContain('value="60"');
  });

  it("keeps a stored time that is not among the presets", () => {
    expect(render([90])).toContain('<option value="90" selected="">90 Minuten vorher</option>');
  });

  it("speaks en and ar with Latin digits", () => {
    expect(text(render([120], en, "en"))).toContain("2 hours before");
    const arabic = render([120], ar, "ar");
    expect(arabic).toContain("التذكيرات");
    // The span leads ("ساعتان قبل الموعد"): after a preposition the dual would have to change its ending.
    expect(arabic).toContain("ساعتان قبل الموعد");
    expect(render([30], ar, "ar")).toContain("30 دقيقة قبل الموعد");
    expect(arabic).not.toMatch(/[٠-٩]/);
  });
});

describe("reminder e-mails in the detail", () => {
  const mail = (kind: string): BookingMail => ({ id: kind, kind, recipient: "visitor", state: "queued", delivery: null, sequence: 0, createdAt: "2027-03-01T08:00:00.000Z", expiresAt: "2027-03-02T08:00:00.000Z", dueAt: null, sentAt: null });
  const mails = [mail("confirmation"), mail("reminder")];

  it("are listed only while reminders are on", () => {
    expect(shownMails(mails, true).map((entry) => entry.kind)).toEqual(["confirmation", "reminder"]);
    expect(shownMails(mails, false).map((entry) => entry.kind)).toEqual(["confirmation"]);
    // The export promises none either, and keeps the proof of one that went out.
    expect(exportedMails(mails, true)).toEqual(mails);
    expect(exportedMails(mails.map((entry) => ({ ...entry, state: "queued" as const })), false).map((entry) => entry.kind)).toEqual(["confirmation"]);
    expect(exportedMails(mails.map((entry) => ({ ...entry, state: "sent" as const })), false).map((entry) => entry.kind)).toEqual(["confirmation", "reminder"]);
  });
});

describe("the demo's settings", () => {
  function memoryStorage(): Storage {
    const items = new Map<string, string>();
    return {
      get length() {
        return items.size;
      },
      clear: () => items.clear(),
      getItem: (key) => items.get(key) ?? null,
      key: (index) => [...items.keys()][index] ?? null,
      removeItem: (key) => items.delete(key),
      setItem: (key, value) => items.set(key, value),
    };
  }

  it("store the reminders as the database does and refuse what its constraint refuses", async () => {
    const client = createDemoClient({ account: "a", locale: "de", storage: memoryStorage() });
    const { settings } = await client.state();
    const revision = await client.saveSettings({ reminderMinutes: [1440, 60] }, settings.revision);
    expect((await client.state()).settings.reminderMinutes).toEqual([1440, 60]);
    await expect(client.saveSettings({ reminderMinutes: [60, 60] }, revision)).rejects.toMatchObject({ code: "invalid", detail: "reminder_minutes" });
    await expect(client.saveSettings({ reminderMinutes: [15] }, revision)).rejects.toMatchObject({ code: "invalid" });
    expect((await client.state()).settings.reminderMinutes).toEqual([1440, 60]);
  });
});
