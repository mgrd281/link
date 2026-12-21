import type { StaticImageData } from "next/image";

import chiliAvatar from "@/assets/previews/chili-avatar.jpg";
import chiliMap from "@/assets/previews/chili-map.png";
import chiliMapAr from "@/assets/previews/chili-map-ar.png";
import chiliMapDe from "@/assets/previews/chili-map-de.png";
import chiliPortrait from "@/assets/previews/chili-portrait.jpg";
import sevagAvatar from "@/assets/previews/sevag-avatar.jpg";
import sevagPortrait from "@/assets/previews/sevag-portrait.jpg";

/**
 * Photos of the person a prepared page is for (never stock, never a drawing): ones they gave the Linkyo
 * team for that page, or their own photos from their own public booking profile (Chili Massage's, from
 * yipi.life/p/vitaliiquandt, copied here without their metadata so the page loads nothing from elsewhere).
 * The CV prints Sevag's as the applicant's photo (features/documents/photo.ts); everything else treats them
 * like any sample picture.
 */
export const previewMedia = {
  "sample:pv-sevag-avatar": sevagAvatar,
  "sample:pv-sevag-portrait": sevagPortrait,
  "sample:pv-chili-avatar": chiliAvatar,
  "sample:pv-chili-portrait": chiliPortrait,
  "sample:pv-chili-map": chiliMap,
  "sample:pv-chili-map-de": chiliMapDe,
  "sample:pv-chili-map-ar": chiliMapAr,
} satisfies Record<string, StaticImageData>;
