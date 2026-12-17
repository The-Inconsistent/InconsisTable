"use client";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";

import {
  CodexKind,
  canInCampaign,
  type ActionInput,
  type BookSource,
  type CodexEntry,
  type Codex as CodexSnapshot,
  type LiveState,
  type Me,
} from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { EntryEditor } from "@/components/gm/codex/components/entry-editor/entry-editor";
import { GeneratorSheet } from "@/components/gm/codex/components/generator-sheet/generator-sheet";
import { PackAdder } from "@/components/gm/codex/components/pack-adder/pack-adder";
import { VisibilityBadge } from "@/components/gm/codex/components/visibility-badge/visibility-badge";
import { EntryFieldChips } from "@/components/ui/entry-fields/entry-fields";
import { RevealSwitch } from "@/components/ui/reveal-switch/reveal-switch";
import type { RequestPage, Send } from "@/hooks/use-table/use-table";
import {
  byKind,
  filterEntries,
  KIND_TABS,
  nested,
  reachWords,
  tabOf,
  treeRows,
  unfolded,
  type Branch,
} from "@/lib/codex/codex";
import { fromKinds } from "@/lib/entry-fields/entry-fields";
import { generatorsFor } from "@/lib/generators/generators";
import type { RulesEntry } from "@/lib/library/library";
import type { Spawnable } from "@/lib/scene-prep/scene-prep";

type CodexProps = {
  me: Me;
  state: LiveState;
  codex: CodexSnapshot | null;
  send: Send;
  /** The address (house decision #111): the kind listed and the entry open; a null kind is worked out (`tabOf`). A change
   *  goes to `onNav`, one step of the browser's history. Without `onNav` (the phone's) the Codex keeps them itself. */
  kind?: CodexKind | null;
  openId?: string | null;
  onNav?: (patch: { kind?: CodexKind; entry?: string }) => void;
  /** The manifest as this seat reads it: the fields each kind of entry carries (house decision #71). */
  ruleset?: Ruleset | null;
  /** Pack entries this seat already read, to name a ref field's entry. */
  known?: readonly RulesEntry[];
  /** Books a GM tablet serves, for the page an entry made from a pack entry cites. */
  books?: readonly BookSource[];
  requestPage?: RequestPage;
  /** The attached packs' creatures, for ADD TO SCENE on an entry made from one. */
  spawnable?: Spawnable | null;
  /** Opens a search hit's peek (#218); without it a hit opens the entry here. */
  onPeek?: (entryId: string) => void;
};

const NO_ENTRIES: readonly RulesEntry[] = [];

