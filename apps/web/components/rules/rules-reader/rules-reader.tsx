"use client";
import { useFormatter, useTranslations } from "next-intl";
import { useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";

import type { BookSource } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { Cite } from "@/components/ui/cite/cite";
import { Term } from "@/components/ui/term-card/term-card";
import type { RequestPage } from "@/hooks/use-table/use-table";
import { packLabel, RulesReply, type RulesEntry } from "@/lib/library/library";
import {
  appendPage,
  matching,
  namesakes,
  rulesUrl,
  shortOf,
  typeLabel,
  typeOptions,
} from "@/lib/rules-reader/rules-reader";
import { SHORT_LIST } from "./constants";

type RulesReaderProps = {
  campaignId: string;
  ruleset: Ruleset | null;
  /** The first page of entries, read on the server for this seat. */
  first: RulesReply;
  books: readonly BookSource[];
  requestPage: RequestPage;
};
type Ask = { q: string; type: string };
type SectionProps = { label: string; count: number; children: ReactNode };
type FoldProps = SectionProps & { startOpen?: boolean };

const START: Ask = { q: "", type: "" };

// One list at rest: a line with its count, open at once only when it is short.
function Fold({ label, count, startOpen = count <= SHORT_LIST, children }: FoldProps) {
  const format = useFormatter();
  if (count === 0) return null;
  return (
    <details className="fold" open={startOpen}>
      <summary className="act-label">
        {label} <span className="rules-value">{format.number(count)}</span>
      </summary>
      {children}
    </details>
  );
}

// One list of what was asked for; nothing at all when it has no match.
function Matches({ label, count, children }: SectionProps) {
  const format = useFormatter();
  if (count === 0) return null;
  return (
    <section>
      <h2 className="act-label">
        {label} <span className="rules-value">{format.number(count)}</span>
      </h2>
      {children}
    </section>
  );
}

// RULES, reading side (house decision #259): the search first, then short lists to open (the ruleset's conditions and
// house decisions, and the kinds of pack entries); a search or a kind picked shows the matches alone. The api cuts the
// entries down per seat; this only searches and pages them.
export function RulesReader({ campaignId, ruleset, first, books, requestPage }: RulesReaderProps) {
  const t = useTranslations("rulesReader");
  const tDuration = useTranslations("duration");
  const [q, setQ] = useState(START.q);
  const [type, setType] = useState(START.type);
  // What the lists answer: the search on screen, not the one being typed, still on its way or failed.
  const [ask, setAsk] = useState(START);
  const [found, setFound] = useState<{ entries: RulesEntry[]; total: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0); // the newest read: a reply to an older one is dropped
  const lists = useRef<HTMLDivElement>(null);
  const defs = new Map(ruleset?.entities.map((e) => [e.id, e]));
  const packNames = new Map(first.packs.map((p) => [p.slug, packLabel(p)]));

  // Reads one page of entries for what was asked, after the ones already shown.
  const read = async ({ next, shown }: { next: Ask; shown: readonly RulesEntry[] }) => {
    const n = ++turn.current;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(rulesUrl({ campaignId, ...next, offset: shown.length }));
      const page = RulesReply.safeParse(res.ok ? await res.json() : null);
      if (!page.success) throw new Error("bad reply");
      if (turn.current !== n) return;
      setAsk(next);
      setFound({ entries: appendPage({ shown, next: page.data.entries }), total: page.data.total });
    } catch {
      if (turn.current === n) setError(t("failed"));
    } finally {
      if (turn.current === n) setBusy(false);
    }
  };
  // Shows the matches of a search and a kind, or the lists again when neither is left.
  const show = (next: Ask) => {
    setType(next.type);
    if (next.q.trim() !== "" || next.type !== "") return void read({ next, shown: [] });
    turn.current++;
    setAsk(next);
    setFound(null);
    setBusy(false);
    setError(null);
  };
  // SEARCH: looks the name up among the conditions, the decisions and the pack entries.
  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    show({ q, type });
  };
  // The search box; emptied, it lets go of the search it held.
  const handleQuery = (e: ChangeEvent<HTMLInputElement>) => {
    setQ(e.target.value);
    if (e.target.value === "" && ask.q !== "") show({ q: "", type });
  };
  // A tap that takes its own button away (a kind, the way back): the focus goes to the lists that take its place.
  const swap = (next: Ask) => {
    setQ(next.q);
    show(next);
    lists.current?.focus();
  };

  const resting = ask.q.trim() === "" && ask.type === "";
  // A kind is of the pack entries, so the ruleset's own lists answer a search alone.
  const own = ask.type === "";
  const conditions = own ? matching({ items: ruleset?.conditions ?? [], q: ask.q, text: (c) => c.label }) : [];
  const decisions = own ? matching({ items: ruleset?.decisions ?? [], q: ask.q, text: (d) => d.text }) : [];
  const entries = found?.entries ?? [];
  const types = typeOptions({ ruleset, entries: [...first.entries, ...entries] });
  const manyKinds = new Set(entries.map((e) => e.type)).size > 1;
  const saysPack = namesakes(entries);
  const nothing = found !== null && conditions.length + decisions.length + entries.length === 0;
  const cite = (c: string | null | undefined) =>
    c && (
      <span className="codex-end rules-cite">
        <Cite cite={c} {...{ ruleset, books, requestPage }} />
      </span>
    );

  const conditionList = (
    <ul className="rules-list">
      {conditions.map((c) => (
        <li key={c.id} className="rules-row">
          <span className="rules-text">
            <strong>
              <Term term={c} env={ruleset ? { ruleset, books, requestPage } : undefined} />
            </strong>{" "}
            {/* Until the GM ends it is the usual way, so only another end is said. */}
            {c.duration !== "manual" && (
              <span className="small dim">{t("lasts", { duration: tDuration(c.duration) })}</span>
            )}
          </span>
          {cite(c.cite)}
        </li>
      ))}
    </ul>
  );
  const decisionList = (
    <ul className="rules-list">
      {decisions.map((d) => (
        <li key={d.id} className="rules-row">
          <span className="rules-text">{d.text}</span>
          {cite(d.cite)}
        </li>
      ))}
    </ul>
  );

  if (resting && conditions.length + decisions.length + first.total === 0) return <p className="dim">{t("empty")}</p>;

  return (
    <div className="stack">
      <form className="row rules-find" role="search" onSubmit={handleSearch}>
        <input
          id="rules-search"
          type="search"
          aria-label={t("searchLabel")}
          placeholder={t("searchPlaceholder")}
          value={q}
          onChange={handleQuery}
        />
        {first.total > 0 && (
          <select
            id="rules-type"
            aria-label={t("typeLabel")}
            value={type}
            onChange={(e) => show({ q, type: e.target.value })}
          >
            <option value="">{t("allTypes")}</option>
            {types.map((o) => (
              <option key={o} value={o}>
                {typeLabel({ ruleset, type: o })}
              </option>
            ))}
          </select>
        )}
        <button className="btn primary">{t("search")}</button>
      </form>

      <div ref={lists} tabIndex={-1} className="rules-lists" aria-busy={busy}>
        {resting ? (
          <div className="fold-list">
            <Fold label={t("conditions")} count={conditions.length}>
              {conditionList}
            </Fold>
            <Fold label={t("decisions")} count={decisions.length}>
              <p className="small dim">{t("decisionsHint")}</p>
              {decisionList}
            </Fold>
            {/* ponytail: every kind the ruleset has, since no reply says which this seat can read; list the readable ones,
                each with its count, once `/rules` answers totals by type. */}
            <Fold label={t("entries")} count={first.total} startOpen={types.length <= SHORT_LIST}>
              <ul className="codex-list rules-kinds">
                {types.map((o) => (
                  <li key={o} className="codex-line">
                    <button className="codex-open" onClick={() => swap({ q, type: o })}>
                      {typeLabel({ ruleset, type: o })}
                    </button>
                  </li>
                ))}
              </ul>
            </Fold>
          </div>
        ) : (
          <>
            <button type="button" className="act" onClick={() => swap(START)}>
              ‹ {t("back")}
            </button>
            <Matches label={t("conditions")} count={conditions.length}>
              {conditionList}
            </Matches>
            <Matches label={t("decisions")} count={decisions.length}>
              {decisionList}
            </Matches>
            <Matches label={t("entries")} count={found?.total ?? 0}>
              <ul className="rules-list">
                {entries.map((e) => (
                  <li key={`${e.pack}/${e.type}/${e.key}`} className="rules-row">
                    <span className="rules-text">
                      <strong>{e.name}</strong>{" "}
                      {e.level !== null && <span className="small dim">{t("level", { level: e.level })} </span>}
                      {manyKinds && <span className="small dim">{typeLabel({ ruleset, type: e.type })} </span>}
                      {saysPack(e) && <span className="small dim">{packNames.get(e.pack) ?? e.pack} </span>}
                      <span className="small dim">{shortOf({ entry: e, def: defs.get(e.type) })}</span>
                    </span>
                    {cite(e.cite)}
                  </li>
                ))}
              </ul>
            </Matches>
            {found && entries.length < found.total && (
              <button
                type="button"
                className="act"
                disabled={busy}
                onClick={() => void read({ next: ask, shown: entries })}
              >
                {t("showMore", { left: found.total - entries.length })}
              </button>
            )}
          </>
        )}
        {/* Under what is on screen, which a search that failed leaves as it was. */}
        <p className="dim" role="status">
          {busy ? t("reading") : nothing ? t(ask.q.trim() === "" ? "noneOfKind" : "noMatch") : null}
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
