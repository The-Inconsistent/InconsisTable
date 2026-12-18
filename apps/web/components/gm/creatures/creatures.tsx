"use client";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";

import { CombatVisibility, type CodexEntry, type LiveState, type Marker } from "@inconsistable/core-schema";
import { localRuleset, partySide, type Ruleset } from "@inconsistable/rules-engine";

import { CreatureWrite } from "@/components/gm/creature-editor/components/creature-write/creature-write";
import { useCreatureDesk } from "@/components/gm/creature-editor/creature-desk";
import { PrintCreature } from "@/components/print/print-creature/print-creature";
import { BudgetLines } from "@/components/ui/budget-lines/budget-lines";
import { MarkerPicker } from "@/components/ui/marker-swatch/marker-swatch";
import { SpawnOptions } from "@/components/ui/spawn-options/spawn-options";
import { readRules } from "@/hooks/use-pack-entry/use-pack-entry";
import { useRefusal } from "@/hooks/use-refusal/use-refusal";
import type { Send } from "@/hooks/use-table/use-table";
import { fieldAction, followersToField, JOINS, partyActors, type Joins } from "@/lib/allies/allies";
import { isOwn, type CreatureStart } from "@/lib/creature-editor/creature-editor";
import { clampCount, creatureTypes, MAX_SPAWN, MIN_SPAWN } from "@/lib/creatures/creatures";
import { canMob, parseCount, SPAWN_MOB } from "@/lib/harm/harm";
import type { RulesEntry } from "@/lib/library/library";
import { defaultSideOf, sideLabel } from "@/lib/sides/sides";
import { entryValues, fightPicks, optionsFor, spawnRoom } from "@/lib/spawn/spawn";

type CreaturesProps = {
  campaignId: string;
  send: Send;
  /** The room, for the spawn options, the budget and the seated count (house decision #92). */
  state: Pick<LiveState, "actors" | "access" | "campaign" | "encounter">;
  /** The seat's ruleset, for its spawn options and budget; null before one is read. */
  ruleset: Ruleset | null;
  /** The codex entries this seat reads: + FOLLOWERS fields the ones following a character in the fight (#231). */
  entries: readonly CodexEntry[];
};

const PAGE = 50;

