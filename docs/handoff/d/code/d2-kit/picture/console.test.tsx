import { mkdirSync, writeFileSync } from "node:fs";
import { Button, Card, cn, EmptyState, Icon, icons, Segmented, Tabs, TabsRoot, TabStrip } from "@linkyo/ui";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";
import { it } from "vitest";
import de from "@/messages/de.json";
import en from "@/messages/en.json";
import ar from "@/messages/ar.json";
import { touchSegmented } from "@/lib/touch";

const no = () => undefined;
/** The console's five switches and its empty boxes, before (as the codemods leave them) and after the hand work. */
const samples = (m: typeof de): [string, ReactNode, ReactNode][] => {
  const customer = (["overview", "billing", "security", "notes", "invites", "bookings"] as const).map((value) => ({ value, label: m.admin.customer.tabs[value] }));
  const reports = [{ value: "open", label: m.admin.reports.tabs.open, count: 3 }, { value: "decided", label: m.admin.reports.tabs.decided }];
  const creator = [{ value: "page", label: m.admin.creator.tabs.page }, { value: "design", label: m.admin.creator.tabs.design }, { value: "settings", label: m.admin.creator.tabs.settings }];
  const orders = [{ value: "orders", label: m.admin.orders.tabs.orders }, { value: "contracts", label: m.admin.orders.tabs.contracts }];
  const referrals = [{ value: "v", label: m.admin.referrals.tabs.verifications.replace("{count}", "12") }, { value: "h", label: m.admin.referrals.tabs.held.replace("{count}", "12") }];
  const strip = (tabs: { value: string; label: string; count?: number }[], scroll = false) => <Tabs scroll={scroll} label="x" value={tabs[0]?.value ?? ""} onValueChange={no} tabs={tabs}>{() => null}</Tabs>;
  const mark = "grid justify-items-center gap-3 p-8 text-center";
  return [
    ["customer", <div key="a" className="-mx-4 -my-1 overflow-x-auto px-4 py-1 md:mx-0 md:px-0"><Segmented label="x" value="overview" onValueChange={no} className={cn("whitespace-nowrap", touchSegmented)} options={customer} /></div>, <TabsRoot key="b" value="overview" onValueChange={no} className="grid min-w-0 grid-cols-1 gap-6"><TabStrip label="x" onValueChange={no} scroll tabs={customer} /></TabsRoot>],
    ["reports", <Segmented key="a" label="x" value="open" onValueChange={no} className={cn("justify-self-start", touchSegmented)} options={reports} />, strip(reports)],
    ["creator", <div key="a" className="flex"><Segmented label="x" value="page" onValueChange={no} options={creator} className={cn("max-md:flex-1 max-md:[&>*]:flex-1", touchSegmented)} /></div>, <TabsRoot key="b" value="page" onValueChange={no} className="contents"><div className="flex"><TabStrip label="x" onValueChange={no} tabs={creator} scroll className="max-md:flex-1 max-md:[&>*]:flex-1" /></div></TabsRoot>],
    ["orders", <Segmented key="a" label="x" value="orders" onValueChange={no} options={orders} />, strip(orders, true)],
    ["referrals", <Segmented key="a" label="x" value="v" onValueChange={no} className={cn("justify-self-start", touchSegmented)} options={referrals} />, strip(referrals)],
    ["empty", <Card key="a" tone="empty" size="lg" className={mark}><Icon icon={icons.reports} size="lg" className="text-fg-tertiary" /><p className="text-body text-fg-secondary">{m.admin.reports.empty.open}</p></Card>, <EmptyState key="b" framed icon={icons.reports} title={m.admin.reports.empty.open} />],
    ["editor", <Card key="a" tone="empty" size="none" className="grid justify-items-center gap-4 p-8 text-center"><span className="grid size-control-xl place-items-center rounded-full bg-selected text-selected-fg"><Icon icon={icons.page} size="lg" /></span><div className="grid grid-cols-1 gap-1"><p className="text-title">{m.app.editor.emptyTitle}</p><p className="max-w-prose text-small text-fg-secondary">{m.app.editor.emptyBody}</p></div><Button variant="primary" size="lg" icon={icons.add}>{m.app.editor.addFirst}</Button></Card>, <EmptyState key="b" framed size="lg" icon={icons.page} title={m.app.editor.emptyTitle} description={m.app.editor.emptyBody} action={<Button variant="primary" size="lg" icon={icons.add}>{m.app.editor.addFirst}</Button>} />],
    ["work", <Card key="a" as="section" tone="empty" size="none" className="grid justify-items-center gap-2 p-8 text-center"><h2 className="text-title">{m.app.work.empty.title}</h2><p className="max-w-prose text-small text-fg-secondary">{m.app.work.empty.body}</p></Card>, <EmptyState key="b" framed size="lg" headingLevel={2} title={m.app.work.empty.title} description={m.app.work.empty.body} />],
  ];
};
it("writes the pictures' markup", () => {
  const out = process.env.PICTURE_OUT ?? ""; mkdirSync(out, { recursive: true });
  for (const [locale, m] of [["de", de], ["en", en as unknown as typeof de], ["ar", ar as unknown as typeof de]] as const) for (const which of [1, 2] as const)
    writeFileSync(`${out}/${which === 1 ? "old" : "new"}-${locale}.html`, renderToStaticMarkup(<div className="grid grid-cols-1 gap-6 p-4">{samples(m).map((s) => <div key={s[0]} data-name={s[0]} style={{ minHeight: 60 }}><div data-inner className="grid">{s[which]}</div></div>)}</div>));
});
