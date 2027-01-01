"use client";
import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { SceneEditor } from "@/components/gm/prep/components/scene-editor/scene-editor";
import type { SceneSection } from "@/components/gm/prep/constants";
import { PageHead } from "@/components/gm/prep/components/scene-page/components/page-head/page-head";
import { PrepGroup } from "@/components/gm/prep/components/scene-page/components/prep-group/prep-group";
import { EntryFields } from "@/components/ui/entry-fields/entry-fields";
import { MentionText } from "@/components/ui/mention-text/mention-text";
import { useSummaryWords } from "@/hooks/use-summary-words/use-summary-words";
import { AROUND, scenesAt, waysOn } from "@/lib/area/area";
import { declaredFields, shownFields } from "@/lib/entry-fields/entry-fields";
import type { RulesEntry } from "@/lib/library/library";
import { groupLinks } from "@/lib/prep/prep";
import { lineSummary, PREP_ORDER, type LineNames, type PrepWorld } from "@/lib/scene-prep/scene-prep";
import { testWords } from "@/lib/test-inputs/test-inputs";

type ScenePageProps = {
  /** The scene, or the place (house decision #248), the page is of. */
  scene: CodexEntry;
  /** The scenes of its adventure, itself among them; none for a place. */
  siblings: readonly CodexEntry[];
  entries: readonly CodexEntry[];
  ruleset: Ruleset | null;
  world: PrepWorld;
  names: LineNames;
  testIds: readonly string[];
  canSecrets: boolean;
  campaignId: string;
  known: readonly RulesEntry[];
  /** Where the party is; null when nowhere yet. */
  here: CodexEntry | null;
  act: (a: ActionInput) => Promise<ActionResult>;
  /** Calls a planned Test; absent for a seat that may not. */
  onCall?: (testId: string) => void;
  onOpenCodex: (entryId: string) => void;
  /** Flips to another scene of the adventure, or to a scene or place this one names. */
  onFlip: (sceneId: string) => void;
  /** Back to the board, also once the entry is deleted. */
  onBoard: () => void;
  /** BEGIN or GO TO went through. */
  onPlay: () => void;
};

/** A part of the page: how it reads, or null while it holds nothing. */
type Part = { key: SceneSection; title: string; read: ReactNode | null };

