"use client";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { canInCampaign, type LiveState, type Me, type SpendRequest } from "@inconsistable/core-schema";
import { compileRuleset, type Ruleset } from "@inconsistable/rules-engine";

import { RequestItem } from "@/components/gm/request-bar/components/request-item/request-item";
import { REQUEST_BAR_ID, REQUEST_SETTLE_MS } from "@/components/gm/request-bar/constants";
import type { Send } from "@/hooks/use-table/use-table";
import { requestRows } from "@/lib/spend-request/spend-request";
import { costText, inputsText, offersOf, spendOf, type Spent } from "@/lib/spends/spends";

type RequestBarProps = {
  me: Me;
  state: LiveState;
  /** The resource labels of the pinned ruleset; an id stands in when it is not loaded. */
  labels: ReadonlyMap<string, string>;
  /** The pinned ruleset, for a spend-ask's label and cost (house decision #84). */
  ruleset: Ruleset | null;
  send: Send;
  /** An asked spend was approved: what it was taken with, for the table it opens next. */
  onSpent: (spent: Spent) => void;
};

// A compact bar under the GM's tabs while players are waiting on a spend: who asks for what, Approve or Deny (a reason
// is optional). Approving spends through the normal delta path, so Undo takes it back. A seat that may not answer (a
// co-GM without `session`, who sees a spend a shared pool pays for, house decision #84) only reads it.
export function RequestBar({ me, state, labels, ruleset, send, onSpent }: RequestBarProps) {
  const t = useTranslations("spendRequest");
  const canAnswer = canInCampaign({ ctx: me, perm: "request:resolve" });
  // The rows shown, in the order they came: one that is answered or withdrawn keeps its row, so the next one's Approve
  // does not move under a finger that was meant for it. Only so many are kept; when one more goes and the rest do move,
  // their buttons take no tap for a moment.
  const [rows, setRows] = useState<readonly SpendRequest[]>([]);
  const [moves, setMoves] = useState(0);
  const [settled, setSettled] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const compiled = useMemo(() => {
    const c = ruleset === null ? null : compileRuleset(ruleset);
    return c?.ok ? c.compiled : null;
  }, [ruleset]);
  const live = new Map(state.requests.map((q) => [q.id, q]));
  const next = requestRows({ rows, live: state.requests });
  if (next.rows !== rows) setRows(next.rows);
  if (next.moved) setMoves(moves + 1);

  // External system: the clock. The moment after a move ends.
  useEffect(() => {
    const timer = setTimeout(() => setSettled(moves), REQUEST_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [moves]);
  // The same moment after the last answer: its row stays, so a second tap does not land on what is under the bar.
  const over = live.size === 0 && rows.length > 0;
  useEffect(() => {
    if (!over) return;
    const timer = setTimeout(() => setRows([]), REQUEST_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [over]);
  if (rows.length === 0) return null;

  // The name of an item a character holds, for what an acquired fitting goes on.
  const itemName = (actorId: string | null, itemId: string | undefined) =>
    itemId === undefined
      ? undefined
      : state.actors.find((a) => a.id === actorId)?.items?.find((x) => x.id === itemId)?.name;

  // A spend-ask in the ruleset's words: its label, its inputs and what it would cost now.
  const spendText = (q: SpendRequest): string => {
    const spend = spendOf(ruleset, q);
    const actor = state.actors.find((a) => a.id === q.actorId);
    const inputs = q.inputs ?? {};
    const plan =
      ruleset && actor && spend
        ? offersOf({
            ruleset,
            compiled,
            table: state,
            actor,
            characters: state.actors.filter((a) => a.kind === "pc").length,
            inputs: { [spend.id]: inputs },
          }).find((o) => o.spend.id === spend.id)?.plan
        : null;
    const cost = plan ? costText({ costs: plan.costs, labels }) : "";
    return [spend?.label ?? q.spendId ?? "", inputsText({ spend, inputs }), cost].filter((x) => x !== "").join(" · ");
  };

  return (
    <section
      id={REQUEST_BAR_ID}
      className="request-bar stack"
      aria-label={t("barTitle")}
      data-moved={moves !== settled}
      tabIndex={-1}
    >
      {rows.map((row) => {
        const q = live.get(row.id) ?? row;
        return (
          <RequestItem
            key={q.id}
            request={q}
            canAnswer={canAnswer}
            name={state.actors.find((a) => a.id === q.actorId)?.name ?? ""}
            label={
              q.acquire
                ? q.acquire.name
                : q.spendId !== null
                  ? spendText(q)
                  : (labels.get(q.resourceId ?? "") ?? q.resourceId ?? "")
            }
            host={q.acquire?.line?.split("/").slice(1).join("/") ?? itemName(q.actorId, q.acquire?.to)}
            gone={!live.has(q.id)}
            ruleset={ruleset}
            send={send}
            onAnswer={setError}
            onSpent={onSpent}
          />
        );
      })}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
