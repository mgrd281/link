import "server-only";

import { randomUUID } from "node:crypto";

import { hasImage } from "@linkyo/blocks/rules";
import { Banner, Icon, icons } from "@linkyo/ui";
import { resolveCreatorTheme } from "@linkyo/tokens/creator";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { Fragment, type ReactNode } from "react";

import { preloadCreatorFaces } from "@/creator-font-preload";
import { durationsLine, priceText } from "@/features/bookings/block-text";
import { bookingLocale, formatLongDay, formatMinutes, formatMonth, formatTime, listComma, zoneLabel } from "@/features/bookings/format";
import { revokeHref } from "@/features/bookings/manage/model";
import { revokeLink } from "@/features/bookings/manage/revoke-link";
import type { UnstatedPrice } from "@/features/bookings/previews";
import { readReceipt } from "@/features/bookings/server/receipt";
import { bookingSecrets, formStart } from "@/features/bookings/server/tokens";
import { weekOf } from "@/features/bookings/week";
import { autoDark, schemeStyle } from "@/features/creator/auto-mode";
import { hasCreatorLegal } from "@/features/creator/creator-legal";
import type { PublicPage } from "@/features/creator/public-page";
import { creatorFooterLinks } from "@/features/directions/shared/footer-links";
import { COMPANY } from "@/features/legal/company";
import { oneLine } from "@/features/legal/visitor-withdrawal";
import { pageUrl } from "@/lib/page-url";
import { siteUrl } from "@/lib/site-url";
import { addDays, dayIn, weekStart as weekStartOf } from "@/lib/time/zoned";

import { OrderBlock, WithdrawalPart } from "./contract";
import { choiceQuery, durationsAt, flowHref, hasPaid, placeQuery, readFlowOffer, readFlowQuery, resolveFlow, serviceQuery, submitWord, type FlowLang, type FlowOption, type FlowPlace, type FlowQuery, type FlowService } from "./flow";
import type { StripDay } from "./island/date-times";
import { LinkAgain } from "./island/link-again";
import { shiftMonthOf, weekdayHeads, weekdayNames } from "./island/month-days";
import { DateTimesIsland, DetailsIsland } from "./island/steps";
import { NO_FIELDS, type FlowOutcome } from "./outcome";
import { ChoiceRow, ContactWays, FlowFoot, FlowHeader, LANGS, LINK, MonthTable, Note, PreviewEnd, Progress, ServiceCards, type MonthCell, type Switch } from "./parts";
import { flowAction, linkAgain } from "./server/actions";
import { exampleAction } from "./server/example-action";
import { liveReads, type FlowReads } from "./server/read";
import { dateTimesWords, detailsWords, exampleWords, previewWords } from "./server/words";

/**
 * The booking flow `/<username>/termin` (ADR 0110 §8, plan B4 item 1): server-rendered steps that work without
 * JavaScript, with islands for the date row and step 3. Step 1 lists the services as link cards; step 2 has "Wo?" and
 * "Dauer" as rows of links, the date row (or the month from `md`, and on `?view=month`), the times as a GET form and
 * the bar; step 3 the summary, the fields, the notice (whose appointment it is, § 17, the right to object) and the button
 * with the § 312j words. An appointment with a price also has its contract there (contract.tsx): the right to withdraw, the
 * box for the early start, and the order right above the button; steps 1 and 2 say how it is paid. The success view answers the step-3 POST itself; `?receipt=` shows it again after a reload.
 * Without an offer: "Buchungen sind gerade nicht möglich", the creator's contact ways and the way back (200).
 */

export interface BookingFlowProps {
  username: string;
  /** The language the address names (`~en`), or null for the page's own. */
  keyLang: FlowLang | null;
  lang: FlowLang;
  found: Pick<PublicPage, "page" | "theme" | "legal" | "booking">;
  search: Record<string, string | string[] | undefined>;
  /** An example flow (`/<locale>/p/<slug>/termin`, ADR 0110 §16): fictional hours, nothing leaves the browser. */
  example?: FlowExample | undefined;
}

/**
 * An example flow: the example page's slug and own language (its address), and its fictional reads. Its addresses are
 * `/<lang>/p/<slug>/termin?…` (the language switch swaps the prefix), its island reads the example's own slots route,
 * every step carries the "Beispiel" banner, step 3 comes filled with fictional details and its button reads
 * "Beispiel-Buchung ansehen": the island shows the last screen itself (no POST), and without JavaScript the form posts
 * to an action that books nothing and answers that last screen.
 */
export interface FlowExample {
  slug: string;
  pageLocale: string;
  reads: FlowReads;
  /**
   * A booking preview of a real business (features/bookings/previews.ts) instead of a fictional example: Linkyo's
   * "Vorschau" banner with the business's own booking site on every step, the prices without a stated length listed
   * under step 1's cards, times called possible (never free), and a step 3 without a form that hands over to that site.
   */
  preview?: { outside: string; links: Record<string, string>; site: string; unstated: UnstatedPrice[]; entries: Record<string, string> } | undefined;
}

/** An example flow's address with these choices: `/<lang>/p/<slug>/termin?…`. */
export function exampleHref(slug: string, lang: FlowLang, query: FlowQuery): string {
  const live = flowHref(slug, null, query);
  return `/${lang}/p${live}`;
}

