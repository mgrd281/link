/** What a legal text is made of. legal-page.tsx draws it; the order e-mail carries the same blocks (features/email/templates/render.ts). */
export type LegalBlock =
  | { kind: "h2"; text: string; id?: string }
  | { kind: "h3"; text: string; id?: string }
  | { kind: "p"; text: string }
  | { kind: "list"; items: readonly string[] }
  /** Lines that belong together (an address, the model form): one under the other. */
  | { kind: "lines"; lines: readonly string[] };

export type LegalDoc = readonly LegalBlock[];

const heading = (kind: "h2" | "h3", text: string, id?: string): LegalBlock => (id ? { kind, text, id } : { kind, text });

/** `id`: the heading's anchor on the page. */
export const h2 = (text: string, id?: string): LegalBlock => heading("h2", text, id);
export const h3 = (text: string, id?: string): LegalBlock => heading("h3", text, id);
export const p = (text: string): LegalBlock => ({ kind: "p", text });
export const list = (...items: string[]): LegalBlock => ({ kind: "list", items });
export const lines = (...rows: string[]): LegalBlock => ({ kind: "lines", lines: rows });
