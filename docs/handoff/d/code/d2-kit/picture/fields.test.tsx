import { mkdirSync, writeFileSync } from "node:fs";
import { Select, TextArea as KitTextArea, icons } from "@linkyo/ui";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { it } from "vitest";
import de from "@/messages/de.json";
import ar from "@/messages/ar.json";
import { TextAreaInput } from "./form";
import * as Old from "./old-form";
import { SwitchListRow } from "./settings/old-switch-list-row";
import { SwitchRow } from "./switch-row";

const options = [{ value: "a", label: "Bayern" }, { value: "b", label: "Nordrhein-Westfalen" }];
const no = () => undefined;
const long = "Kurze Beschreibung unter dem Schalter, die auf einem Telefon über zwei Zeilen läuft und nichts verschiebt.";
const sample = (which: "old" | "new", w: (key: string) => string): [string, ReactNode][] => {
  const old = which === "old";
  const select = (props: object) => old ? <Old.SelectField label={w("s")} value="a" onValue={no} options={options} {...props} /> : <Select size="auto" label={w("s")} value="a" onValueChange={no} options={options} {...props} />;
  const area = (props: object) => old ? <Old.TextArea label={w("t")} value={long} onValue={no} max={300} {...props} /> : <TextAreaInput label={w("t")} value={long} onValue={no} max={300} {...props} />;
  const row = (props: object) => old ? <Old.SwitchRow label={w("r")} checked onChecked={no} {...props} /> : <SwitchRow label={w("r")} checked onChecked={no} {...props} />;
  const list = (props: object) => old ? <SwitchListRow icon={icons.hide} label={w("l")} checked onChecked={no} {...props} /> : <SwitchRow icon={icons.hide} label={w("l")} checked onChecked={no} {...props} />;
  return [
    ["select", select({})],
    ["select-error", select({ error: "Bitte wähle ein Land." })],
    ["select-empty", select({ value: "", options: [{ value: "", label: "Keine Angabe" }, ...options] })],
    ["area", area({ rows: 2 })],
    ["area-hint-count", area({ hint: long, count: true })],
    ["area-near", area({ value: "x".repeat(290) })],
    ["area-full", area({ value: "x".repeat(300) })],
    ["area-error", area({ error: "Schreib ein paar Worte." })],
    ["area-required", area({ required: true, rows: 5 })],
    ["area-public", old ? <Old.TextArea label={w("t")} value="Text" onValue={no} max={300} /> : <KitTextArea label={w("t")} value="Text" onValueChange={no} maxLength={300} live count={{ limitLabel: "Höchstlänge erreicht." }} />],
    ["switch", row({})],
    ["switch-text", row({ description: long, checked: false })],
    ["list", <ul key="l" className="rounded-lg border border-line bg-surface">{list({})}{list({ description: long, checked: false })}{list({ busy: true })}</ul>],
  ];
};
it("writes the pictures' markup", () => {
  const out = process.env.PICTURE_OUT ?? ""; mkdirSync(out, { recursive: true });
  for (const [locale, messages] of [["de", de], ["ar", ar]] as const) for (const which of ["old", "new"] as const) {
    const words: Record<string, string> = locale === "de" ? { s: "Bundesland", t: "Über dich", r: "Preise zeigen", l: "In Suchmaschinen zeigen" } : { s: "الولاية", t: "نبذة عنك", r: "عرض الأسعار", l: "الظهور في محركات البحث" };
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Berlin">
        <div className="grid gap-6 p-6">{sample(which, (k) => words[k] ?? k).map(([name, node]) => <div key={name} data-name={name} style={{ height: name === "list" ? 400 : 240 }}><div data-inner>{node}</div></div>)}</div>
      </NextIntlClientProvider>);
    writeFileSync(`${out}/${which}-${locale}.html`, html);
  }
});
