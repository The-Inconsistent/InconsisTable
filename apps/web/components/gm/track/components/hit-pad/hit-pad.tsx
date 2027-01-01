"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { Combatant, Encounter } from "@inconsistable/core-schema";

import { KEYPAD_KEYS, KEY_LABELS, type Run } from "@/components/gm/track/constants";
import { amountOf, pressKey } from "@/lib/track/track";

type HitPadProps = {
  combatant: Pick<Combatant, "actorId" | "name">;
  health: NonNullable<Encounter["health"]>;
  run: Run;
};

// The keypad of a `health.tracks` ruleset, under the row whose number was tapped: damage, healing and temporary points.
export function HitPad({ combatant: c, health, run }: HitPadProps) {
  const t = useTranslations("combatantPanel");
  const tKeys = useTranslations("keypad");
  const [entry, setEntry] = useState("");
  const [critical, setCritical] = useState(false);
  const amount = amountOf(entry);

  // KEY: one press of the keypad.
  const handleKey = (key: string) => () => setEntry((e) => pressKey({ entry: e, key }));

  // DAMAGE or HEAL: sends the typed amount to the ruleset's health track, then clears the pad when it went through.
  const handleHit = (op: "damage" | "heal") => async () => {
    if (amount === 0) return;
    const input = op === "damage" ? { actorId: c.actorId, amount, critical } : { actorId: c.actorId, amount };
    if (await run({ type: "rule.op", primitive: "health.tracks", op, input })) setEntry("");
  };

  // TEMP HP: adds the typed amount to the track's temporary points.
  const handleTemp = async () => {
    if (amount === 0 || !health.temp) return;
    const input = { actorId: c.actorId, resource: health.temp, delta: amount };
    if (await run({ type: "rule.op", primitive: "resource.capped", op: "adjust", input })) setEntry("");
  };

  return (
    <div className="stack keypad">
      <output className="keypad-out" aria-label={t("amount")}>
        {entry === "" ? "0" : entry}
      </output>
      <div className="roll-pad">
        {KEYPAD_KEYS.map((k) => (
          <button
            key={k}
            className="roll-key"
            aria-label={k === "clear" || k === "back" ? tKeys(k) : k}
            onClick={handleKey(k)}
          >
            {KEY_LABELS[k] ?? k}
          </button>
        ))}
      </div>
      <div className="row">
        <button className="btn primary" disabled={amount === 0} onClick={handleHit("damage")}>
          {t("damage")}
        </button>
        <button className="btn" disabled={amount === 0} onClick={handleHit("heal")}>
          {t("heal")}
        </button>
        {health.temp && (
          <button className="btn" disabled={amount === 0} onClick={handleTemp}>
            {t("tempHp")}
          </button>
        )}
        <label className="row" style={{ display: "flex", minHeight: 44 }}>
          <input
            type="checkbox"
            checked={critical}
            onChange={(e) => setCritical(e.target.checked)}
            style={{ minHeight: 24 }}
          />
          {t("critical")}
        </label>
      </div>
    </div>
  );
}
