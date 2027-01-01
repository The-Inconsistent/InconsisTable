"use client";
import { useState, type ReactNode } from "react";

import type { ChecklistAnchor } from "@inconsistable/rules-engine";

import { anchorId } from "@/lib/checklist/checklist";

type Way = { label: string; onTap: () => void };
type PinFoldProps = {
  anchor?: ChecklistAnchor;
  label: string;
  /** What the room has, on the line itself. */
  value: string;
  /** Shown when the fold is open: what having none means, and where a seat with no version of its own imports one. */
  hint: ReactNode;
  importFirst: ReactNode;
  canEdit: boolean;
  startOpen?: boolean;
  /** The seat's own versions to pick from, and the one the room has. */
  pickId: string;
  pickLabel: string;
  versions: readonly { id: string; label: string }[];
  current: string | undefined;
  take: { label: string; onTap: (versionId: string) => void };
  leave: Way | undefined;
  busy: boolean;
  error: string | undefined;
};

// RULES › This room: the one ruleset or World the room has, a line that opens on the seat's own versions to change it and
// the way to have none. A seat that may not change it reads the line alone.
export function PinFold(props: PinFoldProps) {
  const { label, value, hint, importFirst, canEdit, versions, current, take, leave, busy, error } = props;
  const id = props.anchor && anchorId(props.anchor);
  const [pick, setPick] = useState(versions.find((v) => v.id === current)?.id ?? versions[0]?.id ?? "");
  const line = (
    <>
      {label} <span className="rules-value">{value}</span>
    </>
  );

  if (!canEdit)
    return (
      <div className="fold" id={id} tabIndex={-1}>
        <p className="act-label">{line}</p>
      </div>
    );
  return (
    <details className="fold" id={id} tabIndex={-1} open={props.startOpen}>
      <summary className="act-label">{line}</summary>
      {hint && <p className="dim">{hint}</p>}
      {importFirst && <p className="dim">{importFirst}</p>}
      <div className="row">
        {versions.length > 0 && (
          <select
            id={props.pickId}
            aria-label={props.pickLabel}
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            disabled={busy}
          >
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        )}
        {pick !== "" && pick !== current && (
          <button className="btn primary" disabled={busy} onClick={() => take.onTap(pick)}>
            {take.label}
          </button>
        )}
        {leave && (
          <button className="act" disabled={busy} onClick={leave.onTap}>
            {leave.label}
          </button>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </details>
  );
}
