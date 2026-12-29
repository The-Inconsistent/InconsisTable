"use client";
import { useTranslations } from "next-intl";
import { useState, type ChangeEvent, type FormEvent } from "react";

import {
  CombatVisibility,
  ExitLine,
  PickLine,
  Marker,
  PoolLine,
  RevealLine,
  RosterLine,
  TestLine,
  TestTakers,
  type CodexEntry,
  type LiveState,
  type PrepKind,
  type PrepLine,
  type TestInputs,
} from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { RefPicker } from "@/components/gm/codex/components/entry-fields-form/components/ref-picker/ref-picker";
import { CreatureWrite } from "@/components/gm/creature-editor/components/creature-write/creature-write";
import { useCreatureDesk } from "@/components/gm/creature-editor/creature-desk";
import { takers } from "@/components/gm/tests/components/call-form/takers";
import { MarkSwitches } from "@/components/gm/tests/components/mark-switches/mark-switches";
import { pickableFields, rowName, rowsOf } from "@/lib/entry-fields/entry-fields";
import { MarkerPicker } from "@/components/ui/marker-swatch/marker-swatch";
import { SpawnOptions } from "@/components/ui/spawn-options/spawn-options";
import { canMob } from "@/lib/harm/harm";
import type { CreatureStart } from "@/lib/creature-editor/creature-editor";
import { packLabel, type RulesEntry } from "@/lib/library/library";
import { poolLineFrom, type Spawnable } from "@/lib/scene-prep/scene-prep";
import { optionsFor } from "@/lib/spawn/spawn";
import { testWords } from "@/lib/test-inputs/test-inputs";

import { MAX_OUTCOMES, NO_ROOM, newLine } from "./constants";

type LineFormProps = {
  kind: PrepKind;
  /** The line being changed; absent for a new one. */
  line?: PrepLine;
  scene: CodexEntry;
  entries: readonly CodexEntry[];
  state: Pick<LiveState, "testDefs" | "pools" | "actors">;
  ruleset: Ruleset | null;
  spawnable: Spawnable;
  /** The room, whose served entries a pool line may be filled from (house decision #178). */
  campaignId?: string;
  onSave: (line: PrepLine) => void;
  onCancel: () => void;
};

const SCHEMAS = {
  roster: RosterLine,
  tests: TestLine,
  pools: PoolLine,
  exits: ExitLine,
  reveals: RevealLine,
  picks: PickLine,
};

