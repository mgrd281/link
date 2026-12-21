import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { CaptureEmailLister, captureTime } from "./capture-sender";
import { deliveryOfStatus, TemEmailLister } from "./tem-sender";

/** The transports' lists behind MAIL-1's settling and the delivery polling (ADR 0110 §12). */
describe("TemEmailLister", () => {
  const config = { secretKey: "scw-test", projectId: "proj", region: "fr-par" };
  const since = new Date("2027-03-01T07:59:00Z");
  const until = new Date("2027-03-01T08:05:00Z");

  it("asks TEM's List emails for one recipient, subject and window, and keeps exact matches only", async () => {
    const fetcher = vi.fn((_input: string | URL | Request, _init?: RequestInit) =>
      Promise.resolve(
        Response.json({
          emails: [
            { id: "a", mail_rcpt: "Ana@Example.com", subject: "Termin bestätigt" },
            { id: "b", mail_rcpt: "ana@example.com", subject: "Termin bestätigt: Mi" },
          ],
          total_count: 2,
        }),
      ),
    );
    const found = await new TemEmailLister(config, fetcher as unknown as typeof fetch).find({ to: "ana@example.com", subject: "Termin bestätigt", since, until });
    expect(found).toEqual([{ id: "a", to: "Ana@Example.com", subject: "Termin bestätigt" }]);
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.origin + url.pathname).toBe("https://api.scaleway.com/transactional-email/v1alpha1/regions/fr-par/emails");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      project_id: "proj",
      mail_rcpt: "ana@example.com",
      since: since.toISOString(),
      until: until.toISOString(),
      subject: "Termin bestätigt",
      page_size: "20",
    });
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ method: "GET", headers: { "X-Auth-Token": "scw-test" } });
  });

  it("throws when the list fails, answers no list or is too long to tell (the row then becomes unknown)", async () => {
    const lister = (body: unknown, status = 200) => new TemEmailLister(config, (() => Promise.resolve(Response.json(body, { status }))) as unknown as typeof fetch);
    const query = { to: "a@b.c", subject: "s", since, until };
    await expect(lister({}, 503).find(query)).rejects.toThrow();
    await expect(lister({}).find(query)).rejects.toThrow();
    await expect(lister({ emails: [], total_count: 21 }).find(query)).rejects.toThrow();
    await expect(new TemEmailLister(config, (() => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch).find(query)).rejects.toThrow();
  });

  it("reads one e-mail's state: sent is delivered, failed and canceled undeliverable, the rest still accepted", async () => {
    expect([deliveryOfStatus("sent"), deliveryOfStatus("failed"), deliveryOfStatus("canceled"), deliveryOfStatus("sending"), deliveryOfStatus("new")]).toEqual([
      "delivered",
      "undeliverable",
      "undeliverable",
      "accepted",
      "accepted",
    ]);
    const fetcher = vi.fn((_input: string | URL | Request) => Promise.resolve(Response.json({ status: "sent" })));
    expect(await new TemEmailLister(config, fetcher as unknown as typeof fetch).delivery("id/1")).toBe("delivered");
    expect(String(fetcher.mock.calls[0]?.[0])).toBe("https://api.scaleway.com/transactional-email/v1alpha1/regions/fr-par/emails/id%2F1");
  });
});

describe("CaptureEmailLister", () => {
  it("lists captured e-mails by recipient, exact subject and the file's time", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "linkyo-capture-"));
    const write = (time: string, record: Record<string, unknown>) => writeFile(path.join(dir, `${time}-booking-confirmation-${String(record.id)}.json`), JSON.stringify(record));
    await write("2027-03-01T08-00-30-000Z", { id: "one", to: "ana@example.com", subject: "Termin" });
    await write("2027-03-01T09-00-00-000Z", { id: "late", to: "ana@example.com", subject: "Termin" });
    await write("2027-03-01T08-01-00-000Z", { id: "other", to: "bob@example.com", subject: "Termin" });
    const found = await new CaptureEmailLister(dir).find({ to: "ana@example.com", subject: "Termin", since: new Date("2027-03-01T08:00:00Z"), until: new Date("2027-03-01T08:05:00Z") });
    expect(found.map((email) => email.id)).toEqual(["one"]);
    expect(captureTime("2027-03-01T08-00-30-000Z-x.json")?.toISOString()).toBe("2027-03-01T08:00:30.000Z");
    expect(await new CaptureEmailLister(path.join(dir, "missing")).find({ to: "a", subject: "b", since: new Date(0), until: new Date() })).toEqual([]);
  });
});
