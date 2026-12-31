"use client";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";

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

import { EntryDrawer } from "@/components/gm/codex/components/entry-drawer/entry-drawer";
import { GeneratorSheet } from "@/components/gm/codex/components/generator-sheet/generator-sheet";
import { PackAdder } from "@/components/gm/codex/components/pack-adder/pack-adder";
import { NewEntry } from "@/components/gm/prep/components/new-entry/new-entry";
import { EntryFieldChips } from "@/components/ui/entry-fields/entry-fields";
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
}: CodexProps) {
  const t = useTranslations("codex");
  const [own, setOwn] = useState<{ kind?: CodexKind; entry?: string }>({});
  const entries = useMemo(() => codex?.entries ?? [], [codex]);
  const openId = givenNav ? givenOpenId : (own.entry ?? null);
  const onNav = givenNav ?? setOwn;
  const kind = (givenNav ? givenKind : own.kind) ?? tabOf({ entries, openId });
  const [query, setQuery] = useState("");
  // Opens an entry on its own kind's tab, or closes the open one (null); the tab then stays.
  const setOpenId = (entry: string | null) => {
    setEditingId(null);
    onNav({ kind: entries.find((e) => e.id === entry)?.kind ?? kind, entry: entry ?? undefined });
  };
  // The entry open on its form: EDIT, or one just made here, which has nothing to read yet.
  const [editingId, setEditingId] = useState<string | null>(null);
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
    setFromPack(false);
  }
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
  const editing = open !== null && open.id === editingId && !generating && can("codex:write");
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

  // CREATE: makes the entry (a save without an id) and opens it on its form.
  const handleCreate = async ({ title }: { title: string }) => {
    const r = await act({ type: "codex.save", kind, title });
    if (r.ok && r.id) {
      setEditingId(r.id);
      setQuery("");
      onNav({ kind, entry: r.id });
    }
    return r.ok;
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

  // What stands at a row's end: the fields' chips, a status that is not the usual one, and who reads it. Changing that is
  // for the entry's page, where a stray tap in the list can't show a secret.
  const endOf = (e: CodexEntry) => (
    <>
      <EntryFieldChips ruleset={ruleset} entry={e} />
      {e.status && e.status !== "open" && e.status !== "planned" && (
        <span className="small scene-state">{t(`status.${e.status}`)}</span>
      )}
      <span className="small codex-who" data-sealed={e.visibility === "gm" ? "" : undefined}>
        {reachWords({
          entry: e,
          names: state.actors.filter((a) => e.audience.includes(a.id)).map((a) => a.name),
          t,
        })}
      </span>
    </>
  );

  // The part of a row that opens the entry: its title, over the whole row.
  const openerOf = (e: CodexEntry) => (
    <button
      className="codex-open"
      aria-haspopup="dialog"
      aria-pressed={openId === e.id}
      onClick={() => handleOpen(e.id)}
    >
      {e.title}
    </button>
  );

  // An entry as a row across the width: its title, which opens the drawer, then what is inside it and its end. The
  // entries inside follow it, indented from the start only, so every row ends on one line.
  const branchOf = ({ entry: e, inside, children }: Branch): ReactNode => (
    <li key={e.id}>
      <div className="codex-line" data-open={openId === e.id || undefined}>
        {openerOf(e)}
        <span className="codex-end">
          {inside > 0 && (
            <button
              className="act"
              aria-expanded={!folded.has(e.id)}
              aria-label={t(folded.has(e.id) ? "unfold" : "fold", { count: inside, title: e.title })}
              onClick={handleFold(e.id)}
            >
              {t("inside", { count: inside })} {folded.has(e.id) ? "▸" : "▾"}
            </button>
          )}
          {endOf(e)}
        </span>
      </div>
      {children.length > 0 && <ul className="codex-list tree-child">{children.map(branchOf)}</ul>}
    </li>
  );

  return (
    <div className="stack codex">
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
      {/* The list across the page; with an entry open, beside it where there is room (house decision #256). */}
      <div className="codex-body">
        {/* While an entry is edited or generated the list waits: another one opened would drop what is typed. */}
        <div className="stack codex-side" inert={editing || generating}>
          <div className="codex-tools">
            <input
              id="codex-search"
              ref={box}
              type="search"
              aria-label={t("searchKey")}
              aria-keyshortcuts="/"
              placeholder={t("searchKey")}
              value={query}
              onChange={handleQuery}
            />
            {can("codex:write") && !fromPack && !generating && (
              <NewEntry
                key={kind}
                id="codex-new-title"
                label={t("newOf", { kind: t(`kind.${kind}`) })}
                field={t("titleLabel")}
                onMake={handleCreate}
              >
                {packKinds.length > 0 && (
                  <button type="button" className="act" onClick={() => setFromPack(true)}>
                    {t("fromPack")}
                  </button>
                )}
                {generators.length > 0 && (
                  <button type="button" className="act" onClick={() => setGenerating(true)}>
                    {t("generate")}
                  </button>
                )}
              </NewEntry>
            )}
          </div>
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
          {searching ? (
            <>
              {shown.length === 0 && <p className="dim">{t("noMatch")}</p>}
              {byKind(shown).map((group) => (
                <section key={group.kind}>
                  <h3 className="act-label">
                    {t("hits", { kind: t(`kind.${group.kind}`), count: group.entries.length })}
                  </h3>
                  <ul className="codex-list">
                    {group.entries.map((e) => (
                      <li key={e.id} className="codex-line" data-open={openId === e.id || undefined}>
                        {openerOf(e)}
                        <span className="codex-end">{endOf(e)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </>
          ) : shown.length === 0 ? (
            <p className="dim">{t(entries.length === 0 ? "empty" : "emptyKind")}</p>
          ) : (
            <ul className="codex-list">{branches.map(branchOf)}</ul>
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
        {/* GENERATE's drawer stands in the same place: one at a time. */}
        {open && !generating && (
          <EntryDrawer
            key={open.id}
            campaignId={me.campaignId}
            entry={open}
            editing={editing}
            onEditing={(on) => setEditingId(on ? open.id : null)}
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
            ruleset={ruleset}
            known={known}
            campaign={state.campaign.fields}
            books={books}
            requestPage={requestPage}
            spawnable={spawnable}
          />
        )}
      </div>
    </div>
  );
}
