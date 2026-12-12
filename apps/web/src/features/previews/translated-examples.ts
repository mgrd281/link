import type { Page } from "@linkyo/blocks";
import { blockTexts, profileTexts, withTranslations, type PageLanguage } from "@linkyo/blocks/translations";

/**
 * Examples that are one page in several languages (ADR 0124), as a creator's page is once they add a language: the
 * main page carries `profile.translations`, and every other language is that page as visitors see it there
 * (`shownPage`). Each text is given by its original (the catalogue's words), so a text changed in the catalogue
 * simply shows untranslated until its line here follows; `translated-examples.test.ts` keeps them in step. Names of
 * people, works, brands and venues stay, as in any translation on Linkyo.
 *
 * Only the example pages under /p carry them: "Use this template" starts from the catalogue's page, without them.
 */
export const EXAMPLE_TRANSLATIONS: Readonly<Record<string, Partial<Record<PageLanguage, Readonly<Record<string, string>>>>>> = {
  "nela-voss": {
    en: {
      "Sängerin · Songwriterin · Gründerin": "Singer · Songwriter · Founder",
      "Lieder für die Stunden nach Mitternacht. Das neue Album erscheint am 5. Februar.": "Songs for the hours after midnight. The new album comes out on 5 February.",
      "Mitternachtsblau – das Album": "Mitternachtsblau – the album",
      "Ab 5. Februar · jetzt vorab speichern": "Out 5 February · pre-save it now",
      Neu: "New",
      "Letzter Release": "Latest release",
      "Alle Songs von Nela": "Every song by Nela",
      "Playlist · 32 Songs, immer aktuell": "Playlist · 32 songs, always up to date",
      Köln: "Cologne",
      "Als Erste wissen": "Be the first to know",
      "Vorverkauf, neue Songs und Notizen aus dem Studio. Einmal im Monat.": "Presales, new songs and notes from the studio. Once a month.",
      "Mehr von Nela": "More from Nela",
      "Mein Label · Demos willkommen": "My label · demos welcome",
      "Die Kollektion · fair in Portugal genäht": "The collection · sewn fairly in Portugal",
      "Offizielle Website": "Official website",
      "News, Tour und Presse": "News, tour and press",
      "Booking & Presse": "Booking & press",
      "Antwort innerhalb von zwei Werktagen": "Replies within two working days",
    },
    ar: {
      "Sängerin · Songwriterin · Gründerin": "مغنية · كاتبة أغانٍ · مؤسِّسة",
      "Lieder für die Stunden nach Mitternacht. Das neue Album erscheint am 5. Februar.": "أغانٍ لساعات ما بعد منتصف الليل. يصدر الألبوم الجديد في 5 فبراير.",
      Hamburg: "هامبورغ",
      Berlin: "برلين",
      Köln: "كولونيا",
      "Mitternachtsblau – das Album": "Mitternachtsblau – الألبوم",
      "Ab 5. Februar · jetzt vorab speichern": "من 5 فبراير · احفظه مسبقًا الآن",
      Neu: "جديد",
      "Letzter Release": "آخر إصدار",
      Collab: "تعاون",
      Playlist: "قائمة تشغيل",
      "Alle Songs von Nela": "كل أغاني نيلا",
      "Playlist · 32 Songs, immer aktuell": "قائمة تشغيل · 32 أغنية، محدّثة دائمًا",
      Live: "حفلات",
      "Als Erste wissen": "كن أول من يعرف",
      "Vorverkauf, neue Songs und Notizen aus dem Studio. Einmal im Monat.": "مواعيد البيع المسبق وأغانٍ جديدة وملاحظات من الاستوديو. مرة في الشهر.",
      "Mehr von Nela": "المزيد من نيلا",
      "Mein Label · Demos willkommen": "شركة تسجيلاتي · نرحّب بالتسجيلات التجريبية",
      "Die Kollektion · fair in Portugal genäht": "المجموعة · خِيطت في البرتغال بأجور عادلة",
      "Offizielle Website": "الموقع الرسمي",
      "News, Tour und Presse": "الأخبار والجولة والصحافة",
      "Booking & Presse": "الحجوزات والصحافة",
      "Antwort innerhalb von zwei Werktagen": "نردّ خلال يومَي عمل",
    },
  },
};

/** `page` with the translations `EXAMPLE_TRANSLATIONS` names for it (each text found by its original). */
export function withExampleTranslations(page: Page, texts: Partial<Record<PageLanguage, Readonly<Record<string, string>>>>): Page {
  const all = [...profileTexts(page.profile), ...page.blocks.flatMap(blockTexts)];
  let next = page;
  for (const [language, words] of Object.entries(texts) as [PageLanguage, Readonly<Record<string, string>>][]) {
    const changes = all.flatMap((text) => (Object.hasOwn(words, text.source) ? [{ ...text, text: words[text.source] ?? "" }] : []));
    next = { ...next, profile: { ...next.profile, translations: withTranslations(next, language, changes) } };
  }
  return next;
}
