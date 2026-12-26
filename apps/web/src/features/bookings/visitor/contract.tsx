import { Fragment, type ReactNode } from "react";

import { earlyEndHint, withdrawalForm, withdrawalNotice, type NoticeLine, type Trader } from "@/features/legal/visitor-withdrawal";

import { LINK } from "./parts";

/**
 * What step 3 of a paid appointment says beside the usual (§§ 312d, 312j BGB), drawn on the server and handed to the form:
 * the right to withdraw with the law's German notice and form behind one tap, how the contract comes about, and the order
 * itself, which stands right above the button. Never on an example or a preview.
 */

/** A link inside a sentence of the notice: it wraps with the text around it. */
const INLINE =
  "font-semibold text-creator-accent-text transition-colors duration-micro hover:text-creator-fg [--color-focus:var(--creator-fg)] focus-visible:focus-ring motion-reduce:transition-none";

/** A line of the notice, the address of the online function in it as a link. */
function withAddress(text: string, address: string): ReactNode {
  const [before = "", after] = text.split(address);
  if (after === undefined) return text;
  return (
    <>
      {before}
      <a href={address} className={INLINE}>
        {address}
      </a>
      {after}
    </>
  );
}

/** The law's text as a document has it: headings, paragraphs and one list for the lines that follow one another as items. */
function LawText({ lines, address }: { lines: readonly NoticeLine[]; address: string }) {
  const parts: (NoticeLine | { kind: "list"; items: string[] })[] = [];
  for (const line of lines) {
    const last = parts.at(-1);
    if (line.kind !== "item") parts.push(line);
    else if (last?.kind === "list") last.items.push(line.text);
    else parts.push({ kind: "list", items: [line.text] });
  }
  return (
    <div className="grid gap-2">
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part.kind === "list" ? (
            <ul className="grid list-disc gap-1 ps-5">
              {part.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : part.kind === "title" ? (
            <h3 className="text-body font-semibold">{part.text}</h3>
          ) : part.kind === "heading" ? (
            <h4 className="font-semibold">{part.text}</h4>
          ) : (
            <p>{withAddress(part.text, address)}</p>
          )}
        </Fragment>
      ))}
    </div>
  );
}

export interface WithdrawalPartProps {
  title: string;
  /** Whether there is a right to withdraw, in one sentence and in the page's language. */
  sentence: string;
  /** With the right: what opens the whole notice, from whom it is, and where the online function is (an absolute address). */
  full?: { label: string; trader: Trader; address: string } | undefined;
}

/** The right to withdraw: one open sentence, and with the right the whole notice, its end before time and the form (German). */
export function WithdrawalPart({ title, sentence, full }: WithdrawalPartProps) {
  return (
    <section aria-labelledby="withdrawal-title" data-booking-withdrawal="" className="grid min-w-0 gap-1 text-small wrap-anywhere">
      <h2 id="withdrawal-title" className="text-title">
        {title}
      </h2>
      <p className="text-pretty">{sentence}</p>
      {full ? (
        <details>
          <summary className={`${LINK} cursor-pointer`}>{full.label}</summary>
          <div lang="de" dir="ltr" className="grid gap-4 pt-1 text-start">
            <LawText lines={withdrawalNotice(full.trader, full.address)} address={full.address} />
            <p>{earlyEndHint(full.trader.name)}</p>
            <LawText lines={withdrawalForm(full.trader)} address={full.address} />
          </div>
        </details>
      ) : null}
    </section>
  );
}

export interface OrderBlockProps {
  title: string;
  /** Service, its description, place, date and time, duration. */
  rows: readonly (readonly [string, ReactNode])[];
  total: { label: string; price: string; included: string };
  /** With whom it is paid. */
  payment: string;
}

/**
 * What is ordered, as the creator describes it and for what price in total: the last thing before the button, set apart by
 * a strong frame (§ 312j (2) BGB).
 */
export function OrderBlock({ title, rows, total, payment }: OrderBlockProps) {
  const row = "grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3";
  return (
    <section aria-labelledby="order-title" data-booking-order="" className="grid min-w-0 gap-3 rounded-creator-card border border-emphasis border-creator-fg p-4 wrap-anywhere">
      <h2 id="order-title" className="text-title">
        {title}
      </h2>
      <dl className="grid gap-2 text-small wrap-anywhere">
        {rows.map(([term, value]) => (
          <div key={term} className={row}>
            <dt className="text-creator-fg-muted">{term}</dt>
            <dd className="font-medium text-pretty tabular-nums">{value}</dd>
          </div>
        ))}
        <div className={row}>
          <dt className="text-creator-fg-muted">{total.label}</dt>
          <dd className="tabular-nums">
            <strong className="text-body font-semibold">{total.price}</strong>
            <br />
            {total.included}
          </dd>
        </div>
      </dl>
      <p className="text-small">{payment}</p>
    </section>
  );
}
