import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { CaptureEmailLister, captureTime } from "./capture-sender";
import { sameEmail } from "./lister";
import { deliveryOfStatus, TemEmailLister, TemEmailSender } from "./tem-sender";
import { EmailSendError } from "./types";

/** The transports' lists behind MAIL-1's settling and the delivery polling (ADR 0110 §12). */
describe("TemEmailLister", () => {
  const config = { secretKey: "scw-test", projectId: "proj", region: "fr-par" };
  const since = new Date("2027-03-01T07:59:00Z");
  const until = new Date("2027-03-01T08:05:00Z");

  it("asks TEM's List emails for one recipient and window, and keeps exact subject matches only", async () => {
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
    const found = await new TemEmailLister(config, fetcher).find({ to: "ana@example.com", subject: "Termin bestätigt", since, until });
    expect(found).toEqual([{ id: "a", to: "Ana@Example.com", subject: "Termin bestätigt" }]);
    const url = fetcher.mock.calls[0]?.[0] as URL;
    expect(url.origin + url.pathname).toBe("https://api.scaleway.com/transactional-email/v1alpha1/regions/fr-par/emails");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      project_id: "proj",
      mail_rcpt: "ana@example.com",
      since: since.toISOString(),
      until: until.toISOString(),
      page_size: "20",
    });
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ method: "GET", headers: { "X-Auth-Token": "scw-test" } });
  });

  it("matches a subject whose bidi isolate marks TEM dropped (B5-R6): the marks never decide the match", async () => {
    const sent = "تم تأكيد موعدك: \u2068Massage\u2069، \u2068الأربعاء 10 مارس\u2069";
    const fetcher = () =>
      Promise.resolve(
        Response.json({
          emails: [
            { id: "plain", mail_rcpt: "ana@example.com", subject: "تم تأكيد موعدك: Massage، الأربعاء 10 مارس" },
            { id: "other", mail_rcpt: "ana@example.com", subject: "تم تأكيد موعدك: Yoga، الأربعاء 10 مارس" },
          ],
          total_count: 2,
        }),
      );
    const found = await new TemEmailLister(config, fetcher).find({ to: "ana@example.com", subject: sent, since, until });
    expect(found.map((email) => email.id)).toEqual(["plain"]);
    expect(sameEmail({ to: "a@b.c", subject: "\u200fA\u202aB\u202c" }, { to: "A@B.C", subject: "AB" })).toBe(true);
    expect(sameEmail({ to: "a@b.c", subject: "A B" }, { to: "a@b.c", subject: "AB" })).toBe(false);
  });

  it("keeps TEM's error type on a refused send (B5-R2: a 403 quotas_exceeded is the account's, not the message's)", async () => {
    const answer = (status: number, body: unknown) => () => Promise.resolve(Response.json(body, { status }));
    const message = { to: "ana@example.com", subject: "s", text: "t", html: "<p>t</p>", locale: "de", tag: "booking-confirmation" } as const;
    const sender = (fetcher: typeof fetch) => new TemEmailSender({ ...config, from: "termine@mail.linkyo.test" }, fetcher);
    const quota = await sender(answer(403, { message: "quota(s) exceeded for this resource", type: "quotas_exceeded" }) as typeof fetch).send(message).catch((error: unknown) => error);
    expect(quota).toBeInstanceOf(EmailSendError);
    expect(quota).toMatchObject({ status: 403, providerCode: "quotas_exceeded" });
    const unreadable = await sender(() => Promise.resolve(new Response("<html>", { status: 401 }))).send(message).catch((error: unknown) => error);
    expect(unreadable).toMatchObject({ status: 401, providerCode: undefined });
  });

  it("throws when the list fails, answers no list or is too long to tell (the row then becomes unknown)", async () => {
    const lister = (body: unknown, status = 200) => new TemEmailLister(config, () => Promise.resolve(Response.json(body, { status })));
    const query = { to: "a@b.c", subject: "s", since, until };
    await expect(lister({}, 503).find(query)).rejects.toThrow();
    await expect(lister({}).find(query)).rejects.toThrow();
    await expect(lister({ emails: [], total_count: 21 }).find(query)).rejects.toThrow();
    await expect(new TemEmailLister(config, () => Promise.reject(new TypeError("fetch failed"))).find(query)).rejects.toThrow();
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
    expect(await new TemEmailLister(config, fetcher).delivery("id/1")).toBe("delivered");
    expect((fetcher.mock.calls[0]?.[0] as URL).href).toBe("https://api.scaleway.com/transactional-email/v1alpha1/regions/fr-par/emails/id%2F1");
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
