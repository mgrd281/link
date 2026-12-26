import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CaptureEmailSender } from "./capture-sender";
import { ConsoleEmailSender } from "./console-sender";
import { getEmailSender, readEmailTransport } from "./send";
import { TEM_TIMEOUT_MS, TemEmailSender, parseSender } from "./tem-sender";
import { assertSafeMessage, EmailSendError, failureOfStatus, type EmailMessage } from "./types";

const message: EmailMessage = {
  to: "Mila@Example.com",
  subject: "Deine Bestellung bei Linkyo",
  text: "Hallo Mila, danke für deine Bestellung.",
  html: "<p>Hallo Mila, danke für deine Bestellung.</p>",
  locale: "de",
  tag: "order-confirmation",
};

describe("e-mail senders", () => {
  let dir = "";
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "linkyo-mail-"));
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  it("capture writes the whole message as one JSON file", async () => {
    vi.stubEnv("VERCEL", "");
    const target = path.join(dir, "nested");
    const { id } = await new CaptureEmailSender(target).send(message);
    const files = await readdir(target);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(new RegExp(`^\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}-\\d{3}Z-order-confirmation-${id}\\.json$`));
    expect(JSON.parse(await readFile(path.join(target, files[0] ?? ""), "utf8"))).toEqual({ id, ...message });
  });

  it("capture shows a message only once it is whole: whoever reads the folder meanwhile never finds half a file", async () => {
    const sender = new CaptureEmailSender(dir);
    const long = { ...message, text: "x".repeat(8_000_000) };
    const state = { sending: true };
    const sent = Promise.all([1, 2, 3].map(() => sender.send(long))).finally(() => (state.sending = false));
    const seen: number[] = [];
    while (state.sending) {
      for (const file of (await readdir(dir)).filter((name) => name.endsWith(".json"))) seen.push((JSON.parse(await readFile(path.join(dir, file), "utf8")) as EmailMessage).text.length);
    }
    await sent;
    expect(new Set([...seen, 8_000_000])).toEqual(new Set([8_000_000]));
    expect((await readdir(dir)).every((name) => name.endsWith(".json"))).toBe(true);
  });

  it("capture refuses to run on Vercel", async () => {
    vi.stubEnv("VERCEL", "1");
    await expect(new CaptureEmailSender(dir).send(message)).rejects.toThrow(/local tests only/);
    expect(await readdir(dir)).toEqual([]);
  });

  it("console logs neither the address nor the body", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { id } = await new ConsoleEmailSender().send(message);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0]?.[0]);
    expect(JSON.parse(line)).toEqual({ evt: "email", tag: "order-confirmation", toDomain: "example.com" });
    expect(line).not.toContain("Mila");
    expect(line).not.toContain("Bestellung");
  });

  it("sends the Scaleway TEM request shape (fetch stubbed, nothing leaves the machine)", async () => {
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify({ emails: [{ id: "tem-1" }] }), { status: 200 })));
    const sender = new TemEmailSender({ secretKey: "scw-secret", projectId: "project-1", region: "fr-par", from: "Linkyo <hello@example.com>" }, fetcher);
    await expect(sender.send(message)).resolves.toEqual({ id: "tem-1" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe("https://api.scaleway.com/transactional-email/v1alpha1/regions/fr-par/emails");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({ "X-Auth-Token": "scw-secret" });
    expect(JSON.parse(init?.body as string)).toEqual({
      from: { email: "hello@example.com", name: "Linkyo" },
      to: [{ email: "Mila@Example.com" }],
      subject: message.subject,
      text: message.text,
      html: message.html,
      project_id: "project-1",
    });
  });

  it("TEM fails loudly on an error answer", async () => {
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(new Response("{}", { status: 401 })));
    const sender = new TemEmailSender({ secretKey: "x", projectId: "p", region: "fr-par", from: "hello@example.com" }, fetcher);
    await expect(sender.send(message)).rejects.toThrow(/401/);
    expect(parseSender("hello@example.com")).toEqual({ email: "hello@example.com" });
    expect(parseSender('"Linkyo Team" <team@example.com>')).toEqual({ email: "team@example.com", name: "Linkyo Team" });
  });

  it("picks the transport from EMAIL_TRANSPORT", () => {
    vi.stubEnv("EMAIL_TRANSPORT", "");
    expect(getEmailSender()).toBeInstanceOf(ConsoleEmailSender);
    vi.stubEnv("EMAIL_TRANSPORT", "capture");
    vi.stubEnv("EMAIL_CAPTURE_DIR", dir);
    expect(getEmailSender()).toBeInstanceOf(CaptureEmailSender);
    vi.stubEnv("EMAIL_TRANSPORT", "tem");
    vi.stubEnv("SCW_SECRET_KEY", "");
    expect(() => getEmailSender()).toThrow(/SCW_SECRET_KEY/);
    vi.stubEnv("SCW_SECRET_KEY", "k");
    vi.stubEnv("SCW_PROJECT_ID", "p");
    vi.stubEnv("SCW_REGION", "fr-par");
    vi.stubEnv("EMAIL_FROM", "");
    expect(() => getEmailSender()).toThrow(/EMAIL_FROM/);
    vi.stubEnv("EMAIL_FROM", "Linkyo <hello@example.com>");
    expect(getEmailSender()).toBeInstanceOf(TemEmailSender);
  });

  it("an unset transport logs only; a name that is no transport is an error, never a silent no-op", () => {
    expect(readEmailTransport(undefined)).toBe("console");
    expect(readEmailTransport("  ")).toBe("console");
    expect(readEmailTransport(" tem ")).toBe("tem");
    expect(getEmailSender({})).toBeInstanceOf(ConsoleEmailSender);
    expect(getEmailSender({ EMAIL_TRANSPORT: "console" })).toBeInstanceOf(ConsoleEmailSender);
    for (const typo of ["TEM", "smtp", "scaleway", "Capture"]) {
      expect(() => getEmailSender({ EMAIL_TRANSPORT: typo })).toThrow(/EMAIL_TRANSPORT must be one of console, capture, tem/);
    }
    vi.stubEnv("EMAIL_TRANSPORT", "TEM");
    expect(() => getEmailSender()).toThrow(/EMAIL_TRANSPORT must be one of/);
  });

  it("with live payments only a transport that really sends is handed out", () => {
    const tem = { SCW_SECRET_KEY: "k", SCW_PROJECT_ID: "p", SCW_REGION: "fr-par", EMAIL_FROM: "Linkyo <hello@example.com>" };
    for (const transport of [undefined, "", "console", "capture"]) {
      expect(() => getEmailSender({ NEXT_PUBLIC_PAYMENTS: "live", EMAIL_TRANSPORT: transport, EMAIL_CAPTURE_DIR: dir })).toThrow(/NEXT_PUBLIC_PAYMENTS=live needs EMAIL_TRANSPORT=tem/);
    }
    expect(getEmailSender({ NEXT_PUBLIC_PAYMENTS: "live", EMAIL_TRANSPORT: "tem", ...tem })).toBeInstanceOf(TemEmailSender);
    // Test mode keeps the logging and the capture transports (phase 1).
    expect(getEmailSender({ NEXT_PUBLIC_PAYMENTS: "test" })).toBeInstanceOf(ConsoleEmailSender);
    expect(getEmailSender({ NEXT_PUBLIC_PAYMENTS: "test", EMAIL_TRANSPORT: "capture", EMAIL_CAPTURE_DIR: dir })).toBeInstanceOf(CaptureEmailSender);
    vi.stubEnv("NEXT_PUBLIC_PAYMENTS", "live");
    vi.stubEnv("EMAIL_TRANSPORT", "");
    expect(() => getEmailSender()).toThrow(/needs EMAIL_TRANSPORT=tem/);
  });
});

