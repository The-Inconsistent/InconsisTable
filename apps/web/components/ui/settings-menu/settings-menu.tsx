"use client";
import { useTranslations } from "next-intl";
import type { MouseEvent, ReactNode } from "react";

import { AlertsSwitch } from "@/components/ui/alerts-switch/alerts-switch";
import { LocaleSwitch } from "@/components/ui/locale-switch/locale-switch";
import { Menu } from "@/components/ui/menu/menu";
import { ThemeSwitch } from "@/components/ui/theme-switch/theme-switch";
import { TurnSoundSwitch } from "@/components/ui/turn-sound-switch/turn-sound-switch";

// The table's settings in the header band: this device's language, Theme and turn alerts, under what the table seldom
// needs (`children`), which folds the menu once one of them is opened.
export function SettingsMenu({ onFold, children }: { onFold?: () => void; children?: ReactNode }) {
  const t = useTranslations("settingsMenu");
  // One of the children was tapped: what it opens takes the menu's place, and gives the focus back to "⋯" when it closes. A
  // tap inside what is already open comes through here too (React bubbles it out of the portal) and changes nothing.
  const handleOpen = (e: MouseEvent<HTMLElement>) => {
    const menu = e.currentTarget.closest("details");
    if (!menu || !e.currentTarget.contains(e.target as Node)) return;
    menu.open = false;
    menu.querySelector("summary")?.focus();
  };
  return (
    <Menu label={t("label")} onFold={onFold}>
      {children && (
        <div className="stack" onClick={handleOpen}>
          {children}
        </div>
      )}
      <span className="small dim">{t("language")}</span>
      <LocaleSwitch />
      <ThemeSwitch />
      <span className="small dim">{t("turnAlerts")}</span>
      <AlertsSwitch />
      <span className="small dim">{t("turnSound")}</span>
      <TurnSoundSwitch />
    </Menu>
  );
}
