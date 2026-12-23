import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CONTACT_MINUTES, watchContact } from "./contact-clock";

/*
 * When a visitor's details in clear leave the screen (contract B8 §4.8): fake timers and two event targets stand for
 * the window and the document.
 */

const LIMIT = CONTACT_MINUTES * 60_000;
const page = new EventTarget();
const view = new EventTarget();
let sessions = new Set<() => void>();
const signedOut = (tell: () => void) => {
  sessions.add(tell);
  return () => {
    sessions.delete(tell);
  };
};
const gone = vi.fn();
let stop: () => void = () => undefined;

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2026-12-24T12:00:00Z") });
  sessions = new Set();
  gone.mockClear();
  stop = watchContact(gone, { page, view, signedOut });
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

const look = () => view.dispatchEvent(new Event("visibilitychange"));

describe("a contact in clear", () => {
  it("stands for ten minutes, and not a moment longer", () => {
    expect(CONTACT_MINUTES).toBe(10);
    vi.advanceTimersByTime(LIMIT - 1);
    look();
    expect(gone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it("is gone at the first look after them, also when the phone stopped the timers", () => {
    vi.setSystemTime(Date.now() + LIMIT + 5000);
    expect(gone).not.toHaveBeenCalled();
    look();
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it("is gone when the page is left, before the browser keeps a picture of it", () => {
    page.dispatchEvent(new Event("pagehide"));
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it("is gone with the session", () => {
    for (const tell of [...sessions]) tell();
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it("goes once, however many reasons come after", () => {
    page.dispatchEvent(new Event("pagehide"));
    vi.advanceTimersByTime(LIMIT * 2);
    look();
    for (const tell of [...sessions]) tell();
    expect(gone).toHaveBeenCalledTimes(1);
    expect(sessions.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("asks for nothing once somebody hid it by hand", () => {
    stop();
    vi.advanceTimersByTime(LIMIT * 2);
    page.dispatchEvent(new Event("pagehide"));
    look();
    expect(gone).not.toHaveBeenCalled();
    expect(sessions.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
