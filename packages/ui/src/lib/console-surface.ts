/**
 * The creator dashboard's black-and-grey palette (ADR 0062) for one surface the kit portals into `<body>`: a
 * confirmation dialog or the toasts. Inside the dashboard's frame they follow it already; on a dashboard route
 * without the frame ("View my page", where the creator's page keeps its own colours, ADR 0098) they carry the
 * palette themselves, the way the owner's bar there does.
 *
 * The kit never sets the marker on its own: only a component whose caller passes `console` gets it, and only the
 * dashboard passes it. The team area never does, so it stays teal (`team-area-guard.test.ts` checks both).
 */
export function consoleSurface(on: boolean | undefined): { "data-console"?: "local" } {
  return on ? { "data-console": "local" } : {};
}
