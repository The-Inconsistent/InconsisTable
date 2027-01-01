"use client";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, type CSSProperties } from "react";

import { PageHead } from "@/components/ui/page-head/page-head";
import { useRefusal } from "@/hooks/use-refusal/use-refusal";
import { ApiMessage, readJson } from "@/lib/api-reply/api-reply";
import {
  exportUrl,
  formatBytes,
  type ModuleList as ModuleListData,
  type PackList as PackListData,
  type RulesetList,
  type WorldList as WorldListData,
} from "@/lib/library/library";
import { newPack, newRuleset, stripNulls, type Doc, type FormKind } from "@/lib/manifest-form/manifest-form";

import { ImportPanel } from "./components/import-panel/import-panel";
import { MakeGame } from "./components/make-game/make-game";
import { ManifestForm } from "./components/manifest-form/manifest-form";
import { ModuleList } from "./components/module-list/module-list";
import { PackList } from "./components/pack-list/pack-list";
import { WorldList } from "./components/world-list/world-list";

// The form opens over the lists, and so does what the server refuses: a line tapped far down the page brings the page up
// to it. One function, so it runs when a form opens and not at every render.
const intoView = (el: HTMLElement | null) => el?.scrollIntoView();

type OpenForm = { kind: FormKind; doc: Doc; editing: boolean; n: number };

// canImport: the caller is a creator (the lobby's canCreate). With sign-in on, an anonymous device is not one, and
// the api refuses its imports and saves, so neither the importer nor the form is offered.
type LibraryViewProps = {
  rulesets: RulesetList;
  packs: PackListData;
  worlds: WorldListData;
  modules: ModuleListData;
  canImport: boolean;
};

