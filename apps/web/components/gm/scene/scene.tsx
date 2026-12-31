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
import { GoToButton } from "@/components/gm/scene/components/go-to/go-to-button";
import { NoScene } from "@/components/gm/scene/components/no-scene/no-scene";
import { WhereNext } from "@/components/gm/scene/components/where-next/where-next";
import { Track } from "@/components/gm/track/track";
import type { RequestPage, Send } from "@/hooks/use-table/use-table";
import { areaLayer, lacksTurnOrder, whereabouts } from "@/lib/area/area";
import { SCENE_LAYERS, type SceneLayer } from "@/lib/area/constants";
import type { RulesEntry } from "@/lib/library/library";
import { hereCast, playingScene } from "@/lib/scene-play/scene-play";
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

// AREA: the GM's first tab (house decision #248, SCENE before it). Where the party is, on top; under it one page of the
// place and the scene being played (#250), or the tracker as the FIGHT layer, whose switch is drawn only while there is a
// fight or one is set up. With the party nowhere and nothing playing, every scene that can be begun.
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
  const tHere = useTranslations("scene.inScene");
  const canFight = canInCampaign({ ctx: me, perm: "encounter:run" });
  const canMove = canInCampaign({ ctx: me, perm: "codex:write" });
  const setLayer = (next: SceneLayer) => onNav({ layer: next, preview: undefined });
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState<string | null>(null);
  // HERE NOW stays as the GM left it while the party moves on.
  const [hereOpen, setHereOpen] = useState(false);
  const entries = useMemo(() => codex?.entries ?? [], [codex]);
  const playing = useMemo(() => playingScene(entries), [entries]);
  const world = useMemo(() => prepWorld({ state, entries, spawnable, ruleset }), [state, entries, spawnable, ruleset]);
  const names = useMemo(() => lineNames(world), [world]);
  const { here } = whereabouts(codex);
  const main = playing ?? here;
  const previewed = entries.find((e) => e.id === address.preview && e.kind === "scene" && e.id !== playing?.id) ?? null;
  const { others } = hereCast({ place: here, playing, entries });
  // A fight waiting here has its own START THE FIGHT on the page.
  const prepared = [here, playing].some((e) => (e?.prep?.roster.length ?? 0) > 0);
  const layer = areaLayer({
    asked: address.layer,
    fighting: state.encounter !== null,
    canFight,
  });

  // Sends an action and shows its refusal. Going somewhere, or beginning a scene, opens what is happening there.
  const act = async (a: ActionInput) => {
    const r = await send(a);
    setError(r.ok ? null : r.error);
    if (r.ok && ["area.enter", "area.make", "scene.begin"].includes(a.type)) {
      setFinished(null);
      onNav({ layer: "area", preview: undefined });
    }
    if (r.ok && a.type === "area.undoEnter") setFinished(null);
    if (r.ok && a.type === "codex.save" && a.status === "done") setFinished(a.id ?? null);
    // A layer pinned by the lines above would hide the fight just started (house decision #106).
    if (r.ok && a.type === "encounter.start") onNav({ layer: undefined });
    return r;
  };

  // FINISHED is taken back from the line that says so, until the GM goes on.
  const over = playing ? undefined : entries.find((e) => e.id === finished && e.status === "done");

  const goTo = canMove && (
    <GoToButton
      codex={codex}
      ruleset={ruleset}
      canReveal={canInCampaign({ ctx: me, perm: "codex:reveal" })}
      act={act}
    />
  );

  // The two layers of the page, while there is a fight, one is set up, or the last game's scores can still be corrected.
  const layers = canFight && (layer === "fight" || state.encounter !== null || state.games.length > 0) && (
    <div className="row" role="group" aria-label={t("layers.label")}>
      {SCENE_LAYERS.map((l) => (
        <button key={l} className="btn" aria-pressed={layer === l} onClick={() => setLayer(l)}>
          {t(`layers.${l}`)}
        </button>
      ))}
    </div>
  );
  // START A FIGHT nobody prepared: it starts at once and its page opens, empty; with no session, or in a game without a
  // turn order, the page says so.
  const handleFight = () => {
    if (state.session && !state.encounter && !lacksTurnOrder(ruleset)) void act({ type: "encounter.start" });
    else setLayer("fight");
  };

  return (
    <div className="stack" style={{ gap: 16 }}>
      {layer !== "fight" && layers}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {layer !== "fight" && (
        <AreaBar codex={codex} canMove={canMove} act={act} onOpenEntry={onOpenCodex}>
          {main && !previewed && canFight && !state.encounter && !prepared && (
            <button className="act" onClick={handleFight}>
              {tHere("startFight")}
            </button>
          )}
          {main && !previewed && (
            <button className="act" aria-expanded={hereOpen} onClick={() => setHereOpen(!hereOpen)}>
              {tHere("button", { title: tHere(here ? "titleArea" : "title"), count: others })}
            </button>
          )}
        </AreaBar>
      )}
      {layer !== "fight" && over && (
        <p className="row" role="status">
          {t("finished", { title: over.title })}
          <button
            className="act"
            onClick={() => act({ type: "codex.save", id: over.id, kind: "scene", status: "active" })}
          >
            {t("finishedBack")}
          </button>
        </p>
      )}
      {layer === "fight" ? (
        <Track
          me={me}
          state={state}
          send={send}
          sheet={sheet}
          entries={entries}
          spent={spent}
          onSpent={onSpent}
          lead={layers}
        />
      ) : main ? (
        <AreaPage
          key={here?.id}
          me={me}
          main={main}
          place={here}
          entries={entries}
          world={world}
          names={names}
          ruleset={ruleset}
          known={known}
          act={act}
          latestBegin={codex?.latestBegin ?? null}
          onPrepare={onOpenPrep && here ? () => onOpenPrep(here.id) : undefined}
          onOpenCodex={onOpenCodex}
          previewed={previewed}
          onPreview={(id) => onNav({ preview: id ?? undefined })}
          hereOpen={hereOpen}
          onHereClose={() => setHereOpen(false)}
          goTo={goTo}
        />
      ) : (
        <>
          <NoScene
            entries={entries}
            act={act}
            canFight={canFight}
            onFight={handleFight}
            onOpenPrep={onOpenPrep && (() => onOpenPrep())}
          />
          <WhereNext senders={[]} world={world} here={null} act={act}>
            {goTo}
          </WhereNext>
        </>
      )}
    </div>
  );
}
