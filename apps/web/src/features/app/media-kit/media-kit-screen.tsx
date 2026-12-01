"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { ColumnGroups, Screen, UndoRedo } from "../screen";

import { ContactGroup } from "./contact-group";
import type { KitMessages } from "./kit-messages";
import { KitMessagesContext, KitPreviewAside, KitPreviewButton, type KitFocus } from "./kit-preview";
import { ReachList, type ReachEditing } from "./reach-list";
import { ReachSheet } from "./reach-sheet";
import { KitAddressGroup, KitOnPageGroup, KitStatusGroup } from "./status-panel";
import { UpdateNumbersSheet } from "./update-numbers-sheet";

/**
 * The media kit's editor (`/app/media-kit`, ADR 0095), in the dashboard's black and grey: its status and how to
 * hand it out, its way in from the page, the reach and the business contact (P6; the introduction, audience,
 * collaborations, work, services and testimonials follow in P7). Beside it, from the desk width, the kit as its
 * owner sees it, live and in the page's language; on smaller screens the toolbar's preview button shows it.
 *
 * Every change is one step of the page's history (⌘Z), saved like any other. Once there is the room for two
 * columns, the status and the ways to the kit stand in the first, the kit's content in the second.
 */
export function MediaKitScreen({ kitMessages }: { kitMessages: KitMessages }) {
  const t = useTranslations("app");
  const [focus, setFocus] = useState<KitFocus | undefined>(undefined);
  const [editing, setEditing] = useState<ReachEditing | null>(null);
  const [updating, setUpdating] = useState(false);
  const edit = (next: ReachEditing) => {
    setEditing(next);
    setFocus({ section: "reach" });
  };
  const update = () => {
    setUpdating(true);
    setFocus({ section: "reach" });
  };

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
          <KitStatusGroup onUpdateNumbers={update} />
          <KitAddressGroup />
          <KitOnPageGroup />
          <div className="break-before-column">
            <ReachList onEdit={edit} onUpdate={update} />
          </div>
          <ContactGroup onFocus={setFocus} />
        </ColumnGroups>
      </Screen>
      {editing ? <ReachSheet key={editing.kind === "edit" ? editing.id : "new"} editing={editing} onDone={() => setEditing(null)} /> : null}
      {updating ? <UpdateNumbersSheet onDone={() => setUpdating(false)} /> : null}
    </KitMessagesContext.Provider>
  );
}
