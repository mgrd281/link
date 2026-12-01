import type { ReactNode } from "react";

/** Stands in for an isolated part (a price, a host) in a sentence of the page's language: a private-use character no translation contains. */
export const ISLAND_MARK = "\u{E000}";

/**
 * A sentence of the page's language with one part set apart in it ("from <bdi>€1,200</bdi>", "ab <bdi>1.200 €</bdi>"):
 * the words are translated with `ISLAND_MARK` in the part's place, then the part goes where the mark is.
 */
export function islandIn(words: string, part: ReactNode): ReactNode {
  const at = words.indexOf(ISLAND_MARK);
  if (at < 0) return words;
  return (
    <>
      {words.slice(0, at)}
      {part}
      {words.slice(at + ISLAND_MARK.length)}
    </>
  );
}