// One prepared line being written: the pickers for what it names (a creature, a Test and its inputs, a pool, a scene, an
// entry), how it is sent, and the GM's label and note. SAVE is offered once the line has the shape the api takes.
export function LineForm({
  kind,
  line,
  scene,
  entries,
  state,
  ruleset,
  spawnable,
  campaignId,
  onSave,
  onCancel,
}: LineFormProps) {
  const t = useTranslations("prep");
  const [draft, setDraft] = useState<PrepLine>(() => line ?? newLine({ kind, state, entries, scene, spawnable }));
  const valid = SCHEMAS[kind].safeParse(draft).success;
  // A draft is one of five shapes; each field below belongs to the kind the form was opened for.
  const d = draft as Record<string, unknown>;
  // Over the draft as it is by then: a creature is saved in the editor while the GM may go on writing the line.
  const set = (patch: Record<string, unknown>) => setDraft((now) => ({ ...now, ...patch }) as PrepLine);

  // A text field of the draft; an empty optional text is left out.
  const handleText = (field: string, optional: boolean) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { [field]: _old, ...rest } = d;
    setDraft((optional && e.target.value === "" ? rest : { ...rest, [field]: e.target.value }) as PrepLine);
  };

  // SAVE: hands the finished line up; the scene saves its whole document.
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (valid) onSave(draft);
  };

  return (
    <form className="card stack" onSubmit={handleSubmit} aria-label={t(`add.${kind}`)} style={{ minWidth: 0 }}>
      {kind === "roster" && <RosterFields d={d} set={set} ruleset={ruleset} spawnable={spawnable} />}
      {kind === "tests" && <TestFields d={d} set={set} state={state} />}
      {kind === "pools" && (
        <>
          {campaignId !== undefined && <PoolFromPack ruleset={ruleset} campaignId={campaignId} set={set} />}
          <label className="stack">
            {t("form.pool")}
            <select id="line-pool" value={String(d.pool ?? "")} onChange={(e) => set({ pool: e.target.value })}>
              {!state.pools.some((p) => p.id === d.pool) && (
                <option value={String(d.pool ?? "")}>{String(d.pool)}</option>
              )}
              {state.pools.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="stack">
            {t("form.amount")}
            <input
              id="line-amount"
              type="number"
              step={1}
              value={Number.isFinite(d.amount) ? String(d.amount) : ""}
              onChange={(e) => set({ amount: e.target.valueAsNumber })}
            />
            <span className="small dim">{t("form.amountHint")}</span>
          </label>
          <label className="stack">
            {t("form.text")}
            <input id="line-text" value={String(d.text ?? "")} onChange={handleText("text", false)} maxLength={500} />
          </label>
        </>
      )}
      {kind === "exits" && (
        <label className="stack">
          {t("form.scene")}
          <select id="line-scene" value={String(d.sceneId ?? "")} onChange={(e) => set({ sceneId: e.target.value })}>
            <option value="">{t("form.pick")}</option>
            {(["location", "scene"] as const).map((to) => (
              <optgroup key={to} label={t(`form.to.${to}`)}>
                {entries
                  .filter((e) => e.kind === to && e.id !== scene.id)
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.title}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}
      {kind === "reveals" && <RevealField d={d} set={set} entries={entries} scene={scene} />}
      {kind === "picks" && <PickFields d={d} set={set} entries={entries} scene={scene} ruleset={ruleset} />}
      <label className="stack">
        {kind === "exits" ? t("form.exitLabel") : t("form.label")}
        <input
          id="line-label"
          value={String(d.label ?? "")}
          onChange={handleText("label", kind !== "exits")}
          maxLength={80}
        />
        {kind === "roster" && <span className="small dim">{t("form.rosterLabelHint")}</span>}
      </label>
      <label className="stack">
        {t("form.note")}
        <textarea
          id="line-note"
          rows={2}
          value={String(d.note ?? "")}
          onChange={handleText("note", true)}
          maxLength={500}
        />
      </label>
      <div className="row">
        <button className="btn primary" disabled={!valid}>
          {t("saveLine")}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}

type FieldsProps = { d: Record<string, unknown>; set: (patch: Record<string, unknown>) => void };

// A roster line: the creature (by pack and key), how many, as a mob when the ruleset has mobs, how the table sees them.
function RosterFields({ d, set, ruleset, spawnable }: FieldsProps & { ruleset: Ruleset | null; spawnable: Spawnable }) {
  const t = useTranslations("prep");
  const tCreatures = useTranslations("creatures");
  const tVisibility = useTranslations("combatVisibility");
  const value = `${String(d.pack ?? "")}/${String(d.key ?? "")}`;
  const picked = spawnable.entries.find((e) => `${e.pack}/${e.key}` === value);
  const packNames = new Map(spawnable.packs.map((p) => [p.slug, packLabel(p)]));
  const mobbable = picked !== undefined && canMob({ ruleset, type: picked.type });
  // The spawn options its type may take and its marker (house decision #92); an option's `when` is read when it is sent.
  const offered =
    picked === undefined ? [] : optionsFor({ ruleset, type: picked.type, room: NO_ROOM, mob: d.mob !== undefined });
  const options = Array.isArray(d.options) ? d.options.filter((o): o is string => typeof o === "string") : [];
  const marker = Marker.safeParse(d.marker);
  const desk = useCreatureDesk();

  // NEW, EDIT or COPY (house decision #241): the line names the creature as it was saved, and none once it is deleted.
  const handleWrite = (start: CreatureStart) => () =>
    desk.open?.({ start, onDone: (saved) => set({ pack: saved?.pack ?? "", key: saved?.key ?? "" }) });

  // OPTIONS: the line keeps the ids picked, none when empty.
  const handleOptions = (ids: string[]) => {
    const { options: _old, ...rest } = d;
    set(ids.length === 0 ? { ...rest, options: undefined } : { ...rest, options: ids });
  };

  // The creature picker: the pack's slug and the entry's key are what the line keeps.
  const handlePick = (e: ChangeEvent<HTMLSelectElement>) => {
    const entry = spawnable.entries.find((x) => `${x.pack}/${x.key}` === e.target.value);
    if (entry) set({ pack: entry.pack, key: entry.key });
  };

  // AS A MOB OF: blank places them one by one.
  const handleMob = (e: ChangeEvent<HTMLInputElement>) => {
    const { mob: _old, ...rest } = d;
    set(
      Number.isFinite(e.target.valueAsNumber) ? { ...rest, mob: e.target.valueAsNumber } : { ...rest, mob: undefined },
    );
  };

  return (
    <>
      <label className="stack">
        {t("form.creature")}
        <select id="line-creature" value={value} onChange={handlePick}>
          {!picked && <option value={value}>{d.key ? String(d.key) : t("form.pick")}</option>}
          {spawnable.entries.map((e) => (
            <option key={`${e.pack}/${e.key}`} value={`${e.pack}/${e.key}`}>
              {e.name} · {packNames.get(e.pack) ?? e.pack}
            </option>
          ))}
        </select>
      </label>
      {desk.open && (
        <div className="row">
          <button
            type="button"
            className="btn sm"
            aria-label={tCreatures("newLabel")}
            disabled={desk.editing}
            onClick={handleWrite({ from: "blank" })}
          >
            {tCreatures("new")}
          </button>
          {picked && <CreatureWrite picked={picked} onWrite={handleWrite} />}
        </div>
      )}
      <div className="row">
        <label className="stack">
          {tCreatures("howMany")}
          <input
            id="line-count"
            type="number"
            min={1}
            max={50}
            value={Number.isFinite(d.count) ? String(d.count) : ""}
            onChange={(e) => set({ count: e.target.valueAsNumber })}
            style={{ width: 96 }}
          />
        </label>
        {(mobbable || d.mob !== undefined) && (
          <label className="stack">
            {tCreatures("asMob")}
            <input
              id="line-mob"
              type="number"
              min={2}
              max={500}
              value={d.mob === undefined ? "" : String(d.mob)}
              onChange={handleMob}
              style={{ width: 96 }}
            />
          </label>
        )}
        <label className="stack">
          {t("form.visibility")}
          <select
            id="line-visibility"
            value={String(d.visibility)}
            onChange={(e) => set({ visibility: CombatVisibility.parse(e.target.value) })}
          >
            {CombatVisibility.options.map((v) => (
              <option key={v} value={v}>
                {tVisibility(v)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <SpawnOptions
        options={offered}
        value={options}
        onChange={handleOptions}
        name={picked?.name ?? String(d.key ?? "")}
      />
      <MarkerPicker
        value={marker.success ? marker.data : null}
        onPick={(m) => set({ marker: m ?? undefined })}
        name={picked?.name ?? String(d.key ?? "")}
      />
      <label className="row" style={{ minHeight: 44 }}>
        <input
          type="checkbox"
          checked={d.temporary === true}
          onChange={(e) => set({ temporary: e.target.checked })}
          style={{ minHeight: 24 }}
        />
        {tCreatures("temporary")}
      </label>
    </>
  );
}

// A test line: the Test, the inputs its call takes, who takes it, whether the target is hidden, and what each result
// means for the GM to read.
function TestFields({ d, set, state }: FieldsProps & { state: LineFormProps["state"] }) {
  const t = useTranslations("prep");
  const tCall = useTranslations("callForm");
  const def = state.testDefs.find((x) => x.id === d.testId);
  const inputs = (d.inputs ?? {}) as TestInputs;
  const actorIds = (d.actorIds ?? []) as string[];
  const outcomes = (d.outcomes ?? []) as { label: string; text: string }[];
  const roster = takers({ actors: state.actors, def });
  const words = testWords(def ?? { id: String(d.testId ?? "") });

  // One input of the call: a number, a ticked box, or text; an emptied one is left out.
  const handleInput = (id: string, type: string) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { [id]: _old, ...rest } = inputs;
    const raw = e.target.value;
    const v: string | number | boolean | undefined =
      type === "bool"
        ? (e.target as HTMLInputElement).checked
        : type === "int"
          ? raw.trim() === "" || !Number.isSafeInteger(Number(raw))
            ? undefined
            : Number(raw)
          : raw === ""
            ? undefined
            : raw;
    set({ inputs: v === undefined ? rest : { ...rest, [id]: v } });
  };

  // A mark of the Test (house decision #80): kept only while it is on.
  const handleMark = (id: string, on: boolean) => {
    const { [id]: _old, ...rest } = inputs;
    set({ inputs: on ? { ...rest, [id]: true } : rest });
  };

  // WHO: one character in or out of the listed takers.
  const handleWho = (id: string) =>
    set({ actorIds: actorIds.includes(id) ? actorIds.filter((x) => x !== id) : [...actorIds, id] });

  // One outcome's label or text.
  const handleOutcome =
    (i: number, field: "label" | "text") => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      set({ outcomes: outcomes.map((o, j) => (j === i ? { ...o, [field]: e.target.value } : o)) });

  return (
    <>
      <label className="stack">
        {tCall("test")}
        <select
          id="line-test"
          value={String(d.testId ?? "")}
          onChange={(e) => set({ testId: e.target.value, inputs: {} })}
        >
          {!def && <option value={String(d.testId ?? "")}>{String(d.testId ?? "")}</option>}
          {state.testDefs.map((x) => (
            <option key={x.id} value={x.id}>
              {testWords(x).test}
            </option>
          ))}
        </select>
      </label>
      {def && (
        <MarkSwitches
          marks={def.marks ?? []}
          on={(id) => inputs[id] === true}
          onChange={handleMark}
          idPrefix="line-mark"
        />
      )}
      {def && def.inputs.length > 0 && (
        <div className="row" style={{ alignItems: "end" }}>
          {def.inputs.map((input) =>
            input.type === "bool" ? (
              <label key={input.id} className="row" style={{ minHeight: 44 }}>
                <input
                  type="checkbox"
                  checked={inputs[input.id] === true}
                  onChange={handleInput(input.id, "bool")}
                  style={{ minHeight: 24 }}
                />
                {words.input(input.id)}
              </label>
            ) : input.options ? (
              <label key={input.id} className="stack">
                {words.input(input.id)}
                <select
                  id={`line-input-${input.id}`}
                  value={String(inputs[input.id] ?? "")}
                  onChange={handleInput(input.id, input.type)}
                >
                  <option value="">{tCall("pick")}</option>
                  {input.options.map((o) => (
                    <option key={o} value={o}>
                      {words.value(input.id, o)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label key={input.id} className="stack">
                {words.input(input.id)}
                <input
                  id={`line-input-${input.id}`}
                  inputMode={input.type === "int" ? "numeric" : "text"}
                  value={String(inputs[input.id] ?? "")}
                  onChange={handleInput(input.id, input.type)}
                  style={{ width: input.type === "int" ? 96 : 160 }}
                />
              </label>
            ),
          )}
        </div>
      )}
      <div className="stack">
        <span className="small">{tCall("whoRolls")}</span>
        <div className="row" role="group" aria-label={tCall("whoRolls")}>
          {TestTakers.options.map((k) => (
            <button
              key={k}
              type="button"
              className="btn sm"
              aria-pressed={d.takers === k}
              onClick={() => set({ takers: k })}
            >
              {t(`form.takers.${k}`)}
            </button>
          ))}
        </div>
        {d.takers === "listed" && (
          <div className="row" role="group" aria-label={t("form.takers.listed")}>
            {roster.map((a) => (
              <button
                key={a.id}
                type="button"
                className="btn sm"
                aria-pressed={actorIds.includes(a.id)}
                onClick={() => handleWho(a.id)}
              >
                {a.name}
              </button>
            ))}
          </div>
        )}
      </div>
      {!def?.outcomes && (
        <label className="row" style={{ minHeight: 44 }}>
          <input
            type="checkbox"
            checked={d.hideTarget === true}
            onChange={(e) => set({ hideTarget: e.target.checked })}
            style={{ minHeight: 24 }}
          />
          {tCall("hideTarget")}
        </label>
      )}
      <div className="stack">
        <span className="small">{t("form.outcomes")}</span>
        {outcomes.map((o, i) => (
          <div key={i} className="stack card" style={{ minWidth: 0 }}>
            <div className="row">
              <input
                aria-label={t("form.outcomeLabel")}
                placeholder={t("form.outcomeLabel")}
                value={o.label}
                onChange={handleOutcome(i, "label")}
                maxLength={40}
                style={{ flex: 1, minWidth: 0 }}
              />
              <button
                type="button"
                className="btn sm"
                aria-label={t("form.removeOutcome", { label: o.label })}
                onClick={() => set({ outcomes: outcomes.filter((_, j) => j !== i) })}
              >
                {t("remove")}
              </button>
            </div>
            <textarea
              aria-label={t("form.outcomeText")}
              placeholder={t("form.outcomeText")}
              rows={2}
              value={o.text}
              onChange={handleOutcome(i, "text")}
              maxLength={500}
            />
          </div>
        ))}
        {outcomes.length < MAX_OUTCOMES && (
          <button
            type="button"
            className="btn sm"
            style={{ justifySelf: "start" }}
            onClick={() => set({ outcomes: [...outcomes, { label: "", text: "" }] })}
          >
            {t("form.addOutcome")}
          </button>
        )}
      </div>
    </>
  );
}

// A reveal line: another entry of the room, or the place itself, shown to the party when the line is sent.
function RevealField({ d, set, entries, scene }: FieldsProps & { entries: readonly CodexEntry[]; scene: CodexEntry }) {
  const t = useTranslations("prep");
  const tCodex = useTranslations("codex");
  return (
    <label className="stack">
      {t("form.entry")}
      <select id="line-entry" value={String(d.entryId ?? "")} onChange={(e) => set({ entryId: e.target.value })}>
        <option value="">{t("form.pick")}</option>
        {entries
          .filter((e) => e.id !== scene.id || scene.kind === "location")
          .map((e) => (
            <option key={e.id} value={e.id}>
              {e.title} · {tCodex(`kind.${e.kind}`)}
            </option>
          ))}
      </select>
    </label>
  );
}

type PickFieldsProps = FieldsProps & { entries: readonly CodexEntry[]; scene: CodexEntry; ruleset: Ruleset | null };

// A pick line (house decision #89): an entry whose kind has a rows field a scene may pick from, that field, and which of
// its rows apply here, each toggled in or out (a row picked starts with its switch off).
function PickFields({ d, set, entries, scene, ruleset }: PickFieldsProps) {
  const t = useTranslations("prep");
  const tCodex = useTranslations("codex");
  const offered = entries.filter((e) => e.id !== scene.id && pickableFields({ ruleset, kind: e.kind }).length > 0);
  const entry = entries.find((e) => e.id === d.entryId);
  const fields = entry ? pickableFields({ ruleset, kind: entry.kind }) : [];
  const field = fields.find((f) => f.id === d.field);
  const picked = (d.rows ?? []) as { rowId: string; on: boolean }[];

  // The entry: its first pickable field is taken, and the rows picked of another entry go.
  const handleEntry = (e: ChangeEvent<HTMLSelectElement>) => {
    const next = entries.find((x) => x.id === e.target.value);
    const first = next ? pickableFields({ ruleset, kind: next.kind })[0] : undefined;
    set({ entryId: e.target.value, field: first?.id ?? "", rows: [] });
  };

  // One row in or out of the line.
  const handleRow = (rowId: string) =>
    set({
      rows: picked.some((r) => r.rowId === rowId)
        ? picked.filter((r) => r.rowId !== rowId)
        : [...picked, { rowId, on: false }],
    });

  return (
    <>
      <label className="stack">
        {t("form.pickFrom")}
        <select id="line-pick-entry" value={String(d.entryId ?? "")} onChange={handleEntry}>
          <option value="">{t("form.pick")}</option>
          {offered.map((e) => (
            <option key={e.id} value={e.id}>
              {e.title} · {tCodex(`kind.${e.kind}`)}
            </option>
          ))}
        </select>
      </label>
      {fields.length > 1 && (
        <label className="stack">
          {t("form.pickField")}
          <select
            id="line-pick-field"
            value={String(d.field ?? "")}
            onChange={(e) => set({ field: e.target.value, rows: [] })}
          >
            {fields.map((f) => (
              <option key={f.id} value={f.id}>
                {f.def.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {entry && field && (
        <div className="row" role="group" aria-label={t("form.pickRows", { field: field.def.label })}>
          {rowsOf(entry.fields[field.id]).map((row) => (
            <button
              key={row.id}
              type="button"
              className="btn sm"
              aria-pressed={picked.some((r) => r.rowId === row.id)}
              onClick={() => handleRow(row.id)}
            >
              {rowName({ def: field.def, row })}
            </button>
          ))}
          {rowsOf(entry.fields[field.id]).length === 0 && <span className="dim small">{t("form.noRows")}</span>}
        </div>
      )}
    </>
  );
}

// FROM A PACK on a pool line (house decision #178): a search of the served entries of each type the scene kind makes
// pool lines from; the one picked fills the pool, the amount, the label and the text, for the GM to change before SAVE.
function PoolFromPack({
  ruleset,
  campaignId,
  set,
}: {
  ruleset: Ruleset | null;
  campaignId: string;
  set: FieldsProps["set"];
}) {
  const t = useTranslations("prep");
  // A picked entry fills the line; one whose amount is not a whole number is left for the GM.
  const handlePick = (entry: RulesEntry | null) => {
    const patch = entry === null ? null : poolLineFrom({ ruleset, entry });
    if (patch !== null) set(patch);
  };
  return (ruleset?.codex?.kinds.scene?.poolLines ?? []).map((how) => (
    <RefPicker
      key={how.entity}
      id={`line-pool-from-${how.entity}`}
      label={t("form.poolFrom", { type: ruleset?.entities.find((e) => e.id === how.entity)?.label ?? how.entity })}
      campaignId={campaignId}
      entity={how.entity}
      value={null}
      name={null}
      disabled={false}
      onPick={handlePick}
      onOpen={() => {}}
    />
  ));
}
