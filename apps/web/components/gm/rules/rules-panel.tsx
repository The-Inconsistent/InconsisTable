"use client";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, type ChangeEvent } from "react";

import { canInCampaign, type ActionInput, type BookSource, type LiveState, type Me } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { CampaignSettings } from "@/components/gm/rules/campaign-settings/campaign-settings";
import { RoomExport } from "@/components/gm/rules/room-export/room-export";
import type { RequestPage, Send } from "@/hooks/use-table/use-table";
import { packLabel, type RulesTabData } from "@/lib/library/library";
import { anchorId } from "@/lib/checklist/checklist";

type RulesPanelProps = {
  me: Me;
  send: Send;
  data: RulesTabData | null;
  state: LiveState;
  ruleset: Ruleset | null;
  books: readonly BookSource[];
  requestPage: RequestPage;
  pictures: number; // the pictures this seat's codex holds, for EXPORT to count
};

// RULES: the ruleset this room plays, the World it wears and the packs attached to it. The owner pins a ruleset and a
// World they imported and attaches or detaches their packs; a refusal (characters already use another version, a private pack in the wrong room) shows
// under the thing that was tapped. Everything imported lives in the library (/library).
export function RulesPanel({ me, send, data, state, ruleset, books, requestPage, pictures }: RulesPanelProps) {
  const t = useTranslations("rulesPanel");
  const router = useRouter();
  const canEdit = canInCampaign({ ctx: me, perm: "campaign:ruleset" });
  const versions = (data?.rulesets ?? []).flatMap((r) =>
    r.versions.map((v) => ({ id: v.id, label: `${r.slug} ${v.version}` })),
  );
  const [pick, setPick] = useState(data?.pinned?.versionId ?? versions[0]?.id ?? "");
  const worldVersions = (data?.worlds ?? []).flatMap((w) =>
    w.versions.map((v) => ({ id: v.id, label: `${v.name} ${v.version}` })),
  );
  const [worldPick, setWorldPick] = useState(data?.world?.versionId ?? worldVersions[0]?.id ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Sends one pin/attach/detach and shows its refusal under `key`, or refreshes the page's data.
  const act = async ({ key, action }: { key: string; action: ActionInput }) => {
    setBusy(key);
    const r = await send(action);
    setBusy(null);
    setErrors(({ [key]: _old, ...rest }) => (r.ok ? rest : { ...rest, [key]: r.error }));
    if (r.ok) router.refresh();
  };

  // RULESET picker: the version to pin.
  const handlePick = (e: ChangeEvent<HTMLSelectElement>) => setPick(e.target.value);
  // WORLD picker: the version to wear.
  const handleWorldPick = (e: ChangeEvent<HTMLSelectElement>) => setWorldPick(e.target.value);

  if (!data) return <p className="error">{t("readFailed")}</p>;
  const { pinned, attached, world } = data;
  const mine = pinned ? data.packs.packs.filter((p) => p.rulesetSlug === pinned.slug) : [];

  return (
    <div className="stack" style={{ gap: 24 }}>
      <div className="fit-grid">
        <section className="card">
          <h2 className="head">{t("ruleset")}</h2>
          {pinned ? (
            <p>
              <strong>{pinned.slug}</strong> <span className="chip">{pinned.version}</span>
            </p>
          ) : (
            <p className="dim">{t("noRuleset")}</p>
          )}
          {canEdit &&
            (versions.length === 0 ? (
              <p className="dim">{t.rich("importFirst", { link: (chunks) => <a href="/library">{chunks}</a> })}</p>
            ) : (
              <div className="row" style={{ alignItems: "end" }}>
                <label>
                  {t("myRulesets")}
                  <select id="rules-pick" value={pick} onChange={handlePick}>
                    {versions.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="btn primary"
                  disabled={busy === "pin" || pick === pinned?.versionId}
                  onClick={() => act({ key: "pin", action: { type: "campaign.setRuleset", rulesetVersionId: pick } })}
                >
                  {pinned ? t("switchTo") : t("pin")}
                </button>
                {pinned && (
                  <button
                    className="btn"
                    disabled={busy === "pin"}
                    onClick={() => act({ key: "pin", action: { type: "campaign.unpinRuleset" } })}
                  >
                    {t("unpin")}
                  </button>
                )}
              </div>
            ))}
          {errors.pin && (
            <p className="error" role="alert">
              {errors.pin}
            </p>
          )}
        </section>

        <section className="card" id={anchorId("world")} tabIndex={-1}>
          <h2 className="head">{t("world")}</h2>
          {world ? (
            <p>
              <strong>{world.name}</strong> {canEdit && <span className="chip">{world.version}</span>}
            </p>
          ) : (
            <p className="dim">{t("noWorld")}</p>
          )}
          {canEdit && (
            <div className="row" style={{ alignItems: "end" }}>
              {worldVersions.length === 0 ? (
                <p className="dim">
                  {t.rich("importWorldFirst", { link: (chunks) => <a href="/library">{chunks}</a> })}
                </p>
              ) : (
                <>
                  <label>
                    {t("myWorlds")}
                    <select id="world-pick" value={worldPick} onChange={handleWorldPick}>
                      {worldVersions.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="btn primary"
                    disabled={busy === "world" || worldPick === world?.versionId}
                    onClick={() =>
                      act({ key: "world", action: { type: "campaign.setWorld", worldVersionId: worldPick } })
                    }
                  >
                    {t("wearWorld")}
                  </button>
                </>
              )}
              {state.campaign.worldVersionId !== null && (
                <button
                  className="btn"
                  disabled={busy === "world"}
                  onClick={() => act({ key: "world", action: { type: "campaign.unsetWorld" } })}
                >
                  {t("takeOffWorld")}
                </button>
              )}
            </div>
          )}
          {errors.world && (
            <p className="error" role="alert">
              {errors.world}
            </p>
          )}
        </section>

        <CampaignSettings
          ruleset={ruleset}
          state={state}
          send={send}
          canEdit={canInCampaign({ ctx: me, perm: "campaign:update" })}
          books={books}
          requestPage={requestPage}
        />
      </div>

      <section className="stack" id={anchorId("packs")} tabIndex={-1}>
        <h2 className="head">{t("packs")}</h2>
        {!pinned && <p className="dim">{t("pinFirst")}</p>}
        {pinned && !canEdit && (
          <ul className="list">
            {attached.map((p) => (
              <li key={p.id}>
                <strong>{packLabel(p)}</strong> <span className="chip">{p.version}</span>
              </li>
            ))}
            {attached.length === 0 && <li className="dim">{t("noneAttached")}</li>}
          </ul>
        )}
        {pinned && canEdit && mine.length === 0 && (
          <p className="dim">
            {t.rich("noPackFor", { slug: pinned.slug, link: (chunks) => <a href="/library">{chunks}</a> })}
          </p>
        )}
        {pinned && canEdit && (
          <ul className="fit-grid library-list">
            {mine.map((p) => {
              const latest = p.versions[0];
              const on = attached.find((a) => a.slug === p.slug);
              const outdated = on !== undefined && latest !== undefined && on.id !== latest.id;
              return (
                <li key={p.id} className="card">
                  <div className="row between">
                    <strong>{packLabel(p)}</strong>
                    <span className="row">
                      <span className="chip">{p.license}</span>
                      {on && <span className="chip">{t("attached", { version: on.version })}</span>}
                    </span>
                  </div>
                  {latest && (
                    <p className="small dim">{t("latest", { version: latest.version, count: latest.entryCount })}</p>
                  )}
                  {p.disabled && <p className="error">{t("takenDown")}</p>}
                  <div className="row">
                    {latest && (!on || outdated) && (
                      <button
                        className="btn primary"
                        disabled={busy === p.id || p.disabled}
                        aria-label={
                          outdated ? t("updateLabel", { slug: packLabel(p) }) : t("attachLabel", { slug: packLabel(p) })
                        }
                        onClick={() =>
                          act({ key: p.id, action: { type: "campaign.attachPack", packVersionId: latest.id } })
                        }
                      >
                        {outdated ? t("updateTo", { version: latest.version }) : t("attach")}
                      </button>
                    )}
                    {on && (
                      <button
                        className="btn"
                        disabled={busy === p.id}
                        aria-label={t("detachLabel", { slug: packLabel(p) })}
                        onClick={() =>
                          act({ key: p.id, action: { type: "campaign.detachPack", packVersionId: on.id } })
                        }
                      >
                        {t("detach")}
                      </button>
                    )}
                  </div>
                  {errors[p.id] && (
                    <p className="error" role="alert">
                      {errors[p.id]}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {canEdit && (
          <p className="small">{t.rich("libraryNote", { link: (chunks) => <a href="/library">{chunks}</a> })}</p>
        )}
      </section>

      <RoomExport me={me} pictures={pictures} />
    </div>
  );
}