const glyphs = {
  previous: <Icon icon={icons.previous} size="md" />,
  next: <Icon icon={icons.next} size="md" />,
  check: <Icon icon={icons.confirm} size="xs" strong />,
  done: <Icon icon={icons.confirm} size="lg" strong />,
  calendar: <Icon icon={icons.event} size="sm" />,
  forward: <Icon icon={icons.next} size="sm" />,
  back: <Icon icon={icons.previous} size="sm" />,
  alert: <Icon icon={icons.error} size="sm" className="mt-0.5" />,
  info: <Icon icon={icons.info} size="sm" className="mt-0.5" />,
  edit: <Icon icon={icons.edit} size="sm" />,
  outside: <Icon icon={icons.external} size="sm" />,
};

/** A form's POST, not a navigation: the answer of step 3's own forms without JavaScript (their server action). */
const FORM_POST = /^(?:multipart\/form-data|application\/x-www-form-urlencoded)\b/i;

/** The weeks of a month, each of seven days from the week's first day, null outside the month. */
function monthWeeks(month: string, start: number): (string | null)[][] {
  const first = `${month}-01`;
  const last = addDays(`${shiftMonthOf(month, 1)}-01`, -1);
  const weekday = ((new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const lead = (weekday - start + 7) % 7;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let day = first; day <= last; day = addDays(day, 1)) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, index) => cells.slice(index * 7, index * 7 + 7));
}

