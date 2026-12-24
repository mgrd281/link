import type { Page } from "@linkyo/blocks";

import type { PublishedPage } from "./data";
import type { PreparedDraft } from "./types";

/** Made-up prepared pages for the screens' snapshots: a draft made in this browser, and a copy of a page of the code. */
const page = (username: string, displayName: string): Page => ({
  profile: { username, displayName, bio: "Keramik aus Hamburg.", avatar: { src: "none:", alt: "" }, verified: false, locale: "de" },
  blocks: [{ id: "a1", type: "link", title: "Werkstatt", url: "https://example.com/werkstatt", visible: true, highlight: false }],
});

export const browserDraft: PreparedDraft = {
  slug: "mira-k7",
  name: { de: "Mira Feld" },
  username: "mira",
  pages: { de: page("mira", "Mira Feld") },
  theme: { template: "nocturne" },
  invites: ["kontakt@example.com"],
  verified: false,
  status: "ready",
  createdBy: "mara@example.com",
  updatedAt: "2026-12-23T09:00:00.000Z",
};

export const codePage: PublishedPage = {
  slug: "nizar",
  username: "nizar",
  name: { de: "Nizar" },
  theme: { template: "nocturne" },
  pages: { de: page("nizar", "Nizar") },
  invites: 1,
  verified: true,
  examples: false,
};

export const codeCopy: PreparedDraft = {
  slug: "nizar",
  name: { de: "Nizar" },
  username: "nizar",
  pages: codePage.pages,
  theme: codePage.theme,
  invites: [],
  publishedInvites: 1,
  verified: true,
  status: "draft",
  createdBy: "mara@example.com",
  updatedAt: "2026-12-22T09:00:00.000Z",
};
