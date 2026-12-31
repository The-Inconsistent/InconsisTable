"use client";
import { useTranslations } from "next-intl";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";

import { useCreatureDesk } from "@/components/gm/creature-editor/creature-desk";
import { AddHere } from "@/components/gm/scene/components/add-here/add-here";
import { RevealSwitch } from "@/components/ui/reveal-switch/reveal-switch";
import { SideDrawer } from "@/components/ui/side-drawer/side-drawer";
import { otherPlaces } from "@/lib/area/area";
import type { PrepWorld } from "@/lib/scene-prep/scene-prep";
import { hereCast } from "@/lib/scene-play/scene-play";

type HereNowProps = {
  /** The place the party is at; null when nowhere yet. */
  place: CodexEntry | null;
  /** The scene being played, if any. */
  playing: CodexEntry | null;
  entries: readonly CodexEntry[];
  world: PrepWorld;
  act: (a: ActionInput) => Promise<ActionResult>;
  /** The seat may add to the place (`codex:write`). */
  canAdd: boolean;
  /** The seat holds `codex:reveal`: the SHOW / SEAL switch is drawn only then. */
  canReveal: boolean;
  /** A name opens the entry's peek, which holds everything else to do with it (peek-actions). */
  onOpenEntry: (entryId: string) => void;
  /** Opens the place in PREP, to add who and what is there. */
  onPrepare?: () => void;
  onClose: () => void;
};

// HERE NOW, a drawer beside the page (house decision #261): who and what is here, what stays apart from what the scene
// being played brings (#250), one line each with its SHOW / SEAL switch.
export function HereNow({
  place,
  playing,
  entries,
  world,
  act,
  canReveal,
  onOpenEntry,
  onPrepare,
  onClose,
  canAdd,
}: HereNowProps) {
  const t = useTranslations("scene.inScene");
  const tGive = useTranslations("codex.give");
  const tReveal = useTranslations("scene.reveal");
  const tSheet = useTranslations("bottomSheet");
  const desk = useCreatureDesk();
  const { stays, brings, listed } = hereCast({ place, playing, entries });
  const groups = [
    { id: "stays" as const, cast: stays },
    { id: "brings" as const, cast: brings },
  ].filter((g) => g.cast.length > 0);
  // Who is in two places at once is the GM's to settle, so the row names the others (house decision #249).
  const alsoIn = (entry: CodexEntry) =>
    (place && listed.has(entry.id) ? otherPlaces({ entry, place, entries }) : []).map((p) => p.title).join(", ");
  const characters = world.state.actors.filter((a) => a.kind === "pc");
  const holderOf = (id: string) => characters.find((a) => a.items?.some((x) => x.entryId === id))?.name;
  const title = t(place ? "titleArea" : "title");
  return (
    <SideDrawer
      label={title}
      head={<h2 className="head">{title}</h2>}
      actions={
        onPrepare && (
          <button className="act" onClick={onPrepare}>
            {t("prepare")}
          </button>
        )
      }
      closeLabel={tSheet("closeLabel", { title })}
      onClose={onClose}
      paused={desk.editing}
    >
      <div className="stack side-drawer-body">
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
      </div>
    </SideDrawer>
  );
}
