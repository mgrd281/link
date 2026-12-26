/** The digits a telephone number in the legal notice has at least (`legal_has_phone`), written with 0 to 9. */
const PHONE_DIGITS = 6;

/** A paid appointment needs a telephone number in the legal notice (ADR 0143); a free one does not. */
export const hasPhone = (phone: string | null | undefined): boolean => (phone?.match(/[0-9]/g)?.length ?? 0) >= PHONE_DIGITS;
