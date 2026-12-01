import type { ReactNode } from "react";

/**
 * An e-mail address, or an @handle that starts a word (after the start, a space or a sign, never after
 * a letter or digit, so the "@" inside an address is no handle). A handle ends on a letter, digit or
 * underscore: a full stop after it ends the sentence, not the handle.
 */
const ISLAND = /([A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})|(^|[^\p{L}\p{N}_.@])(@[A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?)/gu;

/** A run of the text, and whether it reads left to right whatever the page's direction. */
export interface TextRun {
  text: string;
  ltr: boolean;
}

/** `text` cut into runs: each e-mail address and @handle on its own, marked `ltr`. */
export function ltrRuns(text: string): TextRun[] {
  const runs: TextRun[] = [];
  let from = 0;
  for (const match of text.matchAll(ISLAND)) {
    const island = match[1] ?? match[3] ?? "";
    const start = match.index + (match[1] ? 0 : (match[2] ?? "").length);
    if (start > from) runs.push({ text: text.slice(from, start), ltr: false });
    runs.push({ text: island, ltr: true });
    from = start + island.length;
  }
  if (from < text.length) runs.push({ text: text.slice(from), ltr: false });
  return runs;
}

/**
 * A creator's own words with every @handle and e-mail address isolated as `<bdi dir="ltr">` (audit item
 * 63, ADR 0094): on an Arabic page "678 ألف متابع · @buchan" keeps its "@" in front ("buchan@" without
 * it), and an address keeps its order. Markup, not invisible characters: the data stays plain text. Text
 * without either comes back unchanged (the same string, so `undefined` and "" stay falsy), and its
 * markup with it.
 */
export function ltrIslands(text: string | undefined): ReactNode {
  if (!text) return text;
  const runs = ltrRuns(text);
  if (!runs.some((run) => run.ltr)) return text;
  // The runs never change order or number for a given text, so their place is their key.
  return runs.map((run, index) =>
    run.ltr ? (
      <bdi key={index} dir="ltr">
        {run.text}
      </bdi>
    ) : (
      run.text
    ),
  );
}
