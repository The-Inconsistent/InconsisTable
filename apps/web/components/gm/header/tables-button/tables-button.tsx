"use client";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";

import type { ActionInput, BookSource, LiveState, Me } from "@inconsistable/core-schema";
import { compileRuleset, type Ruleset } from "@inconsistable/rules-engine";

import { TablesPanel } from "@/components/gm/track/components/tables-panel/tables-panel";
import type { RequestPage, Send } from "@/hooks/use-table/use-table";
import { trackTables } from "@/lib/track-tables/track-tables";

type TablesButtonProps = {
  me: Me;
  state: LiveState;
  ruleset: Ruleset;
  books: readonly BookSource[];
  requestPage: RequestPage;
  send: Send;
};

// TABLES in the GM's "⋯" menu, from any tab: every table of the ruleset that nothing else rolls (house decision #225). In
// a fight the ones that apply to the selected combatant are on its panel, so the page itself lists none.
export function TablesButton({ me, state, ruleset, books, requestPage, send }: TablesButtonProps) {
  const t = useTranslations("tables");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const compiled = useMemo(() => {
    const c = open ? compileRuleset(ruleset) : null;
    return c?.ok ? c.compiled : null;
  }, [open, ruleset]);
  const hasGm = me.tableMode === "gm";
  const { listed } = trackTables({ ruleset, panelFor: null, hasGm });
  if (listed.length === 0) return null;

  const ask = async (a: ActionInput) => {
    const r = await send(a);
    setError(r.ok ? null : r.error);
    return r;
  };
  return (
    <>
      <button className="act" aria-expanded={open} onClick={() => setOpen(true)}>
        {t("title")}
      </button>
      {/* On the table's surface: the band and the menu's card would pin the drawer to themselves. */}
      {open &&
        createPortal(
          <TablesPanel
            campaignId={state.campaign.id}
            ruleset={ruleset}
            compiled={compiled}
            listed={listed}
            rolls={state.rolls}
            dealt={state.dealt}
            actors={state.actors}
            fighting={state.encounter?.combatants.map((c) => c.actorId) ?? []}
            hasGm={hasGm}
            campaign={state.campaign.fields}
            pools={state.pools}
            books={books}
            requestPage={requestPage}
            ask={ask}
            error={error}
            opened={null}
            onClose={() => setOpen(false)}
          />,
          document.querySelector(".surface-table") ?? document.body,
        )}
    </>
  );
}
