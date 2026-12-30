"use client";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import {
  canInCampaign,
  type ActionInput,
  type BookSource,
  type Codex,
  type LiveState,
  type Me,
} from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { AreaBar } from "@/components/gm/scene/components/area-bar/area-bar";
import { AreaPage } from "@/components/gm/scene/components/area-page/area-page";
import { NoScene } from "@/components/gm/scene/components/no-scene/no-scene";
import { PlayScene } from "@/components/gm/scene/components/play-scene/play-scene";
import { Track } from "@/components/gm/track/track";
import type { RequestPage, Send } from "@/hooks/use-table/use-table";
import { areaLayer, arriving, whereabouts } from "@/lib/area/area";
import { SCENE_LAYERS, type SceneLayer } from "@/lib/area/constants";
import type { RulesEntry } from "@/lib/library/library";
import { nextUp, scenePlay } from "@/lib/scene-play/scene-play";
import { lineNames, prepWorld, type Spawnable } from "@/lib/scene-prep/scene-prep";
import type { Spent, SpentInputs } from "@/lib/spends/spends";

type SceneProps = {
  me: Me;
  state: LiveState;
  codex: Codex | null;
  send: Send;
  ruleset: Ruleset | null;
  /** The attached packs' creatures, to place a prepared fight; null when they could not be read. */
  spawnable: Spawnable | null;
  /** The pack entries this seat read, to name a ref. */
  known: readonly RulesEntry[];
  /** What a character sheet needs, for the fight layer. */
  sheet: { ruleset: Ruleset | null; books: readonly BookSource[]; requestPage: RequestPage };
  /** What each spend was last taken with, for the fight layer. */
  spent: SpentInputs;
  onSpent: (spent: Spent) => void;
  /** The address (house decision #111): the layer chosen (none: `areaLayer` picks it) and the scene previewed. */
  address: { layer?: SceneLayer; preview?: string };
  onNav: (patch: { layer?: SceneLayer; preview?: string }) => void;
  /** A name opens the entry in Codex. */
  onOpenCodex: (entryId: string) => void;
  /** Opens PREP, where scenes are added; absent when the seat cannot open it. */
  onOpenPrep?: (id?: string) => void;
};

// AREA: the GM's first tab (house decision #248, SCENE before it). Where the party is, on top; under it the place's page,
// the scene being played, or the tracker as the FIGHT layer. With the party nowhere and nothing playing, each adventure's
// next scene to begin.
export function Scene({
  me,
  state,
  codex,
  send,
  ruleset,
  spawnable,
  known,
  sheet,
  spent,
  onSpent,
  address,
  onNav,
  onOpenCodex,
  onOpenPrep,
}: SceneProps) {
  const t = useTranslations("scene");
  const canFight = canInCampaign({ ctx: me, perm: "encounter:run" });
  const setLayer = (next: SceneLayer) => onNav({ layer: next, preview: undefined });
  const [error, setError] = useState<string | null>(null);
  const [beginning, setBeginning] = useState(false);
  const entries = useMemo(() => codex?.entries ?? [], [codex]);
  const play = useMemo(() => scenePlay(entries), [entries]);
  const offers = useMemo(() => nextUp(entries), [entries]);
  const world = useMemo(() => prepWorld({ state, entries, spawnable, ruleset }), [state, entries, spawnable, ruleset]);
  const names = useMemo(() => lineNames(world), [world]);
  const { here } = whereabouts(codex);
  const layer = areaLayer({
    asked: address.layer,
    fighting: state.encounter !== null,
    canFight,
    playing: play.playing,
    here,
    entries,
  });

  // Sends an action, then the one that follows it (GO TO's scene, begun where the party has just arrived), and shows a
  // refusal of either. Going somewhere opens the place, beginning a scene opens the scene. The answer is the first's.
  const go = async ({ a, then }: { a: ActionInput; then?: ActionInput }) => {
    const first = await arriving({ codex, send })(a);
    const last = first.ok && then ? await send(then, first) : first;
    setError(last.ok ? null : last.error);
    const done = last.ok && then ? then : a;
    if (first.ok && (done.type === "area.enter" || done.type === "area.make"))
      onNav({ layer: "area", preview: undefined });
    if (first.ok && done.type === "scene.begin") onNav({ layer: "scene", preview: undefined });
    // A layer pinned by the lines above would hide the fight just started (house decision #106).
    if (first.ok && done.type === "encounter.start") onNav({ layer: undefined });
    return first;
  };
  const act = (a: ActionInput) => go({ a });

  // BEGIN on a card: `scene.begin`; the begun scene is then the one played, and the page shows it.
  const handleBegin = async (sceneId: string) => {
    setBeginning(true);
    await act({ type: "scene.begin", sceneId });
    setBeginning(false);
  };

  const layers = SCENE_LAYERS.filter((l) =>
    l === "area" ? here !== null || play.playing === null : l === "scene" ? play.playing !== null : canFight,
  );
  return (
    <div className="stack" style={{ gap: 16 }}>
      {layers.length > 1 && (
        <div className="row" role="group" aria-label={t("layers.label")}>
          {layers.map((l) => (
            <button key={l} className="btn" aria-pressed={layer === l} onClick={() => setLayer(l)}>
              {t(`layers.${l}`)}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {layer !== "fight" && (
        <AreaBar
          codex={codex}
          ruleset={ruleset}
          canMove={canInCampaign({ ctx: me, perm: "codex:write" })}
          canReveal={canInCampaign({ ctx: me, perm: "codex:reveal" })}
          go={go}
          onOpenEntry={onOpenCodex}
        />
      )}
      {layer === "fight" ? (
        <Track me={me} state={state} send={send} sheet={sheet} entries={entries} spent={spent} onSpent={onSpent} />
      ) : layer === "scene" && play.playing ? (
        <PlayScene
          me={me}
          play={play}
          scene={play.playing}
          entries={entries}
          world={world}
          names={names}
          ruleset={ruleset}
          known={known}
          act={act}
          latestBegin={codex?.latestBegin ?? null}
          here={here}
          onOpenCodex={onOpenCodex}
          previewId={address.preview ?? null}
          onPreview={(id) => onNav({ preview: id ?? undefined })}
        />
      ) : here ? (
        <AreaPage
          key={here.id}
          me={me}
          place={here}
          playing={play.playing}
          entries={entries}
          world={world}
          names={names}
          ruleset={ruleset}
          known={known}
          act={act}
          offers={play.playing ? [] : offers}
          onPrepare={onOpenPrep && (() => onOpenPrep(here.id))}
          onOpenCodex={onOpenCodex}
          previewId={address.preview ?? null}
          onPreview={(id) => onNav({ preview: id ?? undefined })}
        />
      ) : (
        <NoScene
          offers={offers}
          canFight={canFight}
          busy={beginning}
          onBegin={(scene) => handleBegin(scene.id)}
          onFight={() => setLayer("fight")}
          onOpenPrep={onOpenPrep && (() => onOpenPrep())}
        />
      )}
    </div>
  );
}
