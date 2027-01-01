"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { PoolState } from "@inconsistable/core-schema";

import { FloatingSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import { PoolsView, type PoolsViewProps } from "@/components/ui/pools-view/pools-view";

type PoolCellProps = Required<Pick<PoolsViewProps, "steps" | "send">> & { pool: PoolState };

// A shared pool on the phone's strip (house decision #252): its value beside the character's own, once, on every tab.
// Where this seat may change it, a tap opens its − and +.
export function PoolCell({ pool, steps, send }: PoolCellProps) {
  const t = useTranslations("pools");
  const [open, setOpen] = useState(false);
  const can = steps(pool);
  const value = (
    <>
      {pool.value}
      {pool.max !== null && <span className="value-max"> / {pool.max}</span>}
    </>
  );
  const label =
    pool.max !== null
      ? t("valueOf", { label: pool.label, value: pool.value, max: pool.max })
      : t("value", { label: pool.label, value: pool.value });
  return (
    <div className="value-cell" data-pool={pool.id}>
      <dt>{pool.label}</dt>
      <dd>
        {can.dec || can.inc ? (
          <button className="pool-open" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
            {value}
          </button>
        ) : (
          value
        )}
        {open && (
          <FloatingSheet title={pool.label} onClose={() => setOpen(false)}>
            <PoolsView pools={[pool]} steps={steps} send={send} />
          </FloatingSheet>
        )}
      </dd>
    </div>
  );
}
