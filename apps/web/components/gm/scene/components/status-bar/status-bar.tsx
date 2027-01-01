"use client";
import { useTranslations } from "next-intl";

import type { LineSender } from "@/hooks/use-line-sender/use-line-sender";

type StatusBarProps = { sender: LineSender };

// What ends the scene being played (house decision #250): FINISHED, TAKE BACK of the room's latest begin with the place
// it went to and the names it revealed, and the line saying what was just sent.
export function StatusBar({ sender }: StatusBarProps) {
  const t = useTranslations("prep");
  const { taken, takenFrom, sent, revealedTitles } = sender;
  return (
    <div className="status-bar">
      <div className="row" role="group" aria-label={t("sceneStatus")}>
        <button className="act" onClick={sender.handleFinish}>
          {t("finish")}
        </button>
        {taken && (
          <button className="act" onClick={sender.handleTakeBack}>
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
