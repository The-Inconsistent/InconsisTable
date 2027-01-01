"use client";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { canInCampaign, type ActionInput, type BookSource, type LiveState, type Me } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { CampaignSettings } from "@/components/gm/rules/campaign-settings/campaign-settings";
import { PacksFold } from "@/components/gm/rules/packs-fold/packs-fold";
import { PinFold } from "@/components/gm/rules/pin-fold/pin-fold";
import { RoomExport } from "@/components/gm/rules/room-export/room-export";
import type { RequestPage, Send } from "@/hooks/use-table/use-table";
import type { RulesTabData } from "@/lib/library/library";

type RulesPanelProps = {
  me: Me;
  send: Send;
  data: RulesTabData | null;
  state: LiveState;
  ruleset: Ruleset | null;
  books: readonly BookSource[];
  requestPage: RequestPage;
  pictures: number; // the pictures this seat's codex holds, for EXPORT to count
  /** The rules to read, first on the tab (house decision #259). */
  children: ReactNode;
};

// RULES: the rules to read, then this room folded a line each: its settings, the ruleset it plays, the World it wears, its
// packs and its export (house decision #259). The owner pins a ruleset and a World they imported and attaches or detaches
// their packs; a refusal (characters already use another version, a private pack in the wrong room) shows under the thing
// that was tapped. Everything imported lives in the library (/library).
export function RulesPanel(props: RulesPanelProps) {
  const { me, send, data, state, ruleset, books, requestPage, pictures, children } = props;
  const t = useTranslations("rulesPanel");
  const router = useRouter();
  const canEdit = canInCampaign({ ctx: me, perm: "campaign:ruleset" });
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

  const link = (chunks: ReactNode) => <a href="/library">{chunks}</a>;
  const pinned = data?.pinned;
  const rulesets = (data?.rulesets ?? []).flatMap((r) =>
    r.versions.map((v) => ({ id: v.id, label: `${r.title} ${v.version}` })),
  );
  const worlds = (data?.worlds ?? []).flatMap((w) =>
    w.versions.map((v) => ({ id: v.id, label: `${v.name} ${v.version}` })),
  );
  // Its first book's title, as the api names a ruleset in the library.
  const title = ruleset?.sources[0]?.title ?? pinned?.slug;
  const rulesetFold = data && (
    <PinFold
      label={t("ruleset")}
      value={pinned ? `${title} ${pinned.version}` : t("none")}
      hint={!pinned && t("noRuleset")}
      importFirst={rulesets.length === 0 && t.rich("importFirst", { link })}
      canEdit={canEdit}
      startOpen={!pinned}
      pickId="rules-pick"
      pickLabel={t("myRulesets")}
      versions={rulesets}
      current={pinned?.versionId}
      take={{
        label: pinned ? t("switchTo") : t("pin"),
        onTap: (rulesetVersionId) =>
          void act({ key: "pin", action: { type: "campaign.setRuleset", rulesetVersionId } }),
      }}
      leave={
        pinned
          ? {
              label: t("unpin"),
              onTap: () => void act({ key: "pin", action: { type: "campaign.unpinRuleset" } }),
            }
          : undefined
      }
      busy={busy === "pin"}
      error={errors.pin}
    />
  );
  // Without a ruleset there is nothing to read yet: pinning one comes first.
  const first = data !== null && !pinned;

  return (
    <div className="stack rules-tab">
      {!data && <p className="error">{t("readFailed")}</p>}
      {first ? <div className="fold-list">{rulesetFold}</div> : children}
      <section>
        <h2 className="rules-room">{t("thisRoom")}</h2>
        <div className="fold-list">
          <CampaignSettings
            ruleset={ruleset}
            state={state}
            send={send}
            canEdit={canInCampaign({ ctx: me, perm: "campaign:update" })}
            books={books}
            requestPage={requestPage}
          />
          {!first && rulesetFold}
          {data && (
            <PinFold
              anchor="world"
              label={t("world")}
              value={data.world ? `${data.world.name} ${data.world.version}` : t("none")}
              hint={!data.world && t("noWorld")}
              importFirst={worlds.length === 0 && t.rich("importWorldFirst", { link })}
              canEdit={canEdit}
              pickId="world-pick"
              pickLabel={t("myWorlds")}
              versions={worlds}
              current={data.world?.versionId}
              take={{
                label: t("wearWorld"),
                onTap: (worldVersionId) =>
                  void act({ key: "world", action: { type: "campaign.setWorld", worldVersionId } }),
              }}
              leave={
                state.campaign.worldVersionId !== null
                  ? {
                      label: t("takeOffWorld"),
                      onTap: () => void act({ key: "world", action: { type: "campaign.unsetWorld" } }),
                    }
                  : undefined
              }
              busy={busy === "world"}
              error={errors.world}
            />
          )}
          {data && <PacksFold data={data} canEdit={canEdit} busy={busy} errors={errors} act={act} />}
          <RoomExport me={me} pictures={pictures} />
        </div>
      </section>
    </div>
  );
}
