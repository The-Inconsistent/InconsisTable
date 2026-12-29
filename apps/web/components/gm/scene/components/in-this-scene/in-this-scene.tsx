"use client";
import { useTranslations } from "next-intl";

import type { ActionInput, CodexEntry } from "@inconsistable/core-schema";

import { EntryFollow } from "@/components/gm/codex/components/entry-follow/entry-follow";
import { ItemGive } from "@/components/gm/codex/components/item-give/item-give";
import { FightButton } from "@/components/gm/prep/components/scene-run/components/fight-button/fight-button";
import { RevealSwitch } from "@/components/ui/reveal-switch/reveal-switch";
import { ShowButton } from "@/components/gm/codex/components/show-button/show-button";
import type { LineSender } from "@/hooks/use-line-sender/use-line-sender";
import type { PrepWorld } from "@/lib/scene-prep/scene-prep";
import { sceneCast } from "@/lib/scene-play/scene-play";

type InThisSceneProps = {
  scene: CodexEntry;
  entries: readonly CodexEntry[];
  world: PrepWorld;
  sender: LineSender;
  act: (a: ActionInput) => Promise<{ ok: boolean }>;
  /** The seat holds `codex:reveal`: the SHOW / SEAL switch is drawn only then. */
  canReveal: boolean;
  /** The seat can give items (`codex:write`) and the ruleset allows it. */
  canGive: boolean;
  /** A follower's GIVE and TAKE BACK (`character:edit:any`) and ADD TO FIGHT (`encounter:run`), house decision #231. */
  canFollow: { give: boolean; field: boolean };
  /** A name opens the entry in Codex (the peek is the codex layer's, P105). */
  onOpenEntry: (entryId: string) => void;
  /** A place: opens it in PREP, to add who and what is there. */
  onPrepare?: () => void;
  /** A preview shows the cast as names only. */
  readOnly?: boolean;
};

// IN THIS SCENE, or HERE NOW for a place: everything it links, by kind, each with a one-tap SHOW / SEAL switch, GIVE on an item, then the
// prepared fight with START THE FIGHT.
export function InThisScene({
  scene,
  entries,
  world,
  sender,
  act,
  canReveal,
  canGive,
  canFollow,
  onOpenEntry,
  onPrepare,
  readOnly = false,
}: InThisSceneProps) {
  const t = useTranslations("scene.inScene");
  const tCodex = useTranslations("codex");
  // A place's panel starts with the place itself: whether the party sees it is changed here.
  const isPlace = scene.kind === "location";
  const cast = [
    ...(isPlace ? [{ kind: "location" as const, entries: [{ entry: scene }] }] : []),
    ...sceneCast({ scene, entries }),
  ];
  const characters = world.state.actors.filter((a) => a.kind === "pc");
  const creatures = sender.prep.roster.reduce((sum, l) => sum + l.count, 0);
  return (
    <aside className="card stack scene-side" aria-label={t(isPlace ? "titleArea" : "title")} style={{ minWidth: 0 }}>
      <div className="row between">
        <h2 className="head">{t(isPlace ? "titleArea" : "title")}</h2>
        {onPrepare && (
          <button className="btn sm" onClick={onPrepare}>
            {t("prepare")}
          </button>
        )}
      </div>
      {scene.links.length === 0 && <p className="dim">{t(isPlace ? "emptyArea" : "empty")}</p>}
      {cast.map(({ kind, entries: linked }) => (
        <section key={kind} className="stack" data-kind={kind}>
          <h3 className="w-label">{tCodex(`kind.${kind}`)}</h3>
          <ul className="list">
            {linked.map(({ entry }) => (
              <li key={entry.id} className="stack" style={{ gap: 6 }}>
                <span className="row between" style={{ flexWrap: "wrap" }}>
                  <button
                    className="btn"
                    aria-label={t("open", { name: entry.title })}
                    onClick={() => onOpenEntry(entry.id)}
                    style={{ textAlign: "left", overflowWrap: "anywhere" }}
                  >
                    {entry.title}
                  </button>
                  {canReveal && !readOnly && (
                    <span className="row" style={{ gap: 8 }}>
                      <RevealSwitch entry={entry} act={act} />
                      <ShowButton entry={entry} characters={characters} act={act} />
                    </span>
                  )}
                </span>
                {kind === "item" && canGive && !readOnly && (
                  <ItemGive entry={entry} characters={characters} act={act} />
                )}
                {!readOnly && (
                  <EntryFollow entry={entry} ruleset={world.ruleset} state={world.state} act={act} can={canFollow} />
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section className="stack" data-kind="roster">
        <h3 className="w-label">{t("fight")}</h3>
        <p>{t("creatures", { count: creatures })}</p>
        {creatures > 0 && !readOnly && <FightButton sender={sender} world={world} />}
      </section>
    </aside>
  );
}
