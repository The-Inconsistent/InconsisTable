"use client";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import {
  canInCampaign,
  type ActionInput,
  type Codex,
  type CodexEntry,
  type LiveState,
  type Me,
} from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { PackAdder } from "@/components/gm/codex/components/pack-adder/pack-adder";
import { ImportAdventure } from "@/components/gm/prep/components/import-adventure/import-adventure";
import { NewEntry } from "@/components/gm/prep/components/new-entry/new-entry";
import { PlaceBoard } from "@/components/gm/prep/components/place-board/place-board";
import { SceneBoard } from "@/components/gm/prep/components/scene-board/scene-board";
import { SceneMap } from "@/components/gm/prep/components/scene-map/scene-map";
import { ScenePage } from "@/components/gm/prep/components/scene-page/scene-page";
import { StepButtons } from "@/components/gm/prep/components/step-buttons/step-buttons";
import { PrintRunSheet } from "@/components/print/print-run-sheet/print-run-sheet";
import type { Send } from "@/hooks/use-table/use-table";
import { whereabouts } from "@/lib/area/area";
import { entryPath, treeRows } from "@/lib/codex/codex";
import { fromKinds } from "@/lib/entry-fields/entry-fields";
import type { RulesEntry } from "@/lib/library/library";
import { drawnPlaces, holdsPrep, prepTree, stepIndex } from "@/lib/prep/prep";
import { lineNames, prepWorld, type Spawnable } from "@/lib/scene-prep/scene-prep";

type PrepProps = {
  me: Me;
  state: LiveState;
  codex: Codex | null;
  send: Send;
  /** The pinned ruleset, for the kinds of line a scene offers. */
  ruleset: Ruleset | null;
  /** The attached packs' creatures; null when the page could not read them (no roster line is called broken). */
  spawnable: Spawnable | null;
  /** CALL on a planned Test: switches to TESTS with that Test selected. */
  /** Calls a planned Test; absent for a seat that may not. */
  onCall?: (testId: string) => void;
  /** "Open in CODEX" on a linked entry. */
  onOpenCodex: (entryId: string) => void;
  /** Pack entries this seat already read, to name a picked ref in a scene's fields. */
  known: readonly RulesEntry[];
  /** A scene was begun, or the party went to a place: the shell goes to the AREA tab. */
  onPlay: () => void;
  /** The address (house decision #111): the scene or place whose page is open. */
  openId: string | null;
  /** Moves the address; opening a scene is one step of the browser's history. */
  onNav: (patch: { scene?: string }) => void;
};

/** REORDER of the scenes outside any adventure; an adventure's goes by its id. */
const LOOSE = "loose";

