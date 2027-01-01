"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { PoolState } from "@inconsistable/core-schema";

import type { Send } from "@/hooks/use-table/use-table";
import { poolStepLimits } from "@/lib/pools/pools";

export type PoolsViewProps = {
  pools: readonly PoolState[];
  /** Which buttons a pool gets; leave out (the TV) for a read-only list. */
  steps?: (pool: PoolState) => { dec: boolean; inc: boolean };
  send?: Send;
};

// The shared pools a seat received, side by side: the value in a seal, its label and maximum beside it. A button the seat
// may not press is not drawn; the server is the authority and its refusal shows under the list. Nothing when there are none.
export function PoolsView({ pools, steps, send }: PoolsViewProps) {
  const t = useTranslations("pools");
  const [error, setError] = useState<string | null>(null);
  if (pools.length === 0) return null;

  // STEP: adds or takes one from a pool; the server clamps and may refuse.
  const step = async (pool: PoolState, delta: number) => {
    if (!send) return;
    const r = await send({
      type: "rule.op",
      primitive: "resource.capped",
      op: "adjustPool",
      input: { resource: pool.id, delta },
    });
    setError(r.ok ? null : r.error);
  };

  return (
    <div className="stack pools-view">
      <ul className="pool-lines">
        {pools.map((pool) => {
          const can = send && steps ? steps(pool) : { dec: false, inc: false };
          const { decDisabled, incDisabled } = poolStepLimits(pool);
          return (
            <li key={pool.id} className="pool-line" data-stat={pool.id} data-kind="pool">
              {can.dec && (
                <button
                  className="btn step"
                  aria-label={t("take", { label: pool.label })}
                  disabled={decDisabled}
                  onClick={() => step(pool, -1)}
                >
                  −
                </button>
              )}
              <strong
                className="pool-seal"
                aria-label={
                  pool.max !== null
                    ? t("valueOf", { label: pool.label, value: pool.value, max: pool.max })
                    : t("value", { label: pool.label, value: pool.value })
                }
              >
                {pool.value}
              </strong>
              {can.inc && (
                <button
                  className="btn step"
                  aria-label={t("add", { label: pool.label })}
                  disabled={incDisabled}
                  onClick={() => step(pool, 1)}
                >
                  +
                </button>
              )}
              <span className="pool-name">
                {pool.label}
                {pool.max !== null && <span className="dim"> / {pool.max}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
