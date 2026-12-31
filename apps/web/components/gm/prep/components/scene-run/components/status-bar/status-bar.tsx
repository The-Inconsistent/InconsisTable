"use client";
import { useTranslations } from "next-intl";

import { SceneStatus, type CodexEntry } from "@inconsistable/core-schema";

import type { LineSender } from "@/hooks/use-line-sender/use-line-sender";

type StatusBarProps = {
  scene: CodexEntry;
  sender: LineSender;
  /** The statuses offered; the AREA tab offers only `done`. */
  statuses?: readonly SceneStatus[];
  /** Text buttons, on the page of the scene being played. */
  quiet?: boolean;
};

// The scene's status buttons (PLAY THIS SCENE begins it), TAKE BACK of the room's latest begin with the place it
// went to and the names it revealed, and the line saying what was just sent.
export function StatusBar({ scene, sender, statuses = SceneStatus.options, quiet = false }: StatusBarProps) {
  const t = useTranslations("prep");
  const { taken, takenFrom, sent, revealedTitles } = sender;
  const look = quiet ? "act" : "btn sm";
  return (
    <div className="status-bar">
      <div className="row" role="group" aria-label={t("sceneStatus")}>
        {statuses.map((s) => (
          <button key={s} className={look} aria-pressed={scene.status === s} onClick={sender.handleStatus(s)}>
            {t(`setStatus.${s}`)}
          </button>
        ))}
        {taken && (
          <button className={look} onClick={sender.handleTakeBack}>
            {t("takeBack", { title: taken.scene.title })}
          </button>
        )}
      </div>
      {takenFrom && <p className="small dim">{t("takeBackFrom", { place: takenFrom })}</p>}
      {/* The place it went to is said already. */}
      {taken && revealedTitles && revealedTitles !== takenFrom && (
        <p className="small dim">{t("takeBackRevealed", { titles: revealedTitles })}</p>
      )}
      {sent && (
        <p className="small" role="status">
          {sent}
        </p>
      )}
    </div>
  );
}
