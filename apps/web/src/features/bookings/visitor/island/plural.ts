/**
 * A counted phrase in the browser without an ICU runtime: the server formats the message once per plural category of
 * the language (`pluralWords`, server/words.ts), with `#` where the count goes and `{day}` left as a slot, and this picks
 * by `Intl.PluralRules`. The count is written in Latin digits in every language (ADR 0110 §6).
 */
export type PluralWords = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

export function pluralOf(words: PluralWords, locale: string, count: number): string {
  const rule = new Intl.PluralRules(locale).select(count);
  return (words[rule] ?? words.other).replaceAll("#", String(count));
}
