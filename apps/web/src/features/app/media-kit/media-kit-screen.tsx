"use client";

import { cn } from "@linkyo/ui";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { jumpTo } from "../jump";
import { ColumnGroups, Screen } from "../screen";
import { UndoRedo } from "../undo-redo";
import { useSite } from "../site-context";

import { AudiencePanel } from "./audience-panel";
import { AudienceSheet } from "./audience-sheet";
import { CollabSheet, type CollabEditing } from "./collab-sheet";
import { CollabsList } from "./collabs-list";
import { ContactGroup } from "./contact-group";
import { IntroGroup } from "./intro-group";
import type { KitMessages } from "./kit-messages";
import { KitMessagesContext, KitPreviewAside, KitPreviewButton, type KitFocus } from "./kit-preview";
import { useKitHidden } from "./moderation";
import { OfferList } from "./offer-list";
import { OfferSheet, type OfferEditing } from "./offer-sheet";
import { KitOverview } from "./overview";
import { foldedAtOpen, KIT_PARTS, partsDone, type KitPart } from "./parts-done";
import { QuotesRow } from "./quotes-row";
import { ReachList, type ReachEditing } from "./reach-list";
import { ReachSheet } from "./reach-sheet";
import { KitAddressGroup, KitOnPageGroup, KitStatusGroup } from "./status-panel";
import { UpdateNumbersSheet } from "./update-numbers-sheet";
import { WorkList } from "./work-list";
import { WorkSheet } from "./work-sheet";

/** The sheet that is open, if any: one at a time. */
type Open =
  | { sheet: "reach"; editing: ReachEditing }
  | { sheet: "update" }
  | { sheet: "audience" }
  | { sheet: "collab"; editing: CollabEditing }
  | { sheet: "work" }
  | { sheet: "offer"; editing: OfferEditing };

const sheetKey = (editing: { kind: "create" } | { kind: "edit"; id: string }): string => (editing.kind === "edit" ? editing.id : "new");

/**
 * Which parts a phone folds away (below `lg`, in CSS: the parts and their ids stay in the document). Set when the
 * screen opens: what is done then, but the part the address names (`#kit-reach`). It has to be read in the
 * initialiser: the shell's `useJumpToHash` takes the hash out of the address in an effect. A folded part comes back
 * for the rest of the visit once its row in the overview is tapped, or once it is no longer done (an undo): it never
 * folds under somebody's hands.
 */
function useFoldedParts() {
  const { doc } = useSite();
  const done = partsDone(doc);
  const [folded, setFolded] = useState(() => foldedAtOpen(done, typeof window === "undefined" ? "" : window.location.hash));
  if (KIT_PARTS.some((part) => folded.has(part) && !done[part])) setFolded(new Set([...folded].filter((part) => done[part])));
  const open = (part: KitPart) => setFolded(new Set([...folded].filter((other) => other !== part)));
  return { done, folded, open };
}

/**
 * The media kit's editor (`/app/media-kit`, ADR 0095), in the dashboard's black and grey, in the kit's own order:
 * its status and how to hand it out, its way in from the page, then what brands read (the introduction, the reach,
 * the audience, past collaborations, selected work, services, testimonials) and the business contact. Beside it,
 * from the desk width, the kit as its owner sees it, live and in the page's language; on smaller screens the
 * toolbar's preview button shows it.
 *
 * Every change is one step of the page's history (⌘Z), saved like any other. Once there is the room for two
 * columns, the status, the ways to the kit, the introduction and the reach stand in the first, the rest in the
 * second. A phone gets an overview of the parts first, and the finished ones folded away (`useFoldedParts`).
 */
export function MediaKitScreen({ kitMessages }: { kitMessages: KitMessages }) {
  const t = useTranslations("app");
  const [focus, setFocus] = useState<KitFocus | undefined>(undefined);
  const [open, setOpen] = useState<Open | null>(null);
  // The team's decision on the kit (`my_moderation()`), asked once for the groups that say whether brands can open it.
  const hidden = useKitHidden();
  const show = (next: Open, section: KitFocus["section"]) => {
    setOpen(next);
    setFocus({ section });
  };
  const close = () => setOpen(null);
  const parts = useFoldedParts();
  const leadTo = (anchor: string, part?: KitPart) => {
    // The part is in the page again before the way to it is measured.
    if (part) flushSync(() => parts.open(part));
    const heading = document.getElementById(anchor);
    if (heading) jumpTo(heading);
  };
  const part = (id: KitPart, group: ReactNode, className?: string) => <div className={cn(className, parts.folded.has(id) && "max-lg:hidden")}>{group}</div>;

  return (
    <KitMessagesContext.Provider value={kitMessages}>
      <Screen
        title={t("nav.mediaKit")}
        lead={t("mediaKit.lead")}
        grow
        previewAside={<KitPreviewAside focus={focus} />}
        actions={
          <>
            <UndoRedo />
            <KitPreviewButton className="desk:hidden" />
          </>
        }
      >
        <ColumnGroups>
          <KitOverview done={parts.done} hidden={hidden} onOpen={leadTo} />
          <KitStatusGroup hidden={hidden} onUpdateNumbers={() => show({ sheet: "update" }, "reach")} />
          <KitAddressGroup hidden={hidden} />
          <KitOnPageGroup hidden={hidden} />
          {part("intro", <IntroGroup onFocus={setFocus} />)}
          {part("reach", <ReachList onEdit={(editing) => show({ sheet: "reach", editing }, "reach")} onUpdate={() => show({ sheet: "update" }, "reach")} />)}
          {part("audience", <AudiencePanel onEdit={() => show({ sheet: "audience" }, "audience")} />, "break-before-column")}
          {part("collabs", <CollabsList onEdit={(editing) => show({ sheet: "collab", editing }, "collaborations")} />)}
          {part("work", <WorkList onChoose={() => show({ sheet: "work" }, "work")} />)}
          {part("offer", <OfferList onEdit={(editing) => show({ sheet: "offer", editing }, "services")} />)}
          <QuotesRow />
          {part("contact", <ContactGroup onFocus={setFocus} />)}
        </ColumnGroups>
      </Screen>
      {open?.sheet === "reach" ? <ReachSheet key={sheetKey(open.editing)} editing={open.editing} onDone={close} /> : null}
      {open?.sheet === "update" ? <UpdateNumbersSheet onDone={close} /> : null}
      {open?.sheet === "audience" ? <AudienceSheet onDone={close} /> : null}
      {open?.sheet === "collab" ? <CollabSheet key={sheetKey(open.editing)} editing={open.editing} onDone={close} /> : null}
      {open?.sheet === "work" ? <WorkSheet onDone={close} /> : null}
      {open?.sheet === "offer" ? <OfferSheet key={sheetKey(open.editing)} editing={open.editing} onDone={close} /> : null}
    </KitMessagesContext.Provider>
  );
}
