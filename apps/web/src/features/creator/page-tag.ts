import { isUsernameFormat } from "@linkyo/blocks/rules";

/**
 * The mark every read of a public page carries (public-page.ts), so that Next knows each answer it keeps by the address it
 * was made for: the page, its cards, its kit, its projects, redirects and "not found" alike, and an address asked for in
 * capitals. One `revalidateTag` drops them all (revalidate.ts), also those nobody can name any more, as the page of a
 * project the creator has removed. Null for what is no address.
 */
export function creatorTag(username: string): string | null {
  const name = username.trim().toLowerCase();
  return isUsernameFormat(name) ? `creator:${name}` : null;
}
