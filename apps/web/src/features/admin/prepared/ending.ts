const LETTERS = "abcdefghijklmnopqrstuvwxyz0123456789";
/** 252 is the last multiple of 36 a byte can hold: what lies above it would make the first letters likelier. */
const FAIR = 252;

/** A link's ending nobody guesses: six letters or digits. */
export function newEnding(): string {
  let ending = "";
  while (ending.length < 6) {
    for (const byte of crypto.getRandomValues(new Uint8Array(12))) if (byte < FAIR && ending.length < 6) ending += LETTERS[byte % LETTERS.length] ?? "";
  }
  return ending;
}

/**
 * A prepared page's link with an ending: `mira` → `mira-k7x2p9`. The link is all that protects a page that is online,
 * and two pages never share one. A link has room for 64 characters, so a long one gives up its own end.
 */
export const withEnding = (slug: string, ending: string = newEnding()): string => {
  const start = slug.slice(0, 57).replace(/-+$/, "");
  return start === "" ? "" : `${start}-${ending}`;
};
