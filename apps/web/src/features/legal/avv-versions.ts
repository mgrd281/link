/**
 * The versions of the contract for data processing (/avv), oldest first. A version covers two texts together: the contract
 * and the part "Terminbuchung" of the AGB. A version whose text was on the site is never changed: a new text is a new version,
 * with a row in `booking_dpa_versions` (ADR 0142).
 */
export const AVV_VERSIONS = ["2026-12-25", "2027-01-15"] as const;
export type AvvVersion = (typeof AVV_VERSIONS)[number];

export const AVV_NEWEST: AvvVersion = "2027-01-15";

export const isAvvVersion = (version: string | null | undefined): version is AvvVersion =>
  (AVV_VERSIONS as readonly string[]).includes(version ?? "");

/** The whole contract of one version, readable, printable and saveable. */
export const avvHref = (version: AvvVersion): string => `/avv/${version}`;

/** The part "Terminbuchung" of the AGB in the same version. */
export const bookingTermsHref = (locale: string, version: AvvVersion): string => `/${locale}/agb/terminbuchung/${version}`;
