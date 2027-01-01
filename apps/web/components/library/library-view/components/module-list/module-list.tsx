"use client";
import { useTranslations } from "next-intl";
import type { CSSProperties } from "react";

import type { ModuleList as ModuleListData } from "@/lib/library/library";

import { LineMenu } from "../line-menu/line-menu";

type ModuleListProps = { modules: ModuleListData; canImport: boolean; onChanged: () => void };

// The owner's game modules (house decisions #122 to #125), a line each, with the parts that make the game in its menu.
// Imported and exported as JSON only; the export is the list, never the documents. Deleting one leaves its parts.
export function ModuleList({ modules, canImport, onChanged }: ModuleListProps) {
  const t = useTranslations("moduleList");
  const tLibrary = useTranslations("library");

  if (modules.length === 0) return <p className="dim">{t(canImport ? "empty" : "emptyCreatorsOnly")}</p>;
  return (
    <ul className="library-list rise-list">
      {modules.map((m, i) => {
        const newest = m.versions[0];
        const name = newest?.name ?? m.slug;
        return (
          <li key={m.id} className="library-line" style={{ "--i": i } as CSSProperties}>
            <div className="library-text">
              <strong className="library-name">{name}</strong>
              <span className="library-end">
                {newest && (
                  <span>{tLibrary("version", { version: newest.version, older: m.versions.length - 1 })}</span>
                )}
              </span>
            </div>
            <LineMenu kind="module" id={m.id} slug={m.slug} name={name} onChanged={onChanged}>
              <p className="small dim">
                <span>{m.slug}</span>
                {newest && (
                  <span>
                    {t("parts", {
                      ruleset: `${newest.ruleset.slug} ${newest.ruleset.version}`,
                      packs: newest.packs.length,
                      world: newest.world ? `${newest.world.slug} ${newest.world.version}` : "none",
                    })}
                  </span>
                )}
              </p>
            </LineMenu>
          </li>
        );
      })}
    </ul>
  );
}