// CODEX: the world's NPCs, places, factions and handouts. The GM writes them, searches them and reveals one to the
// table or to chosen characters; the server decides who then sees it (docs/design.md §1.3).
export function Codex({
  me,
  state,
  codex,
  send,
  kind: givenKind = null,
  openId: givenOpenId = null,
  onNav: givenNav,
  ruleset = null,
  known = NO_ENTRIES,
  books,
  requestPage,
  spawnable = null,
  onPeek,
}: CodexProps) {
  const t = useTranslations("codex");
  const [own, setOwn] = useState<{ kind?: CodexKind; entry?: string }>({});
  const entries = useMemo(() => codex?.entries ?? [], [codex]);
  const openId = givenNav ? givenOpenId : (own.entry ?? null);
  const onNav = givenNav ?? setOwn;
  const kind = (givenNav ? givenKind : own.kind) ?? tabOf({ entries, openId });
  const [query, setQuery] = useState("");
  // Opens an entry on its own kind's tab, or closes the open one (null); the tab then stays.
  const setOpenId = (entry: string | null) =>
    onNav({ kind: entries.find((e) => e.id === entry)?.kind ?? kind, entry: entry ?? undefined });
  const [adding, setAdding] = useState(false);
  const [fromPack, setFromPack] = useState(false);
  const packKinds = useMemo(() => fromKinds(ruleset).filter((k) => k.kind === kind), [ruleset, kind]);
  // GENERATE's sheet (house decisions #98, #226): the generators making the kind filtered; the served manifest carries
  // them to the GM side only.
  const generators = useMemo(() => generatorsFor({ generators: ruleset?.generators ?? [], kind }), [ruleset, kind]);
  const [generating, setGenerating] = useState(false);
  // Another kind filtered (a chip, or the browser's back) closes the sheet, so it never swaps generator mid-run or pops
  // back later; adjusted while rendering, as React's "state from a prop" pattern.
  const [generatingKind, setGeneratingKind] = useState(kind);
  if (generatingKind !== kind) {
    setGeneratingKind(kind);
    setGenerating(false);
  }
  const [newTitle, setNewTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Entries whose insides are hidden; every branch starts open.
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const can = (perm: Parameters<typeof canInCampaign>[0]["perm"]) => canInCampaign({ ctx: me, perm });
  const searching = query.trim() !== "";
  // A search reads every kind; its hits take the place of the tab's list.
  const shown = useMemo(
    () => filterEntries({ entries, kind: searching ? "all" : kind, query }),
    [entries, kind, searching, query],
  );
  const branches = useMemo(() => nested(unfolded({ rows: treeRows(shown), folded })), [shown, folded]);
  const open = entries.find((e) => e.id === openId) ?? null;
  const characters = useMemo(() => state.actors.filter((a) => a.kind === "pc"), [state.actors]);
  const box = useRef<HTMLInputElement>(null);

  // Syncs with the document's keyboard: "/" jumps to the search box (a tablet with a keyboard), unless a field has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const at = e.target;
      const typing =
        at instanceof HTMLInputElement ||
        at instanceof HTMLTextAreaElement ||
        at instanceof HTMLSelectElement ||
        (at instanceof HTMLElement && at.isContentEditable);
      if (e.key !== "/" || typing || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      box.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Sends an action and shows its refusal, if any.
  const act = async (a: ActionInput) => {
    const r = await send(a);
    setError(r.ok ? null : r.error);
    return r;
  };

  // A tab: its kind's list, with the search cleared.
  const handleKind = (k: CodexKind) => () => {
    setQuery("");
    onNav({ kind: k, entry: openId ?? undefined });
  };

  // Search box: filters the list as the GM types.
  const handleQuery = (e: ChangeEvent<HTMLInputElement>) => setQuery(e.target.value);

  // Creates the entry (a save without an id) and opens it for editing.
  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const r = await act({ type: "codex.save", kind, title: newTitle.trim() });
    if (!r.ok) return;
    setNewTitle("");
    setAdding(false);
    if (r.id) {
      onNav({ kind, entry: r.id });
      setQuery("");
    }
  };

  // CLOSE, Escape and a deleted entry put the drawer away, with no refusal left over.
  const handleClose = () => {
    setError(null);
    setOpenId(null);
  };

  // A row: opens its drawer, or puts it away when it is the one open.
  const handleOpen = (id: string) => {
    setError(null);
    setOpenId(openId === id ? null : id);
  };

  // The fold button: hides or shows what sits inside an entry.
  const handleFold = (id: string) => () => {
    const next = new Set(folded);
    if (!next.delete(id)) next.add(id);
    setFolded(next);
  };

  // What stands at a row's end: the fields' chips, the status and who reads it, one tap to change where the seat may.
  const endOf = (e: CodexEntry) => (
    <>
      <EntryFieldChips ruleset={ruleset} entry={e} />
      {e.status && <span className="chip">{t(`status.${e.status}`)}</span>}
      {can("codex:reveal") && !state.campaign.archived ? (
        <RevealSwitch entry={e} act={act} words={reachWords({ entry: e, t })} onListed={() => setOpenId(e.id)} />
      ) : (
        <VisibilityBadge entry={e} />
      )}
    </>
  );

  // An entry as a row across the width: its title, which opens the drawer, then what is inside it and its end. The
  // entries inside follow it, indented from the start only, so every row ends on one line.
  const branchOf = ({ entry: e, inside, children }: Branch): ReactNode => (
    <li key={e.id}>
      <div className="codex-line" data-open={openId === e.id || undefined}>
        <button
          className="codex-open"
          aria-haspopup="dialog"
          aria-pressed={openId === e.id}
          onClick={() => handleOpen(e.id)}
        >
          {e.title}
        </button>
        <span className="codex-end">
          {inside > 0 && (
            <button
              className="btn sm"
              aria-expanded={!folded.has(e.id)}
              aria-label={t(folded.has(e.id) ? "unfold" : "fold", { count: inside, title: e.title })}
              onClick={handleFold(e.id)}
            >
              {folded.has(e.id) ? "▸" : "▾"} {t("inside", { count: inside })}
            </button>
          )}
          {endOf(e)}
        </span>
      </div>
      {children.length > 0 && <ul className="codex-list tree-child">{children.map(branchOf)}</ul>}
    </li>
  );

  return (
    <div className="stack" style={{ gap: 16 }}>
      {error && !(open && !generating) && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="kind-tabs" role="group" aria-label={t("filter")}>
        {KIND_TABS.map((k) => (
          <button key={k} aria-pressed={kind === k && !searching} onClick={handleKind(k)}>
            {t(`kinds.${k}`)} <span className="small">{entries.filter((e) => e.kind === k).length}</span>
          </button>
        ))}
      </div>
      <div className="row between">
        <input
          id="codex-search"
          ref={box}
          type="search"
          aria-label={t("searchKey")}
          aria-keyshortcuts="/"
          placeholder={t("searchKey")}
          value={query}
          onChange={handleQuery}
          style={{ flex: 1, minWidth: 0 }}
        />
        {can("codex:write") && (
          <button className="btn primary" onClick={() => setAdding(!adding)} aria-expanded={adding}>
            {t("newOf", { kind: t(`kind.${kind}`) })}
          </button>
        )}
        {can("codex:write") && packKinds.length > 0 && (
          <button className="btn" onClick={() => setFromPack(!fromPack)} aria-expanded={fromPack}>
            {t("fromPack")}
          </button>
        )}
        {can("codex:write") && generators.length > 0 && (
          <button className="btn" onClick={() => setGenerating(!generating)} aria-expanded={generating}>
            {t("generate")}
          </button>
        )}
      </div>
      {ruleset && generating && generators.length > 0 && (
        <GeneratorSheet
          generators={generators}
          error={error}
          ruleset={ruleset}
          campaignId={me.campaignId}
          campaign={state.campaign.fields}
          act={act}
          under={{ entries: entries.map((e) => ({ id: e.id, title: e.title })), open: openId }}
          onMade={(ids) => {
            setGenerating(false);
            if (ids[0]) setOpenId(ids[0]);
          }}
          onClose={() => setGenerating(false)}
        />
      )}
      {fromPack && packKinds.length > 0 && (
        <PackAdder
          key={kind}
          kinds={packKinds}
          campaignId={me.campaignId}
          ruleset={ruleset}
          act={act}
          onMade={(ids) => ids[0] && setOpenId(ids[0])}
          onClose={() => setFromPack(false)}
        />
      )}
      {adding && (
        <form className="card row" onSubmit={handleCreate}>
          <input
            id="codex-new-title"
            aria-label={t("titleLabel")}
            placeholder={t("titleLabel")}
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            maxLength={200}
            style={{ flex: 1, minWidth: 0 }}
            autoFocus
          />
          <button className="btn primary">{t("create")}</button>
          <button type="button" className="btn" onClick={() => setAdding(false)}>
            {t("cancel")}
          </button>
        </form>
      )}
      {searching ? (
        <div className="stack">
          {shown.length === 0 && <p className="dim">{t("noMatch")}</p>}
          {byKind(shown).map((group) => (
            <section key={group.kind} className="stack" style={{ gap: 4 }}>
              <h3 className="w-label">{t("hits", { kind: t(`kind.${group.kind}`), count: group.entries.length })}</h3>
              <ul className="codex-list">
                {group.entries.map((e) => (
                  <li key={e.id} className="codex-line">
                    <button
                      className="codex-open"
                      aria-label={t("hitLabel", { title: e.title })}
                      onClick={() => (onPeek ?? setOpenId)(e.id)}
                    >
                      {e.title}
                    </button>
                    <span className="codex-end">{endOf(e)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : shown.length === 0 ? (
        <p className="dim">{t(entries.length === 0 ? "empty" : "emptyKind")}</p>
      ) : (
        <ul className="codex-list">{branches.map(branchOf)}</ul>
      )}
      {/* GENERATE's drawer stands in the same place: one at a time. */}
      {open && !generating && (
        <EntryEditor
          key={open.id}
          campaignId={me.campaignId}
          entry={open}
          characters={characters}
          entries={entries}
          onOpenEntry={setOpenId}
          can={{
            write: can("codex:write"),
            secrets: can("codex:read_secret"),
            reveal: can("codex:reveal"),
            give: can("character:edit:any"),
            field: can("encounter:run"),
          }}
          state={state}
          act={act}
          error={error}
          onClose={handleClose}
          onDeleted={handleClose}
          ruleset={ruleset}
          known={known}
          campaign={state.campaign.fields}
          books={books}
          requestPage={requestPage}
          spawnable={spawnable}
        />
      )}
    </div>
  );
}
