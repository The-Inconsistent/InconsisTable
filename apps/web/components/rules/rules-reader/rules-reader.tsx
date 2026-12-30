"use client";
import { useTranslations } from "next-intl";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";

import type { BookSource } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { Cite } from "@/components/ui/cite/cite";
import { Term } from "@/components/ui/term-card/term-card";
import type { RequestPage } from "@/hooks/use-table/use-table";
import { summaryOf } from "@/lib/builder/builder";
import { RulesReply } from "@/lib/library/library";
import { appendPage, matching, rulesUrl, typeLabel, typeOptions } from "@/lib/rules-reader/rules-reader";

type RulesReaderProps = {
  campaignId: string;
  ruleset: Ruleset | null;
  /** The first page of entries, read on the server for this seat. */
  first: RulesReply;
  books: readonly BookSource[];
  requestPage: RequestPage;
};

// RULES, reading side: the conditions and house decisions of the ruleset, and the pack entries this seat may see, each
// with its cite. The api cuts the entries down per seat; this only searches and pages them.
export function RulesReader({ campaignId, ruleset, first, books, requestPage }: RulesReaderProps) {
  const t = useTranslations("rulesReader");
  const tDuration = useTranslations("duration");
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  // The search whose entries are on screen: SHOW MORE continues it, whatever the box says or a failed search asked for.
  const [shown, setShown] = useState({ q: "", type: "" });
  const [entries, setEntries] = useState(first.entries);
  const [total, setTotal] = useState(first.total);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const defs = new Map(ruleset?.entities.map((e) => [e.id, e]));

  // Reads one page of entries for a search and type; `append` adds to what is shown instead of replacing it.
  // The type filter works while a page is on its way, so a reply that a newer read has overtaken is dropped.
  const load = async ({ q, type, append }: { q: string; type: string; append: boolean }) => {
    const read = ++latest.current;
    setBusy(true);
    try {
      const res = await fetch(rulesUrl({ campaignId, q, type, offset: append ? entries.length : 0 }));
      const page = RulesReply.safeParse(res.ok ? await res.json() : null);
      if (!page.success) throw new Error("bad reply");
      if (read !== latest.current) return;
      setShown({ q, type });
      setEntries((cur) => (append ? appendPage({ shown: cur, next: page.data.entries }) : page.data.entries));
      setTotal(page.data.total);
      setError(null);
    } catch {
      if (read === latest.current) setError(t("failed"));
    } finally {
      if (read === latest.current) setBusy(false);
    }
  };
  // SEARCH: looks the name up among the pack entries.
  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    void load({ q, type, append: false });
  };
  // TYPE filter: shows one kind of entry.
  const handleType = (e: ChangeEvent<HTMLSelectElement>) => {
    setType(e.target.value);
    void load({ q, type: e.target.value, append: false });
  };

  const conditions = matching({ items: ruleset?.conditions ?? [], q, text: (c) => c.label });
  const decisions = matching({ items: ruleset?.decisions ?? [], q, text: (d) => d.text });
  const cite = (c: string | null | undefined) =>
    c && ruleset ? (
      <Cite cite={c} {...{ ruleset, books, requestPage }} />
    ) : c ? (
      <span className="small dim">{c}</span>
    ) : null;

  return (
    <div className="stack" style={{ gap: 24 }}>
      <form className="row" role="search" onSubmit={handleSearch}>
        <input
          id="rules-search"
          type="search"
          aria-label={t("searchLabel")}
          placeholder={t("searchPlaceholder")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ flex: "1 1 14rem", minWidth: 0 }}
        />
        <select id="rules-type" aria-label={t("typeLabel")} value={type} onChange={handleType}>
          <option value="">{t("allTypes")}</option>
          {typeOptions({ ruleset, entries }).map((o) => (
            <option key={o} value={o}>
              {typeLabel({ ruleset, type: o })}
            </option>
          ))}
        </select>
        <button className="btn primary" disabled={busy}>
          {t("search")}
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {conditions.length > 0 && (
        <section className="stack">
          <h2 className="head">{t("conditions")}</h2>
          <ul className="list fit-grid">
            {conditions.map((c) => (
              <li key={c.id}>
                <span className="stack" style={{ gap: 2 }}>
                  <strong>
                    <Term term={c} env={ruleset ? { ruleset, books, requestPage } : undefined} />
                  </strong>
                  <span className="small dim">{t("lasts", { duration: tDuration(c.duration) })}</span>
                  {cite(c.cite)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {decisions.length > 0 && (
        <section className="stack">
          <h2 className="head">{t("decisions")}</h2>
          <ul className="list fit-grid">
            {decisions.map((d) => (
              <li key={d.id}>
                <span className="stack" style={{ gap: 2 }}>
                  <span>{d.text}</span>
                  {cite(d.cite)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="stack">
        <h2 className="head">{t("entries")}</h2>
        {entries.length === 0 ? (
          <p className="dim">{first.packs.length === 0 ? t("noPack") : t("noMatch")}</p>
        ) : (
          <ul className="list fit-grid">
            {entries.map((e) => (
              <li key={`${e.pack}/${e.type}/${e.key}`}>
                <span className="stack" style={{ gap: 2 }}>
                  <span>
                    <strong>{e.name}</strong> <span className="chip">{e.type}</span>
                    {e.level !== null && <span className="chip">{t("level", { level: e.level })}</span>}
                  </span>
                  <span className="small dim">{summaryOf({ entry: e, def: defs.get(e.type) })}</span>
                  {cite(e.cite)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {entries.length < total && (
          <button className="btn" disabled={busy} onClick={() => load({ ...shown, append: true })}>
            {t("showMore", { left: total - entries.length })}
          </button>
        )}
      </section>
    </div>
  );
}
