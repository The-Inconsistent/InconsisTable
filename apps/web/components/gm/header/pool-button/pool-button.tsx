"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { PoolState } from "@inconsistable/core-schema";

import { PoolPad, type PoolPadProps } from "@/components/gm/header/pool-button/components/pool-pad/pool-pad";
import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";

type PoolButtonProps = Omit<PoolPadProps, "pool"> & { pool: PoolState };

// A pool in the GM's header: its value in a seal, its label and maximum beside it; a tap opens the pad for it. A pool only
// the GM reads wears the accent.
export function PoolButton({ pool, ...pad }: PoolButtonProps) {
  const t = useTranslations("pools");
  const [open, setOpen] = useState(false);
  const label =
    pool.max !== null
      ? t("valueOf", { label: pool.label, value: pool.value, max: pool.max })
      : t("value", { label: pool.label, value: pool.value });
  return (
    <>
      <button
        className="pool-button"
        data-secret={pool.visibility === "gm" ? "" : undefined}
        data-stat={pool.id}
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen(!open)}
      >
        <strong>{pool.value}</strong>
        <span>
          {pool.label}
          {pool.max !== null && <span className="dim"> / {pool.max}</span>}
        </span>
      </button>
      {open && (
        <BottomSheet title={pool.label} onClose={() => setOpen(false)}>
          <PoolPad pool={pool} {...pad} />
        </BottomSheet>
      )}
    </>
  );
}
