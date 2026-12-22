"use client";

import { useEffect } from "react";

const TYPES = ["error", "unhandledrejection", "linkyo:crash"];

/** A failed screen, an uncaught error or a rejection: the code that reports it loads only now. Should it not load, nothing happens. */
const hand = (event: Event) => {
  import("./report").then((module) => { module.reportEvent(event); }).catch(() => undefined);
};

/**
 * Listens for failures of the dashboard and the team area (ADR 0128). Rendered by their two layouts only, before the
 * gate, so its listeners stand before anything behind the gate renders: creator pages and the website never have it.
 */
export function ClientErrorIsland() {
  useEffect(() => {
    const listening = new AbortController();
    for (const type of TYPES) addEventListener(type, hand, listening);
    return () => { listening.abort(); };
  }, []);
  return null;
}
