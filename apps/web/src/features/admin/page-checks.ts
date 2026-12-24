import { isUsernameFormat, RESERVED_USERNAMES } from "@linkyo/blocks/rules";

import { isEmail } from "@/lib/is-email";

/*
 * What the forms of a prepared page check before anything is kept: the sheet "New creator page" (new-page-sheet.tsx) and
 * the page's own fields (creator-screen.tsx). The answers are keys of their messages; null: nothing to say.
 */

/** An address for the creator: the pattern of every username, not reserved, and no other page's. */
export const usernameProblem = (username: string, taken: (username: string) => boolean): "invalid" | "reserved" | "taken" | null =>
  !isUsernameFormat(username) ? "invalid" : RESERVED_USERNAMES.has(username) ? "reserved" : taken(username) ? "taken" : null;

const slugPattern = /^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])$/;

/** What is wrong with a page's link; `used` are the links that are taken. */
export const slugProblem = (link: string, used: readonly string[]): "invalid" | "taken" | null => (!slugPattern.test(link) ? "invalid" : used.includes(link) ? "taken" : null);

/** What is wrong in the sheet for a new page. The e-mail may stay empty. `links`: taken ones beside those of the `pages`. */
export function newPageProblems(
  { name, username, address, email }: { name: string; username: string; address: string; email: string },
  pages: readonly { username: string; slug: string }[],
  links: readonly string[] = [],
) {
  return {
    name: name.trim() ? null : ("missing" as const),
    username: usernameProblem(username, (wanted) => pages.some((page) => page.username === wanted)),
    slug: slugProblem(address, [...pages.map((page) => page.slug), ...links]),
    email: email.trim() && !isEmail(email) ? ("invalid" as const) : null,
  };
}

/** An address to invite, as it will be kept (trimmed, small letters), beside those there already. */
export const inviteProblem = (email: string, invites: readonly string[]): "invalid" | "duplicate" | null =>
  invites.includes(email) ? "duplicate" : isEmail(email) ? null : "invalid";
