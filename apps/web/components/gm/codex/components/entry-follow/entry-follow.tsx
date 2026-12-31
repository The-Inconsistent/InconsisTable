"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionInput, CodexEntry, LiveState } from "@inconsistable/core-schema";
import { followAllows, partySide, type Ruleset } from "@inconsistable/rules-engine";

import { fieldAction, fieldChoices, followOf, partyActors, statsOf, type Joins } from "@/lib/allies/allies";
import { defaultSideOf, sideLabel } from "@/lib/sides/sides";

type EntryFollowProps = {
  entry: CodexEntry;
  /** The manifest as the GM reads it: the kind's `follow` declaration (house decisions #229, #231). */
  ruleset: Ruleset | null | undefined;
  /** The room's characters, and the fight an entry is added to. */
  state: Pick<LiveState, "actors" | "encounter">;
  act: (a: ActionInput) => Promise<{ ok: boolean }>;
  /** GIVE and TAKE BACK (`character:edit:any`), ADD TO FIGHT (`encounter:run`). */
  can: { give: boolean; field: boolean };
};

// FOLLOW on a codex entry whose kind declares one (house decisions #229, #231), shaped as an item's GIVE: whom it follows
// with TAKE BACK, or a character picker and GIVE (hidden, with the reason, where its category is never given). While a
// fight runs, ADD TO FIGHT fields its stat block: a follower joins as the server decides; anyone else as a foe or an ally,
// as its category allows, run by the GM or a character's player.
export function EntryFollow({ entry, ruleset, state, act, can }: EntryFollowProps) {
  const t = useTranslations("codex.follow");
  const tSide = useTranslations("combatSide");
  const [to, setTo] = useState("");
  const [joins, setJoins] = useState<Joins | null>(null); // null: the first the category allows
  const [runBy, setRunBy] = useState(""); // "" for the GM
  const follow = followOf({ ruleset, kind: entry.kind });
  if (!follow) return null;

  const characters = partyActors(state.actors);
  const holder = characters.find((a) => a.id === entry.followsId);
  const givable = followAllows({ follow, fields: entry.fields, list: "give" });
  const party = partySide(ruleset?.initiative);
  const choices = fieldChoices({ follow, entry, party });
  const fieldable =
    can.field &&
    state.encounter !== null &&
    statsOf({ follow, entry }) !== null &&
    (choices.followed || choices.joins.length > 0);
  if (!can.give && !fieldable) return null;
  const joining = joins !== null && choices.joins.includes(joins) ? joins : (choices.joins[0] ?? null);

  // The category's value as the ruleset words it, for the reason GIVE is not offered.
  const category = follow.category;
  const categoryDef = category && ruleset?.codex?.kinds[entry.kind]?.fields[category.field];
  const value = category ? String(entry.fields[category.field] ?? "") : "";
  const valueLabel = categoryDef?.type === "enum" ? (categoryDef.labels?.[value] ?? value) : value;

  // A side's words: the sides order's labels, else the platform's [Foe] and [Party].
  const sides = ruleset?.initiative?.strategy === "sides" ? ruleset.initiative : undefined;
  const statsDef = follow.stats ? ruleset?.codex?.kinds[entry.kind]?.fields[follow.stats] : undefined;
  const foeSide = sides && statsDef?.type === "ref" ? defaultSideOf({ sides, entity: statsDef.entity }) : null;
  const joinLabel = (j: Joins) => {
    const id = j === "ally" ? party : foeSide;
    return sides && id ? sideLabel({ id, sides }) : tSide(j === "ally" ? "party" : "foe");
  };

  // GIVE: to the picked character; the server refuses a session not running or a category never given.
  const handleGive = async () => {
    if (to === "") return;
    const r = await act({ type: "codex.follow", id: entry.id, actorId: to });
    if (r.ok) setTo("");
  };
  const handleTakeBack = () => act({ type: "codex.unfollow", id: entry.id });

  // ADD TO FIGHT: one creature from its stat block, on the side and run by whom the choices say.
  const handleField = () =>
    act(
      fieldAction({
        entryId: entry.id,
        joins: choices.followed ? null : joining,
        party,
        controllerId: choices.playerRuns && runBy !== "" ? runBy : null,
      }),
    );

  return (
    <section className="stack item-give" aria-label={t("title")}>
      <h3 className="act-label">{t("title")}</h3>
      {can.give &&
        (holder ? (
          <div className="row">
            <span>
              {follow.label
                ? t("labeled", { label: follow.label, name: holder.name })
                : t("follows", { name: holder.name })}
            </span>
            <button className="btn sm" onClick={handleTakeBack}>
              {t("takeBack")}
            </button>
          </div>
        ) : givable ? (
          <div className="row">
            <span className="dim">{t("nobody")}</span>
            <label className="row small">
              {t("giveTo")}
              <select className="input" value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="">{t("pick")}</option>
                {characters.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <button className="btn sm" onClick={handleGive} disabled={to === ""}>
              {t("give")}
            </button>
          </div>
        ) : (
          <span className="small dim">{t("neverGiven", { value: valueLabel })}</span>
        ))}
      {fieldable && (
        <div className="row">
          {choices.joins.length > 1 && (
            <div className="seg" role="group" aria-label={t("joins")}>
              {choices.joins.map((j) => (
                <button key={j} className="btn sm" aria-pressed={joining === j} onClick={() => setJoins(j)}>
                  {joinLabel(j)}
                </button>
              ))}
            </div>
          )}
          {!choices.followed && joining === "ally" && choices.playerRuns && (
            <label className="row small">
              {t("runBy")}
              <select className="input" value={runBy} onChange={(e) => setRunBy(e.target.value)}>
                <option value="">{t("runByGm")}</option>
                {characters.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button className="btn sm" onClick={handleField}>
            {choices.followed || joining === "foe" ? t("addToFight") : t("addAsAlly")}
          </button>
        </div>
      )}
    </section>
  );
}
