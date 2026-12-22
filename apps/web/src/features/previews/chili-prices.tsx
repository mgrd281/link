import type { BlockOf, Profile } from "@linkyo/blocks";
import { cn, Icon, icons } from "@linkyo/ui";
import { CalendarHeart } from "lucide-react";

import { pressable } from "@/features/directions/poster/styles";

import { CHILI_OFFER, CHILI_PHONE, chiliMonthlyPlan, chiliRates, chiliServiceUrl, type ChiliPlace, type ChiliTreatmentId } from "./chili";
import styles from "./chili-prices.module.css";

type Locale = Profile["locale"];
const labels = {
  de: {
    place: "Behandlungsort",
    all: "Alle",
    studio: "Studio",
    visit: "Hausbesuch",
    duration: "Dauer",
    price: "Preis",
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
    all: "All",
    studio: "Studio",
    visit: "Home visit",
    duration: "Duration",
    price: "Price",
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
    all: "الكل",
    studio: "الاستوديو",
    visit: "زيارة منزلية",
    duration: "المدة",
    price: "السعر",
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
  const priceLink = (
    place: ChiliPlace,
    price: string | undefined,
    row?: { minutes: number; duration: string },
  ) => {
    if (!price) return null;
    const label = [words.book, link.title, row?.duration, words[place], price].filter(Boolean).join(" · ");
    return (
      <a
        className={cn(
          styles.price,
          pressable,
          "motion-reduce:transition-none motion-reduce:after:transition-none",
        )}
        aria-label={label}
        href={chiliServiceUrl(id, place, row?.minutes)}
      >
        {price}
        <Icon icon={icons.external} size="sm" className="shrink-0 rtl:-scale-x-100" />
      </a>
    );
  };
  return (
    <li className={styles.treatment} data-block={link.id} data-studio-only={!visits || undefined}>
      <h3 className={styles.title}>
        <i className={styles.drawing} aria-hidden="true" />
        <span dir="auto">{link.title}</span>
      </h3>
      {lead ? (
        <span data-link-lead className={styles.lead}>
          <span>{lead}</span>
        </span>
      ) : null}
      <table className={styles.rates} aria-label={link.title}>
        {visits && rates.rows.length > 0 ? (
          <thead>
            <tr>
              <th scope="col">{words.duration}</th>
              <th scope="col" data-place="studio">
                {words.studio}
              </th>
              <th scope="col" data-place="visit">
                {words.visit}
              </th>
            </tr>
          </thead>
        ) : null}
        <tbody>
          {rates.studio ? (
            <tr data-place="studio">
              <th scope="row">{visits ? words.studio : words.price}</th>
              <td>{priceLink("studio", rates.studio)}</td>
            </tr>
          ) : null}
          {rates.visit ? (
            <tr data-place="visit">
              <th scope="row">{words.visit}</th>
              <td>{priceLink("visit", rates.visit)}</td>
            </tr>
          ) : null}
          {rates.rows.map((rate) => (
            <tr key={rate.duration}>
              <th scope="row">{rate.duration}</th>
              <td data-place="studio">{priceLink("studio", rate.studio, rate)}</td>
              {visits ? <td data-place="visit">{priceLink("visit", rate.visit, rate)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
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
        {(["all", "studio", "visit"] as const).map((place) => (
          <label key={place}>
            <input type="radio" name="chili-place" value={place} defaultChecked={place === "all"} />
            {place !== "all" ? <Icon icon={place === "studio" ? icons.place : icons.home} size="sm" /> : null}
            {words[place]}
          </label>
        ))}
      </fieldset>
      <ul className={styles.list}>{cards}</ul>
      {links.some((link) => link.id === "treatment-classic") && <MonthlyPlan locale={locale} />}
    </div>
  );
}
