"use client";

import { useEffect } from "react";

/** Each entrance runs once. The map credit gets five seconds in view on every visit. */
export function ChiliReveals() {
  useEffect(() => {
    if (typeof IntersectionObserver !== "function") return;

    const credit = document.querySelector('[data-block="map-credit"]');
    const targets = document.querySelectorAll('[id^="studio-"] h2, [data-chili-ink]');
    const threshold = 0.35;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { intersectionRatio, target } of entries) {
          if (target === credit) {
            target.toggleAttribute("data-in-view", intersectionRatio >= 0.99);
            continue;
          }
          if (intersectionRatio < threshold) continue;
          observer.unobserve(target);
          target.setAttribute("data-chili-reveal", "shown");
        }
      },
      { threshold: [threshold, 0.99] },
    );
    if (credit) observer.observe(credit);
    for (const target of targets) {
      if (target.getBoundingClientRect().top < window.innerHeight) continue;
      target.setAttribute("data-chili-reveal", "waiting");
      observer.observe(target);
    }

    return () => {
      observer.disconnect();
      credit?.removeAttribute("data-in-view");
      for (const target of targets) target.removeAttribute("data-chili-reveal");
    };
  }, []);

  return null;
}
