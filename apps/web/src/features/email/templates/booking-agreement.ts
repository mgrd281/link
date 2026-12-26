import { holdsLink } from "@/features/bookings/strip-links";
import { lastWithdrawDay } from "@/features/bookings/withdraw-until";
import { h2, h3, list, p, type LegalBlock, type LegalDoc } from "@/features/legal/blocks";
import { earlyEndHint, oneLine, withdrawalForm, withdrawalNotice, type NoticeLine, type Trader, type WithdrawalRight } from "@/features/legal/visitor-withdrawal";

import { clock, dateAt, dayWords, longDay, numberAt, recordAt, textAt, type Json } from "./booking-parts";
import { unlinked, type EmailBlock, type EmailLocale, type EmailT } from "./render";

/**
 * What a paid appointment agreed (ADR 0143), read from the outbox row's `agreement` (`booking_snapshot`): the
 * confirmation carries it as the confirmation of the contract on a durable medium (§ 312f (2) BGB), so the visitor holds
 * the trader, the terms, their own declaration and the law's notice without opening any page. The notice, the hint about
 * its early end and the model form are German in every language, word for word as the booking page shows them
 * (features/legal/visitor-withdrawal.ts), from the trader's details at the time of booking.
 */
export interface Agreement {
  username: string;
  /** The service in the creator's words. */
  description: string | null;
  withdrawal: WithdrawalRight;
  priceCents: number;
  currency: string;
  trader: Trader;
  policy: string | null;
  paymentNote: string | null;
  earlyText: string | null;
  earlyAt: Date | null;
  withdrawUntil: Date | null;
  withdrawn: boolean;
}

/**
 * Words that must stand there to the letter (who the contract is with, what was agreed, whom a withdrawal is for): where
 * they hold something a mail client would make a link of, it stays text (render.ts, `unlinked`).
 */
const unlinkedWords = (text: string): string => (holdsLink(text) ? unlinked(text) : text);
/** The same for a longer text, on one line as every creator's text in an e-mail. */
export const toTheLetter = (text: string): string => unlinkedWords(text.replace(/\s+/g, " ").trim());
const agreedText = (text: string | null): string | null => (text === null ? null : toTheLetter(text));

/** Null: a free appointment, one the creator entered, or one from before there were agreements. */
export function readAgreement(snapshot: Json): Agreement | null {
  const a = recordAt(snapshot, "agreement");
  const trader = recordAt(a, "trader");
  const terms = recordAt(a, "terms");
  const username = textAt(a, "username");
  const right = textAt(a, "withdrawal");
  const early = textAt(a, "earlyText");
  const priceCents = numberAt(a, "priceCents");
  if (a === null || username === null || priceCents === null || (right !== "standard" && right !== "leisure" && right !== "urgent")) return null;
  return {
    username,
    description: agreedText(textAt(a, "description")),
    withdrawal: right,
    priceCents,
    currency: textAt(a, "currency") ?? "EUR",
    trader: {
      name: unlinkedWords(textAt(trader, "name") ?? ""),
      address: unlinkedWords(textAt(trader, "address") ?? ""),
      phone: unlinkedWords(textAt(trader, "phone") ?? ""),
      email: textAt(trader, "email") ?? "",
    },
    policy: agreedText(textAt(terms, "policy")),
    paymentNote: agreedText(textAt(terms, "paymentNote")),
    earlyText: early === null ? null : unlinkedWords(early),
    earlyAt: dateAt(a, "earlyAt"),
    withdrawUntil: dateAt(a, "withdrawUntil"),
    withdrawn: dateAt(a, "withdrawnAt") !== null,
  };
}

/**
 * "Vertrag widerrufen" of this booking: the creator's name for the form, and the token of the manage link, which never
 * leaves the browser. Without one (the account is gone) the form asks which appointment it is about.
 */
export function withdrawLink(site: string, locale: EmailLocale, username: string, manage: string | undefined): string {
  const hash = manage === undefined ? "" : new URL(manage).hash;
  return `${site.replace(/\/$/, "")}/${locale}/termin?widerruf=${encodeURIComponent(username)}${hash}`;
}

/** The law's lines as an e-mail's legal text: what stands together as a list stays one. */
export function noticeDoc(lines: readonly NoticeLine[]): LegalDoc {
  const doc: LegalBlock[] = [];
  let items: string[] = [];
  const flush = () => {
    if (items.length > 0) doc.push(list(...items));
    items = [];
  };
  for (const line of lines) {
    if (line.kind === "item") {
      items.push(line.text);
      continue;
    }
    flush();
    doc.push(line.kind === "title" ? h2(line.text) : line.kind === "heading" ? h3(line.text) : p(line.text));
  }
  flush();
  return doc;
}

/**
 * The parts of an e-mail about a paid appointment: the confirmation takes `terms` and `notice`, every other one `link`.
 * `live`: the appointment stands, so a withdrawal that came too late to end it (it was moved since) is not the last word.
 */
export function agreementBlocks(input: { agreement: Agreement; live: boolean; name: string; link: string; site: string; zone: string; locale: EmailLocale; t: EmailT }): { terms: EmailBlock[]; link: EmailBlock[]; notice: EmailBlock[] } {
  const { agreement, locale, zone, t } = input;
  const { trader } = agreement;
  const standard = agreement.withdrawal === "standard";
  const link: EmailBlock[] = standard && (input.live || !agreement.withdrawn) ? [{ kind: "link", label: t("email.booking.agreement.withdrawLink"), href: input.link }] : [];
  const terms: EmailBlock[] = [{ kind: "text", text: t("email.booking.agreement.traderFull", { name: trader.name, address: oneLine(trader.address), phone: trader.phone, email: trader.email }) }];
  if (standard) {
    if (agreement.withdrawUntil !== null) terms.push({ kind: "text", text: t("email.booking.agreement.withdrawUntil", { date: dayWords(lastWithdrawDay(agreement.withdrawUntil), locale) }) });
    if (agreement.earlyText !== null && agreement.earlyAt !== null)
      terms.push({ kind: "text", text: t("email.booking.agreement.earlyAgreed", { date: longDay(agreement.earlyAt, locale, zone), time: clock(agreement.earlyAt, locale, zone), text: agreement.earlyText }) });
    terms.push(...link);
  } else terms.push({ kind: "text", text: t(`email.booking.agreement.${agreement.withdrawal === "leisure" ? "noRightLeisure" : "noRightUrgent"}`) });
  terms.push({ kind: "text", text: t("email.booking.agreement.contractNote") });
  const notice: EmailBlock[] = [];
  if (standard) {
    const functionUrl = `${input.site.replace(/\/$/, "")}/de/termin?widerruf=${encodeURIComponent(agreement.username)}`;
    const german = (doc: LegalDoc): EmailBlock => ({ kind: "legal", doc, lang: "de", dir: "ltr" });
    notice.push(
      { kind: "heading", text: t("email.booking.agreement.noticeIntro") },
      german(noticeDoc(withdrawalNotice(trader, functionUrl))),
      german([p(earlyEndHint(trader.name))]),
      german(noticeDoc(withdrawalForm(trader))),
    );
  }
  return { terms, link, notice };
}
