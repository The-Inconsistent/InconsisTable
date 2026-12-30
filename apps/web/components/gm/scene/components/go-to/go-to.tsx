"use client";
import { useTranslations } from "next-intl";
import { useState, type ChangeEvent } from "react";

import type { ActionInput, ActionResult, CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { FloatingSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import { AROUND, newPlaceSpots, placesAround, scenesAt } from "@/lib/area/area";
import { nameMatchesNone } from "@/lib/prep/prep";
import { sceneTagline } from "@/lib/scene-play/scene-play";

type GoToProps = {
  entries: readonly CodexEntry[];
  /** Where the party is; null when nowhere yet. */
  here: CodexEntry | null;
  been: readonly CodexEntry[];
  ruleset: Ruleset | null;
  canReveal: boolean;
  /** Sends the arrival, then the scene to begin there, if any; the answer is the arrival's. */
  go: (step: { a: ActionInput; then?: ActionInput }) => Promise<ActionResult>;
  onClose: () => void;
};

/** The choice of a place nobody made yet: the name typed. */
const NEW = "new";

// GO TO: one field that finds a place or names a new one, every place by where it is from here, and beside it what
// waits at the one chosen. Arriving, and beginning a scene there, are the ordinary actions, sent one after the other.
export function GoTo({ entries, here, been, ruleset, canReveal, go, onClose }: GoToProps) {
  const t = useTranslations("area.goToSheet");
  const tStatus = useTranslations("codex.status");
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [startWith, setStartWith] = useState<string | null>(null);
  const [spotAt, setSpotAt] = useState(0);
  const [show, setShow] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const name = query.trim();
  const places = entries.filter((e) => e.kind === "location");
  const matches = (p: CodexEntry) => p.title.toLowerCase().includes(name.toLowerCase());
  const around = placesAround({ entries, here });
  const groups = AROUND.map((where) => ({ where, places: around[where].filter(matches) })).filter(
    (g) => g.places.length > 0,
  );
  const canMake = nameMatchesNone({ entries: places, name });
  const found = groups.flatMap((g) => g.places).find((p) => p.id === chosen) ?? null;
  const making = canMake && !found && (chosen === NEW || groups.length === 0);
  const spots = newPlaceSpots({ entries, here });
  const spot = spots[spotAt] ?? spots[0];
  const scenes = found ? scenesAt({ placeId: found.id, entries }) : [];
  const tagline = found && sceneTagline({ ruleset, scene: found });
  const start = scenes.find((s) => s.id === startWith);
  // A place already shown stays as it is; only a sealed or a new one asks.
  const asksShow = canReveal && (making || found?.visibility === "gm");
  const beenIds = new Set(been.map((p) => p.id));

  const handleQuery = (e: ChangeEvent<HTMLInputElement>) => setQuery(e.target.value);
  // Picks a place (or the new one); a scene picked at another place is let go.
  const handleChoose = (id: string) => () => {
    setChosen(id);
    setStartWith(null);
  };

  // GO: arrives (or makes the place and arrives), then begins the scene picked. The sheet stays open on a refusal.
  const handleGo = async () => {
    setBusy(true);
    const shown = asksShow && show ? { show: true } : {};
    const r = await go({
      a: found
        ? { type: "area.enter", locationId: found.id, ...shown }
        : { type: "area.make", title: name, ...(spot?.parentId ? { parentId: spot.parentId } : {}), ...shown },
      ...(start ? { then: { type: "scene.begin", sceneId: start.id } } : {}),
    });
    if (!r.ok) {
      setBusy(false);
      setError(r.error);
      return;
    }
    onClose();
  };

  return (
    <FloatingSheet title={here ? t("titleFrom", { place: here.title }) : t("title")} onClose={onClose}>
      <div className="go-to">
        <div className="stack" style={{ minWidth: 0 }}>
          <input
            id="go-to-name"
            type="search"
            aria-label={t("find")}
            placeholder={t("find")}
            value={query}
            onChange={handleQuery}
            maxLength={200}
          />
          {groups.map(({ where, places: listed }) => (
            <section key={where} className="stack" aria-label={t(`around.${where}`)}>
              <h3 className="w-label">{t(`around.${where}`)}</h3>
              <ul className="list">
                {listed.map((p) => (
                  <li key={p.id}>
                    <button className="btn go-to-place" aria-pressed={found?.id === p.id} onClick={handleChoose(p.id)}>
                      <span>{p.title}</span>
                      {beenIds.has(p.id) && <span className="chip">✓ {t("been")}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {canMake ? (
            <button className="btn go-to-place" aria-pressed={making} onClick={handleChoose(NEW)}>
              {t("new", { name })}
            </button>
          ) : (
            groups.length === 0 && <p className="dim">{t(name ? "youAreHere" : "empty")}</p>
          )}
        </div>
        <div className="stack" style={{ minWidth: 0 }}>
          {found && (
            <>
              <h3 className="head">{found.title}</h3>
              {tagline && <p>{tagline}</p>}
              {scenes.length > 0 && (
                <fieldset className="stack go-to-choices">
                  <legend className="w-label">{t("startWith")}</legend>
                  <label className="row">
                    <input type="radio" name="go-to-start" checked={!start} onChange={() => setStartWith(null)} />
                    {t("justArrive")}
                  </label>
                  {scenes.map((s) => (
                    <label key={s.id} className="row">
                      <input
                        type="radio"
                        name="go-to-start"
                        checked={start?.id === s.id}
                        onChange={() => setStartWith(s.id)}
                      />
                      {s.title} <span className="chip">{tStatus(s.status ?? "planned")}</span>
                    </label>
                  ))}
                </fieldset>
              )}
            </>
          )}
          {making && (
            <>
              <h3 className="head">{name}</h3>
              <p>{t("startsEmpty")}</p>
              {spots.length > 1 && (
                <fieldset className="stack go-to-choices">
                  <legend className="w-label">{t("whereIsIt")}</legend>
                  {spots.map((s, i) => (
                    <label key={s.at} className="row">
                      <input type="radio" name="go-to-spot" checked={spot === s} onChange={() => setSpotAt(i)} />
                      {t(`spot.${s.at}`, { place: s.title })}
                    </label>
                  ))}
                </fieldset>
              )}
            </>
          )}
          {asksShow && (
            <label className="row">
              <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
              {t("show")}
            </label>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {found || making ? (
            <button className="btn primary" aria-busy={busy} disabled={busy} onClick={handleGo}>
              {found ? t("go", { place: found.title }) : t("makeAndGo")}
            </button>
          ) : (
            <p className="dim">{t("choose")}</p>
          )}
        </div>
      </div>
    </FloatingSheet>
  );
}