const invite = new TextEncoder().encode("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n");
const booking: EmailMessage = {
  ...message,
  tag: "order-confirmation",
  fromName: "Mila Sol über Linkyo",
  replyTo: "mila@example.com",
  attachments: [{ name: "termin.ics", type: "text/calendar; method=REQUEST; charset=UTF-8", content: invite }],
  headers: { "Auto-Submitted": "auto-generated" },
};
const temConfig = { secretKey: "scw-secret", projectId: "project-1", region: "fr-par", from: "Linkyo <termine@example.com>" };
const answer = (status: number, body: unknown = {}) => () => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe("e-mail senders: from name, Reply-To, attachments and headers (ADR 0110 §11)", () => {
  let dir = "";
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "linkyo-mail-"));
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  it("TEM maps them: the from name over the address, Reply-To and the headers as additional headers, attachments in base64", async () => {
    const fetcher = vi.fn<typeof fetch>(answer(200, { emails: [{ id: "tem-2", message_id: "<abc@scw-tem.cloud>" }] }));
    await expect(new TemEmailSender(temConfig, fetcher).send(booking)).resolves.toEqual({ id: "tem-2", messageId: "<abc@scw-tem.cloud>" });
    const body = JSON.parse(fetcher.mock.calls[0]?.[1]?.body as string) as Record<string, unknown>;
    expect(body).toEqual({
      from: { email: "termine@example.com", name: "Mila Sol über Linkyo" },
      to: [{ email: "Mila@Example.com" }],
      subject: message.subject,
      text: message.text,
      html: message.html,
      project_id: "project-1",
      attachments: [{ name: "termin.ics", type: "text/calendar; method=REQUEST; charset=UTF-8", content: Buffer.from(invite).toString("base64") }],
      additional_headers: [
        { key: "Reply-To", value: "mila@example.com" },
        { key: "Auto-Submitted", value: "auto-generated" },
      ],
    });
  });

  it("TEM gives up after 8 seconds (AbortSignal.timeout(8000)), and a timeout is transient", async () => {
    expect(TEM_TIMEOUT_MS).toBe(8000);
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    const fetcher = vi.fn<typeof fetch>((_url, init) => {
      const signal = init?.signal;
      return new Promise((_resolve, reject) => signal?.addEventListener("abort", () => reject(new DOMException("The operation timed out.", "TimeoutError"))));
    });
    const sending = new TemEmailSender(temConfig, fetcher).send(message);
    expect(timeout).toHaveBeenCalledWith(8000);
    expect(fetcher.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
    controller.abort();
    const error = await sending.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(EmailSendError);
    expect(error).toMatchObject({ failure: "transient", message: expect.stringMatching(/timed out after 8000 ms/) as unknown });
  });

  it("TEM tells permanent from transient failures", async () => {
    for (const status of [400, 401, 403, 404, 409, 413, 422]) {
      const error = await new TemEmailSender(temConfig, vi.fn<typeof fetch>(answer(status))).send(message).catch((caught: unknown) => caught);
      expect(error, String(status)).toMatchObject({ failure: "permanent", status });
      expect(failureOfStatus(status)).toBe("permanent");
    }
    for (const status of [408, 429, 500, 502, 503, 504]) {
      const error = await new TemEmailSender(temConfig, vi.fn<typeof fetch>(answer(status))).send(message).catch((caught: unknown) => caught);
      expect(error, String(status)).toMatchObject({ failure: "transient", status });
    }
    const offline = await new TemEmailSender(temConfig, vi.fn<typeof fetch>(() => Promise.reject(new TypeError("fetch failed")))).send(message).catch((caught: unknown) => caught);
    expect(offline).toMatchObject({ failure: "transient" });
    // Answered, but without an id: it may have gone out, so it is not tried again.
    const noId = await new TemEmailSender(temConfig, vi.fn<typeof fetch>(answer(200, { emails: [] }))).send(message).catch((caught: unknown) => caught);
    expect(noId).toMatchObject({ failure: "permanent" });
  });

  it("every sender refuses a line break in the from name, the Reply-To or a header value (nothing is sent or written)", async () => {
    const evil: EmailMessage[] = [
      { ...message, fromName: "Mila\r\nBcc: everyone@example.com" },
      { ...message, fromName: "Mila\nSol" },
      { ...message, replyTo: "mila@example.com\r\nBcc: everyone@example.com" },
      { ...message, replyTo: "mila@example.com, eve@example.com" },
      { ...message, headers: { "Auto-Submitted": "auto-generated\r\nBcc: everyone@example.com" } },
      { ...message, headers: { "X-Note": "a\rb" } },
      { ...message, headers: { "Bad Name": "x" } },
      { ...message, headers: { Bcc: "everyone@example.com" } },
      { ...message, attachments: [{ name: "a\r\n.ics", type: "text/calendar", content: invite }] },
    ];
    vi.stubEnv("VERCEL", "");
    const log = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetcher = vi.fn<typeof fetch>(answer(200, { emails: [{ id: "x" }] }));
    for (const bad of evil) {
      expect(() => assertSafeMessage(bad)).toThrow(EmailSendError);
      await expect(new TemEmailSender(temConfig, fetcher).send(bad)).rejects.toMatchObject({ failure: "permanent" });
      await expect(new CaptureEmailSender(dir).send(bad)).rejects.toThrow(/refused/);
      await expect(new ConsoleEmailSender().send(bad)).rejects.toThrow(/refused/);
    }
    expect(fetcher).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(await readdir(dir)).toEqual([]);
    expect(() => assertSafeMessage(booking)).not.toThrow();
  });

  it("capture writes attachments as files beside the JSON, which lists them", async () => {
    vi.stubEnv("VERCEL", "");
    const { id } = await new CaptureEmailSender(dir).send(booking);
    const files = (await readdir(dir)).sort();
    expect(files).toHaveLength(2);
    const json = files.find((file) => file.endsWith(".json")) ?? "";
    const folder = files.find((file) => file.endsWith(".files")) ?? "";
    expect(folder).toBe(json.replace(/\.json$/, ".files"));
    const record = JSON.parse(await readFile(path.join(dir, json), "utf8")) as Record<string, unknown>;
    const { attachments: _attachments, ...rest } = booking;
    expect(record).toEqual({ id, ...rest, attachments: [{ name: "termin.ics", type: "text/calendar; method=REQUEST; charset=UTF-8", file: path.join(folder, "1-termin.ics"), size: invite.byteLength }] });
    expect(new Uint8Array(await readFile(path.join(dir, folder, "1-termin.ics")))).toEqual(invite);
  });

  it("console logs only that the new fields were there: no name, no address, no file content", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await new ConsoleEmailSender().send(booking);
    const line = String(log.mock.calls[0]?.[0]);
    expect(JSON.parse(line)).toEqual({ evt: "email", tag: "order-confirmation", toDomain: "example.com", fromName: true, replyTo: true, attachments: ["text/calendar"], headers: ["Auto-Submitted"] });
    expect(line).not.toMatch(/Mila|mila@|VCALENDAR/);
  });
});

