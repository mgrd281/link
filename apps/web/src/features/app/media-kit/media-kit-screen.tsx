"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { ColumnGroups, Screen, UndoRedo } from "../screen";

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
 * The media kit's editor (`/app/media-kit`, ADR 0095), in the dashboard's black and grey, in the kit's own order:
 * its status and how to hand it out, its way in from the page, then what brands read (the introduction, the reach,
 * the audience, past collaborations, selected work, services, testimonials) and the business contact. Beside it,
 * from the desk width, the kit as its owner sees it, live and in the page's language; on smaller screens the
 * toolbar's preview button shows it.
 *
 * Every change is one step of the page's history (⌘Z), saved like any other. Once there is the room for two
 * columns, the status, the ways to the kit, the introduction and the reach stand in the first, the rest in the
 * second.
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
  const done = () => setOpen(null);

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
          <KitStatusGroup hidden={hidden} onUpdateNumbers={() => show({ sheet: "update" }, "reach")} />
          <KitAddressGroup hidden={hidden} />
          <KitOnPageGroup hidden={hidden} />
          <IntroGroup onFocus={setFocus} />
          <ReachList onEdit={(editing) => show({ sheet: "reach", editing }, "reach")} onUpdate={() => show({ sheet: "update" }, "reach")} />
          <div className="break-before-column">
            <AudiencePanel onEdit={() => show({ sheet: "audience" }, "audience")} />
          </div>
          <CollabsList onEdit={(editing) => show({ sheet: "collab", editing }, "collaborations")} />
          <WorkList onChoose={() => show({ sheet: "work" }, "work")} />
          <OfferList onEdit={(editing) => show({ sheet: "offer", editing }, "services")} />
          <QuotesRow />
          <ContactGroup onFocus={setFocus} />
        </ColumnGroups>
      </Screen>
      {open?.sheet === "reach" ? <ReachSheet key={sheetKey(open.editing)} editing={open.editing} onDone={done} /> : null}
      {open?.sheet === "update" ? <UpdateNumbersSheet onDone={done} /> : null}
      {open?.sheet === "audience" ? <AudienceSheet onDone={done} /> : null}
      {open?.sheet === "collab" ? <CollabSheet key={sheetKey(open.editing)} editing={open.editing} onDone={done} /> : null}
      {open?.sheet === "work" ? <WorkSheet onDone={done} /> : null}
      {open?.sheet === "offer" ? <OfferSheet key={sheetKey(open.editing)} editing={open.editing} onDone={done} /> : null}
    </KitMessagesContext.Provider>
  );
}
