"use client";
import { useLocale, useTranslations } from "next-intl";
import type { CSSProperties } from "react";

import { formatBytes, packLabel, type PackList as PackListData } from "@/lib/library/library";

import { LineMenu } from "../line-menu/line-menu";

type PackListProps = {
  packs: PackListData["packs"];
  /** The slugs of the owner's rulesets: with one, whose pack it is goes without saying. */
  rulesets: string[];
  canImport: boolean;
  onChanged: () => void;
  onEdit: (id: string) => void;
};

// The owner's packs, a line each: a tap opens one in the form. The licence and the ruleset are said when they are not
// the usual ones; the credit a licence asks for always is.
export function PackList({ packs, rulesets, canImport, onChanged, onEdit }: PackListProps) {
  const t = useTranslations("packList");
  const locale = useLocale();

  if (packs.length === 0) return <p className="dim">{t(canImport ? "empty" : "emptyCreatorsOnly")}</p>;
  return (
    <ul className="library-list rise-list">
      {packs.map((p, i) => {
        const latest = p.versions[0];
        const name = packLabel(p);
        return (
          <li key={p.id} className="library-line" style={{ "--i": i } as CSSProperties}>
            <div className="library-text">
              <button
                type="button"
                className="codex-open"
                disabled={p.disabled}
                onClick={() => onEdit(p.id)}
                aria-label={t("editLabel", { name })}
              >
                {name}
              </button>
              <span className="library-end">
                {p.license !== "private" && <span>{p.license}</span>}
                {rulesets.some((slug) => slug !== p.rulesetSlug) && (
                  <span>{t("forRuleset", { slug: p.rulesetSlug })}</span>
                )}
                {latest && (
                  <span>
                    {t("latest", { version: latest.version, older: p.versions.length - 1, count: latest.entryCount })}
                  </span>
                )}
              </span>
            </div>
            <LineMenu kind="pack" id={p.id} slug={p.slug} name={name} disabled={p.disabled} onChanged={onChanged}>
              <p className="small dim">
                {p.name && <span>{p.slug}</span>}
                {latest && <span>{formatBytes(latest.bytes, locale)}</span>}
              </p>
            </LineMenu>
            {p.attribution && <p className="small credit">{t("credit", { text: p.attribution })}</p>}
            {p.disabled && (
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
