// Merges the two authors' word files into the final one, with the corrections of the final contract. Run once: node make-words.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { PARTS as HOME, AFTER } from "../d3-home/words.mjs";
import { PARTS as FUNNEL } from "../d3-funnel/words.mjs";
const now = Object.fromEntries(["de", "en", "ar"].map((l) => [l, JSON.parse(readFileSync(`/home/user/link-prod/apps/web/src/messages/${l}.json`, "utf8"))]));
const L = ["de", "en", "ar"];
const three = (key, words) => { const [de, en, ar] = words; return { de, en, ar }[key]; };
const clone = structuredClone;

// trust
const trust = clone(HOME.trust);
delete trust["marketing.hero.lead"]; // ADR 0038 has the sentence; not changed without the owner
for (const l of L) trust["marketing.trust.items"][l].privacy.short = three(l, ["Ohne Tracker", "No trackers", "بلا أدوات تتبّع"]);
trust["marketing.analytics.points"].de[0] = "Die Zählung speichert nichts auf den Geräten deiner Besucher";
trust["marketing.analytics.points"].en[0] = "Counting stores nothing on your visitors’ devices";

// prices and questions: one part, one builder
const prices = clone({ ...HOME.pricing, ...HOME.questions });
prices["marketing.pricing.billing.items.when.a"][1] = "There is no date yet. Right now nothing is for sale on Linkyo, and everything you can use today is free. Pro will cost {price} a month{vat, select, standard19 {, VAT included} other {}}.";
const P = prices["sitePages.pricing"];
P.de.compare.once = "{count, plural, one {# Entwurf, einmalig} other {# Entwürfe, einmalig}}";
P.en.compare.once = "{count, plural, one {# draft, once} other {# drafts, once}}";
P.ar.compare.once = "{count, plural, one {مسودة واحدة لمرة واحدة} two {مسودتان لمرة واحدة} few {<bdi>#</bdi> مسودات لمرة واحدة} many {<bdi>#</bdi> مسودة لمرة واحدة} other {<bdi>#</bdi> مسودة لمرة واحدة}}";
P.de.service.lead = "Einmalig bezahlt, ohne Abo. Dafür brauchst du ein kostenloses Konto: Dort landet die fertige Seite.";
P.en.service.lead = "Paid once, no subscription. You need a free account for it: that is where the finished page lands.";
P.ar.service.lead = "تدفع مرة واحدة بلا اشتراك. وتحتاج إلى حساب مجاني، ففيه تجد صفحتك الجاهزة.";
const F = prices["marketing.faq.items"];
F.de.move.a = "Nein. Füg beim Einrichten die Adresse deiner bisherigen Seite ein. Von Beacons, bio.link, lnk.bio und Carrd übernehmen wir deine Profile und Links, wenn die Seite das Auslesen erlaubt. Linktree erlaubt es nicht: Dort kopierst du deine Links und fügst sie auf einmal ein.";
F.en.move.a = "No. While setting up, paste the address of your current page. From Beacons, bio.link, lnk.bio and Carrd we take over your profiles and links if the page allows reading it. Linktree doesn’t allow it: copy your links there and paste them all at once.";
F.ar.move.a = "لا. الصق عنوان صفحتك الحالية أثناء الإعداد. ننقل حساباتك وروابطك من <bdi>Beacons</bdi> و<bdi>bio.link</bdi> و<bdi>lnk.bio</bdi> و<bdi>Carrd</bdi> إن كانت الصفحة تسمح بقراءتها. أما <bdi>Linktree</bdi> فلا يسمح بذلك: انسخ روابطك منه والصقها دفعة واحدة.";
// The question about the cookie banner keeps today's words: a clear question beats a vague one without the word.
for (const l of L) F[l].banner = now[l].marketing.faq.items[1];

const help = clone(FUNNEL.help);
help["help.articles.app"].en.body[2] = "A separate iPhone app is planned.";

export const PARTS = {
  accounts: { ...FUNNEL.claim, ...FUNNEL.signup },
  trust,
  prices,
  gallery: HOME.gallery,
  frame: HOME.frame,
  bookings: { ...HOME.bookings, ...HOME.planned },
  help,
  contact: FUNNEL.contact,
};
const after = clone(AFTER);
const keys = Object.keys(after);
const FINAL_AFTER = {
  "after-people": after["after-q1"],
  "after-short": { "marketing.trust.items.privacy.short": ["Ohne Cookies", "No cookies", "بلا ملفات تعريف ارتباط"] },
};
console.log("AFTER keys of the author:", keys.join(", "));
const NOTE = {
  accounts: "Package K: the claim form, sign-up. `auth.signup.terms` is a draft for the lawyer (counted by the launch guard).",
  trust: "Package G: the three promises (one wording, one order), and words nothing reads any more.",
  prices: "Package P: the home page's prices, /preise and the five questions.",
  gallery: "Package V: the closing card of /templates.",
  frame: "Package R: the menu's line under \"Preise\".",
  bookings: "Package B: the home section (only with bookings live) and the list \"Geplant\" on /funktionen.",
  help: "Package H: two articles; the questions themselves stay in `marketing.*` and are shown there too.",
  contact: "Package C: the contact form.",
  "after-people": "Only after a yes to question 1.",
  "after-short": "Only after a yes to question 3: the short line stands alone then.",
};
const show = (parts) => Object.entries(parts).map(([part, words]) => `  // ${NOTE[part]}\n  ${JSON.stringify(part)}: ${JSON.stringify(words, null, 2).replace(/\n/g, "\n  ")},`).join("\n\n");
writeFileSync(new URL("./words.mjs", import.meta.url), `/**
 * D3: the final words in German, English and Arabic, as data. One part per package; \`apply-words.mjs <messages dir> <part>\`
 * writes it into the three files and may run again after another merge.
 * A dotted key -> [de, en, ar], or { de, en, ar } for a whole branch; \`null\` removes the key.
 */
export const PARTS = {
${show(PARTS)}
};

/** Words that go in only with the owner's yes. */
export const AFTER = {
${show(FINAL_AFTER)}
};
`);
