import type { BlockOf, Profile } from "@linkyo/blocks";
import { cn, Icon, icons } from "@linkyo/ui";
import { CalendarHeart } from "lucide-react";

import { pressable } from "@/features/directions/poster/styles";

import { CHILI_OFFER, CHILI_PHONE, CHILI_VISIT_KM, chiliMonthlyPlan, chiliRates, chiliServiceUrl, type ChiliPlace, type ChiliTreatmentId } from "./chili";
import styles from "./chili-prices.module.css";

type Locale = Profile["locale"];
const labels = {
  de: {
    place: "Behandlungsort",
    studio: "Studio",
    visit: "Hausbesuch",
    studioNote: "Preis antippen, Termin auf yipi wählen.",
    visitNote: `Bis ${String(CHILI_VISIT_KM)}\u00A0km. Drei weitere Massagen gibt es nur im Studio.`,
    book: "Buchen",
    plan: "Monatsabo",
    session: "1 Massage pro Monat",
    venue: "im Studio",
    discount: "Rabatt",
    single: "Einzelpreis",
    period: "/ Monat",
    saving: "gespart",
    enquire: "Abo anfragen",
  },
  en: {
    place: "Massage location",
    studio: "Studio",
    visit: "Home visit",
    studioNote: "Tap a price to choose a time on yipi.",
    visitNote: `Up to ${String(CHILI_VISIT_KM)}\u00A0km. Three more massages are available only in the studio.`,
    book: "Book",
    plan: "Monthly plan",
    session: "1 massage per month",
    venue: "in the studio",
    discount: "off",
    single: "Single session",
    period: "/ month",
    saving: "saved",
    enquire: "Ask about the plan",
  },
  ar: {
    place: "مكان المساج",
    studio: "الاستوديو",
    visit: "زيارة منزلية",
    studioNote: "اضغط على السعر لاختيار موعد على yipi.",
    visitNote: `حتى ${String(CHILI_VISIT_KM)}\u00A0كم. تتوفر ثلاثة أنواع أخرى من المساج في الاستوديو فقط.`,
    book: "احجز",
    plan: "اشتراك شهري",
    session: "جلسة مساج واحدة شهريًا",
    venue: "في الاستوديو",
    discount: "خصم",
    single: "سعر الجلسة",
    period: "شهريًا",
    saving: "توفّر",
    enquire: "استفسر عن الاشتراك",
  },
};

function Treatment({ link, id, locale }: { link: BlockOf<"link">; id: ChiliTreatmentId; locale: Locale }) {
  const words = labels[locale];
  const rates = chiliRates(locale, id);
  const { visits } = rates;
  const lead = visits ? undefined : link.subtitle?.split("\n")[0];
  const choices = (place: ChiliPlace) => {
    const option = (price: string | undefined, row?: { minutes: number; duration: string }) => {
      if (!price) return null;
      // Match the visible duration and price first for voice control, then identify the service and venue.
      const label = [row ? `${row.duration} ${price}` : price, link.title, words[place], words.book].join(" · ");
      return (
        <a
          key={row?.minutes ?? "standard"}
          data-place={place}
          className={cn(styles.price, pressable, "motion-reduce:transition-none motion-reduce:after:transition-none")}
          aria-label={label}
          href={chiliServiceUrl(id, place, row?.minutes)}
        >
          {row && <><span>{row.duration}</span>{" "}</>}
          <strong dir="ltr">{price}</strong>
        </a>
      );
    };
    return (
      <div className={styles.rates} data-place={place}>
        <span className={styles.venue}>{words[place]}</span>
        {option(rates[place])}
        {rates.rows.map((row) => option(row[place], row))}
      </div>
    );
  };
  return (
    <li className={styles.treatment} data-block={link.id} data-studio-only={!visits || undefined}>
      <div className={styles.heading}>
        <i className={styles.drawing} aria-hidden="true" />
        <div>
          <h3 className={styles.title} dir="auto">{link.title}</h3>
          {lead && <p data-link-lead className={styles.lead}>{lead}</p>}
        </div>
      </div>
      {choices("studio")}
      {visits && choices("visit")}
    </li>
  );
}

function MonthlyPlan({ locale }: { locale: Locale }) {
  const offer = chiliMonthlyPlan(locale);
  if (!offer) return null;
  const words = labels[locale];
  const rtl = locale === "ar";
  return (
    <section id="studio-abo" data-block="monthly-offer" data-studio-only className={styles.plan} aria-labelledby="studio-abo-title">
      <div>
        <div className={styles.planHeading}>
          <Icon icon={CalendarHeart} size="lg" className="shrink-0" />
          <h3 id="studio-abo-title">{words.plan}</h3>
          <span className={styles.discount}>
            {rtl && words.discount} <bdi dir="ltr">{offer.percent}</bdi> {!rtl && words.discount}
          </span>
        </div>
        <p>{words.session}&nbsp;· {offer.duration} {words.venue}</p>
      </div>
      <div className={styles.planRate}>
        <div>
          <strong dir="ltr">{offer.monthly}</strong>
          <span>{words.period}</span>
        </div>
        <div>
          <span className="sr-only">{words.single}</span>
          <s dir="ltr">{offer.single}</s>
          <span>{rtl && words.saving} <bdi dir="ltr">{offer.saving}</bdi> {!rtl && words.saving}</span>
        </div>
      </div>
      <a href={CHILI_PHONE} className={cn(styles.enquire, pressable, "motion-reduce:transition-none motion-reduce:after:transition-none")}>
        <Icon icon={icons.phone} size="md" />
        {words.enquire}
      </a>
    </section>
  );
}

/** A native radio group keeps both the full menu and the venue filters usable without hydration. */
export function renderChiliList(section: string, links: readonly BlockOf<"link">[], locale: Locale) {
  if (section !== "treatments") return null;
  const words = labels[locale];
  const isTreatment = (id: string): id is ChiliTreatmentId => Object.hasOwn(CHILI_OFFER, id);
  const cards = links.map((link) => {
    const id = link.id.replace(/^treatment-/u, "");
    return isTreatment(id) ? <Treatment key={link.id} id={id} link={link} locale={locale} /> : null;
  });
  if (cards.includes(null)) return null;
  return (
    <div key={section} id="studio-prices" className={styles.menu} data-treatment-menu>
      <fieldset className={styles.places}>
        <legend className="sr-only">{words.place}</legend>
        {(["studio", "visit"] as const).map((place) => (
          <label key={place}>
            <input type="radio" name="chili-place" value={place} defaultChecked={place === "studio"} />
            <Icon icon={place === "studio" ? icons.place : icons.home} size="sm" />
            {words[place]}
          </label>
        ))}
      </fieldset>
      <p className={styles.note} data-price-note aria-live="polite">
        <span data-place="studio">{words.studioNote}</span>
        <span data-place="visit">{words.visitNote}</span>
      </p>
      <ul className={styles.list}>{cards}</ul>
      {links.some((link) => link.id === "treatment-classic") && <MonthlyPlan locale={locale} />}
    </div>
  );
}
