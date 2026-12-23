import type { Profile } from "@linkyo/blocks";
import { Icon, icons } from "@linkyo/ui";

import { RailButtons } from "@/features/directions/shared/rail-buttons";

import { CHILI_REVIEWS_URL, chiliAbout } from "./chili";
import styles from "./chili-reviews.module.css";
import { chiliGoogleReviews } from "./server/chili-google-reviews";

const copy = {
  de: {
    title: "Gästestimmen", scale: "von 5", count: "Rezensionen", more: "Über die Bewertungen", close: "Schließen",
    onMaps: "auf Google Maps",
    snapshot: "Die Bewertung ist eine Momentaufnahme. Den aktuellen Stand finden Sie auf Google Maps.",
    places: "Bewertung von Google Maps. Die Auswahl folgt der Relevanzsortierung von Google.",
    read: "Auf Google Maps lesen", all: "Alle Bewertungen ansehen",
  },
  en: {
    title: "Guest reviews", scale: "out of 5", count: "reviews", more: "About the reviews", close: "Close",
    onMaps: "on Google Maps",
    snapshot: "This rating is a snapshot. See Google Maps for the latest rating.",
    places: "Rating from Google Maps. Google orders the reviews by relevance.",
    read: "Read on Google Maps", all: "View all reviews",
  },
  ar: {
    title: "آراء الزوّار", scale: "من 5", count: "تقييمًا", more: "عن التقييمات", close: "إغلاق",
    onMaps: "على خرائط Google",
    snapshot: "هذا التقييم محفوظ من لقطة شاشة. يمكنك الاطّلاع على أحدث تقييم في خرائط Google.",
    places: "التقييم من خرائط Google. تظهر التعليقات حسب ترتيب Google للأكثر صلة.",
    read: "اقرأ على خرائط Google", all: "عرض كل التقييمات",
  },
} as const;

const star = "m9 0 2.64 5.64L18 6.7l-4.57 4.46L14.56 18 9 14.76 3.44 18l1.13-6.84L0 6.7l6.36-1.06Z";

function averageOf(score: number, locale: Profile["locale"]) {
  return score.toLocaleString(locale === "de" ? "de" : "en", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** Reuse the reviews' source note and leave the booking as the hero's first link. */
export async function ChiliRating({ locale }: { locale: Profile["locale"] }) {
  const words = copy[locale];
  const { score, count } = await chiliGoogleReviews(locale);
  return (
    <button
      type="button"
      data-chili-rating
      className={styles.heroRating}
      popoverTarget="chili-review-source"
    >
      <svg aria-hidden="true" viewBox="0 0 18 18" className={styles.star}>
        <path fill="currentColor" d={star} />
      </svg>
      <bdi dir="ltr">{averageOf(score, locale)}</bdi>
      <span className="sr-only">{words.scale}</span>
      <span aria-hidden="true">·</span>
      <span>{count} {words.count} {words.onMaps}</span>
      <Icon icon={icons.info} size="xs" />
      <span className="sr-only">{words.more}</span>
    </button>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <svg aria-hidden="true" className={styles.stars} viewBox="0 0 98 18">
      {[0, 1, 2, 3, 4].map((index) => (
        <path key={index} transform={`translate(${String(index * 20)})`} fill={index < value ? "currentColor" : "var(--creator-line)"} d={star} />
      ))}
    </svg>
  );
}

export async function ChiliReviews({ locale }: { locale: Profile["locale"] }) {
  const words = copy[locale];
  const { source, reviews, attributions } = await chiliGoogleReviews(locale);
  const credits = attributions.map(({ provider, providerUri }) => (
    <small key={provider}>{providerUri ? <a href={providerUri}>{provider}</a> : provider}</small>
  ));

  // Keep the hero's source available even when Google supplies only an aggregate.
  // Its link comes after the booking in document order. A closed popover takes no space.
  const sourceNote = (
    <div id="chili-review-source" popover="auto" className={styles.note}>
      <div>
        <strong>{words.more}</strong>
        <button type="button" className={styles.info} aria-label={words.close} popoverTarget="chili-review-source" popoverTargetAction="hide">
          <Icon icon={icons.close} size="sm" />
        </button>
      </div>
      <p>{words[source]}</p>
      <a id="studio-google-reviews" className={styles.source} href={CHILI_REVIEWS_URL}>
        {chiliAbout(locale).reviews}
        <Icon icon={icons.external} size="sm" className="shrink-0 rtl:-scale-x-100" />
      </a>
      {reviews.length === 0 && credits}
    </div>
  );
  if (reviews.length === 0) return sourceNote;

  return (
    <>
      {sourceNote}
      <section className={styles.panel} id="studio-reviews" aria-labelledby="guest-reviews-title" data-rail-group>
        <div className={styles.overview}>
          <div className={styles.heading}>
            <h3 id="guest-reviews-title">{words.title}</h3>
            <button type="button" className={styles.info} aria-label={words.more} popoverTarget="chili-review-source">
              <Icon icon={icons.info} size="sm" />
            </button>
          </div>
          {reviews.length > 1 && <RailButtons from="work" />}
        </div>
        <ul className={styles.track} data-rail-track data-reviews-track>
          {reviews.map(({ name, rating, originalText, authorAttribution, googleMapsUri, relativePublishTimeDescription }) => (
            <li key={name} className={styles.card} data-review>
              <div className={styles.lead}>
                <a href={authorAttribution.uri ?? CHILI_REVIEWS_URL}><bdi>{authorAttribution.displayName}</bdi></a>
                <span className="sr-only">{rating} {words.scale}</span>
                <Stars value={rating} />
              </div>
              <p dir="auto" lang={originalText.languageCode}>{originalText.text}</p>
              <div className={styles.action}>
                <span>{relativePublishTimeDescription}</span>
                <a href={googleMapsUri ?? CHILI_REVIEWS_URL}>
                  {words.read}
                  <Icon icon={icons.external} size="sm" className="shrink-0 rtl:-scale-x-100" />
                </a>
              </div>
            </li>
          ))}
        </ul>
        <div className={styles.footer}>
          <span dir="ltr">Google Maps</span>
          <a className={styles.source} href={CHILI_REVIEWS_URL}>
            {words.all}
            <Icon icon={icons.external} size="sm" className="shrink-0 rtl:-scale-x-100" />
          </a>
        </div>
        {credits}
      </section>
    </>
  );
}