// ADD CREATURES: search the attached packs for creatures by name, pick one, say how many, and place them. They arrive
// numbered ("Goblin 1", "Goblin 2"…) with the entry's values, and join a running fight at the view picked (hidden unless
// the GM says otherwise); a temporary one goes when the encounter ends. With a party side, one may join it as an ally run
// by the GM or a character's player (house decisions #228, #230), and + FOLLOWERS fields the codex entries following a
// character in the fight (#231). Before any search it lists the GM's own creatures; the seat that may write one has NEW,
// and EDIT or COPY on the one picked (house decision #241).
export function Creatures({ campaignId, send, state, ruleset, entries }: CreaturesProps) {
  const t = useTranslations("creatures");
  const locale = useLocale();
  const format = useFormatter();
  const tSide = useTranslations("combatSide");
  const tStatus = useTranslations("status");
  const tVisibility = useTranslations("combatVisibility");
  const tr = useRefusal();
  const readFailed = t("readFailed");
  const base = `/api/campaigns/${encodeURIComponent(campaignId)}/rules`;
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{
    entries: RulesEntry[];
    versions: Map<string, string>;
    ruleset: Ruleset;
  } | null>(null);
  const [picked, setPicked] = useState<RulesEntry | null>(null);
  const desk = useCreatureDesk();
  const listed = found?.entries ?? desk.spawnable?.own ?? [];
  const isPicked = (e: RulesEntry) => picked?.pack === e.pack && picked.type === e.type && picked.key === e.key;
  const [count, setCount] = useState(3);
  const [temporary, setTemporary] = useState(true);
  const [visibility, setVisibility] = useState<CombatVisibility>("hidden"); // how the table sees them in the fight
  const [mobText, setMobText] = useState(""); // blank: creatures one by one; a number: one mob of that many
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [options, setOptions] = useState<string[]>([]); // the spawn options picked (house decision #92)
  const [marker, setMarker] = useState<Marker | null>(null); // kept between adds, as the source app keeps it
  const [joins, setJoins] = useState<Joins>("foe"); // the opposing default, today's spawn, or the party side
  const [runBy, setRunBy] = useState(""); // an ally's runner: a character's id, "" for the GM

  // SEARCH: reads the ruleset once for its creature types, then each type's entries matching the name.
  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const room = await readRules({ url: `${base}?limit=1`, fallback: readFailed, tr });
      const ruleset = localRuleset(room.ruleset?.manifest, locale);
      if (!ruleset) throw new Error(t("pickRuleset"));
      const name = q.trim() === "" ? "" : `&q=${encodeURIComponent(q.trim())}`;
      const replies = await Promise.all(
        creatureTypes(ruleset).map((type) =>
          readRules({
            url: `${base}?type=${encodeURIComponent(type)}${name}&limit=${PAGE}`,
            fallback: readFailed,
            tr,
          }),
        ),
      );
      const versions = new Map(replies.flatMap((r) => r.packs.map((p) => [p.slug, p.id] as const)));
      setFound({ entries: replies.flatMap((r) => r.entries), versions, ruleset });
      setPicked(null);
    } catch (err) {
      setMessage({
        text: err instanceof Error ? err.message : tStatus("nosignal"),
        ok: false,
      });
    }
    setBusy(false);
  };

  const cardRules = found?.ruleset ?? ruleset;
  // As a mob (house decision #66): offered when the entry's type carries the ruleset's members; null when left blank.
  const mobbable = picked !== null && canMob({ ruleset: cardRules, type: picked.type });
  const mob = mobbable ? parseCount({ text: mobText, ...SPAWN_MOB }) : null;
  const mobTyped = mobbable && mobText.trim() !== "";
  // The options this entry may take, and what the budget counts: the fight so far and this pick (house decision #92).
  const room = spawnRoom(state);
  const offered = picked
    ? optionsFor({ ruleset, type: picked.type, values: entryValues(picked.body), room, mob: mob !== null })
    : [];
  const chosen = options.filter((o) => offered.some((x) => x.id === o));
  // JOINS (house decision #228): offered while a fight runs and the ruleset has a party side. The opposing default is the
  // side the creature's type joins under a sides order (house decision #60), else the foe side.
  const party = partySide(ruleset?.initiative);
  const sides = ruleset?.initiative?.strategy === "sides" ? ruleset.initiative : undefined;
  const foeSide = sides && picked ? defaultSideOf({ sides, entity: picked.type }) : null;
  const fighting = party !== null && state.encounter !== null;
  const offerJoins = fighting && foeSide !== party;
  const ally = fighting && (foeSide === party || (offerJoins && joins === "ally"));
  const joinLabel = (j: Joins) => {
    const id = j === "ally" ? party : foeSide;
    return sides && id ? sideLabel({ id, sides }) : tSide(j === "ally" ? "party" : "foe");
  };
  const characters = partyActors(state.actors);
  // The budget counts the opposition only, so a pick joining as an ally stays off it, as allies in the fight do.
  const picks = [
    ...fightPicks({ ruleset, encounter: state.encounter, actors: state.actors }),
    ...(picked && !ally ? [{ values: entryValues(picked.body), count: mob ?? count, mob: mob !== null }] : []),
  ];
  const followers = followersToField({ ruleset, entries, encounter: state.encounter, actors: state.actors });

  // PICK: another entry, its options cleared.
  const handlePick = (e: RulesEntry) => () => {
    setPicked(e);
    setOptions([]);
  };

  // NEW, EDIT or COPY: the saved creature is the picked one, in the list it was opened from; a deleted one leaves both.
  const handleWrite = (start: CreatureStart) => () =>
    desk.open?.({
      start,
      onDone: (saved) => {
        const was = saved ?? (start.from === "blank" ? null : start);
        setFound((now) => {
          if (now === null) return null;
          const rest = now.entries.filter((e) => e.pack !== was?.pack || e.key !== was.key);
          const at = now.entries.findIndex((e) => e.pack === was?.pack && e.key === was.key);
          return { ...now, entries: saved ? rest.toSpliced(Math.max(at, 0), 0, saved) : rest };
        });
        setPicked(saved);
      },
    });

  // The version of a pack to spawn from. The GM's own pack gets a new one at every save, here or on another device, so
  // the room is asked which one it has now.
  const versionOf = async (slug: string): Promise<string | undefined> => {
    if (!isOwn({ spawnable: desk.spawnable, pack: slug }) && found?.versions.has(slug)) return found.versions.get(slug);
    const { packs } = await readRules({ url: `${base}?limit=1`, fallback: readFailed, tr });
    return packs.find((p) => p.slug === slug)?.id;
  };

  // SPAWN: places the creatures, or one mob of N; the server numbers them and writes their values.
  const handleSpawn = async () => {
    if (!picked) return;
    setBusy(true);
    let packVersionId: string | undefined;
    try {
      packVersionId = await versionOf(picked.pack);
      if (packVersionId === undefined) throw new Error(readFailed);
    } catch (err) {
      setBusy(false);
      setMessage({ text: err instanceof Error ? err.message : readFailed, ok: false });
      return;
    }
    const withMarker = marker === null ? {} : { marker };
    // An ally names the party side and its runner (none for the GM); the default sends neither, as before.
    const withSide = ally && party !== null ? { side: party, ...(runBy === "" ? {} : { controllerId: runBy }) } : {};
    const r = await send(
      mob === null
        ? {
            type: "actor.spawn",
            packVersionId,
            key: picked.key,
            count,
            temporary,
            visibility,
            options: chosen,
            ...withMarker,
            ...withSide,
          }
        : {
            type: "actor.spawn",
            packVersionId,
            key: picked.key,
            count: 1,
            temporary,
            visibility,
            mob,
            options: chosen,
            ...withMarker,
            ...withSide,
          },
    );
    setBusy(false);
    const added =
      mob === null ? t("added", { count, name: picked.name }) : t("addedMob", { count: mob, name: picked.name });
    setMessage(r.ok ? { text: added, ok: true } : { text: r.error, ok: false });
  };

  // + FOLLOWERS: fields each one, one spawn each; the server places it on the party side, run by the character it
  // follows where its category allows. Stops at the first refusal and shows it.
  const handleFollowers = async () => {
    setBusy(true);
    let added = 0;
    for (const entry of followers.add) {
      const r = await send(fieldAction({ entryId: entry.id, joins: null, party, controllerId: null }));
      if (!r.ok) {
        setBusy(false);
        setMessage({ text: r.error, ok: false });
        return;
      }
      added++;
    }
    setBusy(false);
    setMessage({ text: t("followersAdded", { count: added }), ok: true });
  };

  return (
    <section className="stack">
      <h2 className="head">{t("title")}</h2>
      {(followers.add.length > 0 || followers.noStats.length > 0) && (
        <div className="row" role="group" aria-label={t("followers")}>
          {followers.add.length > 0 && (
            <button className="btn" disabled={busy} onClick={handleFollowers}>
              {t("addFollowers", { count: followers.add.length })}
            </button>
          )}
          {followers.add.map((e) => (
            <span key={e.id} className="chip">
              {e.title}
            </span>
          ))}
          {followers.noStats.length > 0 && (
            <span className="small dim">
              {t("followersNoStats", { names: format.list(followers.noStats.map((e) => e.title)) })}
            </span>
          )}
        </div>
      )}
      <form className="row" onSubmit={handleSearch}>
        <input
          id="creature-search"
          aria-label={t("searchLabel")}
          placeholder={t("searchLabel")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={100}
          style={{ flex: 1 }}
        />
        <button className="btn" disabled={busy}>
          {t("search")}
        </button>
        {desk.open && (
          <button
            type="button"
            className="btn"
            aria-label={t("newLabel")}
            disabled={desk.editing}
            onClick={handleWrite({ from: "blank" })}
          >
            {t("new")}
          </button>
        )}
      </form>
      {found && found.entries.length === 0 && <p className="dim">{t("noMatch")}</p>}
      {listed.length > 0 && (
        <div className="stack" role="group" aria-label={t(found ? "found" : "yours")}>
          {!found && (
            <h3 className="small" style={{ margin: 0 }}>
              {t("yours")}
            </h3>
          )}
          {listed.map((e) => (
            <button
              key={`${e.pack}/${e.key}`}
              type="button"
              className="found"
              aria-pressed={isPicked(e)}
              onClick={handlePick(e)}
            >
              <strong>{e.name}</strong>
              <span className="row small dim">
                {found && isOwn({ spawnable: desk.spawnable, pack: e.pack }) && (
                  <span className="chip">{t("own")}</span>
                )}
                {e.level !== null && <span className="chip">{t("level", { level: e.level })}</span>}
                {e.tags.join(", ")}
              </span>
            </button>
          ))}
        </div>
      )}
      {picked && (
        <div className="card">
          <strong>{picked.name}</strong>
          <div className="row">
            {cardRules && <PrintCreature entry={picked} ruleset={cardRules} campaign={state.campaign.fields} />}
            <CreatureWrite picked={picked} onWrite={handleWrite} />
          </div>
          <div className="row">
            <span className="stepper">
              <button
                type="button"
                className="btn"
                aria-label={t("fewer")}
                disabled={count <= MIN_SPAWN}
                onClick={() => setCount(clampCount(count - 1))}
              >
                −
              </button>
              <output aria-label={t("howMany")}>{count}</output>
              <button
                type="button"
                className="btn"
                aria-label={t("more")}
                disabled={count >= MAX_SPAWN}
                onClick={() => setCount(clampCount(count + 1))}
              >
                +
              </button>
            </span>
            <label className="row" style={{ minHeight: 44 }}>
              <input
                type="checkbox"
                checked={temporary}
                onChange={(e) => setTemporary(e.target.checked)}
                style={{ minHeight: 24 }}
              />
              {t("temporary")}
            </label>
            {mobbable && (
              <label className="row" style={{ display: "flex", minHeight: 44 }}>
                {t("asMob")}
                <input
                  type="number"
                  inputMode="numeric"
                  min={SPAWN_MOB.min}
                  max={SPAWN_MOB.max}
                  value={mobText}
                  aria-invalid={mobTyped && mob === null}
                  onChange={(e) => setMobText(e.target.value)}
                  style={{ width: 96 }}
                />
              </label>
            )}
          </div>
          <div className="row">
            {offerJoins && (
              <div className="stack" role="group" aria-label={t("joins")}>
                <span className="small">{t("joins")}</span>
                <div className="seg">
                  {JOINS.map((j) => (
                    <button
                      key={j}
                      type="button"
                      className="btn"
                      aria-pressed={joins === j}
                      onClick={() => setJoins(j)}
                    >
                      {joinLabel(j)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {ally ? (
              <label className="stack">
                <span className="small">{t("runBy")}</span>
                <select value={runBy} onChange={(e) => setRunBy(e.target.value)}>
                  <option value="">{t("runByGm")}</option>
                  {characters.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <div className="stack" role="group" aria-label={t("tableSees")}>
                <span className="small">{t("tableSees")}</span>
                <div className="seg">
                  {CombatVisibility.options.map((v) => (
                    <button
                      key={v}
                      type="button"
                      className="btn"
                      aria-pressed={visibility === v}
                      onClick={() => setVisibility(v)}
                    >
                      {tVisibility(v)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          {ally && <span className="small dim">{t("allyShown")}</span>}
          <SpawnOptions options={offered} value={chosen} onChange={setOptions} name={picked.name} />
          <MarkerPicker value={marker} onPick={setMarker} name={picked.name} />
          <button
            className="btn primary"
            disabled={busy || (mobTyped && mob === null)}
            onClick={handleSpawn}
            style={{ justifySelf: "start" }}
          >
            {mob === null ? t("spawn", { count, name: picked.name }) : t("spawnMob", { count: mob, name: picked.name })}
          </button>
        </div>
      )}
      <BudgetLines ruleset={ruleset} picks={picks} room={room} />
      {message && (
        <p className={message.ok ? "small" : "error"} role={message.ok ? "status" : "alert"}>
          {message.text}
        </p>
      )}
    </section>
  );
}
