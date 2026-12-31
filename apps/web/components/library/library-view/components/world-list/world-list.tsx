"use client";
import { useTranslations } from "next-intl";
import type { CSSProperties } from "react";

import type { WorldList as WorldListData } from "@/lib/library/library";

import { LineMenu } from "../line-menu/line-menu";

type WorldListProps = { worlds: WorldListData; canImport: boolean; onChanged: () => void };

// The owner's Worlds (house decision #65), a line each: a look a room can wear. Imported and exported as JSON only; no
// form, so the line itself is no button.
export function WorldList({ worlds, canImport, onChanged }: WorldListProps) {
  const t = useTranslations("worldList");
  const tLibrary = useTranslations("library");

  if (worlds.length === 0) return <p className="dim">{t(canImport ? "empty" : "emptyCreatorsOnly")}</p>;
  return (
    <ul className="library-list rise-list">
      {worlds.map((w, i) => {
        const latest = w.versions[0];
        const name = latest?.name ?? w.slug;
        return (
          <li key={w.id} className="library-line" style={{ "--i": i } as CSSProperties}>
            <div className="library-text">
              <strong className="library-name">{name}</strong>
              <span className="library-end">
                {latest && (
                  <span>{tLibrary("version", { version: latest.version, older: w.versions.length - 1 })}</span>
                )}
              </span>
            </div>
            <LineMenu kind="world" id={w.id} slug={w.slug} name={name} disabled={w.disabled} onChanged={onChanged}>
              <p className="small dim">{w.slug}</p>
            </LineMenu>
            {w.disabled && (
              <p className="error" role="status">
                {t("takenDown")}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
