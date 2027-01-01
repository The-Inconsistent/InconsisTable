"use client";
import { useTranslations } from "next-intl";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";

import { FightButton } from "@/components/gm/scene/components/fight-button/fight-button";
import { AddHere } from "@/components/gm/scene/components/add-here/add-here";
import { CreatureLines } from "@/components/gm/scene/components/creature-lines/creature-lines";
import { RevealSwitch } from "@/components/ui/reveal-switch/reveal-switch";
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
  /** A name opens the entry's peek, which holds everything else to do with it (peek-actions). */
  onOpenEntry: (entryId: string) => void;
  /** Opens the place in PREP, to add who and what is there. */
  onPrepare?: () => void;
  /** Opens the tracker, where a fight nobody prepared is set up; absent for a seat that can't run one. */
  onFight?: () => void;
};

// HERE NOW: who and what is here, what stays apart from what the scene being played brings (house decision #250), one
// line each with its SHOW / SEAL switch, then the prepared fight of both with START THE FIGHT, and a fight with anybody
// else.
export function HereNow({
  place,
  playing,
  entries,
  world,
  names,
  sender,
  act,
  canReveal,
  onOpenEntry,
  onPrepare,
  onFight,
  canAdd,
}: HereNowProps) {
  const t = useTranslations("scene.inScene");
  const tGive = useTranslations("codex.give");
  const tReveal = useTranslations("scene.reveal");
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
  // Who is in two places at once is the GM's to settle, so the row names the others (house decision #249).
  const alsoIn = (entry: CodexEntry) =>
    (place && listed.has(entry.id) ? otherPlaces({ entry, place, entries }) : []).map((p) => p.title).join(", ");
  const characters = world.state.actors.filter((a) => a.kind === "pc");
  const holderOf = (id: string) => characters.find((a) => a.items?.some((x) => x.entryId === id))?.name;
  const creatures = sender.roster.reduce((sum, l) => sum + l.count, 0);
  const canStart = onFight && !world.state.encounter;
  const title = t(place ? "titleArea" : "title");
  return (
    <aside className="card stack scene-side" aria-label={title} style={{ minWidth: 0 }}>
      <div className="row between">
        <h2 className="head">{title}</h2>
        {onPrepare && (
          <button className="act" onClick={onPrepare}>
            {t("prepare")}
          </button>
        )}
      </div>
      {place && canAdd && <AddHere key={place.id} place={place} entries={entries} world={world} act={act} />}
      {!place && brings.length === 0 && <p className="dim">{t("empty")}</p>}
      {groups.map((group) => (
        <section key={group.id}>
          {groups.length > 1 && <h3 className="act-label">{t(group.id)}</h3>}
          <ul className="who-list">
            {group.cast.flatMap(({ kind, entries: linked }) =>
              linked.map(({ entry }) => {
                const holder = holderOf(entry.id);
                const also = alsoIn(entry);
                return (
                  <li key={entry.id} data-kind={kind} data-sealed={entry.visibility === "gm" ? "" : undefined}>
                    <span>
                      <button
                        className="name-act"
                        aria-label={t("open", { name: entry.title })}
                        onClick={() => onOpenEntry(entry.id)}
                      >
                        {entry.title}
                      </button>
                      {also && <span className="small dim">{t("alsoIn", { places: also })}</span>}
                      {holder && <span className="small dim">{tGive("with", { name: holder })}</span>}
                    </span>
                    {canReveal && (
                      <RevealSwitch
                        entry={entry}
                        act={act}
                        words={tReveal(entry.visibility === "gm" ? "sealed" : "shown")}
                      />
                    )}
                  </li>
                );
              }),
            )}
          </ul>
        </section>
      ))}
      {(creatures > 0 || canStart) && (
        <section className="here-fight" data-kind="roster">
          {creatures > 0 && <h3 className="act-label">{t("creatures", { count: creatures })}</h3>}
          {place && <CreatureLines holder={place} world={world} names={names} act={act} canEdit={canAdd} />}
          {playing?.prep?.roster.length ? (
            <>
              {place?.prep?.roster.length ? (
                <p className="small dim">{t("fromScene", { title: playing.title })}</p>
              ) : null}
              <CreatureLines holder={playing} world={world} names={names} act={act} canEdit={false} />
            </>
          ) : null}
          {creatures > 0 && <FightButton sender={sender} world={world} />}
          {canStart && (
            <button className="act" onClick={onFight}>
              {t("startFight")}
            </button>
          )}
        </section>
      )}
    </aside>
  );
}
