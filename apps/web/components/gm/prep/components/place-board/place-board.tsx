"use client";
import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { entryPath, treeRows } from "@/lib/codex/codex";
import { drawnPlaces } from "@/lib/prep/prep";
import { sceneFixes, sceneTagline } from "@/lib/scene-play/scene-play";

type PlaceBoardProps = {
  entries: readonly CodexEntry[];
  /** Where the party is, marked on its card; null when nowhere yet. */
  hereId: string | null;
  ruleset: Ruleset | null;
  /** The seat holds `codex:read_secret`: only then do `gm` fields count as fixes. */
  secrets: boolean;
  /** The board above lists scenes only, so every place is listed here. */
  reordering: boolean;
  act: (a: ActionInput) => Promise<ActionResult>;
  /** A card, or a place just made: opens its page. */
  onOpen: (placeId: string) => void;
};

// The places no scene happens at, and nothing inside them either, as cards in the order of the tree, each naming what it
// is in, and a field that makes a new one (house decisions #248, #250). The others are on the board above. Where a place sits is changed in CODEX.
export function PlaceBoard({ entries, hereId, ruleset, secrets, reordering, act, onOpen }: PlaceBoardProps) {
  const t = useTranslations("prep.places");
  const tBoard = useTranslations("prep.board");
  const [name, setName] = useState("");
  const all = entries.filter((e) => e.kind === "location");
  const drawn = reordering ? new Set<string>() : drawnPlaces(entries);
  const places = treeRows(all)
    .map((r) => r.entry)
    .filter((p) => !drawn.has(p.id));

  const title = t(drawn.size > 0 ? "rest" : "title");

  // NEW AREA: makes the place and opens it.
  const handleNew = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const made = await act({ type: "codex.save", kind: "location", title: name.trim() });
    if (made.ok && made.id) onOpen(made.id);
  };

  return (
    <section className="card stack" aria-label={title}>
      <h2 className="head">{title}</h2>
      {places.length === 0 ? (
        all.length === 0 && <p className="dim">{t("empty")}</p>
      ) : (
        <ul className="scene-board">
          {places.map((p) => {
            const fixes = sceneFixes({ ruleset, scene: p, entries, secrets }).length;
            const tagline = sceneTagline({ ruleset, scene: p });
            const path = entryPath({ entries, entry: p }).map((e) => e.title);
            return (
              <li key={p.id} className="scene-card">
                <button className="scene-pick place-pick" onClick={() => onOpen(p.id)}>
                  {path.length > 0 && <span className="small dim">{path.join(" › ")}</span>}
                  <strong className="scene-title">{p.title}</strong>
                  {(p.id === hereId || fixes > 0) && (
                    <span className="row">
                      {p.id === hereId && (
                        <span className="chip" data-state="on">
                          {t("here")}
                        </span>
                      )}
                      {fixes > 0 && <span className="chip">{tBoard("toFix", { count: fixes })}</span>}
                    </span>
                  )}
                  {tagline && <span className="small dim scene-tagline">{tagline}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <form className="row" onSubmit={handleNew}>
        <input
          id="prep-new-place"
          aria-label={t("name")}
          placeholder={t("name")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={200}
          style={{ flex: "1 1 14rem", minWidth: 0 }}
        />
        <button className="btn">{t("new")}</button>
      </form>
    </section>
  );
}
