import type { BlockOf, Profile } from "@linkyo/blocks";
import { Icon, icons } from "@linkyo/ui";

import { CHILI_REVIEWS_URL, chiliAbout } from "./chili";
import styles from "./chili-about.module.css";
import { ChiliReveals } from "./chili-reveals";

/** Decorative lettering of the first name already given in the section heading. */
function Vitalii() {
  return (
    <svg
      className={styles.ink}
      data-chili-ink
      aria-hidden="true"
      viewBox="0 0 202 86"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        pathLength="1"
        d="M5 38C15 16 32 7 31 25L27 68C26 81 29 78 35 65C52 29 71 5 78 7C84 9 66 27 60 32"
      />
      <path
        pathLength="1"
        d="M45 58Q56 51 64 42C51 68 61 69 84 41Q96 25 99 16C88 29 71 63 77 63Q81 64 99 48C110 38 116 40 112 46C111 37 96 48 93 58C91 66 105 55 115 42C105 64 114 66 135 41C155 17 155 7 149 13C141 20 121 63 132 61Q139 59 154 42C141 68 153 63 171 43C156 72 176 57 196 42"
      />
      <path pathLength="1" d="M68 37Q100 30 134 34M68 33L69 31M158 34L159 32M175 35L176 33" />
    </svg>
  );
}

function ReviewIcon() {
  return (
    <svg
      className={styles.reviewIcon}
      viewBox="0 0 40 40"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="var(--icon-stroke)"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="20" cy="20" r="18" fill="var(--creator-surface-2)" stroke="none" />
      <path d="M7 23a12 12 0 0 1-2-6C5 10 11 5 20 5s15 5 15 13-7 13-15 13q-3 0-5-1l-9 5 2-9" />
      <path
        fill="var(--brass)"
        strokeWidth="1.2"
        d="m20 10 2.3 5.2 5.7.6-4.2 3.8 1.1 5.4-4.9-2.8-4.9 2.8 1.1-5.4-4.2-3.8 5.7-.6Z"
      />
    </svg>
  );
}

export function renderChiliAbout(block: BlockOf<"about">, locale: Profile["locale"]) {
  if (block.id !== "about") return null;
  const { motto, approach, languages, reviews } = chiliAbout(locale);
  const facts = [...(block.facts ?? []), languages];
  return (
    <div className={styles.bio}>
      <ChiliReveals />
      <blockquote className={styles.motto}>
        <p dir="auto">{motto}</p>
        <Vitalii />
      </blockquote>
      <div className={styles.details}>
        <p dir="auto">{approach}</p>
        <dl>
          {facts.map(({ label, value }) => (
            <div key={label}>
              <dt dir="auto">{label}</dt>
              <dd dir="auto">{value}</dd>
            </div>
          ))}
        </dl>
        <a id="studio-google-reviews" className={styles.reviews} href={CHILI_REVIEWS_URL}>
          <ReviewIcon />
          <span>{reviews}</span>
          <Icon icon={icons.external} size="sm" className="shrink-0 rtl:-scale-x-100" />
        </a>
      </div>
    </div>
  );
}
