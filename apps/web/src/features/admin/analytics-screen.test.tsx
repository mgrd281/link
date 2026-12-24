import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import de from "@/messages/de.json";

/** "Analysen" and the panel of loading times (H3.2): there only while the page says so, whatever the customers' figures do. */
vi.mock("@/i18n/navigation", () => ({ Link: () => null, usePathname: () => "/admin/analytics", useRouter: () => ({}) }));
vi.mock("./session", () => ({ useAdmin: () => ({ role: "viewer", can: () => true }) }));
vi.mock("./customers/queries", () => ({ useAnalytics: () => ({ value: null, ready: false, failed: false, withheld: () => false, viewsMeasured: false, viewsFailed: false }) }));
vi.mock("./customers/gate", () => ({ CustomersGate: () => <p>customers</p>, KpiSkeleton: () => null }));
vi.mock("./loading-times", () => ({ LoadingTimes: () => <p>loading times</p> }));

const { AdminAnalyticsScreen } = await import("./analytics-screen");

const draw = (vitals?: boolean) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="de" messages={de}>
      <AdminAnalyticsScreen {...(vitals === undefined ? {} : { vitals })} />
    </NextIntlClientProvider>,
  );

describe("the loading times on Analysen", () => {
  it("are not there unless the page turns them on", () => {
    expect(draw()).not.toContain("loading times");
    expect(draw(false)).not.toContain("loading times");
  });

  it("stand after the customers' part, outside its gate", () => {
    expect(draw(true)).toMatch(/customers<\/p>.*loading times/s);
  });
});
