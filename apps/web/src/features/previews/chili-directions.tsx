import type { BlockOf, Profile } from "@linkyo/blocks";
import { cn, Icon, PlatformIcon } from "@linkyo/ui";
import { Info, Maximize, Minus, Plus, X } from "lucide-react";
import { useId } from "react";
import { siApple, siGooglemaps } from "simple-icons";

import { pressable } from "@/features/directions/poster/styles";
import { CopyButton } from "@/features/directions/shared/copy-button";
import { MediaImage, mediaSizes } from "@/features/directions/shared/creator-kit";

import { chiliRouteTitle } from "./chili";
import styles from "./chili-directions.module.css";
import { ChiliMapZoom } from "./chili-map-zoom";

const words = {
  de: {
    walk: "4 Min.",
    copy: "Adresse kopieren",
    copied: "Adresse kopiert",
    google: "Google Maps",
    apple: "Apple Karten",
    viewer: {
      expand: "Detailkarte öffnen",
      close: "Karte schließen",
      zoomIn: "Vergrößern",
      zoomOut: "Verkleinern",
    },
  },
  en: {
    walk: "4 min",
    copy: "Copy address",
    copied: "Address copied",
    google: "Google Maps",
    apple: "Apple Maps",
    viewer: { expand: "Open detailed map", close: "Close map", zoomIn: "Zoom in", zoomOut: "Zoom out" },
  },
  ar: {
    walk: "٤ دقائق",
    copy: "نسخ العنوان",
    copied: "تم نسخ العنوان",
    google: "خرائط Google",
    apple: "خرائط Apple",
    viewer: { expand: "فتح الخريطة التفصيلية", close: "إغلاق الخريطة", zoomIn: "تكبير", zoomOut: "تصغير" },
  },
};

interface Props {
  locale: Profile["locale"];
  map: BlockOf<"card">;
  apple: BlockOf<"link">;
  google: BlockOf<"link">;
  credit: BlockOf<"text">;
}

/** Keep the same north-up coordinates as the detailed map, even in Arabic. The link's
 * accessible description gives the walk in words. The detailed map stays in the viewer. */
function WalkingMap({ locale }: Pick<Props, "locale">) {
  return (
    <svg
      data-walking-map
      viewBox="0 0 800 450"
      direction="ltr"
      fill="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <g className={styles.landmarks} fontSize="30" textAnchor="middle">
        <text x="202" y="185">Großneumarkt</text>
        <text x="210" y="431">Michel</text>
      </g>
      <g transform="translate(210 390)" fill="none" stroke="currentColor" strokeWidth="3">
        <path d="M-23 0h46M-9 0v-30h18V0M-10-30q1-7 6-10v-9l4-9 4 9v9q5 3 6 10ZM0-57v-6M-3-60h6M-18 0v-13l9-6M18 0v-13l-9-6"/>
        <circle cy="-20" r="4" />
      </g>
      <path
        className={styles.trail}
        fill="none"
        strokeWidth="10"
        d="M455 289Q436 282 432 266L424 240 425 202Q425 192 416 191T407 181V122Q407 110 395 115L378 122 355 118"
      />
      <g transform="translate(447 117)">
        <rect className={styles.time} width="172" height="62" rx="31" />
        <g fill="none" stroke="currentColor" strokeWidth="5">
          <circle cx="36" cy="14" r="4" fill="currentColor" stroke="none" />
          <path d="M20 32l5-8 9-3 5 7 8 3M34 22l-5 12 9 6 4 9M30 33l-4 9-7 6" />
        </g>
        <text x="108" y="43" fontSize="35" fontWeight="600" textAnchor="middle" direction={locale === "ar" ? "rtl" : "ltr"}>
          {words[locale].walk}
        </text>
      </g>
      <circle cx="455" cy="289" r="28" className={styles.station} />
      <text x="455" y="302" fontSize="37" fontWeight="700" fill="var(--creator-surface)" textAnchor="middle">S</text>
      <text className={styles.stop} x="494" y="301" fontSize="33" fontWeight="600" textLength="266" lengthAdjust="spacingAndGlyphs">
        Stadthausbrücke
      </text>
      <g className={styles.pin}>
        <text x="292" y="82" textAnchor="end" fontFamily="var(--display)" fontSize="55" textLength="248" lengthAdjust="spacingAndGlyphs">
          Chili Massage
        </text>
        <path d="M355 118C344 106 309 84 309 59a46 46 0 1 1 92 0c0 25-35 47-46 59Z" />
        <g transform="translate(323 28)" fill="none" stroke="var(--creator-surface)" strokeWidth="3">
          <circle cx="32" cy="8" r="3" fill="var(--creator-surface)" stroke="none" />
          <path d="M32 46Q17 30 32 15Q47 30 32 46ZM32 46Q12 44 12 19Q20 22 24 28M32 46Q52 44 52 19Q44 22 40 28M32 46Q13 52 3 32L14 34M32 46Q51 52 61 32L50 34M20 53Q27 53 32 49Q37 53 44 53" />
        </g>
      </g>
    </svg>
  );
}

export function Directions({ map, google, apple, credit, locale }: Props) {
  const text = words[locale];
  const walkId = useId();
  const [street, city] = map.title.split(", ");
  return (
    <div className={styles.directions}>
      <div className={styles.panel}>
        <div className={styles.map} data-block={map.id}>
          <div className={styles.frame}>
            <WalkingMap locale={locale} />
            {/* Street names identify landmarks on the diagram, not actions on the link. */}
            <a
              className={styles.route}
              href={map.url}
              aria-label={`${chiliRouteTitle(locale)} · Chili Massage · ${text.google} · ${map.title}`}
              aria-describedby={walkId}
            />
            <span id={walkId} hidden>
              {map.description}
            </span>
            <ChiliMapZoom
              address={map.title}
              labels={text.viewer}
              icons={{
                expand: <Icon icon={Maximize} />,
                close: <Icon icon={X} />,
                zoomIn: <Icon icon={Plus} />,
                zoomOut: <Icon icon={Minus} />,
              }}
            >
              <MediaImage
                src={map.image.src}
                alt={map.image.alt}
                sizes={map.image.w ? `${map.image.w}px` : mediaSizes.wide}
              />
            </ChiliMapZoom>
            <a
              data-block={credit.id}
              className={styles.credit}
              href="https://www.openstreetmap.org/copyright"
              dir="ltr"
              aria-label="© OpenStreetMap"
            >
              <span>© OpenStreetMap&nbsp;</span>
              <Icon icon={Info} size="sm" />
            </a>
          </div>
          <div className={styles.location}>
            <address>
              <bdi dir="ltr">{street}</bdi>
              <bdi dir="ltr">{city}</bdi>
            </address>
            <CopyButton
              className={cn(styles.copy)}
              value={map.title}
              label={text.copy}
              announce={text.copied}
            />
          </div>
        </div>
        <div className={styles.apps}>
          <a
            data-block={google.id}
            href={google.url}
            className={cn(styles.provider, pressable)}
            aria-label={google.title}
            title={google.subtitle}
          >
            <PlatformIcon icon={siGooglemaps} />
            <span>{text.google}</span>
          </a>
          <a
            data-block={apple.id}
            href={apple.url}
            className={cn(styles.provider, pressable)}
            aria-label={apple.title}
            title={apple.subtitle}
          >
            <PlatformIcon icon={siApple} />
            <span>{text.apple}</span>
          </a>
        </div>
      </div>
    </div>
  );
}
