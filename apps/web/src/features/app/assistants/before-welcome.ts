/**
 * The two dashboard addresses that do not wait for the welcome flow (ADR 0144): allowing an AI assistant, and reviewing
 * what it suggested. Someone who has their assistant set Linkyo up signs up, allows it and reviews the page it filled in;
 * the welcome's last step (name and address) comes after that. Read by the gate and by the sign-in pages, so it stays
 * this small.
 */

/** A waiting authorization's id, as our server makes it (24 random bytes, base64url). */
const REQUEST_ID = /^[\w-]{32}$/;

/** The consent screen's address: where an assistant's sign-in request waits. */
export const isConnectPath = (path: string): boolean => path.startsWith("/app/connect/") && REQUEST_ID.test(path.slice("/app/connect/".length));

export const opensBeforeWelcome = (path: string): boolean => isConnectPath(path) || /^\/app\/suggestions\/[\w-]+$/.test(path);

/** A `connect` parameter as the checkout carries it to the way back, or null when it is none. */
export const connectId = (value: string | null | undefined): string | null => (value && REQUEST_ID.test(value) ? value : null);

/** The consent screen again, after the checkout: `paid` lets it wait a moment for the payment's confirmation. */
export const connectHref = (id: string, { paid = false }: { paid?: boolean } = {}): string => `/app/connect/${id}${paid ? "?paid=1" : ""}`;
