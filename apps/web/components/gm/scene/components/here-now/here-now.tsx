"use client";
import { useTranslations } from "next-intl";
import { Fragment } from "react";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";

import { EntryFollow } from "@/components/gm/codex/components/entry-follow/entry-follow";
import { ItemGive } from "@/components/gm/codex/components/item-give/item-give";
import { FightButton } from "@/components/gm/prep/components/scene-run/components/fight-button/fight-button";
import { AddHere } from "@/components/gm/scene/components/add-here/add-here";
import { CreatureLines } from "@/components/gm/scene/components/creature-lines/creature-lines";
import { RevealSwitch } from "@/components/ui/reveal-switch/reveal-switch";
import { ShowButton } from "@/components/gm/codex/components/show-button/show-button";
import type { LineSender } from "@/hooks/use-line-sender/use-line-sender";
import { otherPlaces } from "@/lib/area/area";
import type { LineNames, PrepWorld } from "@/lib/scene-prep/scene-prep";
import { sceneCast } from "@/lib/scene-play/scene-play";

type HereNowProps = {
  /** The place the party is at; null when nowhere yet. */
  place: CodexEntry | null;
  /** The scene being played, if any. */
  playing: CodexEntry | null;
  entries: readonly CodexEntry[];
  world: PrepWorld;
  names: LineNames;
  /** Sends the prepared fight, of the place and the scene together. */
  sender: LineSender;
  act: (a: ActionInput) => Promise<ActionResult>;
  /** The seat may add to the place and change its creatures (`codex:write`). */
  canAdd: boolean;
  /** The seat holds `codex:reveal`: the SHOW / SEAL switch is drawn only then. */
  canReveal: boolean;
  /** The seat can give items (`codex:write`) and the ruleset allows it. */
  canGive: boolean;
  /** A follower's GIVE and TAKE BACK (`character:edit:any`) and ADD TO FIGHT (`encounter:run`), house decision #231. */
  canFollow: { give: boolean; field: boolean };
  /** A name opens the entry in Codex (the peek is the codex layer's, P105). */
  onOpenEntry: (entryId: string) => void;
  /** Opens the place in PREP, to add who and what is there. */
  onPrepare?: () => void;
};

// HERE NOW: who and what is here, what stays apart from what the scene being played brings (house decision #250), by
// kind, each with a one-tap SHOW / SEAL switch, GIVE on an item, then the prepared fight of both with START THE FIGHT.
export function HereNow({
  place,
  playing,
  entries,
  world,
  names,
  sender,
  act,
  canReveal,
  canGive,
  canFollow,
  onOpenEntry,
  onPrepare,
  canAdd,
}: HereNowProps) {
  const t = useTranslations("scene.inScene");
  const tCodex = useTranslations("codex");
  // The place itself comes first: whether the party sees it is changed here.
  const stays = place
    ? [{ kind: "location" as const, entries: [{ entry: place }] }, ...sceneCast({ scene: place, entries })]
    : [];
  // Somebody who is always here is listed once, with what stays.
  const listed = new Set(stays.flatMap((g) => g.entries.map((e) => e.entry.id)));
  const brings = (playing ? sceneCast({ scene: playing, entries }) : [])
    .map((g) => ({ kind: g.kind, entries: g.entries.filter((e) => !listed.has(e.entry.id)) }))
    .filter((g) => g.entries.length > 0);
  const groups = [
    { id: "stays" as const, cast: stays },
    { id: "brings" as const, cast: brings },
  ].filter((g) => g.cast.length > 0);
  // Under the two groups' headings a kind is one level down; with one group it stands alone.
  const Kind = groups.length > 1 ? "h4" : "h3";
  // Who is in two places at once is the GM's to settle, so the row names the others (house decision #249).
  const alsoIn = (entry: CodexEntry) =>
    (place && listed.has(entry.id) ? otherPlaces({ entry, place, entries }) : []).map((p) => p.title).join(", ");
  const characters = world.state.actors.filter((a) => a.kind === "pc");
  const creatures = sender.roster.reduce((sum, l) => sum + l.count, 0);
  const title = t(place ? "titleArea" : "title");
  return (
    <aside className="card stack scene-side" aria-label={title} style={{ minWidth: 0 }}>
      <div className="row between">
        <h2 className="head">{title}</h2>
        {onPrepare && (
          <button className="btn sm" onClick={onPrepare}>
            {t("prepare")}
          </button>
        )}
      </div>
      {place && canAdd && <AddHere key={place.id} place={place} entries={entries} world={world} act={act} />}
      {(place?.links.length ?? 0) + brings.length === 0 && <p className="dim">{t(place ? "emptyArea" : "empty")}</p>}
      {groups.map((group) => (
        <Fragment key={group.id}>
          {groups.length > 1 && <h3 className="w-label">{t(group.id)}</h3>}
          {group.cast.map(({ kind, entries: linked }) => (
            <section key={kind} className="stack" data-kind={kind}>
              <Kind className={groups.length > 1 ? "small dim" : "w-label"} style={{ margin: 0 }}>
                {tCodex(`kind.${kind}`)}
              </Kind>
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
                      {canReveal && (
                        <span className="row" style={{ gap: 8 }}>
                          <RevealSwitch entry={entry} act={act} />
                          <ShowButton entry={entry} characters={characters} act={act} />
                        </span>
                      )}
                    </span>
                    {alsoIn(entry) && <span className="small dim">{t("alsoIn", { places: alsoIn(entry) })}</span>}
                    {kind === "item" && canGive && <ItemGive entry={entry} characters={characters} act={act} />}
                    <EntryFollow entry={entry} ruleset={world.ruleset} state={world.state} act={act} can={canFollow} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </Fragment>
      ))}
      <section className="stack" data-kind="roster">
        <h3 className="w-label">{t("fight")}</h3>
        <p>{t("creatures", { count: creatures })}</p>
        {place && <CreatureLines holder={place} world={world} names={names} act={act} canEdit={canAdd} />}
        {playing?.prep?.roster.length ? (
          <>
            {place && <p className="small dim">{t("fromScene", { title: playing.title })}</p>}
            <CreatureLines holder={playing} world={world} names={names} act={act} canEdit={false} />
          </>
        ) : null}
        {creatures > 0 && <FightButton sender={sender} world={world} />}
      </section>
    </aside>
  );
}