// MY RULESETS, PACKS, WORLDS & GAME MODULES: everything the device's user imported, a line each (house
// decision #260). Nothing here is shared; a room can use what its owner imported, and a private pack or a World only in
// rooms its owner runs.
export function LibraryView({ rulesets, packs, worlds, modules, canImport }: LibraryViewProps) {
  const t = useTranslations("library");
  const tWs = useTranslations("workspace");
  const locale = useLocale();
  const router = useRouter();
  const { usage } = packs;
  const [importing, setImporting] = useState(canImport && rulesets.length === 0);
  const [toggled, setToggled] = useState(false);
  const [form, setForm] = useState<OpenForm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const tr = useRefusal();
  const rulesetIds = rulesets.map((r) => r.slug);
  const ownRulesets = rulesets.map((r) => ({ id: r.id, slug: r.slug }));

  // IMPORT in the head: shows or folds the importer, and moves the cursor into it when it opens.
  const handleToggle = () => {
    setImporting(!importing);
    setToggled(true);
  };
  const handleChanged = () => router.refresh();

  // NEW / OPEN: the guided form over a document; `n` makes each opening a fresh form, not the last one edited on.
  const openForm = ({ kind, doc, editing }: { kind: FormKind; doc: Doc; editing: boolean }) => {
    setError(null);
    setForm((prev) => ({ kind, doc, editing, n: (prev?.n ?? 0) + 1 }));
  };
  const handleNewRuleset = () => openForm({ kind: "ruleset", doc: newRuleset(), editing: false });
  const handleNewPack = () => openForm({ kind: "pack", doc: newPack({ rulesetId: rulesetIds[0] }), editing: false });
  // The importer's document opens in the form as it is (a template, a pasted draft).
  const handleOpenDoc = ({ kind, doc }: { kind: FormKind; doc: Doc }) => openForm({ kind, doc, editing: false });
  // EDIT a ruleset or pack: its newest version comes back from the owner's export and opens in the form; saving adds a
  // version (the form's validator and the server both want the version raised).
  const handleEdit = async (kind: FormKind, id: string) => {
    setError(null);
    try {
      const res = await fetch(exportUrl(kind, id));
      const body: unknown = await readJson(res);
      const refusal = ApiMessage.safeParse(body);
      if (!res.ok) return setError(refusal.success ? tr(refusal.data) : t("editFailed"));
      const doc = stripNulls(body);
      if (typeof doc !== "object" || doc === null || Array.isArray(doc)) return setError(t("editFailed"));
      openForm({ kind, doc: doc as Doc, editing: true });
    } catch {
      setError(t("editFailed"));
    }
  };

  return (
    <main className="page library">
      <PageHead title={t("title")} lede={tWs("lede.library")}>
        {canImport && (
          <div className="row">
            <button
              type="button"
              className="btn"
              aria-label={tWs("importToggle")}
              aria-expanded={importing}
              aria-controls="import-panel"
              onClick={handleToggle}
            >
              {t("import")}
            </button>
            <button type="button" className="act" onClick={handleNewRuleset}>
              {t("newRuleset")}
            </button>
            <button type="button" className="act" onClick={handleNewPack} disabled={rulesets.length === 0}>
              {t("newPack")}
            </button>
          </div>
        )}
      </PageHead>
      {form && (
        <div key={form.n} ref={intoView}>
          <ManifestForm
            kind={form.kind}
            initial={form.doc}
            editing={form.editing}
            rulesets={ownRulesets}
            onClose={() => setForm(null)}
            onSaved={handleChanged}
          />
        </div>
      )}
      {canImport && importing && <ImportPanel onSaved={handleChanged} autoFocus={toggled} onOpenForm={handleOpenDoc} />}
      {error && (
        <p className="error" role="alert" ref={intoView}>
          {error}
        </p>
      )}

      <section className="stack">
        <h2 className="head">
          {t("rulesets")} <span className="ws-tally">{rulesets.length}</span>
        </h2>
        {rulesets.length === 0 ? (
          <p className="dim">{t(canImport ? "noRulesets" : "noRulesetsCreatorsOnly")}</p>
        ) : (
          <ul className="library-list rise-list">
            {rulesets.map((r, i) => (
              <li key={r.id} className="library-line" style={{ "--i": i } as CSSProperties}>
                <div className="library-text">
                  <button
                    type="button"
                    className="codex-open"
                    onClick={() => handleEdit("ruleset", r.id)}
                    aria-label={t("editRulesetLabel", { name: r.title })}
                  >
                    {r.title}
                  </button>
                  <span className="library-end">
                    {r.title !== r.slug && <span>{r.slug}</span>}
                    {r.versions[0] && (
                      <span>{t("version", { version: r.versions[0].version, older: r.versions.length - 1 })}</span>
                    )}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="stack">
        <h2 className="head">
          {t("packs")} <span className="ws-tally">{packs.packs.length}</span>
        </h2>
        <PackList
          packs={packs.packs}
          rulesets={rulesetIds}
          canImport={canImport}
          onChanged={handleChanged}
          onEdit={(id) => handleEdit("pack", id)}
        />
        {usage.packs > 0 && (
          <p className="small dim">
            {t("usage", {
              packs: usage.packs,
              maxPacks: usage.maxPacks,
              bytes: formatBytes(usage.bytes, locale),
              maxBytes: formatBytes(usage.maxBytes, locale),
            })}
          </p>
        )}
      </section>

      <section className="stack">
        <h2 className="head">
          {t("worlds")} <span className="ws-tally">{worlds.length}</span>
        </h2>
        <WorldList worlds={worlds} canImport={canImport} onChanged={handleChanged} />
        {worlds.length === 0 && <p className="small dim">{t("worldsHint")}</p>}
      </section>

      <section className="stack">
        <div className="library-head">
          <h2 className="head">
            {t("modules")} <span className="ws-tally">{modules.length}</span>
          </h2>
          {canImport && rulesets.length > 0 && !making && (
            <button type="button" className="act" onClick={() => setMaking(true)}>
              {t("makeGame")}
            </button>
          )}
        </div>
        {making && (
          <MakeGame
            rulesets={rulesets}
            packs={packs.packs}
            worlds={worlds}
            modules={modules}
            onClose={() => setMaking(false)}
            onSaved={handleChanged}
          />
        )}
        <ModuleList modules={modules} canImport={canImport} onChanged={handleChanged} />
        {modules.length === 0 && <p className="small dim">{t("modulesHint")}</p>}
      </section>
    </main>
  );
}
