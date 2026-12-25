"use client";

import { ConfirmDialog, icons } from "@linkyo/ui";
import { useTranslations } from "next-intl";

import { accountStore } from "@/features/account/store";

import { ListGroup, ListRow } from "../list";
import { useLogOut } from "../log-out";

/** "Abmelden" in Settings; the press and its question live above the screens (../log-out.tsx), which get their dialog from here. */
export function LogOutGroup() {
  const t = useTranslations("app.settings");
  const { busy, press } = useLogOut();
  return (
    <>
      <ListGroup footer={accountStore.demo ? <span className="text-caption text-fg-tertiary">{t("demoNote")}</span> : undefined}>
        <ListRow icon={icons.signOut} title={t("logout")} accessory="none" busy={busy} onClick={() => press(ConfirmDialog)} />
      </ListGroup>
      <span role="status" className="sr-only">
        {busy ? t("logoutBusy") : null}
      </span>
    </>
  );
}
