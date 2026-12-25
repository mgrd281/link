/**
 * How much one request of the AI translation carries (ADR 0124). Apart from its schema (./translate-request), which
 * brings Zod: the Languages screen fills its request by these numbers in its first load (ADR 0137).
 */
export const TRANSLATE_TEXTS_MAX = 200;
export const TRANSLATE_CHARACTERS_MAX = 20_000;
