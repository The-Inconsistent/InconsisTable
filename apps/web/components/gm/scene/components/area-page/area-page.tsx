"use client";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import {
  canInCampaign,
  type ActionInput,
  type ActionResult,
  type CodexEntry,
  type LatestBegin,
  type Me,
} from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { HereFight } from "@/components/gm/scene/components/here-fight/here-fight";
import { HereNow } from "@/components/gm/scene/components/here-now/here-now";
import { Moments } from "@/components/gm/scene/components/moments/moments";
import { PlayPage } from "@/components/gm/scene/components/play-page/play-page";
import { ScenePreview } from "@/components/gm/scene/components/scene-preview/scene-preview";
import { WhatTheySee } from "@/components/gm/scene/components/what-they-see/what-they-see";
import { WhereNext } from "@/components/gm/scene/components/where-next/where-next";
import { useLineSender } from "@/hooks/use-line-sender/use-line-sender";
import type { RulesEntry } from "@/lib/library/library";
import type { LineNames, PrepWorld } from "@/lib/scene-prep/scene-prep";

type AreaPageProps = {
  me: Me;
  /** What the page is of: the scene being played, else the place the party is at. */
  main: CodexEntry;
  /** The place the party is at; null when nowhere yet. */
  place: CodexEntry | null;
  entries: readonly CodexEntry[];
  world: PrepWorld;
  names: LineNames;
  ruleset: Ruleset | null;
  known: readonly RulesEntry[];
  act: (a: ActionInput) => Promise<ActionResult>;
  latestBegin: LatestBegin | null;
  onOpenCodex: (entryId: string) => void;
  /** Opens the place in PREP; absent for a seat without it. */
  onPrepare?: () => void;
  /** The scene read ahead (null: none), and a move of it, one step of the browser's history. */
  previewed: CodexEntry | null;
  onPreview: (id: string | null) => void;
  /** HERE NOW is open; its button is on the line over the page. */
  hereOpen: boolean;
  onHereClose: () => void;
  /** GO TO, which ends WHERE NEXT. */
  goTo?: ReactNode;
};

// One page for what is happening here (house decisions #248, #250): the scenes to pick from, the one being played,
// the fight waiting here, then the place with what is always there, and WHERE NEXT with the exits of both. HERE NOW opens
// beside them.
export function AreaPage({
  me,
  main,
  place,
  entries,
  world,
  names,
  ruleset,
  known,
  act,
  latestBegin,
  onOpenCodex,
  onPrepare,
  previewed,
  onPreview,
  hereOpen,
  onHereClose,
  goTo,
}: AreaPageProps) {
  const t = useTranslations("area");
  const canWrite = canInCampaign({ ctx: me, perm: "codex:write" });
  const playing = main.kind === "scene" ? main : null;
  const send = { world, names, act, sided: ruleset?.initiative?.strategy === "sides", latestBegin };
  const sender = useLineSender({ ...send, scene: main, beside: playing && place });
  const placeSender = useLineSender({ ...send, scene: place ?? main });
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

  const fight = (
    <HereFight
      place={place}
      playing={playing}
      world={world}
      names={names}
      sender={sender}
      act={act}
      canEdit={canWrite}
    />
  );

  return (
    <div className="stack" style={{ gap: 16 }}>
      <Moments
        entries={entries}
        here={place}
        playing={playing}
        previewId={previewed?.id ?? null}
        onPreview={onPreview}
        act={act}
      />
      {previewed ? (
        <ScenePreview {...page} scene={previewed} here={place} act={act} onBack={() => onPreview(null)} />
      ) : (
        <div className="scene-layout">
          <div className="stack" style={{ minWidth: 0, gap: 16 }}>
            {playing && <PlayPage {...page} scene={playing} sender={sender} />}
            {playing && fight}
            {place && (
              <PlayPage
                {...page}
                scene={place}
                label={playing ? t("always") : undefined}
                sender={playing ? placeSender : sender}
              >
                {canWrite && <WhatTheySee key={place.id} place={place} entries={entries} act={act} />}
              </PlayPage>
            )}
            {!playing && fight}
          </div>
          {hereOpen && (
            <HereNow
              place={place}
              playing={playing}
              entries={entries}
              world={world}
              act={act}
              canAdd={canWrite}
              canReveal={canInCampaign({ ctx: me, perm: "codex:reveal" })}
              onOpenEntry={onOpenCodex}
              onPrepare={onPrepare}
              onClose={onHereClose}
            />
          )}
        </div>
      )}
      {/* Reading a scene ahead sends nothing, its exits included; GO TO still leads anywhere. */}
      <WhereNext
        senders={previewed ? [] : playing && place ? [sender, placeSender] : [sender]}
        world={world}
        here={canWrite && !previewed ? place : null}
        act={act}
      >
        {goTo}
      </WhereNext>
    </div>
  );
}
