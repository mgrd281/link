import { afterEach, describe, expect, it, vi } from "vitest";

import { parseCalendar } from "@/lib/ics";

const bridge = vi.hoisted(() => ({ available: false, posted: [] as unknown[] }));
vi.mock("@/features/app-mode/bridge", () => ({
  bridgeAvailable: () => bridge.available,
  post: (message: unknown) => {
    bridge.posted.push(message);
    return bridge.available;
  },
  base64OfBytes: (bytes: Uint8Array) => Buffer.from(bytes).toString("base64"),
}));

const { remind } = await import("./live-time");
const { liveIcs, REMINDER_FILE } = await import("./live-ics");

type Block = Parameters<typeof remind>[0];
const block = (overrides: Partial<Block> = {}): Block => ({
  id: "b-live-1",
  type: "live",
  platform: "youtube",
  channel: "nizar",
  url: "https://www.youtube.com/@nizar/live",
  isLive: false,
  startsAt: "2027-03-12T20:00:00+01:00",
  ...overrides,
}) as Block;

const NOW = new Date("2027-03-10T08:15:30.250Z");

/** The reminder as remind() wrote it before lib/ics.ts (commit eada1ac), with the clock passed in. */
function legacyIcs(live: Block, summary: string, now: Date): string {
  const stamp = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const escape = (text: string) => text.replace(/[\\;,]/g, (char) => `\\${char}`).replace(/\n/g, "\\n");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Linkyo//Live//EN",
    "BEGIN:VEVENT",
    `UID:${live.id}-${stamp(new Date(live.startsAt ?? ""))}@linkyo.app`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(new Date(live.startsAt ?? ""))}`,
    "DURATION:PT1H",
    `SUMMARY:${escape(summary)}`,
    `URL:${live.url}`,
    `DESCRIPTION:${escape(live.url)}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT10M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escape(summary)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

const CASES: { name: string; live: Block; summary: string }[] = [
  { name: "a plain live", live: block(), summary: "Nizar live auf YouTube" },
  { name: "commas, semicolons, a backslash and a line break", live: block({ url: "https://kick.com/nizar?a=1,2;b" }), summary: "Q&A; Teil 2, mit \\ Gästen\nund Fragen" },
  { name: "a long Arabic title (folded at 75 octets)", live: block({ startsAt: "2027-10-31T02:30:00+02:00" }), summary: "بث مباشر مع نزار: أسئلة وأجوبة عن الموسيقى والجولة القادمة في أوروبا" },
];

describe("the live reminder through lib/ics.ts (live-ics.ts, loaded on the tap)", () => {
  afterEach(() => {
    bridge.available = false;
    bridge.posted = [];
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("writes the same lines as before, plus the final CRLF the RFC asks for", () => {
    for (const { name, live, summary } of CASES.slice(0, 2)) expect(liveIcs(live, summary, NOW), name).toBe(`${legacyIcs(live, summary, NOW)}\r\n`);
  });

  it("means the same in every case: the same properties, values and parameters once unfolded", () => {
    for (const { name, live, summary } of CASES) {
      const now = liveIcs(live, summary, NOW) ?? "";
      expect(parseCalendar(now), name).toEqual(parseCalendar(legacyIcs(live, summary, NOW)));
    }
    // The Arabic title is folded now; before, it was one line of more than 75 octets.
    const arabic = CASES[2];
    if (arabic) expect(liveIcs(arabic.live, arabic.summary, NOW)?.split("\r\n").some((line) => line.startsWith(" "))).toBe(true);
  });

  it("keeps the alarm ten minutes before and an hour's length", () => {
    const calendar = parseCalendar(liveIcs(block(), "Live", NOW) ?? "");
    const event = calendar.components[0];
    expect(event?.properties.find((property) => property.name === "DURATION")?.value).toBe("PT1H");
    expect(event?.components[0]?.properties.map((property) => `${property.name}:${property.value}`)).toEqual(["TRIGGER:-PT10M", "ACTION:DISPLAY", "DESCRIPTION:Live"]);
  });

  it("no start, no file", async () => {
    expect(liveIcs(block({ startsAt: undefined }), "Live", NOW)).toBeNull();
    await remind(block({ startsAt: undefined }), "Live");
    expect(bridge.posted).toEqual([]);
  });

  it("in the iPhone app, hands live.ics to the app", async () => {
    vi.useFakeTimers({ now: NOW });
    bridge.available = true;
    await remind(block(), "Nizar live");
    expect(bridge.posted).toHaveLength(1);
    const message = bridge.posted[0] as { type: string; name: string; mime: string; base64: string };
    expect(message).toMatchObject({ type: "download", name: "live.ics", mime: "text/calendar" });
    expect(Buffer.from(message.base64, "base64").toString("utf8")).toBe(liveIcs(block(), "Nizar live", NOW));
  });

  it("in a browser, downloads live.ics", async () => {
    vi.useFakeTimers({ now: NOW });
    const link = { href: "", download: "", click: vi.fn() };
    const blobs: Blob[] = [];
    vi.stubGlobal("document", { createElement: (tag: string) => (tag === "a" ? link : null) });
    vi.stubGlobal("URL", { createObjectURL: (blob: Blob) => (blobs.push(blob), "blob:live"), revokeObjectURL: vi.fn() });
    await remind(block(), "Nizar live");
    expect(link.click).toHaveBeenCalledTimes(1);
    expect(link.download).toBe(REMINDER_FILE.name);
    expect(REMINDER_FILE).toEqual({ name: "live.ics", mime: "text/calendar" });
    expect(blobs[0]?.type).toBe("text/calendar");
    expect(await blobs[0]?.text()).toBe(liveIcs(block(), "Nizar live", NOW));
  });

  it("when the writer's chunk does not load (offline, or gone after a deploy), does nothing and rejects nothing", async () => {
    vi.doMock("./live-ics", () => {
      throw new Error("Loading chunk failed");
    });
    try {
      vi.resetModules();
      const fresh = await import("./live-time");
      bridge.available = true;
      await expect(fresh.remind(block(), "Nizar live")).resolves.toBeUndefined();
      expect(bridge.posted).toEqual([]);
    } finally {
      vi.doUnmock("./live-ics");
      vi.resetModules();
    }
  });
});
