import { languageName, type KitLocale } from "@/features/media-kit/format";
import { LANGUAGE_CODES, type LanguageCode } from "@/features/media-kit/languages";

/**
 * The languages the kit's list offers, by name: only those this browser can name in the reader's language (a bare "ae"
 * says nothing), and each name once (twi and Akan are both "Akan").
 */
export function languageOptions(locale: KitLocale): { code: LanguageCode; name: string }[] {
  const collator = new Intl.Collator(locale);
  const named = LANGUAGE_CODES.map((code) => ({ code, name: languageName(code, locale) }));
  return named.filter(({ code, name }, at) => name !== code && named.findIndex((other) => other.name === name) === at).sort((a, b) => collator.compare(a.name, b.name));
}