// PREP: each adventure as the places it can happen in with their scenes beside them, and the scenes that follow the party
// (house decisions #250, #255), then the other places (#248). A scene or a place opens as a page of its own in the
// board's place. It is played on the AREA tab; revealing stays there and in CODEX.
export function Prep({
  me,
  state,
  codex,
  send,
  ruleset,
  spawnable,
  onCall,
  onOpenCodex,
  known,
  onPlay,
  openId,
  onNav,
}: PrepProps) {
  const t = useTranslations("prep");
  // A scene chosen to work on: the address carries it, and its page takes the board's place.
  const handleFlip = (scene: string) => onNav({ scene });
  // BACK TO THE BOARD, and a deleted scene.
  const handleBoard = () => onNav({ scene: undefined });
  // The adventure (or LOOSE) whose scenes are being reordered.
  const [reordering, setReordering] = useState<string | null>(null);
  // The adventure a scene is being made for from a pack entry (house decision #97).
  const [packFor, setPackFor] = useState<string | null>(null);
  const sceneKinds = useMemo(() => fromKinds(ruleset).filter((k) => k.kind === "scene"), [ruleset]);
  const [error, setError] = useState<string | null>(null);
  const entries = useMemo(() => codex?.entries ?? [], [codex]);
  const tree = useMemo(() => prepTree(entries), [entries]);
  const titles = useMemo(() => new Map(entries.map((e) => [e.id, e.title])), [entries]);
  const opened = entries.find((e) => e.id === openId && holdsPrep(e)) ?? null;
  const { here } = whereabouts(codex);
  // The scenes beside the open one: its adventure's, else the loose ones.
  const siblings =
    opened?.kind === "scene"
      ? (tree.adventures.find((a) => a.scenes.some((s) => s.id === opened.id))?.scenes ?? tree.loose)
      : [];
  const secrets = canInCampaign({ ctx: me, perm: "codex:read_secret" });
  const world = useMemo(() => prepWorld({ state, entries, spawnable, ruleset }), [state, entries, spawnable, ruleset]);
  const names = useMemo(() => lineNames(world), [world]);

  // Sends an action and shows its refusal, if any.
  const act = async (a: ActionInput) => {
    const r = await send(a);
    setError(r.ok ? null : r.error);
    return r;
  };

  // NEW ADVENTURE.
  const handleNewAdventure = async ({ title }: { title: string }) =>
    (await act({ type: "codex.save", kind: "adventure", title })).ok;

  // NEW SCENE under an adventure: creates it, puts it last in that adventure and at its place, if any, and opens it.
  const handleNewScene =
    ({ adventure, scenes }: (typeof tree.adventures)[number]) =>
    async ({ title, data }: { title: string; data: FormData }) => {
      const at = String(data.get("at") ?? "");
      const made = await act({ type: "codex.save", kind: "scene", title });
      if (!made.ok || !made.id) return false;
      const moved = await act({
        type: "codex.move",
        id: made.id,
        parentId: adventure.id,
        position: scenes.length,
      });
      // Made but not placed: the field closes, since a second CREATE would make it twice, and the refusal stays shown.
      if (!moved.ok) return true;
      if (at && !(await act({ type: "codex.link", id: made.id, targetId: at })).ok) return true;
      handleFlip(made.id);
      return true;
    };

  // UP / DOWN: one step among the siblings; the server renumbers them.
  const handleStep = async ({ siblings, id, step }: { siblings: readonly CodexEntry[]; id: string; step: -1 | 1 }) => {
    const to = stepIndex({ siblings, id, step });
    if (to === null) return;
    const parent = siblings.find((s) => s.id === id)?.parentId ?? null;
    await act({ type: "codex.move", id, parentId: parent, position: to });
  };

  const places = treeRows(entries.filter((e) => e.kind === "location")).map((r) => r.entry);
  const adventureList = tree.adventures.map((a) => a.adventure);
  // Being reordered, an adventure lists its scenes only, so its places are among the others.
  const mapped = [
    ...tree.adventures.filter((a) => a.adventure.id !== reordering).flatMap((a) => a.scenes),
    ...(reordering === LOOSE ? [] : tree.loose),
  ];
  const board = (id: string, scenes: readonly CodexEntry[]) => {
    const props = { scenes, entries, titles, ruleset, secrets, onOpen: handleFlip };
    return reordering === id ? (
      <SceneBoard {...props} onStep={handleStep} />
    ) : (
      <SceneMap {...props} hereId={here?.id ?? null} />
    );
  };
  const reorder = (id: string) => (
    <button
      className="act"
      aria-pressed={reordering === id}
      onClick={() => setReordering(reordering === id ? null : id)}
    >
      {t(reordering === id ? "reorderDone" : "reorder")}
    </button>
  );

  const problem = error && (
    <p className="error" role="alert">
      {error}
    </p>
  );
  if (opened)
    return (
      <div className="stack">
        {problem}
        <ScenePage
          key={opened.id}
          scene={opened}
          siblings={siblings}
          entries={entries}
          ruleset={ruleset}
          world={world}
          names={names}
          testIds={state.testDefs.map((d) => d.id)}
          canSecrets={secrets}
          campaignId={me.campaignId}
          known={known}
          here={here}
          act={act}
          onCall={onCall}
          onOpenCodex={onOpenCodex}
          onFlip={handleFlip}
          onBoard={handleBoard}
          onPlay={onPlay}
        />
      </div>
    );
  return (
    <div className="prep-board">
      {problem}
      {tree.adventures.length === 0 && tree.loose.length === 0 && <p className="dim">{t("empty")}</p>}
      {tree.adventures.map(({ adventure, scenes }) => (
        <section key={adventure.id} className="stack" aria-label={adventure.title}>
          <div className="row between">
            <h2 className="head">{adventure.title}</h2>
            <span className="row">
              {reordering === adventure.id && (
                <StepButtons siblings={adventureList} entry={adventure} onStep={handleStep} />
              )}
              {(scenes.length > 1 || adventureList.length > 1) && reorder(adventure.id)}
              <PrintRunSheet adventure={adventure} scenes={scenes} world={world} gm={secrets} />
            </span>
          </div>
          {scenes.length === 0 ? <p className="dim">{t("noScenes")}</p> : board(adventure.id, scenes)}
          {packFor === adventure.id ? (
            <PackAdder
              kinds={sceneKinds}
              parentId={adventure.id}
              campaignId={me.campaignId}
              ruleset={ruleset}
              act={act}
              onMade={(ids) => ids[0] && handleFlip(ids[0])}
              onClose={() => setPackFor(null)}
            />
          ) : (
            <div className="row">
              <NewEntry
                id="prep-new-scene"
                label={t("newScene")}
                field={t("sceneTitle")}
                onMake={handleNewScene({ adventure, scenes })}
              >
                {places.length > 0 && (
                  <select id="prep-new-scene-at" name="at" aria-label={t("sceneAt")}>
                    <option value="">{t("follows")}</option>
                    {places.map((p) => (
                      <option key={p.id} value={p.id}>
                        {[...entryPath({ entries, entry: p }), p].map((e) => e.title).join(" › ")}
                      </option>
                    ))}
                  </select>
                )}
              </NewEntry>
              {sceneKinds.length > 0 && (
                <button className="act" onClick={() => setPackFor(adventure.id)}>
                  <span aria-hidden="true">+</span> {t("sceneFromPack")}
                </button>
              )}
            </div>
          )}
        </section>
      ))}
      {tree.loose.length > 0 && (
        <section className="stack" aria-label={t("loose")}>
          <div className="row between">
            <h2 className="head">{t("loose")}</h2>
            {tree.loose.length > 1 && reorder(LOOSE)}
          </div>
          {board(LOOSE, tree.loose)}
        </section>
      )}
      <PlaceBoard
        entries={entries}
        drawn={drawnPlaces({ scenes: mapped, entries })}
        hereId={here?.id ?? null}
        ruleset={ruleset}
        secrets={secrets}
        act={act}
        onOpen={handleFlip}
      />
      <div className="prep-foot">
        <NewEntry
          id="prep-new-adventure"
          label={t("newAdventure")}
          field={t("adventureTitle")}
          onMake={handleNewAdventure}
        />
        {canInCampaign({ ctx: me, perm: "codex:write" }) && (
          <ImportAdventure campaignId={me.campaignId} entries={entries} actors={state.actors} send={send} />
        )}
      </div>
    </div>
  );
}
