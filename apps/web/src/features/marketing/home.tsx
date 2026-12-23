import type { ReactNode } from "react";

import { Bookings } from "./bookings-section";
import { Faq } from "./faq";
import { FinalCta } from "./final-cta";
import { MarketingFooter } from "./footer";
import { MarketingHeader } from "./header";
import { Hero } from "./hero";
import { Features, TryIt } from "./features";
import { PortfolioBand } from "./portfolio/band";
import type { SiteState } from "./pricing";
import { Pricing } from "./pricing-summary";
import { Templates } from "./strip";
import { Trust } from "./trust";

/**
 * linkyo.app — the marketing home (de/en/ar): light, calm, the product in motion.
 *
 * `structuredData` (the page's JSON-LD) is written right after the questions: its FAQ repeats the
 * questions and answers of the prices and the FAQ word for word, and next to them the page's
 * compression finds those words again (the home page's HTML is budgeted, ADR 0008). `state` is the build's
 * switches (`siteState()`), read once by the page and handed to every section whose words follow them.
 */
export function MarketingHome({ state, structuredData }: { state: SiteState; structuredData?: ReactNode }) {
  return (
    <>
      {/* On phones, sign-up joins the header once the hero's own sign-up has been passed. */}
      <MarketingHeader signupAfter="hero-cta" wide />
      <main id="main" className="grid grid-cols-1">
        <Hero />
        <Trust state={state} />
        <Templates />
        {/* Portfolios: two real pages, and the way to the Portfolio page. */}
        <PortfolioBand />
        <TryIt />
        <Bookings state={state} />
        <Features state={state} />
        <Pricing state={state} />
        <Faq state={state} />
        {structuredData}
        <FinalCta wide />
      </main>
      <MarketingFooter wide />
    </>
  );
}
