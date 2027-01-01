"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionInput, Clock } from "@inconsistable/core-schema";

import { ClocksPanel } from "@/components/gm/track/components/clocks-panel/clocks-panel";
import { FloatingSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import type { Send } from "@/hooks/use-table/use-table";

type ClocksButtonProps = { clocks: readonly Clock[]; entries: readonly { id: string; title: string }[]; send: Send };

// CLOCKS in the GM's "⋯" menu, from any tab: they need no fight and no session.
export function ClocksButton({ clocks, entries, send }: ClocksButtonProps) {
  const t = useTranslations("clocks");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (a: ActionInput) => {
    const r = await send(a);
    setError(r.ok ? null : r.error);
    return r.ok;
  };
  return (
    <>
      <button className="act" aria-expanded={open} onClick={() => setOpen(true)}>
        {t("title")}
      </button>
      {open && (
        <FloatingSheet title={t("title")} onClose={() => setOpen(false)}>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <ClocksPanel clocks={clocks} entries={entries} run={run} />
        </FloatingSheet>
      )}
    </>
  );
}