// A scene as a page (house decisions #107, #255): what is read on the left, who and what it holds and where it leads on
// the right, a pencil on each part that opens only that part's editor. A part that holds nothing is a word on the ADD
// line until it is opened. A place has no scenes beside it, no status and no planned Tests; it lists the scenes that
// happen there and the ways on its spot in the tree gives. The editor does the saving; nothing here writes by itself.
export function ScenePage({
  scene,
  siblings,
  entries,
  ruleset,
  world,
  names,
  testIds,
  canSecrets,
  campaignId,
  known,
  here,
  act,
  onCall,
  onOpenCodex,
  onFlip,
  onBoard,
  onPlay,
}: ScenePageProps) {
  const t = useTranslations("prep.page");
  const tPrep = useTranslations("prep");
  const tCodex = useTranslations("codex");
  const tWay = useTranslations("area.goToSheet.around");
  const tScene = useTranslations("scene");
  const tSee = useTranslations("area.see");
  const words = useSummaryWords();
  const [editing, setEditing] = useState<SceneSection | null>(null);
  const groups = groupLinks({ entry: scene, entries });
  const prep = scene.prep;
  const isPlace = scene.kind === "location";
  const scenes = isPlace ? scenesAt({ placeId: scene.id, entries }) : [];
  // The place around it is in the path already.
  const ways = (isPlace ? waysOn({ entries, here: scene, exits: prep?.exits ?? [] }) : []).filter(
    (w) => w.why !== "out",
  );
  const notes = canSecrets && scene.gmNotes !== "";

  // A name that opens its own page: here for a scene or a place, else in CODEX.
  const name = (e: CodexEntry, onOpen: (id: string) => void) => (
    <button key={e.id} className="mention" onClick={() => onOpen(e.id)}>
      {e.title}
    </button>
  );

  const left: Part[] = [
    {
      key: "fields",
      title: t("fields"),
      read: shownFields({ ruleset, entry: scene }).length > 0 && (
        <EntryFields
          ruleset={ruleset}
          entry={scene}
          campaignId={campaignId}
          known={known}
          entries={entries}
          onOpenEntry={onOpenCodex}
          campaign={world.state.campaign.fields}
        />
      ),
    },
    {
      key: "text",
      title: t("text"),
      read: (scene.body !== "" || notes) && (
        <>
          {scene.body !== "" && (
            <section className="read-aloud">
              <h3>{isPlace ? tSee("title") : tScene("readAloud")}</h3>
              <p className="scene-body">
                <MentionText body={scene.body} entries={entries} onOpen={onOpenCodex} />
              </p>
            </section>
          )}
          {notes && (
            <section className="prep-notes">
              <h3 className="act-label">{tScene("gmNotes")}</h3>
              <p>
                <MentionText body={scene.gmNotes} entries={entries} onOpen={onOpenCodex} />
              </p>
            </section>
          )}
        </>
      ),
    },
  ];
  const right: Part[] = [
    {
      key: "links",
      title: tPrep("links"),
      read:
        groups.length > 0 &&
        groups.map((g) => (
          <PrepGroup key={g.kind} label={tCodex(`kind.${g.kind}`)}>
            <p className="names">{g.entries.map((e) => name(e, e.kind === "location" ? onFlip : onOpenCodex))}</p>
          </PrepGroup>
        )),
    },
    {
      key: "lines",
      title: tPrep("lines"),
      read:
        prep !== null &&
        PREP_ORDER.some((k) => prep[k].length > 0) &&
        PREP_ORDER.filter((k) => prep[k].length > 0).map((k) => (
          <PrepGroup key={k} label={tPrep(`kind.${k}`)}>
            <ul>
              {prep[k].map((line) => (
                <li key={line.id}>{lineSummary({ kind: k, line, names, t: words })}</li>
              ))}
            </ul>
          </PrepGroup>
        )),
    },
    {
      key: "tests",
      title: tPrep("plannedTests"),
      read: scene.plannedTests.length > 0 && (
        <PrepGroup label={tPrep("plannedTests")}>
          <ul>
            {scene.plannedTests.map((id) => (
              <li key={id}>{testWords(names.test(id) ?? { id }).test}</li>
            ))}
          </ul>
        </PrepGroup>
      ),
    },
  ];
  const offered = (p: Part) =>
    p.key === "fields"
      ? declaredFields({ ruleset, kind: scene.kind }).length > 0
      : p.key === "tests"
        ? !isPlace || scene.plannedTests.length > 0
        : true;
  const empty = [...left, ...right].filter((p) => offered(p) && !p.read && editing !== p.key);

  // One part: what it holds with its pencil, or its editor while the pencil is down.
  const draw = ({ key, title, read }: Part) =>
    (read || editing === key) && (
      <section key={key} className="scene-part" aria-label={title}>
        {editing === key ? (
          <div className="stack">
            <h3 className="act-label">{title}</h3>
            <SceneEditor
              part={key}
              scene={scene}
              entries={entries}
              testIds={testIds}
              canSecrets={canSecrets}
              world={world}
              names={names}
              ruleset={ruleset}
              campaignId={campaignId}
              known={known}
              act={act}
              onCall={onCall}
              onOpenCodex={onOpenCodex}
              onSaved={() => setEditing(null)}
            />
          </div>
        ) : (
          <div>{read}</div>
        )}
        <button
          className="act"
          aria-label={t(editing === key ? "closeEdit" : "edit", { part: title })}
          onClick={() => setEditing(editing === key ? null : key)}
        >
          {editing === key ? t("close") : "✎"}
        </button>
      </section>
    );

  return (
    <div className="prep-page">
      <PageHead
        scene={scene}
        siblings={siblings}
        entries={entries}
        ruleset={ruleset}
        secrets={canSecrets}
        world={world}
        campaignId={campaignId}
        here={here}
        act={act}
        onBoard={onBoard}
        onFlip={onFlip}
        onOpenCodex={onOpenCodex}
        onPlay={onPlay}
        onEdit={setEditing}
      />
      {empty.length > 0 && (
        <div className="prep-add" role="group" aria-label={t("add")}>
          <span className="small dim">{t("add")}</span>
          {empty.map((p) => (
            <button
              key={p.key}
              className="act"
              aria-label={t("edit", { part: p.title })}
              onClick={() => setEditing(p.key)}
            >
              {p.title}
            </button>
          ))}
        </div>
      )}
      <div className="prep-columns">
        <div>{left.map(draw)}</div>
        <div>
          {right.map(draw)}
          {scenes.length > 0 && (
            <PrepGroup label={t("scenesHere")}>
              <p className="names">{scenes.map((s) => name(s, onFlip))}</p>
            </PrepGroup>
          )}
          {AROUND.map((why) => {
            const there = ways.filter((w) => w.why === why);
            return (
              there.length > 0 && (
                <PrepGroup key={why} label={tWay(why)}>
                  <p className="names">{there.map((w) => name(w.place, onFlip))}</p>
                </PrepGroup>
              )
            );
          })}
        </div>
      </div>
    </div>
  );
}
