"use client";
import { useTranslations } from "next-intl";

import type { Actor } from "@inconsistable/core-schema";

import { ActorPicture } from "@/components/ui/actor-picture/actor-picture";
import type { PartyCard as CardModel } from "@/lib/party-card/party-card";

type PartyCardProps = {
  campaignId: string;
  actor: Actor;
  card: CardModel;
  /** Who plays it ("Played by Ana", "Open seat"). */
  seat: string;
  objectives: { total: number; done: number };
  /** Its XP earned, where the ruleset keeps XP (house decision #64); null otherwise. */
  xp: number | null;
  /** Opens its drawer; null while the ruleset has not arrived, which leaves the card disabled. */
  onOpen: ((actorId: string) => void) | null;
  /** Its drawer is the one open. */
  open: boolean;
};

// One character on PARTY (house decision #222): its picture, name, line and player, its health as bars, its other
// numbers in one line, the states that hold, its Conditions and its objectives. The whole card is one button: it opens
// the drawer.
export function PartyCard({ campaignId, actor, card, seat, objectives, xp, onOpen, open }: PartyCardProps) {
  const t = useTranslations("party");
  return (
    // Its name is its text (name, player, each bar's numbers), read in full; the drawer it opens is a dialog.
    <button
      className="card party-card"
      aria-haspopup="dialog"
      data-open={open || undefined}
      disabled={onOpen === null}
      onClick={() => onOpen?.(actor.id)}
    >
      <span className="party-card-head">
        <ActorPicture campaignId={campaignId} actor={actor} />
        <span className="stack" style={{ gap: 2, minWidth: 0 }}>
          <strong className="party-card-name">{actor.name}</strong>
          {card.line && <span className="small dim">{card.line}</span>}
          <span className="small">{seat}</span>
        </span>
      </span>
      {card.bars.map((b) => {
        const percent = Math.round((b.left / b.max) * 100);
        return (
          <span key={b.id} className="party-vital" data-stat={b.id}>
            {/* The bar's own label says it all to a screen reader; the words above it are for the eye. */}
            <span className="small" aria-hidden>
              {b.label}
            </span>
            <strong className="small party-num" aria-hidden>
              {t("leftOf", { left: b.left, max: b.max })}
            </strong>
            <span
              className="bar"
              role="img"
              aria-label={t("barLabel", { label: b.label, left: b.left, max: b.max })}
              data-low={percent <= 25}
            >
              <span style={{ transform: `scaleX(${percent / 100})` }} />
            </span>
          </span>
        );
      })}
      {(card.numbers.length > 0 || xp !== null) && (
        <span className="small party-numbers">
          {card.numbers.map((n) => (
            <span key={n.id} data-stat={n.id}>
              {n.label} <strong>{n.value}</strong>
            </span>
          ))}
          {xp !== null && <span data-stat="xp">{t.rich("xpShort", { xp, b: (x) => <strong>{x}</strong> })}</span>}
        </span>
      )}
      {(card.states.length > 0 || card.conditions.length > 0 || objectives.total > 0) && (
        <span className="row small" style={{ gap: "2px 10px" }}>
          {card.states.map((s) => (
            <span key={s} className="chip" data-state="health">
              {s}
            </span>
          ))}
          {card.conditions.map((c) => (
            <span key={c.id} className="chip" data-condition={c.id}>
              {c.label}
            </span>
          ))}
          {objectives.total > 0 && (
            <span className="dim" data-objectives="true">
              {t("objectivesLine", objectives)}
            </span>
          )}
        </span>
      )}
    </button>
  );
}
