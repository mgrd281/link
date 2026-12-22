import type { BlockOf, Profile } from "@linkyo/blocks";
import { cn, Icon, icons } from "@linkyo/ui";

import { pressable } from "@/features/directions/poster/styles";

import { CHILI_OFFER, chiliRates, type ChiliTreatmentId } from "./chili";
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
  },
  en: {
    place: "Massage location",
    all: "All",
    studio: "Studio",
    visit: "Home visit",
    duration: "Duration",
    price: "Price",
  },
  ar: {
    place: "مكان المساج",
    all: "الكل",
    studio: "الاستوديو",
    visit: "زيارة منزلية",
    duration: "المدة",
    price: "السعر",
  },
};

function Treatment({ link, id, locale }: { link: BlockOf<"link">; id: ChiliTreatmentId; locale: Locale }) {
  const words = labels[locale];
  const rates = chiliRates(locale, id);
  const { visits } = rates;
  const lead = visits ? undefined : link.subtitle?.split("\n")[0];
  return (
    <li data-studio-only={!visits || undefined}>
      <a
        className={cn(
          styles.treatment,
          pressable,
          "motion-reduce:transition-none motion-reduce:after:transition-none",
        )}
        href={link.url}
        data-block={link.id}
      >
        <span className={styles.title}>
          <i className={styles.drawing} aria-hidden="true" />
          <span dir="auto">{link.title}</span>
          <Icon icon={icons.external} size="sm" />
        </span>
        {lead ? (
          <span data-link-lead className={styles.lead}>
            <span>{lead}</span>
          </span>
        ) : null}
        <table className={styles.rates}>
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
                <td>{rates.studio}</td>
              </tr>
            ) : null}
            {rates.visit ? (
              <tr data-place="visit">
                <th scope="row">{words.visit}</th>
                <td>{rates.visit}</td>
              </tr>
            ) : null}
            {rates.rows.map((rate) => (
              <tr key={rate.duration}>
                <th scope="row">{rate.duration}</th>
                <td data-place="studio">{rate.studio}</td>
                {visits ? <td data-place="visit">{rate.visit}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </a>
    </li>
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
    </div>
  );
}
