import { describe, expect, it } from "vitest";

import { checkVideoLink, VIDEO_LINK_MAX, videoLinkHost } from "./video-link";

const OWN = ["link-web-one.vercel.app", "localhost:3100"];
const problem = (raw: string) => {
  const check = checkVideoLink(raw, OWN);
  return check.ok ? null : check.problem;
};

/** ADR 0110 §10: the one creator address in a visitor's e-mail. */
describe("checkVideoLink", () => {
  it("takes an https link on a named host and prints its host", () => {
    expect(checkVideoLink("https://meet.example.com/abc-defg-hij", OWN)).toEqual({ ok: true, url: "https://meet.example.com/abc-defg-hij", host: "meet.example.com" });
    expect(checkVideoLink("  https://zoom.example/j/123?pwd=x  ", OWN).ok).toBe(true);
    expect(videoLinkHost("www.meet.example.com")).toBe("meet.example.com");
  });

  it("refuses everything but https", () => {
    for (const raw of ["http://meet.example.com/a", "ftp://meet.example.com", "javascript:alert(1)", "mailto:a@example.com", "data:text/html,x"]) expect(problem(raw), raw).toBe("https");
    expect(problem("meet.example.com/a")).toBe("address");
  });

  it("refuses user info", () => {
    expect(problem("https://bank.example@evil.example/")).toBe("userinfo");
    expect(problem("https://user:pass@meet.example.com/")).toBe("userinfo");
    expect(problem("https://@meet.example.com/")).toBe("userinfo");
  });

  it("refuses IP literals in every form", () => {
    for (const raw of ["https://127.0.0.1/", "https://10.0.0.1/x", "https://[::1]/", "https://2130706433/", "https://0x7f.1/", "https://intranet/"]) expect(problem(raw), raw).toBe("ip");
  });

  it("refuses a port, also the default one", () => {
    expect(problem("https://meet.example.com:8443/a")).toBe("port");
    expect(problem("https://meet.example.com:443/a")).toBe("port");
  });

  it("refuses more than 200 characters", () => {
    const base = "https://meet.example.com/";
    expect(problem(base + "a".repeat(VIDEO_LINK_MAX - base.length))).toBeNull();
    expect(problem(base + "a".repeat(VIDEO_LINK_MAX - base.length + 1))).toBe("long");
  });

  it("refuses Linkyo's hosts", () => {
    for (const raw of ["https://link-web-one.vercel.app/de/termin", "https://x.link-web-one.vercel.app/", "https://linkyo.app/meet", "https://meet.linkyo.de/", "https://linkyo-preview.vercel.app/"]) expect(problem(raw), raw).toBe("linkyo");
    expect(problem("https://notlinkyo.com/meet")).toBeNull();
  });

  it("refuses spaces, control characters and nothing", () => {
    expect(problem("")).toBe("empty");
    expect(problem("https://meet.example.com/a b")).toBe("address");
    expect(problem("https://meet.example.com/a\u0000")).toBe("address");
  });
});
