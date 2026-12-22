"use client";

import { useEffect } from "react";

/** Leave visible content alone on hydration, including deep links. Each entrance runs just once. */
export function ChiliReveals() {
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches || typeof IntersectionObserver !== "function") return;

    const targets = document.querySelectorAll('[id^="studio-"] h2, [data-chili-ink]');
    const threshold = 0.35;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { intersectionRatio, target } of entries) {
          if (intersectionRatio < threshold) continue;
          observer.unobserve(target);
          target.setAttribute("data-chili-reveal", "shown");
        }
      },
      { threshold },
    );
    for (const target of targets) {
      if (target.getBoundingClientRect().top < window.innerHeight) continue;
      target.setAttribute("data-chili-reveal", "waiting");
      observer.observe(target);
    }

    const finish = () => {
      observer.disconnect();
      for (const target of targets) target.removeAttribute("data-chili-reveal");
    };
    reduced.addEventListener("change", finish, { once: true });
    return () => {
      reduced.removeEventListener("change", finish);
      finish();
    };
  }, []);

  return null;
}
