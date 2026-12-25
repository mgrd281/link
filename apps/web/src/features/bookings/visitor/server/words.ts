import "server-only";

import { getTranslations } from "next-intl/server";

import type { DateTimesWords } from "../island/date-times";
import type { DetailsWords } from "../island/details";
import type { PluralWords } from "../island/plural";

/**
 * The islands' words, formatted on the server in the flow's language (no ICU runtime in the browser). A counted
 * phrase is formatted once per plural category of the language, with `#` where the count goes (island/plural.ts).
 */

/** A count in each plural category the language has (CLDR), to format a counted phrase once per category. */
const SAMPLES: Readonly<Record<string, Partial<Record<Intl.LDMLPluralRule, number>>>> = {
  de: { one: 1, other: 2 },
  en: { one: 1, other: 2 },
  ar: { zero: 0, one: 1, two: 2, few: 3, many: 11, other: 100 },
};

export function pluralWords(lang: string, format: (count: number) => string): PluralWords {
  const samples = SAMPLES[lang] ?? SAMPLES.de ?? {};
  const words: Partial<Record<Intl.LDMLPluralRule, string>> = {};
  for (const [rule, count] of Object.entries(samples) as [Intl.LDMLPluralRule, number][]) {
    words[rule] = format(count).replace(new RegExp(`(?<!\\d)${String(count)}(?!\\d)`), "#");
  }
  return { ...words, other: words.other ?? format(2) };
}

export async function dateTimesWords(lang: string): Promise<DateTimesWords> {
  const t = await getTranslations({ locale: lang, namespace: "booking.flow" });
  return {
    previousWeek: t("previousWeek"),
    nextWeek: t("nextWeek"),
    chooseDate: t("chooseDate"),
    nextFree: t("nextFree"),
    legend: t("legend"),
    dayOpen: pluralWords(lang, (count) => t("dayOpen", { count, day: "{day}" })),
    dayFull: t("dayFull", { day: "{day}" }),
    dayClosed: t("dayClosed", { day: "{day}" }),
    times: t("times"),
    morning: t("morning"),
    afternoon: t("afternoon"),
    evening: t("evening"),
    noTimes: t("noTimes"),
    slotsFailed: t("slotsFailed"),
    retry: t("retry"),
    loading: t("loading"),
    zone: t("zone", { zone: "{zone}" }),
    zoneAlso: t("zoneAlso", { time: "{time}", place: "{place}", offset: "{offset}" }),
    myZone: t("myZone"),
    next: t("next"),
    chosen: t("chosen"),
    previousMonth: t("previousMonth"),
    nextMonth: t("nextMonth"),
    close: t("close"),
    full: t("full"),
    closed: t("closed"),
    stepOf: t("stepOf", { step: 2 }),
  };
}

export async function detailsWords(lang: string, name: string): Promise<DetailsWords> {
  const t = await getTranslations({ locale: lang, namespace: "booking.flow" });
  const d = (key: string, values?: Record<string, string>) => t(`details.${key}`, { name, ...values });
  const c = (key: string, values?: Record<string, string>) => t(`code.${key}`, values);
  const s = (key: string, values?: Record<string, string>) => t(`success.${key}`, { name, ...values });
  return {
    errorsTitle: d("errorsTitle"),
    name: d("name"),
    email: d("email"),
    phone: d("phone"),
    optional: d("optional"),
    address: d("address"),
    note: d("note"),
    noteHint: d("noteHint"),
    errorName: d("errorName"),
    errorEmail: d("errorEmail"),
    errorPhone: d("errorPhone"),
    errorAddress: d("errorAddress"),
    errorNote: d("errorNote"),
    errorEarly: t("early.error"),
    changed: d("changed"),
    again: d("again"),
    failed: d("failed"),
    holdsOpen: d("holdsOpen"),
    manyHolds: d("manyHolds"),
    emailLimit: d("emailLimit"),
    sending: d("sending"),
    codeTitle: c("title"),
    codeSent: c("sent", { email: "{email}" }),
    codeLabel: c("label"),
    codeValid: c("valid", { time: "{time}" }),
    codeConfirm: c("confirm"),
    codeMore: c("more"),
    codeExtended: c("extended", { time: "{time}" }),
    codeResend: c("resend"),
    codeResent: c("resent"),
    codeOther: c("otherEmail"),
    codeExpired: c("expired"),
    codeNoMore: c("noMore"),
    codeWrong: pluralWords(lang, (count) => t("code.wrong", { count })),
    booked: s("booked"),
    requested: s("requested"),
    answerBy: s("answerBy", { time: "{time}" }),
    ended: s("ended"),
    reference: s("reference", { reference: "{reference}" }),
    what: s("what"),
    when: s("when"),
    where: s("whereLabel"),
    yourTime: s("yourTime", { time: "{time}" }),
    mailSending: s("mailSending", { email: "{email}" }),
    mailSent: s("mailSent", { email: "{email}" }),
    mailFailed: s("mailFailed", { email: "{email}" }),
    requestMailSending: s("requestMailSending", { email: "{email}" }),
    requestMailSent: s("requestMailSent", { email: "{email}" }),
    requestMailFailed: s("requestMailFailed", { email: "{email}" }),
    wrongAddress: s("wrongAddress"),
    correct: s("correct"),
    correctLabel: s("correctLabel"),
    correctSave: s("correctSave"),
    corrected: s("corrected"),
    refresh: s("refresh"),
    calendar: s("calendar"),
    another: s("another"),
    stepOf: t("stepOf", { step: 3 }),
  };
}

