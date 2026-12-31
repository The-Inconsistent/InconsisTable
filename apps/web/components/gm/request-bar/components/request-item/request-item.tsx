"use client";
import { useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";

import type { SpendRequest } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import type { Send } from "@/hooks/use-table/use-table";
import { changeFields, itemChange } from "@/lib/acquire-change/acquire-change";
import { REQUEST_NOTE_MAX } from "@/lib/spend-request/spend-request";
import type { Spent } from "@/lib/spends/spends";

type RequestItemProps = {
  request: SpendRequest;
  /** This seat holds `request:resolve`; without it the row is only read. */
  canAnswer: boolean;
  /** The character who asks, and what for, in the ruleset's words. */
  name: string;
  label: string;
  /** What an acquired fitting goes on. */
  host: string | undefined;
  /** Answered or withdrawn: the row keeps its place, struck out, with nothing to tap. */
  gone: boolean;
  ruleset: Ruleset | null;
  send: Send;
  /** Its answer went through (null), or was refused with this. */
  onAnswer: (error: string | null) => void;
  onSpent: (spent: Spent) => void;
};

// One waiting request: who asks for what and, for a seat that may answer, Approve or Deny (a reason is optional) and
// CHANGE on an acquisition. Each row holds its own open form, so opening one never folds another above it.
export function RequestItem({
  request: q,
  canAnswer,
  name,
  label,
  host,
  gone,
  ruleset,
  send,
  onAnswer,
  onSpent,
}: RequestItemProps) {
  const t = useTranslations("spendRequest");
  const id = useId();
  const [denying, setDenying] = useState(false);
  const [reason, setReason] = useState("");
  // CHANGE on an acquisition (house decision #196): whether it is open, and what the GM typed for it.
  const [changing, setChanging] = useState(false);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [tags, setTags] = useState("");

  const spent = q.spendId !== null || q.acquire !== undefined;
  const values = { name, amount: q.amount ?? 0, label };
  // An acquisition (house decision #102): the entry, and what a fitting goes on.
  const now = q.acquire
    ? host
      ? t("acquireOn", { name, item: q.acquire.name, host })
      : t("acquires", { name, item: q.acquire.name })
    : spent
      ? t("othersAsk", values)
      : t("asks", values);
  // A gone row keeps the words it had: its cost read again now could wrap differently and move the rows under it.
  const [asks, setAsks] = useState(now);
  if (!gone && asks !== now) setAsks(now);

  // APPROVE: spends the amount; a refusal (the resource is gone, the character deleted) stays on the bar.
  const handleApprove = async () => {
    const r = await send({ type: "request.approve", id: q.id });
    onAnswer(r.ok ? null : r.error);
    if (r.ok && q.spendId !== null && q.actorId !== null)
      onSpent({ actorId: q.actorId, spendId: q.spendId, inputs: q.inputs ?? {} });
  };
  // APPROVE WITH CHANGES: the acquisition's Test reads the entry with what the GM typed, for this call only.
  const handleApproveChanged = async (e: FormEvent) => {
    e.preventDefault();
    const fields = ruleset && q.acquire ? changeFields({ ruleset, type: q.acquire.type }) : [];
    const item = itemChange({ fields, typed, tags });
    const r = await send({ type: "request.approve", id: q.id, ...(item ? { item } : {}) });
    onAnswer(r.ok ? null : r.error);
  };
  // CHANGE: opens the change form, or closes it, starting blank.
  const handleChanging = () => {
    setChanging(!changing);
    setTyped({});
    setTags("");
  };
  // DENY: answers with the reason, if any.
  const handleDeny = async (e: FormEvent) => {
    e.preventDefault();
    const r = await send({ type: "request.deny", id: q.id, reason: reason.trim() || undefined });
    onAnswer(r.ok ? null : r.error);
  };

  return (
    <div className="request-item stack" inert={gone}>
      <div className="row request-line">
        <span className="request-text">
          <strong>{asks}</strong>
          {q.note && <span className="dim"> {q.note}</span>}
        </span>
        {canAnswer && (
          <span className="row">
            <button
              className="btn sm primary"
              aria-label={spent ? t("spendApproveAria", values) : t("approveAria", values)}
              onClick={handleApprove}
            >
              {t("approve")}
            </button>
            {q.acquire && ruleset && (
              <button
                className="btn sm"
                aria-label={t("changeAria", { name, item: q.acquire.name })}
                aria-expanded={changing}
                onClick={handleChanging}
              >
                {t("change")}
              </button>
            )}
            <button
              className="btn sm"
              aria-label={spent ? t("spendDenyAria", values) : t("denyAria", values)}
              aria-expanded={denying}
              onClick={() => setDenying(!denying)}
            >
              {t("deny")}
            </button>
          </span>
        )}
      </div>
      {canAnswer && changing && q.acquire && ruleset && (
        <form className="stack" onSubmit={handleApproveChanged}>
          <p className="small dim">{t("changeHint")}</p>
          {changeFields({ ruleset, type: q.acquire.type }).map((f) => (
            <label key={f.id} className="row">
              <span>{f.label}</span>
              {f.options ? (
                <select value={typed[f.id] ?? ""} onChange={(e) => setTyped({ ...typed, [f.id]: e.target.value })}>
                  <option value="">{t("changeKeep")}</option>
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  inputMode="numeric"
                  size={5}
                  value={typed[f.id] ?? ""}
                  placeholder={t("changeKeep")}
                  onChange={(e) => setTyped({ ...typed, [f.id]: e.target.value })}
                />
              )}
            </label>
          ))}
          <label className="row">
            <span>{t("changeTags")}</span>
            <input value={tags} placeholder={t("changeKeep")} onChange={(e) => setTags(e.target.value)} />
          </label>
          <button className="btn sm primary" type="submit">
            {t("approveChanged")}
          </button>
        </form>
      )}
      {canAnswer && denying && (
        <form className="row" onSubmit={handleDeny}>
          <label htmlFor={id}>{t("reason")}</label>
          <input id={id} value={reason} maxLength={REQUEST_NOTE_MAX} onChange={(e) => setReason(e.target.value)} />
          <button className="btn sm" type="submit">
            {t("denySend")}
          </button>
        </form>
      )}
    </div>
  );
}
