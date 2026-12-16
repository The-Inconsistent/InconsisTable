"use client";
import { useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";

import { useRefusal } from "@/hooks/use-refusal/use-refusal";
import { ApiMessage, readJson } from "@/lib/api-reply/api-reply";
import {
  ImportRefusal,
  ModuleImported,
  packLabel,
  type ModuleList,
  type PackList,
  type Problem,
  type RulesetList,
  type WorldList,
} from "@/lib/library/library";
import { moduleDocument, nextVersion, packsFor, slugOf } from "@/lib/library/make-game";

type MakeGameProps = {
  rulesets: RulesetList;
  packs: PackList["packs"];
  worlds: WorldList;
  modules: ModuleList;
  onClose: () => void;
  onSaved: () => void;
};

type Outcome =
  { kind: "made"; name: string } | { kind: "problems"; problems: Problem[] } | { kind: "error"; message: string };

// MAKE A GAME: the owner's own ruleset, the packs written for it and a World, saved as a game module without writing
// its file. What is sent is the file the importer takes (`lib/library/make-game.ts`), so the server decides as for any
// import.
export function MakeGame({ rulesets, packs, worlds, modules, onClose, onSaved }: MakeGameProps) {
  const t = useTranslations("makeGame");
  const tr = useRefusal();
  const titleId = useId();
  const rulesOptions = rulesets.flatMap((r) =>
    r.versions.map((v) => ({ key: v.id, slug: r.slug, version: v.version })),
  );
  const worldOptions = worlds.flatMap((w) => {
    const newest = w.versions[0];
    return !w.disabled && newest ? [{ key: newest.id, slug: w.slug, version: newest.version, name: newest.name }] : [];
  });
  const [name, setName] = useState("");
  const [rulesKey, setRulesKey] = useState(rulesOptions[0]?.key ?? "");
  const [picked, setPicked] = useState<string[]>([]);
  const [worldKey, setWorldKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const rules = rulesOptions.find((o) => o.key === rulesKey);
  const offered = rules ? packsFor({ packs, rulesetSlug: rules.slug }) : [];
  const world = worldOptions.find((o) => o.key === worldKey) ?? null;
  const slug = slugOf(name);
  const version = nextVersion({ modules, slug });

  // Other rules take other packs, so the ticks start over.
  const handleRules = (key: string) => {
    setRulesKey(key);
    setPicked([]);
  };
  const handlePack = (packSlug: string, on: boolean) =>
    setPicked((now) => (on ? [...now, packSlug] : now.filter((s) => s !== packSlug)));

  // MAKE THE GAME: the file goes to the importer; a refusal lists what the server found, a save names the game.
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!rules) return;
    if (!slug) return setOutcome({ kind: "error", message: t("needName") });
    const doc = moduleDocument({
      name,
      slug,
      version,
      ruleset: { slug: rules.slug, version: rules.version },
      packs: offered.filter((p) => picked.includes(p.slug)).map(({ slug: s, version: v }) => ({ slug: s, version: v })),
      world: world && { slug: world.slug, version: world.version },
    });
    setBusy(true);
    setOutcome(null);
    try {
      const res = await fetch("/api/modules", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(doc),
      });
      const body: unknown = await readJson(res);
      const made = ModuleImported.safeParse(body);
      const refusal = ImportRefusal.safeParse(body);
      const message = ApiMessage.safeParse(body);
      if (res.ok && made.success) {
        setOutcome({ kind: "made", name: doc.name });
        setName("");
        setPicked([]);
        onSaved();
      } else if (refusal.success) setOutcome({ kind: "problems", problems: refusal.data.problems });
      else setOutcome({ kind: "error", message: message.success ? tr(message.data) : t("failed") });
    } catch {
      setOutcome({ kind: "error", message: t("failed") });
    }
    setBusy(false);
  };

  return (
    <section className="card stack make-game" aria-labelledby={titleId}>
      <div className="row between">
        <h3 id={titleId}>{t("title")}</h3>
        <button type="button" className="btn sm" onClick={onClose}>
          {t("close")}
        </button>
      </div>
      <p className="small dim">{t("lede")}</p>
      <form className="stack" onSubmit={handleSubmit}>
        <label className="stack">
          {t("name")}
          <input value={name} maxLength={80} required onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="stack">
          {t("rules")}
          <select value={rulesKey} onChange={(e) => handleRules(e.target.value)}>
            {rulesOptions.map((o) => (
              <option key={o.key} value={o.key}>
                {o.slug} {o.version}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="stack">
          <legend>{t("packs")}</legend>
          {offered.length === 0 ? (
            <p className="small dim">{t("noPacks")}</p>
          ) : (
            offered.map((p) => (
              <label key={p.slug} className="row">
                <input
                  type="checkbox"
                  checked={picked.includes(p.slug)}
                  onChange={(e) => handlePack(p.slug, e.target.checked)}
                />
                {packLabel(p)} {p.version}
                {p.license === "private" && <span className="chip">{t("private")}</span>}
              </label>
            ))
          )}
        </fieldset>
        <label className="stack">
          {t("look")}
          <select value={worldKey} onChange={(e) => setWorldKey(e.target.value)}>
            <option value="">{t("baseLook")}</option>
            {worldOptions.map((o) => (
              <option key={o.key} value={o.key}>
                {o.name} ({o.slug} {o.version})
              </option>
            ))}
          </select>
        </label>
        {slug && <p className="small dim">{t("savedAs", { slug, version })}</p>}
        <div className="row">
          <button type="submit" className="btn primary" disabled={busy || !rules}>
            {busy ? t("making") : t("make")}
          </button>
        </div>
      </form>
      {outcome?.kind === "made" && (
        <p className="small" role="status">
          {t("made", { name: outcome.name })}
        </p>
      )}
      {outcome?.kind === "error" && (
        <p className="error" role="alert">
          {outcome.message}
        </p>
      )}
      {outcome?.kind === "problems" && (
        <div className="stack" role="alert">
          <p className="error">{t("refused")}</p>
          <ul className="small">
            {outcome.problems.map((p, i) => (
              <li key={`${p.path}-${i}`}>{p.message}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
