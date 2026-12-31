"use client";
import { useTranslations } from "next-intl";
import { useState, type ChangeEvent } from "react";

import { SceneStatus, type ActionInput, type ActionResult, type CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import type { SceneSection } from "@/components/gm/prep/components/scene-editor/scene-editor";
import { BeginButtons } from "@/components/gm/scene/components/begin-buttons/begin-buttons";
import { PrintScene } from "@/components/print/print-scene/print-scene";
import { EntryPath } from "@/components/ui/entry-path/entry-path";
import { Menu } from "@/components/ui/menu/menu";
import { sceneFixes } from "@/lib/scene-play/scene-play";
import type { PrepWorld } from "@/lib/scene-prep/scene-prep";

type PageHeadProps = {
  /** The scene, or the place, the page is of. */
  scene: CodexEntry;
  /** The scenes of its adventure, itself among them; none for a place. */
  siblings: readonly CodexEntry[];
  entries: readonly CodexEntry[];
  ruleset: Ruleset | null;
  /** The seat holds `codex:read_secret`: only then do `gm` fields count as fixes. */
  secrets: boolean;
  world: PrepWorld;
  campaignId: string;
  /** Where the party is; null when nowhere yet. */
  here: CodexEntry | null;
  act: (a: ActionInput) => Promise<ActionResult>;
  /** Back to the board, also once the entry is deleted. */
  onBoard: () => void;
  onFlip: (id: string) => void;
  onOpenCodex: (entryId: string) => void;
  /** BEGIN played the scene, or the party went to the place: the shell goes to the AREA tab. */
  onPlay: () => void;
  /** A thing to fix: opens the part it is in. */
  onEdit: (part: SceneSection) => void;
};

// The current tab, when it is off the strip's end, is brought to its middle as the page opens; the page stays put.
const showTab = (el: HTMLElement | null) => {
  const strip = el?.parentElement;
  if (!el || !strip) return;
  const left = el.offsetLeft - strip.offsetLeft;
  if (left + el.offsetWidth > strip.clientWidth) strip.scrollTo({ left: left - strip.clientWidth / 2 });
};

// The top of a scene's or a place's page (house decision #255): the way back and the scenes beside it (a place: what it
// is in), the title with BEGIN or GO TO, what is left to fix, and the "⋯" menu with what is seldom needed.
export function PageHead({
  scene,
  siblings,
  entries,
  ruleset,
  secrets,
  world,
  campaignId,
  here,
  act,
  onBoard,
  onFlip,
  onOpenCodex,
  onPlay,
  onEdit,
}: PageHeadProps) {
  const t = useTranslations("prep");
  const tCodex = useTranslations("codex");
  const tGo = useTranslations("area.goToSheet");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const isPlace = scene.kind === "location";
  const fixes = sceneFixes({ ruleset, scene, entries, secrets });

  // BEGIN plays this scene, GO TO takes the party to this place; then the AREA tab. A refusal stays on the page.
  const play = async (a: ActionInput) => {
    const r = await act(a);
    if (r.ok) onPlay();
    return r;
  };
  const handleGo = async () => {
    setBusy(true);
    await play({ type: "area.enter", locationId: scene.id });
    setBusy(false);
  };
  // The status, for what BEGIN and FINISHED do not say; the scene stays where it is on the board.
  const handleStatus = async (e: ChangeEvent<HTMLSelectElement>) => {
    await act({ type: "codex.save", id: scene.id, kind: "scene", status: e.target.value as SceneStatus });
  };
  // DELETE, after the confirm step: codex.delete as CODEX's entry editor sends it; a refusal shows above.
  const handleDelete = async () => {
    const r = await act({ type: "codex.delete", id: scene.id });
    if (r.ok) onBoard();
  };

  return (
    <header className="prep-head">
      <div className="prep-nav">
        <button className="act" onClick={onBoard}>
          {t("toBoard")}
        </button>
        {isPlace ? (
          <EntryPath entries={entries} entry={scene} onOpen={onFlip} />
        ) : (
          siblings.length > 1 && (
            <nav className="scene-strip" aria-label={t("page.strip")}>
              {siblings.map((s) => (
                <button
                  key={s.id}
                  ref={s.id === scene.id ? showTab : undefined}
                  className="moment"
                  aria-current={s.id === scene.id ? "page" : undefined}
                  onClick={() => onFlip(s.id)}
                >
                  {s.title}
                </button>
              ))}
            </nav>
          )
        )}
      </div>
      <div className="prep-title">
        <h2 className="head">{scene.title}</h2>
        {!isPlace && scene.status && scene.status !== "planned" && (
          <span className="small scene-state">{tCodex(`status.${scene.status}`)}</span>
        )}
        <div className="prep-go">
          {!isPlace ? (
            scene.status !== "active" && <BeginButtons scene={scene} entries={entries} here={here} act={play} />
          ) : here?.id === scene.id ? (
            <span className="here-mark">{t("places.here")}</span>
          ) : (
            <button className="btn primary" disabled={busy} onClick={handleGo}>
              {tGo("go", { place: scene.title })}
            </button>
          )}
          <Menu label={t("page.more", { title: scene.title })}>
            {!isPlace && (
              <label className="stack small">
                {t("sceneStatus")}
                <select id="prep-status" value={scene.status ?? "planned"} onChange={handleStatus}>
                  {/* Played is BEGIN's to say: it also reveals, and takes the party there. */}
                  {SceneStatus.options
                    .filter((s) => s !== "active" || scene.status === "active")
                    .map((s) => (
                      <option key={s} value={s}>
                        {tCodex(`status.${s}`)}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <PrintScene scene={scene} world={world} campaignId={campaignId} />
            <button className="act" onClick={() => onOpenCodex(scene.id)}>
              {t("openInCodex")}
            </button>
            {confirming ? (
              <>
                <button className="btn" onClick={handleDelete}>
                  {tCodex("confirmDelete", { title: scene.title })}
                </button>
                <button className="act" onClick={() => setConfirming(false)}>
                  {tCodex("cancel")}
                </button>
              </>
            ) : (
              <button className="act" onClick={() => setConfirming(true)}>
                {tCodex("delete")}
              </button>
            )}
          </Menu>
        </div>
      </div>
      {fixes.length > 0 && (
        <div className="prep-fixes">
          <span className="to-fix small">{t("board.toFix", { count: fixes.length })}</span>
          {fixes.map((f) => (
            <button
              key={f.kind === "field" ? f.fieldId : f.lineId}
              className="mention"
              onClick={() => onEdit(f.kind === "field" ? "fields" : "lines")}
            >
              {t(f.kind === "field" ? "page.fixField" : "page.fixExit", { label: f.label })}
            </button>
          ))}
        </div>
      )}
    </header>
  );
}
