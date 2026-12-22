import type { BlockOf, Profile } from "@linkyo/blocks";
import { cn, Icon, PlatformIcon } from "@linkyo/ui";
import { Maximize, Minus, Plus, X } from "lucide-react";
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
    copy: "Adresse kopieren",
    copied: "Adresse kopiert",
    google: "Google Maps",
    apple: "Apple Karten",
    viewer: {
      expand: "Karte vergrößern",
      close: "Karte schließen",
      zoomIn: "Vergrößern",
      zoomOut: "Verkleinern",
    },
  },
  en: {
    copy: "Copy address",
    copied: "Address copied",
    google: "Google Maps",
    apple: "Apple Maps",
    viewer: { expand: "Enlarge map", close: "Close map", zoomIn: "Zoom in", zoomOut: "Zoom out" },
  },
  ar: {
    copy: "نسخ العنوان",
    copied: "تم نسخ العنوان",
    google: "خرائط Google",
    apple: "خرائط Apple",
    viewer: { expand: "عرض الخريطة بحجم أكبر", close: "إغلاق الخريطة", zoomIn: "تكبير", zoomOut: "تصغير" },
  },
};

interface Props {
  locale: Profile["locale"];
  map: BlockOf<"card">;
  apple: BlockOf<"link">;
  google: BlockOf<"link">;
  credit: BlockOf<"text">;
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
            <a
              className={styles.route}
              href={map.url}
              aria-label={`${chiliRouteTitle(locale)} · ${text.google} · ${map.title}`}
              aria-describedby={walkId}
            >
              <MediaImage src={map.image.src} alt={map.image.alt} sizes={mediaSizes.workPlate} />
            </a>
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
      <div data-block={credit.id}>
        <p dir="auto" className={styles.credit}>
          {credit.text}
        </p>
      </div>
    </div>
  );
}
