"use client";

import { tokens } from "@linkyo/tokens";
import { Component } from "react";

/** The emphasized curve from the tokens (WAAPI takes no CSS variables), as the editor's rows glide (use-flip.ts). */
const EASING = `cubic-bezier(${tokens.motion.easing.emphasized.join(", ")})`;

/** What stands below Home's notice (home-screen.tsx), then its cards in their columns. */
const flow = () => document.querySelector<HTMLElement>("[data-home-cards]");
const cards = (all: HTMLElement) => [...(all.firstElementChild?.children ?? [])].filter((card) => card instanceof HTMLElement);

/** Buchungen's part is drawn when its file is there, while Home already stands: the first one has a Home on the screen before it. */
let before = true;

/**
 * Keeps Home from jumping when the answer about bookings is another one than its places expected: a notice with nothing to
 * say gives its place back, a new one comes in, and what is below glides to where it now stands instead of being
 * there at once. `said` is what the answer changed; any other change of Home is not this one's business. Everything
 * below the notice glides as one, and a card only by what it moves among the others: the browser counts whatever has no
 * glide of its own as moved at once. With reduced motion the same parts do not travel: each comes up in its new place,
 * in a short fade. A class, because only a class hears of a change before the page has it. What was never on the screen
 * (Home opened again with the answer at hand) simply stands where it belongs.
 */
export class Steady extends Component<{ said: string }> {
  private seen = false;
  private frame = 0;
  private moves: Animation[] = [];

  override componentDidMount() {
    this.seen = before;
    before = false;
    this.frame = requestAnimationFrame(() => {
      this.seen = true;
    });
  }

  override componentWillUnmount() {
    cancelAnimationFrame(this.frame);
  }

  override getSnapshotBeforeUpdate(last: Readonly<{ said: string }>): ReadonlyMap<HTMLElement, DOMRect> | null {
    const all = flow();
    if (last.said === this.props.said || !this.seen || !all) return null;
    // Where each one shows now, in the middle of a glide too.
    return new Map([all, ...cards(all)].map((element) => [element, element.getBoundingClientRect()]));
  }

  override componentDidUpdate(_props: Readonly<{ said: string }>, _state: unknown, shown: ReadonlyMap<HTMLElement, DOMRect> | null) {
    const all = flow();
    if (!shown || !all) return;
    for (const move of this.moves) move.cancel();
    // How far from its new place an element showed; null for a new one, and for one that stands in another column now.
    const moved = (element: HTMLElement) => {
      const from = shown.get(element);
      const to = element.getBoundingClientRect();
      return from && Math.abs(from.left - to.left) < 1 ? from.top - to.top : null;
    };
    const together = moved(all) ?? 0;
    const each = cards(all).map((card) => [card, (moved(card) ?? together) - together] as const);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.moves = [[all, together] as const, ...each]
      .filter(([, by]) => Math.abs(by) >= 1)
      .map(([element, by]) =>
        still
          ? element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: tokens.motion.duration.micro })
          : element.animate([{ translate: `0 ${String(by)}px` }, { translate: "0 0" }], { duration: tokens.motion.duration.standard, easing: EASING }),
      );
  }

  override render() {
    return null;
  }
}
