import type { Profile } from "@linkyo/blocks";
import { Icon, icons } from "@linkyo/ui";

import { RailButtons } from "@/features/directions/shared/rail-buttons";

import { CHILI_BOOKING_URL, chiliServiceUrl } from "./chili";
import styles from "./chili-reviews.module.css";

// Vitalii's public yipi profile, checked on 22 Dec 2026. A dated snapshot, not a live feed.
// Each row paraphrases one entry in the profile's review list. Keep the dates, not the
// writers' identities. Only the first guest identified the treatment they booked.
// Eligibility: https://yipi-gmbh.de/terms-and-conditions § 12.
const rating = { score: 4.8, count: 16 } as const;
const topics = [
  { id: "stones", stars: 5, date: "2026-12-16", book: chiliServiceUrl("hot-stone", "studio") },
  { id: "technique", stars: 5, date: "2026-12-11", book: CHILI_BOOKING_URL },
  { id: "studio", stars: 5, date: "2026-12-09", book: CHILI_BOOKING_URL },
] as const;

const copy = {
  de: {
    scale: "von 5", source: `${String(rating.count)} Bewertungen auf yipi`, title: "Gästestimmen",
    more: "Über die Bewertungen", close: "Schließen",
    note: "Stand 22.12.2026. Der Durchschnitt umfasst alle 16 Bewertungen auf yipi. Wir fassen hier drei davon zusammen. Laut yipi kann nur bewerten, wer einen eigenen, nicht stornierten Termin abgeschlossen hat.",
    summary: "Kurzfassung", book: "Termin wählen", stones: "Hot Stone buchen",
    choices: {
      stones: ["Hot Stone", "Bei der Hot-Stone-Massage gefielen besonders Vitaliis ruhige Art und der passende Druck."],
      technique: ["Technik", "Vitalii fand mit seinen Handgriffen genau die richtigen Stellen. Die zusätzliche Wärme tat gut."],
      studio: ["Studio", "Die angenehme Atmosphäre im Studio und Vitaliis freundliche Art machten Lust auf einen weiteren Besuch."],
    },
  },
  en: {
    scale: "out of 5", source: `${String(rating.count)} reviews on yipi`, title: "Guest reviews",
    more: "About the reviews", close: "Close",
    note: "As of 22 December 2026, the average includes all 16 ratings on yipi. We summarised three of the reviews here. According to yipi, guests can only review an appointment they booked and completed.",
    summary: "Summary", book: "Choose a time", stones: "Book hot stone",
    choices: {
      stones: ["Hot stone", "Vitalii’s calm manner and the pressure he used stood out during the hot stone massage."],
      technique: ["Technique", "Vitalii found just the right spots to work on. The extra warmth felt good, too."],
      studio: ["Studio", "The inviting atmosphere and Vitalii’s friendly manner made this guest want to come back."],
    },
  },
  ar: {
    scale: "من 5", source: `${String(rating.count)} تقييمًا على yipi`, title: "آراء الزوّار",
    more: "عن التقييمات", close: "إغلاق",
    note: "يشمل المتوسط كل التقييمات الستة عشر على منصة yipi حتى 22 ديسمبر 2026. اخترنا ثلاثة منها ولخّصناها هنا. بحسب المنصة، لا يمكن للزائر التقييم إلا بعد إتمام موعده الشخصي.",
    summary: "ملخّص", book: "اختر موعدًا", stones: "احجز مساج الأحجار",
    choices: {
      stones: ["الأحجار", "أبرز ما أعجب الزائر في مساج الأحجار الساخنة هو هدوء فيتالي وقوة الضغط المناسبة."],
      technique: ["التقنية", "ركّز فيتالي على المواضع التي احتاجت إلى المساج بالضبط، وكان الدفء الإضافي مريحًا."],
      studio: ["الاستوديو", "أجواء الاستوديو المريحة ولطف فيتالي شجّعا الزائر على العودة لجلسة أخرى."],
    },
  },
} as const;

function Stars({ count, scale }: { count: number; scale: string }) {
  return (
    <svg role="img" aria-label={`${String(count)} ${scale}`} className={styles.stars} viewBox="0 0 98 18">
      {[0, 1, 2, 3, 4].map((index) => (
        <path
          key={index}
          transform={`translate(${String(index * 20)})`}
          fill={index < count ? "currentColor" : "var(--creator-line)"}
          d="m9 0 2.64 5.64L18 6.7l-4.57 4.46L14.56 18 9 14.76 3.44 18l1.13-6.84L0 6.7l6.36-1.06Z"
        />
      ))}
    </svg>
  );
}

export function ChiliReviews({ locale }: { locale: Profile["locale"] }) {
  const words = copy[locale];
  const score = rating.score.toLocaleString(locale === "de" ? "de" : "en");
  const format = new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : locale, { dateStyle: "medium", timeZone: "UTC" });
  return (
    <section className={styles.panel} id="studio-reviews" aria-labelledby="guest-reviews-title" data-rail-group>
      <div className={styles.overview}>
        <div className={styles.heading}>
          <h3 id="guest-reviews-title">{words.title}</h3>
          <button type="button" className={styles.info} aria-label={words.more} popoverTarget="chili-review-source">
            <Icon icon={icons.info} size="sm" />
          </button>
        </div>
        <a className={styles.source} href={CHILI_BOOKING_URL}>
          <span aria-hidden="true">★</span>
          <bdi dir="ltr">{score}</bdi>
          <span className="sr-only"> {words.scale} </span>
          <span>· {words.source}</span>
          <Icon icon={icons.external} size="sm" className="shrink-0 rtl:-scale-x-100" />
        </a>
        <RailButtons from="work" />
        <div id="chili-review-source" popover="auto" className={styles.note}>
          <div>
            <strong>{words.more}</strong>
            <button type="button" className={styles.info} aria-label={words.close} popoverTarget="chili-review-source" popoverTargetAction="hide">
              <Icon icon={icons.close} size="sm" />
            </button>
          </div>
          <p>{words.note}</p>
        </div>
      </div>
      <ul className={styles.track} data-rail-track data-reviews-track>
        {topics.map(({ id, date, stars, book }) => (
          <li key={id} className={styles.card} data-review={id}>
            <div className={styles.lead}>
              <h4>{words.choices[id][0]}</h4>
              <Stars count={stars} scale={words.scale} />
            </div>
            <p>{words.choices[id][1]}</p>
            <div className={styles.action}>
              <span>{words.summary} <time dateTime={date}>{format.format(new Date(date))}</time></span>
              <a href={book}>
                {id === "stones" ? words.stones : words.book}
                <Icon icon={icons.external} size="sm" className="shrink-0 rtl:-scale-x-100" />
              </a>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
