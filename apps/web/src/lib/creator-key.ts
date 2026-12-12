/**
 * The public address of a creator page from its route key (ADR 0124; `creatorKey` in lib/creator-language.ts makes the
 * keys): a language's own key ("mila~en") → "/en/mila"; the plain name and a visitor's ranking ("mila~~en-de") →
 * "/mila". For the not-found pages' islands, which read the key from the address in the browser: no import, so nothing
 * grows on them.
 */
export function creatorKeyPath(key: string): string {
  let value = key;
  try {
    value = decodeURIComponent(key);
  } catch {
    // A malformed escape: the key as it came.
  }
  const [name = "", language = ""] = value.split("~");
  return /^(?:de|en|ar)$/.test(language) ? `/${language}/${name}` : `/${name}`;
}
