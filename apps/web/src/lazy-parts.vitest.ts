import { vi } from "vitest";

/*
 * Unit tests render pages with `renderToStaticMarkup`, which cannot wait for a part that loads lazily.
 * Creator pages load Laufbahn's islands that way in the browser (`next/dynamic` in a client module, so
 * their code comes with Laufbahn's pages only, ADR 0008; the rest of Laufbahn is server components,
 * programme phase L), and Next renders them on the server as part of the page. Here the lazy module's
 * parts are the islands themselves, so a test sees the page's whole HTML, as the server sends it.
 */

vi.mock("@/features/directions/poster/signposted-bar", async () => {
  const { AppDownloads, BarReveal, IndexList, SectionSwitcher } = await import("@/features/directions/poster/laufbahn-index");
  return { AppDownloads, BarReveal, IndexList, SectionSwitcher };
});
