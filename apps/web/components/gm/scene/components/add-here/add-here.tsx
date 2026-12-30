"use client";
import { useTranslations } from "next-intl";
import { useState, type ChangeEvent } from "react";

import type { ActionInput, ActionResult, CodexEntry, CodexKind } from "@inconsistable/core-schema";

import { useCreatureDesk } from "@/components/gm/creature-editor/creature-desk";
import { lineId } from "@/components/gm/prep/components/line-form/constants";
import { packLabel } from "@/lib/library/library";
import { linkableKinds, linkCandidates, nameMatchesNone } from "@/lib/prep/prep";
import {
  creaturesNamed,
  EMPTY_PREP,
  offeredKinds,
  withOneMore,
  type PrepWorld,
  type Spawnable,
} from "@/lib/scene-prep/scene-prep";

type AddHereProps = {
  /** The place the party is at. */
  place: CodexEntry;
  entries: readonly CodexEntry[];
  world: PrepWorld;
  act: (a: ActionInput) => Promise<ActionResult>;
};

/** What a name nobody has can become in one tap; a creature asks for its stat block first. */
const MADE_HERE = ["npc", "item", "handout"] as const satisfies readonly CodexKind[];
/** The most entries, and the most creatures, listed at once; more letters narrow them. */
const HITS = 6;
/** A roster line's name, as the api takes it. */
const LABEL_MAX = 80;

// HERE NOW's one field: finds anyone and anything by part of its name and puts it in the place with one tap, or makes
// what nobody prepared (house decision #249). An entry becomes a link of the place, a creature a line of its roster.
export function AddHere({ place, entries, world, act }: AddHereProps) {
  const t = useTranslations("area.add");
  const tPrep = useTranslations("prep");
  const tKind = useTranslations("codex.kind");
  const tCreatures = useTranslations("creatures");
  const desk = useCreatureDesk();
  const [query, setQuery] = useState("");
  // The creature named, while the field finds the stat block it uses.
  const [naming, setNaming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<string | null>(null);

  const { spawnable, ruleset = null } = world;
  const name = query.trim();
  const searching = name !== "" && naming === null;
  const found = searching ? linkCandidates({ entry: place, entries, query }).slice(0, HITS) : [];
  const creatures = searching || naming !== null ? creaturesNamed({ spawnable, name }).slice(0, HITS) : [];
  const linkable = entries.filter((e) => linkableKinds(place.kind).includes(e.kind));
  const canMake = searching && nameMatchesNone({ entries: linkable, name });
  const here = searching ? linkable.filter((e) => place.links.includes(e.id) && matches({ entry: e, name })) : [];
  const canFight = offeredKinds({ ruleset, spawnable, writes: desk.open !== null }).includes("roster");
  const packNames = new Map(spawnable.packs.map((p) => [p.slug, packLabel(p)]));

  const handleQuery = (e: ChangeEvent<HTMLInputElement>) => {
    setQuery(e.target.value);
    setAdded(null);
  };

  // One tap, one add: the buttons wait for the answer, and a refusal leaves what was typed.
  const add = async ({ a, what }: { a: ActionInput; what: string }) => {
    setBusy(true);
    const r = await act(a);
    setBusy(false);
    if (!r.ok) return;
    setQuery("");
    setNaming(null);
    setAdded(what);
  };

  const handleEntry = (e: CodexEntry) => () =>
    add({ a: { type: "codex.link", id: place.id, targetId: e.id }, what: e.title });

  // + NPC, + ITEM, + HANDOUT: made and put here in one action, so none is ever left in no place.
  const handleMake = (kind: CodexKind) => () =>
    add({ a: { type: "codex.save", kind, title: name, linkFrom: place.id }, what: name });

  // + CREATURE: the name is kept, and the field then finds its stat block.
  const handleName = () => {
    setNaming(name);
    setQuery("");
  };
  const handleCancel = () => {
    setQuery(naming ?? "");
    setNaming(null);
  };

  const handleCreature = (creature: Spawnable["entries"][number]) => () => {
    const label = naming?.slice(0, LABEL_MAX).trim();
    const prep = withOneMore({ prep: place.prep ?? EMPTY_PREP, creature, label, id: lineId() });
    return add({ a: { type: "codex.save", id: place.id, kind: place.kind, prep }, what: label ?? creature.name });
  };

  // NEW: written in the creature editor, then found here by its name.
  const handleWrite = () => desk.open?.({ start: { from: "blank" }, onDone: (saved) => saved && setQuery(saved.name) });

  return (
    <section className="stack" aria-label={t("title")}>
      {naming !== null && (
        <div className="row between">
          <strong style={{ overflowWrap: "anywhere" }}>{t("whichBlock", { name: naming })}</strong>
          <button className="btn sm" onClick={handleCancel}>
            {tPrep("cancel")}
          </button>
        </div>
      )}
      <input
        id="add-here"
        type="search"
        aria-label={t(naming === null ? "find" : "findBlock")}
        placeholder={t(naming === null ? "find" : "findBlock")}
        value={query}
        onChange={handleQuery}
        maxLength={200}
      />
      {found.length + creatures.length > 0 && (
        <ul className="list">
          {found.map((e) => (
            <li key={e.id}>
              <button className="btn go-to-place" disabled={busy} onClick={handleEntry(e)}>
                <span>{e.title}</span>
                <span className="chip">{tKind(e.kind)}</span>
              </button>
            </li>
          ))}
          {creatures.map((c) => (
            <li key={`${c.pack}/${c.key}`}>
              <button className="btn go-to-place" disabled={busy} onClick={handleCreature(c)}>
                <span>
                  {c.name} <span className="small dim">{packNames.get(c.pack) ?? c.pack}</span>
                </span>
                {naming === null && <span className="chip">{tPrep("form.creature")}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {here.length > 0 && <p className="small dim">{t("already", { names: here.map((e) => e.title).join(", ") })}</p>}
      {naming !== null && creatures.length === 0 && <p className="dim">{t("noBlock")}</p>}
      {naming !== null && desk.open && (
        <button
          className="btn sm"
          style={{ justifySelf: "start" }}
          aria-label={tCreatures("newLabel")}
          disabled={desk.editing}
          onClick={handleWrite}
        >
          {tCreatures("new")}
        </button>
      )}
      {canMake && (
        <div className="stack" role="group" aria-label={t("make", { name })}>
          <p className="small">{t("make", { name })}</p>
          <div className="row" style={{ flexWrap: "wrap" }}>
            {MADE_HERE.map((kind) => (
              <button key={kind} className="btn" disabled={busy} onClick={handleMake(kind)}>
                {tPrep("newEntryShort", { kind: tKind(kind) })}
              </button>
            ))}
            {canFight && (
              <button className="btn" disabled={busy} onClick={handleName}>
                {tPrep("newEntryShort", { kind: tPrep("form.creature") })}
              </button>
            )}
          </div>
          {/* Without a GM nothing can be sealed: what is made is the party's at once. */}
          {world.state.campaign.tableMode === "gm" && <p className="small dim">{t("sealed")}</p>}
        </div>
      )}
      {added !== null && (
        <p className="small" role="status">
          {t("added", { name: added })}
        </p>
      )}
    </section>
  );
}

const matches = ({ entry, name }: { entry: CodexEntry; name: string }) =>
  entry.title.toLowerCase().includes(name.toLowerCase());