/** An example flow's own words (ADR 0110 §16): the banner, the button, the last screen and the fictional details. */
export async function exampleWords(lang: string) {
  const t = await getTranslations({ locale: lang, namespace: "booking.example" });
  return {
    banner: t("banner"),
    bannerBody: t("bannerBody"),
    button: t("button"),
    buttonNote: t("buttonNote"),
    doneTitle: t("doneTitle"),
    doneNote: t("doneNote", { email: "{email}" }),
    again: t("again"),
    fill: { name: t("fill.name"), email: t("fill.email"), phone: t("fill.phone"), address: t("fill.address") },
  };
}

/**
 * A booking preview's own words (features/bookings/previews.ts): a real business's treatments and opening hours,
 * nothing booked. Its times are possible, never "free" (nothing of the business's calendar is known), and a day
 * without times is "hier nicht wählbar", never "geschlossen": the preview knows the business's hours, not why a day
 * has no time here (Linkyo's own notice and window, not the business's). Its headings address nobody (the business may
 * say "Sie" where the flow says "du"), and its last step hands over to the business's own booking site (`site`).
 * `{list}`, `{price}` and `{entry}` stay for the flow to fill.
 */
export async function previewWords(lang: string, business: string, site: string) {
  const t = await getTranslations({ locale: lang, namespace: "booking.preview" });
  // The business's name stays on one line ("Chili Massage"); a Latin name inside Arabic words also reads left to right.
  const whole = business.replaceAll(" ", "\u00A0");
  const name = lang === "ar" && /^[\p{Script=Latin}\d\s.&'-]+$/u.test(business) ? `\u2066${whole}\u2069` : whole;
  const closed = t("closed");
  return {
    banner: t("banner"),
    bannerBody: t("bannerBody", { name }),
    outside: t("outside", { site }),
    unstatedNote: t("unstatedNote", { list: "{list}" }),
    unstatedVisit: t("unstatedVisit", { price: "{price}" }),
    servicesTitle: t("servicesTitle"),
    timeTitle: t("timeTitle"),
    /** Step 2's words where the flow's would call a time free, a day booked out or a day closed. */
    dateTimes: {
      times: t("times"),
      nextFree: t("nextFree"),
      dayOpen: pluralWords(lang, (count) => t("dayOpen", { count, day: "{day}" })),
      dayFull: t("dayClosed", { day: "{day}" }),
      dayClosed: t("dayClosed", { day: "{day}" }),
      full: closed,
      closed,
      noTimes: t("noTimes"),
      legend: t("legend"),
    } satisfies Partial<DateTimesWords>,
    gone: t("gone"),
    nearest: t("nearest"),
    endTitle: t("endTitle"),
    step3: t("step3", { site }),
    chosen: t("chosen"),
    endBody: t("endBody", { name, site }),
    asksStudio: t("asksStudio", { entry: "{entry}" }),
    asksVisit: t("asksVisit", { entry: "{entry}" }),
  };
}
