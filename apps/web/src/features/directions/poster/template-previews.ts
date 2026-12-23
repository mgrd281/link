import type { CreatorTemplateId } from "@linkyo/tokens";
import type { StaticImageData } from "next/image";

import atelier from "@/assets/templates/atelier.webp";
import auraAr from "@/assets/templates/aura.ar.webp";
import auraEn from "@/assets/templates/aura.en.webp";
import aura from "@/assets/templates/aura.webp";
import bloomAr from "@/assets/templates/bloom.ar.webp";
import bloomEn from "@/assets/templates/bloom.en.webp";
import bloom from "@/assets/templates/bloom.webp";
import daylightAr from "@/assets/templates/daylight.ar.webp";
import daylightEn from "@/assets/templates/daylight.en.webp";
import daylight from "@/assets/templates/daylight.webp";
import folioAr from "@/assets/templates/folio.ar.webp";
import folioEn from "@/assets/templates/folio.en.webp";
import folio from "@/assets/templates/folio.webp";
import grundrissAr from "@/assets/templates/grundriss.ar.webp";
import grundrissEn from "@/assets/templates/grundriss.en.webp";
import grundriss from "@/assets/templates/grundriss.webp";
import laufbahnAr from "@/assets/templates/laufbahn.ar.webp";
import laufbahnEn from "@/assets/templates/laufbahn.en.webp";
import laufbahn from "@/assets/templates/laufbahn.webp";
import leuchttischAr from "@/assets/templates/leuchttisch.ar.webp";
import leuchttischEn from "@/assets/templates/leuchttisch.en.webp";
import leuchttisch from "@/assets/templates/leuchttisch.webp";
import logbuchAr from "@/assets/templates/logbuch.ar.webp";
import logbuchEn from "@/assets/templates/logbuch.en.webp";
import logbuch from "@/assets/templates/logbuch.webp";
import marqueeAr from "@/assets/templates/marquee.ar.webp";
import marqueeEn from "@/assets/templates/marquee.en.webp";
import marquee from "@/assets/templates/marquee.webp";
import monoAr from "@/assets/templates/mono.ar.webp";
import monoEn from "@/assets/templates/mono.en.webp";
import mono from "@/assets/templates/mono.webp";
import nocturneAr from "@/assets/templates/nocturne.ar.webp";
import nocturneEn from "@/assets/templates/nocturne.en.webp";
import nocturne from "@/assets/templates/nocturne.webp";
import pulseAr from "@/assets/templates/pulse.ar.webp";
import pulseEn from "@/assets/templates/pulse.en.webp";
import pulse from "@/assets/templates/pulse.webp";
import signalAr from "@/assets/templates/signal.ar.webp";
import signalEn from "@/assets/templates/signal.en.webp";
import signal from "@/assets/templates/signal.webp";
import studioAr from "@/assets/templates/studio.ar.webp";
import studioEn from "@/assets/templates/studio.en.webp";
import studio from "@/assets/templates/studio.webp";
import tiefdruckAr from "@/assets/templates/tiefdruck.ar.webp";
import tiefdruckEn from "@/assets/templates/tiefdruck.en.webp";
import tiefdruck from "@/assets/templates/tiefdruck.webp";
import werkbogenAr from "@/assets/templates/werkbogen.ar.webp";
import werkbogenEn from "@/assets/templates/werkbogen.en.webp";
import werkbogen from "@/assets/templates/werkbogen.webp";

/**
 * The real look of each template: the top of a phone's first screen (9:16) of the Poster prototype
 * with the fictional sample creator, taken by `node scripts/capture-example-shots.mjs templates`
 * (portfolio templates show the portfolio sample). These are the German pictures. The template pickers
 * (Design, the welcome flow, the prototype's dashboard) and the team's Vorlagen show these instead of
 * drawn skeletons.
 *
 * A new template needs its captures (`template:<id>`, `template:<id>:en`, `template:<id>:ar`) and their
 * imports here; until then its picker card falls back to its colours, and template-previews.test.ts fails
 * so the gap is never shipped unnoticed.
 */
export const TEMPLATE_PREVIEWS: Partial<Record<CreatorTemplateId, StaticImageData>> = {
  nocturne,
  daylight,
  marquee,
  pulse,
  atelier,
  mono,
  studio,
  aura,
  folio,
  signal,
  bloom,
  werkbogen,
  tiefdruck,
  laufbahn,
  leuchttisch,
  grundriss,
  logbuch,
};

/**
 * The same first screens in English and Arabic, where the sample's words (and in Arabic the reading direction) differ:
 * `templates:en` and `templates:ar` of the same script. Atelier has none: another tool owns its picture.
 */
const TRANSLATED: Readonly<Record<string, Partial<Record<CreatorTemplateId, StaticImageData>>>> = {
  en: {
    nocturne: nocturneEn,
    daylight: daylightEn,
    marquee: marqueeEn,
    pulse: pulseEn,
    mono: monoEn,
    studio: studioEn,
    aura: auraEn,
    folio: folioEn,
    signal: signalEn,
    bloom: bloomEn,
    werkbogen: werkbogenEn,
    tiefdruck: tiefdruckEn,
    laufbahn: laufbahnEn,
    leuchttisch: leuchttischEn,
    grundriss: grundrissEn,
    logbuch: logbuchEn,
  },
  ar: {
    nocturne: nocturneAr,
    daylight: daylightAr,
    marquee: marqueeAr,
    pulse: pulseAr,
    mono: monoAr,
    studio: studioAr,
    aura: auraAr,
    folio: folioAr,
    signal: signalAr,
    bloom: bloomAr,
    werkbogen: werkbogenAr,
    tiefdruck: tiefdruckAr,
    laufbahn: laufbahnAr,
    leuchttisch: leuchttischAr,
    grundriss: grundrissAr,
    logbuch: logbuchAr,
  },
};

/** A look's picture in the reader's language, the German one where it has none. */
export const templatePreview = (id: CreatorTemplateId, locale: string): StaticImageData | undefined => TRANSLATED[locale]?.[id] ?? TEMPLATE_PREVIEWS[id];

/** Picker cards: up to a quarter of the 840 px column on laptops, nearly half the screen on phones. */
export const TEMPLATE_PREVIEW_SIZES = "(min-width: 64rem) 14rem, (min-width: 40rem) 30vw, 45vw";

/** Design's cards (`capped`): six across a laptop's column, about 110 px wide at 1440 and 150 px at 1920. */
export const TEMPLATE_PREVIEW_SIZES_CAPPED = "(min-width: 64rem) 10rem, (min-width: 40rem) 30vw, 45vw";
