"use client";

import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/** Visitors who asked for less motion or less data start with the still photo (they can press play). */
function startsOnItsOwn(): boolean {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
  return !reduced && !saveData;
}

/**
 * A moving picture over the hero photo (`./motion.tsx` draws its icons and classes): a short silent
 * clip that loops. The photo underneath is the poster, so nothing jumps while the clip loads; the clip
 * fades in on its first frame.
 *
 * - It starts on its own, except for reduced motion or data saver.
 * - When the browser refuses (iPhone in Low Power Mode), it starts on the visitor's first tap.
 * - It pauses while scrolled out of view.
 * - A button pauses and plays it (WCAG 2.2.2: moving content can be stopped).
 *
 * Decorative (the photo carries the description), so the video itself is hidden from assistive tech.
 *
 * A picture that is a link (an image block with an address, ADR 0024) passes `link`: the island then draws the link
 * with the picture (`link.children`) and the clip inside it, and the button after it, so no button sits inside a link.
 *
 * The button's names come drawn with the rest (`names`: the moving picture's, or a clip's in a row of clips, its place
 * in the row), so the island carries no translations of its own; a clip in a row also passes `describedBy`, the id of
 * its still, so each button of the row is told apart.
 */
export function HeroMotionIsland({
  url,
  classes,
  icons,
  position,
  link,
  names,
  describedBy,
}: {
  url: string;
  /** The video's classes while it plays and while it stands, and the play/pause button's. */
  classes: { playing: string; paused: string; button: string };
  icons: { pause: ReactNode; play: ReactNode };
  /** Where the clip is cropped (`object-position`), the same as its still's focal point, so nothing jumps as it fades in. */
  position?: string | undefined;
  /** The picture is a link: its address and classes, its frame's classes and the still (the clip's first frame). */
  link?: { href: string; className: string; frame: string; children: ReactNode } | undefined;
  /** The button's names: while the clip stands (play) and while it plays (pause). */
  names: { play: string; pause: string };
  /** The id of what describes the clip (its still). */
  describedBy?: string | undefined;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  // The visitor's own choice wins over autoplay and over coming back into view.
  const stopped = useRef(false);

  const play = useCallback(() => {
    const element = video.current;
    if (!element) return Promise.resolve(false);
    element.muted = true;
    element.preload = "auto";
    return element.play().then(
      () => {
        setPlaying(true);
        return true;
      },
      () => false,
    );
  }, []);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    let visible = false;
    const auto = startsOnItsOwn();
    // Refused without a tap (Low Power Mode): try again on the first tap anywhere on the page.
    const onFirstTap = () => {
      if (!stopped.current && visible) void play();
    };
    const observer = new IntersectionObserver(
      (entries) => {
        // On a busy page one call can carry several entries, oldest first: the last one is how it is now.
        for (const entry of entries) visible = entry.isIntersecting;
        if (!visible) {
          element.pause();
          return;
        }
        if (!auto || stopped.current) return;
        void play().then((started) => {
          if (!started) {
            document.addEventListener("pointerup", onFirstTap, { once: true });
            document.addEventListener("touchend", onFirstTap, { once: true });
          }
        });
      },
      { threshold: 0.1 },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      document.removeEventListener("pointerup", onFirstTap);
      document.removeEventListener("touchend", onFirstTap);
    };
  }, [url, play]);

  const toggle = () => {
    const element = video.current;
    if (!element) return;
    if (playing) {
      stopped.current = true;
      element.pause();
      setPlaying(false);
    } else {
      stopped.current = false;
      void play();
    }
  };

  const player = (
    <video
      ref={video}
      src={url}
      aria-hidden
      tabIndex={-1}
      muted
      loop
      playsInline
      preload="none"
      disablePictureInPicture
      onPause={() => setPlaying(false)}
      onPlaying={() => setPlaying(true)}
      className={playing ? classes.playing : classes.paused}
      {...(position ? { style: { objectPosition: position } satisfies CSSProperties } : {})}
    />
  );
  const button = (
    <button
      type="button"
      onClick={toggle}
      aria-label={playing ? names.pause : names.play}
      aria-describedby={describedBy}
      className={classes.button}
    >
      <Fragment key={playing ? "pause" : "play"}>{playing ? icons.pause : icons.play}</Fragment>
    </button>
  );
  if (!link) {
    return (
      <>
        {player}
        {button}
      </>
    );
  }
  return (
    <>
      <a href={link.href} className={link.className}>
        <span className={link.frame}>
          {link.children}
          {player}
        </span>
      </a>
      {button}
    </>
  );
}
