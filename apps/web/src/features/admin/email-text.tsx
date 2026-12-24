import { Children, cloneElement, Fragment, isValidElement, type ReactNode } from "react";

/** An e-mail address in a text. */
const ADDRESS = /[^\s@]+@[^\s@]+/g;

/** "mila.kovac@example.com" → "mila." "kovac@" "example." "com": the places where a line may end. */
const parts = (address: string): string[] => address.match(/[^@.]*[@.]|[^@.]+$/g) ?? [address];

const withBreaks = (address: string): ReactNode =>
  parts(address).map((part, index) => (
    <Fragment key={index}>
      {index > 0 ? <wbr /> : null}
      {part}
    </Fragment>
  ));

function breakable(text: string): ReactNode {
  const pieces: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(ADDRESS)) {
    pieces.push(text.slice(end, match.index), <Fragment key={match.index}>{withBreaks(match[0])}</Fragment>);
    end = match.index + match[0].length;
  }
  return pieces.length === 0 ? text : [...pieces, text.slice(end)];
}

/**
 * Text of the team area that is or holds an e-mail address: a line ends after "@" or "." and not inside a word
 * ("…@example.c / om"). A part that alone is wider than its line still breaks: the element around it says
 * `wrap-anywhere`. `<wbr>` adds nothing to what is copied or searched.
 *
 * Every address that stands on a team screen goes through this (email-text.test.tsx holds it), but for one that ends in
 * an ellipsis: a browser breaks at a `<wbr>` there too. A box that truncates at every width holds the plain address; one
 * that truncates from a width on hides the break points there (`xl:truncate xl:[&_wbr]:hidden`). An address in a field, a
 * toast, a title or an `aria-label` is plain text as well. In an Arabic sentence it stands in a `<bdi>` (bidi.tsx), and
 * is found in there too.
 */
export function EmailText({ children }: { children: ReactNode }): ReactNode {
  return Children.map(children, (child) => {
    if (typeof child === "string") return breakable(child);
    return isValidElement<{ children?: ReactNode }>(child) && child.type === "bdi" ? cloneElement(child, undefined, <EmailText>{child.props.children}</EmailText>) : child;
  });
}
