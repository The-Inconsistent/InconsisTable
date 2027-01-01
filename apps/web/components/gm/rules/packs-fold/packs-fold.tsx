"use client";
import { useTranslations } from "next-intl";

import type { ActionInput } from "@inconsistable/core-schema";

import { anchorId } from "@/lib/checklist/checklist";
import type { RulesTabData } from "@/lib/library/library";
import { packRows } from "@/lib/room-packs/room-packs";

type PacksFoldProps = {
  data: RulesTabData;
  canEdit: boolean;
  busy: string | null;
  errors: Record<string, string>;
  act: (args: { key: string; action: ActionInput }) => Promise<void>;
};

// RULES › This room › Packs: how many are attached and how many have a newer version, on the line; opened, a line a pack
// with the one thing to do about it. What an admin took down and what the server refused stand under their line.
export function PacksFold({ data, canEdit, busy, errors, act }: PacksFoldProps) {
  const t = useTranslations("rulesPanel");
  const { pinned, attached, packs } = data;
  const mine = canEdit && pinned ? packs.packs.filter((p) => p.rulesetSlug === pinned.slug) : [];
  const rows = packRows({ mine, attached });
  const updates = rows.filter((r) => r.on && r.offer).length;

  return (
    <details className="fold" id={anchorId("packs")} tabIndex={-1}>
      <summary className="act-label">
        {t("packs")} <span className="rules-value">{t("packsLine", { count: attached.length, updates })}</span>
      </summary>
      {!pinned && <p className="dim">{t("pinFirst")}</p>}
      {pinned && canEdit && mine.length === 0 && (
        <p className="dim">
          {t.rich("noPackFor", { slug: pinned.slug, link: (chunks) => <a href="/library">{chunks}</a> })}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="rules-list">
          {rows.map(({ key, label, license, version, on, offer, disabled }) => (
            <li key={key}>
              <div className="rules-row">
                <span className="rules-text">
                  <strong>{label}</strong> <span className="small dim">{version}</span>{" "}
                  {license !== "private" && <span className="small dim">{license}</span>}
                </span>
                {canEdit && (
                  <span className="codex-end">
                    {offer && (
                      <button
                        className="act"
                        disabled={busy === key}
                        aria-label={t(on ? "updateLabel" : "attachLabel", { slug: label })}
                        onClick={() => act({ key, action: { type: "campaign.attachPack", packVersionId: offer.id } })}
                      >
                        {on ? t("updateTo", { version: offer.version }) : t("attach")}
                      </button>
                    )}
                    {on && (
                      <button
                        className="act rules-detach"
                        disabled={busy === key}
                        aria-label={t("detachLabel", { slug: label })}
                        onClick={() => act({ key, action: { type: "campaign.detachPack", packVersionId: on.id } })}
                      >
                        {t("detach")}
                      </button>
                    )}
                  </span>
                )}
              </div>
              {disabled && <p className="error">{t("takenDown")}</p>}
              {errors[key] && (
                <p className="error" role="alert">
                  {errors[key]}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <p className="small">{t.rich("libraryNote", { link: (chunks) => <a href="/library">{chunks}</a> })}</p>
      )}
    </details>
  );
}
