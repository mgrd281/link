import { accountStore } from "@/features/account/store";

/*
 * When a visitor's details in clear leave the screen. The dialog that opens them promises "höchstens zehn Minuten"; a
 * shared desk, a phone in a pocket and the browser's picture of a page one went back from must not keep them longer.
 */

export const CONTACT_MINUTES = 10;

/** Tells about a sign-out in this tab. The answer stops listening. */
export const onSignOut = (tell: () => void): (() => void) =>
  accountStore.subscribe(() => {
    if (accountStore.getSnapshot().status === "signedOut") tell();
  });

/**
 * Calls `gone` once: after 10 minutes, at the first look after them (a phone stops timers), on `pagehide`, on a
 * sign-out. `page` is the window, `view` the document. The answer stops watching.
 */
export function watchContact(gone: () => void, on: { page: EventTarget; view: EventTarget; signedOut: (tell: () => void) => () => void }): () => void {
  const until = Date.now() + CONTACT_MINUTES * 60_000;
  let stop: () => void = () => undefined;
  const end = () => {
    stop();
    gone();
  };
  const look = () => {
    if (Date.now() >= until) end();
  };
  const timer = setTimeout(end, CONTACT_MINUTES * 60_000);
  on.page.addEventListener("pagehide", end);
  on.view.addEventListener("visibilitychange", look);
  const leave = on.signedOut(end);
  stop = () => {
    clearTimeout(timer);
    on.page.removeEventListener("pagehide", end);
    on.view.removeEventListener("visibilitychange", look);
    leave();
  };
  return stop;
}