export async function BookingFlow({ username, keyLang, lang, found, search, example }: BookingFlowProps) {
  const now = new Date();
  const t = await getTranslations({ locale: lang, namespace: "booking.flow" });
  const steps = await getTranslations({ locale: lang, namespace: "booking.steps" });
  const block = await getTranslations({ locale: lang, namespace: "booking.block" });
  const submit = await getTranslations({ locale: lang, namespace: "booking.submit" });
  const creator = await getTranslations({ locale: lang, namespace: "creator" });
  const profile = found.page.profile;
  const name = profile.displayName;
  const theme = resolveCreatorTheme(found.theme, { rtlScript: lang === "ar" });
  // Dark in dark mode when the creator's page is (features/creator/auto-mode.ts): one rule beside the light flow.
  const dark = autoDark(found.theme, { rtlScript: lang === "ar" });
  // The pairing's faces come next to the CSS, so they are in before the first paint: no swap, no shift (§19).
  preloadCreatorFaces(theme);
  const locale = bookingLocale(lang);
  const comma = listComma(locale);
  /** A name, an address or an e-mail address inside an Arabic sentence, set apart so that its own direction ends with it. */
  const apart = (text: string) => (lang === "ar" ? `\u2068${text}\u2069` : text);
  const offer = readFlowOffer(found.booking?.offer);
  const query = readFlowQuery(search);
  const href = (choices: FlowQuery) => (example ? exampleHref(example.slug, lang, choices) : flowHref(username, keyLang, choices));
  const langHref = (item: FlowLang, choices: FlowQuery) => (example ? exampleHref(example.slug, item, choices) : flowHref(username, item, choices));
  const home = example ? `/${example.pageLocale}/p/${example.slug}` : `/${username}`;
  const reads = example?.reads ?? liveReads(username);
  const secrets = example ? null : bookingSecrets();
  const preview = example?.preview ?? null;
  const previewText = preview ? await previewWords(lang, name, preview.site) : null;
  const exampleText = example && !preview ? await exampleWords(lang) : null;
  const outsideLink = preview && previewText ? (
    <a href={preview.outside} className={LINK}>
      {previewText.outside}
      {glyphs.outside}
    </a>
  ) : null;

  // The creator's contact ways: the page's contact block, else the legal notice (§8).
  const contact = found.page.blocks.find((item) => item.type === "contact");
  const fromBlock = (contact?.type === "contact" ? (contact.links ?? []) : []).filter((link) => link.kind === "email" || link.kind === "phone" || link.kind === "whatsapp");
  const ways = (
    fromBlock.length > 0
      ? fromBlock.map((link) => ({ href: link.url, label: link.kind === "email" ? t("write") : link.kind === "phone" ? creator("portfolio.contactPhone") : creator("portfolio.contactWhatsapp"), detail: "" }))
      : [
          ...(found.legal.email ? [{ href: `mailto:${found.legal.email}`, label: t("write"), detail: found.legal.email }] : []),
          ...(found.legal.phone ? [{ href: `tel:${found.legal.phone.replace(/[^\d+]/g, "")}`, label: creator("portfolio.contactPhone"), detail: found.legal.phone }] : []),
        ]
  ).slice(0, 3);
  const contactWays = <ContactWays title={t("contactWays", { name })} ways={ways} />;

  const foot = (
    <FlowFoot
      // Always there, also when nothing can be booked: a contract made here may still be withdrawn from (§ 356a BGB).
      revoke={example ? null : await revokeLink(lang, username)}
      linkAgain={offer && !example ? <LinkAgain action={linkAgain.bind(null, username)} words={{ title: t("link.title"), label: t("link.label"), send: t("link.send"), sent: t("link.sent") }} /> : null}
      links={(() => {
        const links = creatorFooterLinks({ locale: lang, address: example ? `${home}/termin` : `${pageUrl(username)}/termin`, imprint: !example && hasCreatorLegal(found.legal) ? `${home}#imprint` : undefined, from: username });
        return [
          ...(links.imprint ? [{ href: links.imprint, label: creator("imprint") }] : []),
          { href: links.privacy, label: creator("privacy") },
          { href: links.report, label: creator("report") },
        ];
      })()}
    />
  );

  const frame = (kind: string, title: ReactNode, body: ReactNode, form: Switch["form"] = null, hrefs?: Record<FlowLang, string>) => (
    <div data-booking-frame="" style={theme.cssVars} className="flex min-h-dvh flex-col bg-creator-bg font-creator-body text-creator-fg">
      {dark ? <style>{schemeStyle(theme, dark)}</style> : null}
      <FlowHeader
        name={name}
        avatar={hasImage(profile.avatar) ? { src: profile.avatar.src, alt: profile.avatar.alt } : null}
        home={home}
        language={{
          current: lang,
          names: { de: t("languages.de"), en: t("languages.en"), ar: t("languages.ar") },
          label: t("language"),
          hrefs: hrefs ?? (Object.fromEntries(LANGS.map((item) => [item, langHref(item, query)])) as Record<FlowLang, string>),
          form,
        }}
      />
      <main id="main" data-booking-flow={kind} className="mx-auto grid w-full max-w-creator flex-1 content-start gap-4 px-creator-gutter pt-2 pb-12 md:max-w-column-wide md:gap-6">
        {exampleText ? (
          // Linkyo's note, not the creator's words: in Linkyo's face (preloaded), as the example pages' own label is,
          // so it lays out once and nothing below it moves when the creator's faces arrive (CLS 0, plan B4 item 6).
          <div data-booking-example="" className="font-sans">
            <Banner tone="creator" announce="off" title={exampleText.banner}>
              {exampleText.bannerBody}
            </Banner>
          </div>
        ) : previewText ? (
          // A preview's note, in Linkyo's face too, with the business's own booking site on every step.
          <div data-booking-preview="" className="font-sans">
            {/* The way to the business's own booking site under the words, so a phone does not squeeze them into a column. */}
            <Banner tone="creator" announce="off" title={previewText.banner}>
              <p>{previewText.bannerBody}</p>
              <p>{outsideLink}</p>
            </Banner>
          </div>
        ) : null}
        {title}
        {body}
      </main>
      {foot}
    </div>
  );
  const heading = (text: string) => (
    <h1 id="flow-title" tabIndex={-1} data-booking-hide-after="" className="font-creator-display text-h2 font-semibold text-balance focus:outline-none">
      {text}
    </h1>
  );
  // How an appointment with a price is paid, before anybody starts to order one (§ 312j (1) BGB): on step 1, and on step 2,
  // where the creator's page may lead at once. The creator's own words, set apart from the sentence.
  const payNote = !example && offer && hasPaid(offer) ? offer.rules.paymentNote : null;
  const [payBefore = "", payAfter = ""] = payNote ? t("payWays", { name: apart(name), note: "\u0000" }).split("\u0000") : [];
  const choosing = (text: string) => (
    <div className="grid gap-1">
      {heading(text)}
      {payNote ? (
        <p data-booking-pay="" className="text-small text-pretty wrap-anywhere text-creator-fg-muted">
          {payBefore}
          <bdi>{payNote}</bdi>
          {payAfter}
        </p>
      ) : null}
    </div>
  );

  // No offer (switched off, paused, the gate closed): 200 with the contact ways and the way back.
  if (!offer) {
    return frame(
      "unavailable",
      heading(t("unavailable")),
      <div className="grid gap-4">
        <p className="text-body text-pretty">{t("unavailableBody", { name })}</p>
        {contactWays}
        <p>
          <a href={home} className={LINK}>
            {glyphs.back}
            {t("back", { name })}
          </a>
        </p>
      </div>,
    );
  }

  const zone = offer.timeZone;
  const today = dayIn(zone, now);
  const placeName = (place: FlowPlace | null | undefined) => (place ? place.label || block(`places.${place.kind}`) : "");
  const priceOf = (option: FlowOption, currency: string) => (option.priceMode === "free" || option.priceCents === null ? block("free") : priceText(lang, option.priceCents, currency));
  // A preview's third step is the business's own site ("Auf yipi") from step 1 on: it has no step that asks for details.
  const steps3 = [steps("service"), steps("time"), previewText ? previewText.step3 : steps("details")] as const;
  const stepLabel = t("chosen");
  const progressLabel = steps("label");
  const done = steps("done");

  const details = detailsWords(lang, name);
  const routes = {
    create: `/api/bookings/${username}`,
    code: `/api/bookings/${username}/code`,
    status: `/api/bookings/${username}/status`,
    email: `/api/bookings/${username}/email`,
    ics: "/api/bookings/ics",
  };
  const root = href({});
  const receiptBase = `${root}${root.includes("?") ? "&" : "?"}receipt=`;

  // A reload of the success view (`?receipt=`): the booking as it stands, the address masked after two minutes.
  const receiptValue = typeof search.receipt === "string" ? search.receipt : null;
  const receipt = receiptValue && secrets ? readReceipt(secrets, receiptValue, now) : null;
  const shown = receipt ? await reads.shown(receipt.id) : null;
  if (shown && receipt) {
    const masked = shown.email ? (receipt.full ? shown.email : shown.email.replace(/^(.).*@(.).*$/, "$1•••@$2•••")) : "";
    const initial: FlowOutcome = {
      kind: "success",
      token: "",
      // No key: a reload never polls the status, and the page must not carry what would replay the create.
      key: "",
      receipt: receiptValue ?? "",
      email: masked,
      booking: { reference: shown.reference, status: shown.status, startsAt: shown.startsAt, endsAt: shown.endsAt, expiresAt: shown.expiresAt },
      mail: null,
      corrected: shown.emailCorrected,
      correctError: false,
    };
    const placeKind = shown.placeKind;
    return frame(
      "success",
      null,
      <DetailsIsland
        action={flowAction.bind(null, username, keyLang)}
        initial={initial}
        formId="booking-details"
        locale={locale}
        zone={zone}
        visitorZone={shown.timeZone}
        hidden={{ optionId: "", serviceId: "", startsAt: shown.startsAt, formStart: "" }}
        ask={{ phone: "off", note: false, address: false }}
        routes={routes}
        addresses={{ time: root, service: root, root, receipt: receiptBase }}
        facts={{
          what: shown.serviceTitle,
          where: shown.placeLabel,
          placeNote: placeKind === "phone" ? t("success.phoneCall") : placeKind === "video" ? t("success.videoLink") : shown.placeDetail,
          zone: zoneLabel(locale, zone, new Date(shown.startsAt)),
          minutes: shown.minutes,
        }}
        submitLabel=""
        words={await details}
        summary={null}
        notice={null}
        glyphs={glyphs}
      />,
    );
  }

  const choice = resolveFlow(offer, query);
  const serviceGone = query.service !== undefined && !offer.services.some((item) => item.id === query.service);

  // The summary lines: the service (step 1 shown done with "Ändern" even with one service), then the time.
  const serviceLine = (service: FlowService) => ({
    label: stepLabel,
    // What the creator wrote keeps its own direction (a Latin title in an Arabic line).
    value: <bdi>{service.title}</bdi>,
    action: { label: t("change"), accessibleLabel: t("changeService"), href: href({ view: "services", service: service.id, ...(query.tz ? { tz: query.tz } : {}) }) },
  });

  // Step 1: the services as link cards.
  if (choice.step === 0 || !choice.service || !choice.option || !choice.place) {
    const cards = offer.services.map((service) => {
      const minutes = [...new Set(service.options.map((option) => option.minutes))].toSorted((a, b) => a - b);
      const places = [...new Set(service.options.map((option) => placeName(offer.places.find((place) => place.id === option.placeId))))].filter(Boolean);
      const cheapest = service.options.toSorted((a, b) => (a.priceCents ?? Number.MAX_SAFE_INTEGER) - (b.priceCents ?? Number.MAX_SAFE_INTEGER))[0];
      const price = cheapest ? priceOf(cheapest, service.currency) : "";
      const priceWord = cheapest && service.options.length > 1 && cheapest.priceCents !== null && cheapest.priceMode !== "free" ? block("from", { price: priceText(lang, cheapest.priceCents, service.currency) }) : price;
      return {
        id: service.id,
        title: service.title,
        description: service.description,
        meta: [...places, durationsLine(lang, minutes), priceWord].filter(Boolean),
        href: href({ ...serviceQuery(service), ...(query.tz ? { tz: query.tz } : {}) }),
        chosen: service.id === choice.service?.id && query.view === "services",
      };
    });
    return frame(
      "offer",
      choosing(previewText?.servicesTitle ?? t("servicesTitle")),
      <>
        <Progress label={progressLabel} steps={steps3} doneLabel={done} current={0} lines={[]} />
        {serviceGone ? <Note glyph={glyphs.alert}>{t("serviceGone")}</Note> : null}
        <ServiceCards cards={cards} chosenLabel={stepLabel} />
        {preview && previewText && preview.unstated.length > 0 ? (
          // What his listing prices without a length: named, never given a length or a time here. A quiet note (a
          // hairline, as the cards have), not the frame of a warning: nothing went wrong.
          <Note glyph={glyphs.info} quiet>
            <p className="font-regular text-pretty">
              {previewText.unstatedNote.replace(
                "{list}",
                new Intl.ListFormat(locale, { type: "conjunction" }).format(
                  preview.unstated.map(({ title, prices }) => {
                    const shown = prices.map(({ place: where, cents }) => {
                      const amount = priceText(lang, cents, "EUR");
                      const isolated = lang === "ar" ? `\u2066${amount.replace(/[\u200e\u200f]/g, "")}\u2069` : amount;
                      return where === "visit" ? previewText.unstatedVisit.replace("{price}", isolated) : isolated;
                    });
                    return `${title} (${shown.join(comma)})`;
                  }),
                ),
              )}
            </p>
            <p>{outsideLink}</p>
          </Note>
        ) : null}
      </>,
    );
  }

  const { service, option, place } = choice;
  const lastDay = addDays(today, service.maxDaysAhead);
  const remote = place.kind === "video" || place.kind === "phone";
  const start = query.start ? new Date(query.start) : null;

  // Step 3 when a start is chosen and still free (re-checked without writing); else step 2 with the nearest. The answer
  // of step 3's own POST is step 3 whatever the time says now: the action's outcome decides what it shows (the code
  // screen, the success view, the fields again), and the time it held or booked is no longer free because of this very
  // visitor. A time that was gone made the action lead to step 2 (303) instead.
  let stale: Awaited<ReturnType<FlowReads["recheck"]>> | null = null;
  if (choice.step === 2 && query.start) {
    const answering = FORM_POST.test((await headers()).get("content-type") ?? "");
    stale = answering ? { free: true } : await reads.recheck(option.id, query.start, now);
    if (stale.free && start) {
      const word = submitWord(option);
      const retention = await reads.retention();
      const legal = offer.legal;
      const cutoff = offer.rules.cancelUntilMinutes;
      const cutoffText =
        cutoff <= 0
          ? t("details.cutoffNone")
          : cutoff < 60
            ? t("details.cutoffMinutes", { count: cutoff })
            : cutoff < 1440
              ? t("details.cutoffHours", { count: Math.round(cutoff / 60) })
              : t("details.cutoffDays", { count: Math.round(cutoff / 1440) });
      const day = dayIn(zone, start);
      const end = new Date(start.getTime() + option.minutes * 60_000);
      const zoneName = zoneLabel(locale, zone, start);
      const price = priceOf(option, service.currency);
      // The creator's own words (the service, the place and its line) each keep their direction.
      const what: [string, ReactNode][] = [
        [t("details.service"), <bdi key="service">{service.title}</bdi>],
        [
          t("details.place"),
          [placeName(place), place.kind === "video" ? null : place.detail]
            .filter((part): part is string => typeof part === "string" && part !== "")
            .map((part, index) => (
              <Fragment key={`${String(index)}:${part}`}>
                {index > 0 ? comma : null}
                <bdi>{part}</bdi>
              </Fragment>
            )),
        ],
      ];
      const times = `${formatTime(locale, zone, start)}–${formatTime(locale, zone, end)} · ${zoneName}`;
      const duration: [string, ReactNode] = [t("details.duration"), formatMinutes(locale, option.minutes)];
      const rows: [string, ReactNode][] = [...what, [t("details.date"), formatLongDay(locale, day)], [t("details.time"), times], duration, [t("details.price"), price]];
      // A preview's step 3: the choices and the way to the business's own booking site. No form, no field, no button
      // that sends anything, and no payment or cancellation line: the business has stated none.
      if (preview && previewText) {
        const timeQuery = choiceQuery(choice, { ...query, day });
        return frame(
          "preview",
          null,
          <PreviewEnd
            title={previewText.endTitle}
            progress={{
              label: progressLabel,
              steps: steps3,
              doneLabel: done,
              current: 2,
              lines: [
                serviceLine(service),
                {
                  label: stepLabel,
                  value: `${formatLongDay(locale, day)}${comma}${formatTime(locale, zone, start)} · ${formatMinutes(locale, option.minutes)}`,
                  action: { label: t("change"), accessibleLabel: t("changeTime"), href: href(timeQuery) },
                },
              ],
            }}
            chosen={previewText.chosen}
            rows={rows}
            body={previewText.endBody}
            asks={(place.kind === "visit" ? previewText.asksVisit : previewText.asksStudio).replace("{entry}", entryName(preview.entries[option.id] ?? service.title, lang))}
            outside={{ href: preview.links[option.id] ?? preview.outside, label: previewText.outside, address: preview.outside.replace(/^https:\/\//, ""), glyph: glyphs.outside }}
            back={{ href: home, label: t("back", { name }), glyph: glyphs.back }}
          />,
          null,
          Object.fromEntries(LANGS.map((item) => [item, langHref(item, query)])) as Record<FlowLang, string>,
        );
      }
      // An appointment with a price on a creator's own page makes a contract with them; an example never does.
      const paid = option.priceMode !== "free" && !example;
      const right = paid && option.withdrawal === "standard";
      const summary = (
        <section aria-labelledby="summary-title" className="grid min-w-0 gap-3 rounded-creator-card border border-creator-line bg-creator-surface p-4 wrap-anywhere">
          <h2 id="summary-title" className="text-title">
            {t("details.summary")}
          </h2>
          <dl className="grid gap-2 text-small wrap-anywhere">
            {rows.map(([term, value]) => (
              <div key={term} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
                <dt className="text-creator-fg-muted">{term}</dt>
                <dd className="font-medium text-pretty tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {option.priceMode === "free" ? null : (
            <p className="text-small">
              {t("details.payment", { name: apart(name) })} {offer.rules.paymentNote ? <bdi>{offer.rules.paymentNote}</bdi> : null}
            </p>
          )}
          <p className="text-small">{cutoffText}</p>
          {/* The creator's own terms stand open: whoever books has seen what a cancellation costs (ADR 0110 §8). */}
          {offer.rules.policy ? (
            <div className="grid min-w-0 gap-1 text-small wrap-anywhere" data-booking-terms="">
              <h3 className="font-semibold">{t("details.terms", { name: apart(name) })}</h3>
              <p dir="auto" className="whitespace-pre-line text-pretty">
                {offer.rules.policy}
              </p>
            </div>
          ) : null}
          {right ? <p className="text-small">{t("terms.right")}</p> : null}
        </section>
      );
      const trader = { ...legal, name: legal.name || name };
      const values = { name: apart(trader.name), address: apart(legal.address), email: apart(legal.email) };
      const notice = (
        <div className="grid min-w-0 gap-1 text-small wrap-anywhere text-creator-fg-muted" data-booking-notice="">
          {/* With whom the appointment is; with a price also that they trade by their own statement. */}
          <p className="text-pretty text-creator-fg" data-booking-trader="">
            {t(option.priceMode === "free" ? "details.traderFree" : "details.traderPaid", values)}
          </p>
          {paid ? (
            <>
              <p className="text-creator-fg">{t("notice.trader", { ...values, address: apart(oneLine(legal.address)), phone: apart(legal.phone) })}</p>
              <p className="text-pretty text-creator-fg">{t("notice.linkyo", values)}</p>
            </>
          ) : null}
          <p className="text-pretty">{t("notice.short", values)}</p>
          {/* The right to object stands open and by itself, apart from the rest (Art. 21 (4) GDPR). */}
          <p className="text-pretty" data-booking-object="">
            {t("notice.object", values)}
          </p>
          <details>
            <summary className={`${LINK} cursor-pointer`}>{t("notice.more")}</summary>
            <div className="grid gap-1 pt-1 text-pretty">
              <p>{t("notice.controller", values)}</p>
              <p>{t("notice.processor", values)}</p>
              <p>{t("notice.own", { contact: apart(COMPANY.email) })}</p>
              <p>{t("notice.purpose")}</p>
              <p>{t("notice.noShow", values)}</p>
              <p>{t("notice.recipients", values)}</p>
              <p>{t("notice.retention", { days: retention })}</p>
              {/* What outlives that period: only a price makes a contract, and only a contract a proof. */}
              {paid ? <p>{t("notice.proof")}</p> : null}
              <p>{t("notice.rights")}</p>
              <p className="flex flex-wrap gap-x-4">
                {hasCreatorLegal(found.legal) ? (
                  <a href={`${home}#imprint`} className={LINK}>
                    {t("notice.imprint", values)}
                  </a>
                ) : null}
                <a href={`/${lang}/datenschutz#terminbuchung`} className={LINK}>
                  {t("notice.privacy")}
                </a>
              </p>
            </div>
          </details>
        </div>
      );
      const contract = paid
        ? {
            agreed: option.agreed ?? "",
            terms: (
              <>
                <WithdrawalPart
                  title={t("withdrawal.title")}
                  sentence={t(`withdrawal.${option.withdrawal}`, values)}
                  // The law's text is German in every language, and so is the page it names.
                  full={right ? { label: t("withdrawal.full"), trader, address: new URL(revokeHref("de", username), siteUrl()).href } : undefined}
                />
                <p className="text-small text-pretty" data-booking-contract="">
                  {t(option.approval === "manual" ? "contractRequest" : "contractBook", values)}
                </p>
              </>
            ),
            early: right ? t("early.label", values) : null,
            order: (
              <OrderBlock
                title={t("order.title")}
                // The description in full: step 1 is the only other place that shows it, and it is part of what is agreed.
                rows={[
                  ...what.slice(0, 1),
                  ...(service.description ? ([[t("order.description"), <bdi key="description" className="whitespace-pre-line">{service.description}</bdi>]] as [string, ReactNode][]) : []),
                  ...what.slice(1),
                  [t("order.when"), `${formatLongDay(locale, day)}${comma}${times}`],
                  duration,
                ]}
                total={{ label: t("order.total"), price, included: t("order.included") }}
                payment={t("details.payment", { name: apart(name) })}
              />
            ),
          }
        : undefined;
      const timeQuery = choiceQuery(choice, { ...query, day });
      // An example comes filled with fictional details (ADR 0110 §16): nobody types a real address into it.
      const fields = exampleText ? { ...NO_FIELDS, ...exampleText.fill, phone: offer.fields.phone === "off" ? "" : exampleText.fill.phone, address: place.kind === "visit" ? exampleText.fill.address : "" } : NO_FIELDS;
      const initial: FlowOutcome = { kind: "details", fields, key: randomUUID(), errors: [], notice: null };
      const formId = "booking-details";
      const shownWords = await details;
      return frame(
        "offer",
        heading(t("details.title")),
        <>
          <Progress
            label={progressLabel}
            steps={steps3}
            doneLabel={done}
            current={2}
            lines={[
              serviceLine(service),
              {
                label: stepLabel,
                value: `${formatLongDay(locale, day)}${comma}${formatTime(locale, zone, start)} · ${formatMinutes(locale, option.minutes)}`,
                action: { label: t("change"), accessibleLabel: t("changeTime"), href: href(timeQuery) },
              },
            ]}
          />
          <DetailsIsland
            action={exampleText ? exampleAction.bind(null, option.approval === "manual" ? "requested" : "confirmed", option.minutes, [...(offer.fields.phone === "required" ? (["phone"] as const) : []), ...(place.kind === "visit" ? (["address"] as const) : [])]) : flowAction.bind(null, username, keyLang)}
            initial={initial}
            formId={formId}
            {...(exampleText ? { example: option.approval === "manual" ? "requested" : "confirmed" } : {})}
            locale={locale}
            zone={zone}
            hidden={{ optionId: option.id, serviceId: service.id, startsAt: start.toISOString(), formStart: secrets ? formStart(secrets, username, now) : "" }}
            ask={{ phone: offer.fields.phone, note: offer.fields.note, address: place.kind === "visit" }}
            routes={routes}
            addresses={{
              time: href({ ...timeQuery, start: start.toISOString() }),
              service: offer.services.length > 1 ? href({ view: "services", service: service.id }) : root,
              root,
              receipt: receiptBase,
            }}
            facts={{
              what: service.title,
              where: placeName(place),
              // An example sends nothing, so its last screen promises no link and no call.
              placeNote: example && place.kind !== "studio" ? null : place.kind === "phone" ? t("success.phoneCall") : place.kind === "video" ? (place.sendsLinkSelf ? t("success.videoSelf", { name }) : t("success.videoLink")) : place.detail,
              zone: zoneName,
              minutes: option.minutes,
            }}
            submitLabel={exampleText ? exampleText.button : submit(word)}
            words={exampleText ? { ...shownWords, booked: exampleText.doneTitle, requested: exampleText.doneTitle, mailSending: exampleText.doneNote, requestMailSending: exampleText.doneNote, another: exampleText.again } : shownWords}
            summary={summary}
            notice={
              exampleText ? (
                <p className="text-small text-pretty text-creator-fg-muted" data-booking-notice="">
                  {exampleText.buttonNote}
                </p>
              ) : (
                notice
              )
            }
            {...(contract ? { paid: contract } : {})}
            glyphs={glyphs}
          />
        </>,
        // An example's switch keeps nothing typed (its fields are fictional): links, never a POST.
        exampleText ? null : { id: formId, paid },
        Object.fromEntries(LANGS.map((item) => [item, langHref(item, query)])) as Record<FlowLang, string>,
      );
    }
  }

  // Step 2: where, how long, which day and time.
  const base = choiceQuery(choice, query);
  const inWindow = (day: string | undefined) => (day && day >= today && day <= lastDay ? day : null);
  const first = await reads.firstFree(option.id, today, lastDay, now);
  if (first.kind === "gone") return frame("offer", heading(previewText?.servicesTitle ?? t("servicesTitle")), <Note glyph={glyphs.alert}>{t("serviceGone")}</Note>);
  const staleDay = start ? dayIn(zone, start) : undefined;
  const selected = inWindow(query.day) ?? inWindow(staleDay) ?? (first.kind === "day" ? first.day : today);
  const weekStart = weekStartOf(locale);
  // A preview's strip starts at today when today's week began before it: a day already over is not drawn at all (it
  // would read as a day the business is closed).
  const calendarWeek = weekOf(selected, weekStart);
  const week = preview && (calendarWeek[0] ?? today) < today ? Array.from({ length: 7 }, (_, index) => addDays(today, index)) : calendarWeek;
  const weekRead = await reads.days(option.id, week[0] ?? selected, week[6] ?? selected, now);
  const failed = weekRead.kind !== "days";
  const strip: StripDay[] = week.map((day) => {
    const found = weekRead.kind === "days" ? weekRead.days.find((item) => item.day === day) : undefined;
    const outside = day < today || day > lastDay;
    if (!found || failed) return { day, state: outside ? "closed" : "unknown", times: [] };
    return { day, state: outside ? "closed" : found.state, times: found.slots.map((slot) => ({ start: slot.start, repeated: slot.repeated })) };
  });

  const month = query.month && query.month >= today.slice(0, 7) && query.month <= lastDay.slice(0, 7) ? query.month : selected.slice(0, 7);
  const monthFirst = `${month}-01` < today ? today : `${month}-01`;
  const monthEnd = addDays(`${shiftMonthOf(month, 1)}-01`, -1);
  const monthLast = monthEnd > lastDay ? lastDay : monthEnd;
  const monthRead = monthFirst <= monthLast ? await reads.days(option.id, monthFirst, monthLast, now) : null;
  const unavailable: Record<string, string> = {};
  // A preview knows only the hours: a day without times here is "hier nicht wählbar", never "geschlossen" or "ausgebucht".
  const fullWord = previewText?.dateTimes.full ?? t("full");
  const closedWord = previewText?.dateTimes.closed ?? t("closed");
  if (monthRead?.kind === "days") for (const item of monthRead.days) if (item.state !== "open") unavailable[item.day] = item.state === "full" ? fullWord : closedWord;
  const { day: _day, ...noDay } = base;
  const dayBase = href(noDay);
  const dayHref = `${dayBase}${dayBase.includes("?") ? "&" : "?"}day=`;
  const monthHref = href({ ...base, day: selected, view: "month" });
  const monthView: FlowQuery = query.view === "month" ? { view: "month" } : {};
  const weeks = monthWeeks(month, weekStart).map((row) =>
    row.map((day): MonthCell | null => {
      if (!day) return null;
      const reachable = day >= today && day <= lastDay;
      const word = unavailable[day];
      return {
        day,
        number: String(Number(day.slice(8))),
        label: [formatLongDay(locale, day), word, day === selected ? stepLabel : null].filter(Boolean).join(comma),
        href: reachable && !word ? `${dayHref}${day}` : null,
        struck: reachable && word !== undefined,
        chosen: day === selected,
        today: day === today,
      };
    }),
  );
  const monthTable = (
    <MonthTable
      caption={formatMonth(locale, `${month}-01`)}
      heads={rotate(weekdayHeads(locale), weekStart)}
      names={rotate(weekdayNames(locale), weekStart)}
      weeks={weeks}
      previous={month > today.slice(0, 7) ? { label: t("previousMonth"), href: href({ ...base, day: selected, ...monthView, month: shiftMonthOf(month, -1) }) } : null}
      next={month < lastDay.slice(0, 7) ? { label: t("nextMonth"), href: href({ ...base, day: selected, ...monthView, month: shiftMonthOf(month, 1) }) } : null}
      legend={Object.keys(unavailable).some((day) => day >= today && day <= lastDay) ? (previewText?.dateTimes.legend ?? t("legend")) : null}
      glyphs={{ previous: glyphs.previous, next: glyphs.next }}
    />
  );

  const placeItems = choice.places.map((item) => ({ key: item.id, label: placeName(item), href: href(placeQuery(choice, { ...query, day: selected }, item)), chosen: item.id === place.id }));
  const durationItems = durationsAt(service, place.id).map((minutes) => ({ key: String(minutes), label: formatMinutes(locale, minutes), href: href({ ...base, day: selected, minutes }), chosen: minutes === option.minutes }));
  const flowWords = await dateTimesWords(lang);
  // A preview knows the opening hours only: its times are possible, never "free", and no day is "ausgebucht".
  const words = previewText ? { ...flowWords, ...previewText.dateTimes } : flowWords;
  const hidden: [string, string][] = [
    ["service", service.id],
    ["place", place.id],
    ["minutes", String(option.minutes)],
    ...(query.tz ? ([["tz", query.tz]] as [string, string][]) : []),
    ...(keyLang ? ([["lang", keyLang]] as [string, string][]) : []),
  ];

  return frame(
    "offer",
    choosing(previewText?.timeTitle ?? t("timeTitle")),
    <>
      <Progress label={progressLabel} steps={steps3} doneLabel={done} current={1} lines={[serviceLine(service)]} />
      {stale && !stale.free ? (
        <Note glyph={glyphs.alert}>
          <p>{previewText?.gone ?? t("gone")}</p>
          {stale.nearest.length > 0 ? (
            <>
              <p className="font-regular">{previewText?.nearest ?? t("nearest")}</p>
              <ul className="flex flex-wrap gap-x-4">
                {stale.nearest.map((slot) => {
                  const at = new Date(slot.start);
                  return (
                    <li key={slot.start}>
                      <a href={href({ ...base, day: dayIn(zone, at), start: at.toISOString() })} className={LINK}>
                        {`${formatLongDay(locale, dayIn(zone, at))}${comma}${formatTime(locale, zone, at)}`}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}
        </Note>
      ) : null}
      {placeItems.length > 1 || durationItems.length > 1 || place.kind === "visit" ? (
        <div className="grid gap-2">
          {placeItems.length > 1 ? <ChoiceRow label={t("where")} items={placeItems} /> : null}
          {durationItems.length > 1 ? <ChoiceRow label={t("duration")} items={durationItems} /> : null}
          {place.kind === "visit" ? (
            <p className="text-small text-creator-fg-muted">
              {(preview ? [place.detail] : [place.detail, t("travel"), option.approval === "manual" ? t("visitApproval", { name }) : null])
                .filter((part) => part !== null && part !== "")
                .map((part, index) => (
                  <Fragment key={`${String(index)}:${part}`}>
                    {index > 0 ? " · " : null}
                    <bdi>{part}</bdi>
                  </Fragment>
                ))}
            </p>
          ) : null}
        </div>
      ) : null}
      {first.kind === "empty" ? (
        <div className="grid gap-3">
          <p className="text-body font-medium">{t("emptyWindow", { date: formatLongDay(locale, lastDay) })}</p>
          {contactWays}
        </div>
      ) : (
        <DateTimesIsland
          slotsUrl={example ? `/${lang}/p/${example.slug}/termin/slots?option=${option.id}` : `/api/bookings/${username}/slots?option=${option.id}`}
          formAction={example ? `/${lang}/p/${example.slug}/termin` : `/${username}/termin`}
          hidden={hidden}
          dayHref={dayHref}
          monthHref={monthHref}
          lang={lang}
          zone={zone}
          remote={remote}
          tzVisitor={query.tz === "visitor"}
          myZoneHref={href({ ...base, day: selected, tz: "visitor" })}
          today={today}
          lastDay={lastDay}
          weekStart={weekStart}
          fromToday={preview !== null}
          week={strip}
          selected={selected}
          firstFree={first.kind === "day" ? first.day : null}
          failed={failed || first.kind === "error"}
          monthTable={monthTable}
          month={{ month, unavailable }}
          monthView={query.view === "month"}
          words={words}
          glyphs={{ previous: glyphs.previous, next: glyphs.next, check: glyphs.check, calendar: glyphs.calendar, forward: glyphs.forward }}
        />
      )}
    </>,
  );
}

/** An entry's name on the business's own site, quoted in the words around it; isolated left to right inside Arabic. */
function entryName(entry: string, lang: FlowLang): string {
  return lang === "ar" && /^[\p{Script=Latin}\d\s.,&'–-]+$/u.test(entry) ? `\u2066${entry}\u2069` : entry;
}

/** Monday-first names turned to start on the week's first day. */
function rotate<T>(items: T[], start: number): T[] {
  return [...items.slice(start - 1), ...items.slice(0, start - 1)];
}
