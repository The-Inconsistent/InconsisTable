"use client";
import { useTranslations } from "next-intl";

import {
  canInCampaign,
  type ActionInput,
  type ActionResult,
  type CodexEntry,
  type Me,
} from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { InThisScene } from "@/components/gm/scene/components/in-this-scene/in-this-scene";
import { PlayPage } from "@/components/gm/scene/components/play-page/play-page";
import { ScenePreview } from "@/components/gm/scene/components/scene-preview/scene-preview";
import { WhatTheySee } from "@/components/gm/scene/components/what-they-see/what-they-see";
import { WhereNext } from "@/components/gm/scene/components/where-next/where-next";
import { useLineSender } from "@/hooks/use-line-sender/use-line-sender";
import { playedAt, scenesAt } from "@/lib/area/area";
import type { RulesEntry } from "@/lib/library/library";
import type { nextUp } from "@/lib/scene-play/scene-play";
import type { LineNames, PrepWorld } from "@/lib/scene-prep/scene-prep";

type AreaPageProps = {
  me: Me;
  /** The place the party is at. */
  place: CodexEntry;
  /** The scene being played, if any: its creatures join a fight started here when it is played here. */
  playing: CodexEntry | null;
  entries: readonly CodexEntry[];
  world: PrepWorld;
  names: LineNames;
  ruleset: Ruleset | null;
  known: readonly RulesEntry[];
  act: (a: ActionInput) => Promise<ActionResult>;
  /** Each adventure's next scene, offered here when it is not one of this place's. */
  offers: ReturnType<typeof nextUp>;
  onOpenCodex: (entryId: string) => void;
  /** Opens this place in PREP; absent for a seat without it. */
  onPrepare?: () => void;
  /** The address: the scene previewed (null: none). */
  previewId: string | null;
  onPreview: (id: string | null) => void;
};

// The place the party is at, with or without a scene: what it reads aloud and its own lines, who and what is always
// there, the scenes that happen there (each begun as before, from its preview) and WHERE NEXT (house decision #248).
export function AreaPage({
  me,
  place,
  playing,
  entries,
  world,
  names,
  ruleset,
  known,
  act,
  offers,
  onOpenCodex,
  onPrepare,
  previewId,
  onPreview,
}: AreaPageProps) {
  const t = useTranslations("area");
  const tCodex = useTranslations("codex.status");
  const canWrite = canInCampaign({ ctx: me, perm: "codex:write" });
  const sender = useLineSender({
    scene: place,
    beside: playing && playedAt({ scene: playing, here: place, entries }) ? playing : null,
    world,
    names,
    act,
    sided: ruleset?.initiative?.strategy === "sides",
    latestBegin: null,
  });
  const previewed = entries.find((e) => e.id === previewId && e.kind === "scene");
  const page = {
    ruleset,
    entries,
    known,
    campaignId: me.campaignId,
    secrets: canInCampaign({ ctx: me, perm: "codex:read_secret" }),
    world,
    names,
    onOpenEntry: onOpenCodex,
  };
  const scenes = scenesAt({ placeId: place.id, entries });
  const others = offers.filter((o) => !scenes.some((s) => s.id === o.scene.id));

  if (previewed)
    return (
      <ScenePreview
        {...page}
        scene={previewed}
        adventure={entries.find((e) => e.id === previewed.parentId) ?? null}
        number={null}
        act={act}
        onBegin={(sceneId) => act({ type: "scene.begin", sceneId })}
        onBack={() => onPreview(null)}
      />
    );
  return (
    <div className="scene-layout">
      <div className="stack" style={{ minWidth: 0, gap: 16 }}>
        {scenes.length + others.length > 0 && (
          <nav className="scene-strip" aria-label={t("scenes")}>
            {scenes.map((s) => (
              <button key={s.id} className="btn" onClick={() => onPreview(s.id)}>
                {s.title}
                <span className="small dim">{tCodex(s.status ?? "planned")}</span>
              </button>
            ))}
            {others.map(({ scene, adventure }) => (
              <button key={scene.id} className="btn" onClick={() => onPreview(scene.id)}>
                {scene.title}
                <span className="small dim">{t("nextIn", { adventure: adventure.title })}</span>
              </button>
            ))}
          </nav>
        )}
        <PlayPage {...page} scene={place} adventure={null} number={null} sender={sender}>
          {canWrite && <WhatTheySee place={place} entries={entries} act={act} />}
        </PlayPage>
        <WhereNext
          sender={sender}
          world={world}
          strip={[]}
          here={canWrite ? place : null}
          act={act}
          onPreview={onPreview}
        />
      </div>
      <InThisScene
        scene={place}
        entries={entries}
        world={world}
        names={names}
        sender={sender}
        act={act}
        canAdd={canWrite}
        canReveal={canInCampaign({ ctx: me, perm: "codex:reveal" })}
        canGive={canWrite && Boolean(ruleset?.items?.give)}
        canFollow={{
          give: canInCampaign({ ctx: me, perm: "character:edit:any" }),
          field: canInCampaign({ ctx: me, perm: "encounter:run" }),
        }}
        onOpenEntry={onOpenCodex}
        onPrepare={onPrepare}
      />
    </div>
  );
}
