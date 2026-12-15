"use client";
import { useTranslations } from "next-intl";

import type { ActorItem } from "@inconsistable/core-schema";

import { ItemLine } from "@/components/sheet/components/item-line/item-line";
import { Cite } from "@/components/ui/cite/cite";
import { fittedToLine, withFitted } from "@/lib/items/items";
import type { WidgetModel } from "@/lib/sheet-widgets/sheet-widgets";

import type { WidgetEnv } from "../types";

type CardsProps = { model: Extract<WidgetModel, { widget: "cards" }>; env: WidgetEnv };

// Datacards for what the saved build holds, read as the ledger lines are: a name, a short stat line, its tags and a
// cite; never the books' wording, which is not in the data. Weapons are a table (name and rules, damage, AP); armour
// and gear a line each; powers a card with their numbers and the importer's summary.
export function Cards({ model, env }: CardsProps) {
  // The items of this variant's kinds (house decision #95), each with what is fitted to it, below the build's lines.
  const held = model.items.length > 0 && (
    <ul className="w-kits" aria-label={env.actor.name}>
      {model.items.map((l) => (
        <ItemLine key={l.item.id} line={l} env={env} />
      ))}
    </ul>
  );
  return (
    <>
      <CardLines model={model} env={env} />
      {held}
    </>
  );
}

// The saved build's lines of the variant.
function CardLines({ model, env }: CardsProps) {
  const t = useTranslations("sheet.ledger");
  const tw = useTranslations("sheet.widget");
  const ti = useTranslations("sheet.items");
  const { lines, variant } = model;
  // A build line's numbers with what is fitted to it, as the server names a line (house decision #102).
  const fitted = <T extends Record<string, unknown>>(ref: string, card: T) =>
    withFitted({ card, fitted: (env.actor.items ?? []).filter((x) => x.fittedLine === ref) });
  // Every item fitted to the line is named, whether or not it changed a number or Trait (a sight changes neither).
  const onLine = (ref: string) => fittedToLine({ items: env.actor.items ?? [], ref });
  const withList = (on: readonly { name: string }[]) =>
    on.length > 0 ? tw("with", { list: on.map((x) => x.name).join(", ") }) : null;
  const handleTakeOff = (x: ActorItem) => async () => {
    const result = await env.send({ type: "item.fit", itemId: x.id, to: null });
    env.onError(result.ok ? null : result.error);
  };
  const takeOffs = (on: readonly ActorItem[], host: string) =>
    !env.readOnly &&
    !env.still &&
    on.map((x) => (
      <span key={x.id} className="row small item-fitted">
        <span>{ti("fitted", { name: x.name })}</span>
        <button className="btn sm" onClick={handleTakeOff(x)} aria-label={ti("takeOffLabel", { name: x.name, host })}>
          {ti("takeOff")}
        </button>
      </span>
    ));
  const cite = (c: string | undefined) =>
    c && <Cite cite={c} ruleset={env.ruleset} books={env.books} requestPage={env.requestPage} />;
  if (variant === "weapons")
    return (
      lines.weapons.length > 0 && (
        <div role="table" className="w-cards" aria-label={model.label ?? t("weapons")}>
          <div role="row" className="w-cards-row w-cards-head">
            <span role="columnheader">{tw("name")}</span>
            <span role="columnheader">{tw("damage")}</span>
            <span role="columnheader">{tw("ap")}</span>
          </div>
          {lines.weapons.map((line, i) => {
            const ref = `weapons/${line.name}`;
            const on = onLine(ref);
            const w = fitted(ref, line);
            return (
              <div key={i} role="row" className="w-cards-row">
                <span role="rowheader" className="w-cards-name">
                  <b>{w.count && w.count > 1 ? t("count", { name: w.name, count: w.count }) : w.name}</b>
                  <span className="w-cards-rules">
                    {[
                      t("range", { range: w.range.join(" / ") }),
                      w.salvo !== undefined && w.salvo !== null ? t("salvo", { salvo: w.salvo }) : null,
                      ...w.traits,
                      withList(on),
                    ]
                      .filter((x) => x !== null)
                      .join(" · ")}
                  </span>
                  {takeOffs(on, w.name)}
                </span>
                <span role="cell" className="w-cards-num">
                  {w.damage}
                  <small>{tw("ed", { ed: String(w.ed) })}</small>
                </span>
                <span role="cell" className="w-cards-num">
                  {w.ap ? w.ap : "–"}
                </span>
              </div>
            );
          })}
        </div>
      )
    );
  if (variant === "armour") {
    const ref = lines.armour && `armour/${lines.armour.name}`;
    const on = ref ? onLine(ref) : [];
    const a = lines.armour && ref && fitted(ref, lines.armour);
    return (
      a && (
        <p className="w-kit">
          <b>{a.name}</b>
          {[t("armour", { ar: a.ar }), ...a.traits, withList(on)]
            .filter((x) => x !== null)
            .map((x) => ` · ${x}`)
            .join("")}
          {takeOffs(on, a.name)}
        </p>
      )
    );
  }
  if (variant === "gear")
    return (
      <ul className="w-kits">
        {lines.gear.map((g, i) => (
          <li key={i} className="w-kit">
            {g}
          </li>
        ))}
      </ul>
    );
  return (
    <ul className="w-kits">
      {lines.powers.map((p, i) => (
        <li key={i} className="w-kit w-kit-card">
          <span className="stack" style={{ gap: 2 }}>
            <b>{p.name}</b>
            <span className="small">
              {t("power", { dn: String(p.dn), activation: p.activation, duration: p.duration, range: p.range })}
            </span>
            {p.summary && <span className="small dim">{p.summary}</span>}
          </span>
          {cite(p.page)}
        </li>
      ))}
    </ul>
  );
}
