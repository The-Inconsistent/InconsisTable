import type { ActionInput } from "@inconsistable/core-schema";
import {
  checkFieldValue,
  MAX_LIST_ITEM_CHARS,
  MAX_LIST_ITEMS,
  type FieldDef,
  type FieldValueInput,
  type Ruleset,
} from "@inconsistable/rules-engine";

import { keyReads } from "../entry-fields/entry-fields.ts";
import { joinLine, splitLine } from "../creature-lines/creature-lines.ts";
import type { RulesEntry, RulesReply } from "../library/library.ts";
import type { Spawnable } from "../scene-prep/scene-prep.ts";

// The creature editor's pure side (house decision #241): a stored creature read whole, its values as a form holds them,
// and the form as `creature.save` takes it. The action takes the WHOLE creature: what is left out of it is cleared, and
// a weapon left out is deleted. So nothing here builds an action before the creature and every part of it was read.

/** The limits `creature.save` sets on what is not a field of the ruleset. */
export const CREATURE_LIMITS = { name: 120, level: 100, tags: 20, tag: 40, parts: 50 } as const;

/** What the editor opens on: nothing, an entry to copy, or a creature of the GM's own to change. */
export type CreatureStart =
  | { from: "blank" }
  | { from: "copy"; pack: string; key: string; type: string }
  | { from: "edit"; pack: string; key: string; type: string };

// ---- Reading a creature whole ----

type PartsField = { field: string; type: string };

/** The fields of an entity type that hold parts (house decision #242), with the parts' own type. */
export function partsFields({ ruleset, type }: { ruleset: Ruleset; type: string }): PartsField[] {
  return Object.entries(fieldsOf({ ruleset, type })).flatMap(([field, def]) =>
    def.type === "list" && def.parts !== undefined ? [{ field, type: def.parts }] : [],
  );
}

/** A creature and its parts as the room serves them now, or the keys of what could not be read. */
export type ReadCreature =
  | { ok: true; entry: RulesEntry; parts: Record<string, RulesEntry[]>; packs: RulesReply["packs"] }
  | { ok: false; missing: string[] };

/**
 * Reads one creature and each part its lists name, in order. A part comes from the creature's own pack, else from any
 * pack of the room. One that is not there fails the whole read: saved without it, it would be gone for good.
 */
export async function readCreature({
  start,
  ruleset,
  read,
}: {
  start: Exclude<CreatureStart, { from: "blank" }>;
  ruleset: Ruleset;
  read: (by: { type: string; keys: readonly string[] }) => Promise<Pick<RulesReply, "entries" | "packs">>;
}): Promise<ReadCreature> {
  const reply = await read({ type: start.type, keys: [start.key] });
  const entry = reply.entries.find((e) => e.pack === start.pack && e.type === start.type && e.key === start.key);
  if (!entry) return { ok: false, missing: [start.key] };
  const missing: string[] = [];
  const parts: Record<string, RulesEntry[]> = {};
  const lists = partsFields({ ruleset, type: start.type }).map((f) => ({
    ...f,
    keys: listOf(own(entry.body, f.field)),
  }));
  // One read a type, not one a weapon: everyone at the table shares the api's limit on requests.
  const reads = [...new Set(lists.map((l) => l.type))].flatMap((type) =>
    keyReads(lists.filter((l) => l.type === type).flatMap((l) => l.keys)).map((keys) => read({ type, keys })),
  );
  const served = (await Promise.all(reads)).flatMap((r) => r.entries);
  for (const { field, type, keys } of lists) {
    const found = keys.map((key) => {
      const held = served.filter((e) => e.type === type && e.key === key);
      return held.find((e) => e.pack === entry.pack) ?? held[0];
    });
    missing.push(...keys.filter((_, i) => found[i] === undefined));
    parts[field] = found.filter((e) => e !== undefined);
  }
  return missing.length > 0 ? { ok: false, missing } : { ok: true, entry, parts, packs: reply.packs };
}

// ---- The form's values ----

/** What stands between a plain list's words in the form: a new line when a stored word holds a comma of its own. */
export const LIST_SEPARATORS = [",", "\n"] as const;
type Separator = (typeof LIST_SEPARATORS)[number];

export type LineDraft = { id: number; name: string; text: string };
export type PartDraft = {
  id: number;
  /** Its key while it is stored in the creature's pack. */ key?: string;
  name: string;
} & Values;
export type FieldDraft =
  /** A number, a text, a choice or a ref, as typed; "" is not set. */
  | { as: "word"; text: string }
  /** A yes or no; null is not set. */
  | { as: "flag"; on: boolean | null }
  /** A plain list as typed; `seed` is what was stored, sent back as it was while the text is untouched. */
  | { as: "list"; text: string; separator: Separator; seed: { text: string; items: readonly string[] } }
  | { as: "lines"; items: LineDraft[] }
  | { as: "parts"; items: PartDraft[] };

/** Values of a type's fields, and the stored ones this seat's ruleset does not declare. */
type Values = {
  fields: Record<string, FieldDraft>;
  kept: Record<string, FieldValueInput>;
  /** Its stored values hold its name too (`NAME_FIELD`), so a save writes the name there as well. */
  named: boolean;
};

export type CreatureDraft = {
  type: string;
  name: string;
  level: string;
  tags: string;
  /** The stored creature a save changes; null for a new one. */
  stored: { pack: string; key: string } | null;
  copyOf: { pack: string; key: string; name: string; cite: string | null } | null;
} & Values;

const own = <T>(rec: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(rec, key) ? rec[key] : undefined;
const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** The text field some rulesets keep an entry's own name in again: the form's Name is the one box for both. */
const NAME_FIELD = "name";
const declared = ({ ruleset, type }: { ruleset: Ruleset; type: string }) =>
  ruleset.entities.find((e) => e.id === type)?.fields ?? {};
const namesItself = (of: { ruleset: Ruleset; type: string }) => declared(of)[NAME_FIELD]?.type === "text";

/** An entity type's fields the form draws, in the order this seat's manifest gives them. */
export function fieldsOf(of: { ruleset: Ruleset; type: string }): Record<string, FieldDef> {
  return Object.fromEntries(Object.entries(declared(of)).filter(([id]) => id !== NAME_FIELD || !namesItself(of)));
}

function fieldDraft({ def, value, parts }: { def: FieldDef; value: unknown; parts: PartDraft[] }): FieldDraft {
  if (def.type === "bool") return { as: "flag", on: typeof value === "boolean" ? value : null };
  if (def.type !== "list") return { as: "word", text: value === undefined || value === null ? "" : String(value) };
  if (def.parts !== undefined) return { as: "parts", items: parts };
  const items = listOf(value);
  if (def.lines) return { as: "lines", items: items.map((item, id) => ({ id, ...splitLine(item) })) };
  const separator: Separator = items.some((i) => i.includes(",")) ? "\n" : ",";
  const text = items.join(separator === "," ? ", " : "\n");
  return { as: "list", text, separator, seed: { text, items } };
}

function valuesDraft({
  defs,
  names,
  body,
  partsIn,
}: {
  defs: Record<string, FieldDef>;
  /** `namesItself` of the type. */
  names: boolean;
  body: Readonly<Record<string, unknown>>;
  partsIn: (field: string) => PartDraft[];
}): Values {
  const named = names && typeof own(body, NAME_FIELD) === "string";
  return {
    named,
    fields: Object.fromEntries(
      Object.entries(defs).map(([id, def]) => [id, fieldDraft({ def, value: own(body, id), parts: partsIn(id) })]),
    ),
    kept: Object.fromEntries(
      Object.entries(body).filter(
        ([id, v]) => !Object.hasOwn(defs, id) && !(named && id === NAME_FIELD) && v !== null && v !== undefined,
      ),
    ) as Record<string, FieldValueInput>,
  };
}

/** A part type's fields in the form. A part whose own type declares parts keeps that list as keys (house decision #242). */
export function partFieldsOf({ ruleset, type }: { ruleset: Ruleset; type: string }): Record<string, FieldDef> {
  return Object.fromEntries(
    Object.entries(fieldsOf({ ruleset, type })).map(([id, def]) => {
      if (def.type !== "list" || def.parts === undefined) return [id, def];
      const { parts: _parts, ...plain } = def;
      return [id, plain];
    }),
  );
}

/** A part nobody wrote yet. */
export function blankPart({ ruleset, type, id }: { ruleset: Ruleset; type: string; id: number }): PartDraft {
  return {
    id,
    name: "",
    ...valuesDraft({ defs: partFieldsOf({ ruleset, type }), names: false, body: {}, partsIn: () => [] }),
  };
}

/** The next free id among a form's lines or parts: ids only tell rows apart on the screen. */
export const nextId = (items: readonly { id: number }[]): number => Math.max(-1, ...items.map((i) => i.id)) + 1;

/** A creature nobody wrote yet. */
export function blankDraft({ ruleset, type }: { ruleset: Ruleset; type: string }): CreatureDraft {
  const defs = fieldsOf({ ruleset, type });
  const values = valuesDraft({ defs, names: false, body: {}, partsIn: () => [] });
  return { type, name: "", level: "", tags: "", stored: null, copyOf: null, ...values };
}

/** A creature read whole, as the form starts on it. A copy's parts carry no key: they are written as new ones. */
export function draftOf({
  ruleset,
  from,
  read,
}: {
  ruleset: Ruleset;
  from: "copy" | "edit";
  read: Extract<ReadCreature, { ok: true }>;
}): CreatureDraft {
  const { entry, parts } = read;
  const types = new Map(partsFields({ ruleset, type: entry.type }).map((p) => [p.field, p.type]));
  const values = valuesDraft({
    defs: fieldsOf({ ruleset, type: entry.type }),
    names: namesItself({ ruleset, type: entry.type }),
    body: entry.body,
    partsIn: (field) =>
      (parts[field] ?? []).map((part, id) => ({
        id,
        ...(from === "edit" && part.pack === entry.pack ? { key: part.key } : {}),
        name: part.name,
        ...valuesDraft({
          defs: partFieldsOf({ ruleset, type: types.get(field) ?? "" }),
          names: namesItself({ ruleset, type: types.get(field) ?? "" }),
          body: part.body,
          partsIn: () => [],
        }),
      })),
  });
  const { pack, key, name, cite } = entry;
  return {
    type: entry.type,
    name,
    level: entry.level === null ? "" : String(entry.level),
    tags: entry.tags.join(", "),
    stored: from === "edit" ? { pack, key } : null,
    copyOf: from === "copy" ? { pack, key, name, cite } : null,
    ...values,
  };
}

/** The stored values the form cannot draw, the creature's and its parts', by field id: the editor says what becomes of them. */
export function undrawn(draft: CreatureDraft): string[] {
  const parts = Object.values(draft.fields).flatMap((f) => (f.as === "parts" ? f.items : []));
  return [...new Set([draft, ...parts].flatMap((v) => Object.keys(v.kept)))];
}

// ---- The form as the action takes it ----

/** Why a value cannot be sent: a message of `creatureEditor.problem`, with what it names. */
export const PROBLEMS = [
  "name",
  "long",
  "whole",
  "min",
  "max",
  "choice",
  "items",
  "tags",
  "parts",
  "lineName",
  "other",
] as const;
export type Problem = { key: (typeof PROBLEMS)[number]; values: Record<string, string | number> };
/** What cannot be sent, by the place in the form it stands at (`name`, `level`, `tags` or a `fieldPath`). */
export type Problems = Record<string, Problem>;

/** A value's place in the form: its field, and inside a part the part's field and id first. */
export const fieldPath = (...steps: (string | number)[]): string => steps.join("/");

const problem = (key: Problem["key"], values: Problem["values"] = {}): Problem => ({ key, values });
const words = (text: string, separator: Separator = ",") =>
  text
    .split(separator)
    .map((w) => w.trim())
    .filter((w) => w !== "");
// A whole number as typed, or NaN, which no field takes; "1.5" and "2k" are told, never dropped.
const whole = (text: string) => (/^[+-]?\d+$/.test(text.trim()) ? Number(text) : Number.NaN);

/** Why a value does not fit its field, in words of both languages: the engine decides, its English is the last resort. */
function problemOf({ def, value }: { def: FieldDef; value: FieldValueInput }): Problem | null {
  const detail = checkFieldValue({ def, value });
  if (detail === null) return null;
  if (def.type === "int" && typeof value === "number") {
    if (!Number.isInteger(value)) return problem("whole");
    if (def.min !== undefined && value < def.min) return problem("min", { min: def.min });
    if (def.max !== undefined && value > def.max) return problem("max", { max: def.max });
  }
  if (def.type === "text" && def.maxLength !== undefined) return problem("long", { max: def.maxLength });
  if (def.type === "list" && Array.isArray(value))
    return value.some((v) => v.length > MAX_LIST_ITEM_CHARS)
      ? problem("long", { max: MAX_LIST_ITEM_CHARS })
      : problem("items", { max: def.maxItems ?? MAX_LIST_ITEMS });
  if (def.type === "enum") return problem("choice");
  return problem("other", { detail });
}

/** A field's value as it is sent; undefined when it is not set. Parts are sent apart. */
function valueOf({ def, draft }: { def: FieldDef; draft: FieldDraft }): FieldValueInput | undefined {
  switch (draft.as) {
    case "flag":
      return draft.on ?? undefined;
    case "word":
      if (draft.text.trim() === "") return undefined;
      return def.type === "int" ? whole(draft.text) : draft.text;
    case "list": {
      const items = draft.text === draft.seed.text ? [...draft.seed.items] : words(draft.text, draft.separator);
      return items.length > 0 ? items : undefined;
    }
    case "lines": {
      const items = draft.items.map(joinLine).filter((i) => i !== "");
      return items.length > 0 ? items : undefined;
    }
    case "parts":
      return undefined;
  }
}

function bodyOf({
  defs,
  values,
  keeps,
  at,
  problems,
}: {
  defs: Record<string, FieldDef>;
  values: Values & { name: string };
  keeps: boolean;
  at: (field: string) => string;
  problems: Problems;
}): Record<string, FieldValueInput> {
  const body: Record<string, FieldValueInput> = keeps ? { ...values.kept } : {};
  if (values.named) body[NAME_FIELD] = values.name.trim();
  for (const [id, def] of Object.entries(defs)) {
    const draft = values.fields[id];
    if (draft === undefined) continue;
    const value = valueOf({ def, draft });
    const why = value === undefined ? null : problemOf({ def, value });
    // Too long is told at the line itself.
    if (why !== null && !(draft.as === "lines" && why.key === "long")) problems[at(id)] = why;
    if (draft.as === "lines")
      for (const l of draft.items) {
        if (l.name.trim() === "" && l.text.trim() !== "") problems[fieldPath(at(id), l.id)] = problem("lineName");
        else if (joinLine(l).length > MAX_LIST_ITEM_CHARS)
          problems[fieldPath(at(id), l.id)] = problem("long", { max: MAX_LIST_ITEM_CHARS });
      }
    if (value !== undefined) body[id] = value;
  }
  return body;
}

const nameProblem = (name: string): Problem | null =>
  name.trim() === ""
    ? problem("name")
    : name.trim().length > CREATURE_LIMITS.name
      ? problem("long", { max: CREATURE_LIMITS.name })
      : null;

type SaveAction = Extract<ActionInput, { type: "creature.save" }>;

/**
 * The whole creature as `creature.save` takes it, or what cannot be sent yet. A number left blank is left out, never 0;
 * a stored part is sent with its key, so it stays the same part. Stored values the form could not draw go back as they
 * were with `keeps` (a room without a GM hides a GM-only field from everyone), else they are left out: the ruleset no
 * longer has them and the api takes none.
 */
export function saveAction({
  ruleset,
  draft,
  keeps,
}: {
  ruleset: Ruleset;
  draft: CreatureDraft;
  keeps: boolean;
}): { ok: true; action: SaveAction } | { ok: false; problems: Problems } {
  const problems: Problems = {};
  const defs = fieldsOf({ ruleset, type: draft.type });
  const note = (at: string, why: Problem | null) => {
    if (why !== null) problems[at] = why;
  };
  note("name", nameProblem(draft.name));
  const level = draft.level.trim() === "" ? undefined : whole(draft.level);
  if (level !== undefined) note("level", problemOf({ def: LEVEL, value: level }));
  const tags = words(draft.tags);
  if (tags.length > CREATURE_LIMITS.tags || tags.some((t) => t.length > CREATURE_LIMITS.tag))
    note("tags", problem("tags", { max: CREATURE_LIMITS.tags, chars: CREATURE_LIMITS.tag }));
  const body = bodyOf({ defs, values: draft, keeps, at: (id) => fieldPath(id), problems });
  const parts: NonNullable<SaveAction["parts"]> = {};
  for (const { field, type } of partsFields({ ruleset, type: draft.type })) {
    const held = draft.fields[field];
    if (held?.as !== "parts") continue;
    if (held.items.length > CREATURE_LIMITS.parts) note(field, problem("parts", { max: CREATURE_LIMITS.parts }));
    const partDefs = partFieldsOf({ ruleset, type });
    parts[field] = held.items.map((part) => {
      note(fieldPath(field, part.id, "name"), nameProblem(part.name));
      return {
        ...(part.key === undefined ? {} : { key: part.key }),
        name: part.name.trim(),
        body: bodyOf({ defs: partDefs, values: part, keeps, at: (id) => fieldPath(field, part.id, id), problems }),
      };
    });
  }
  if (Object.keys(problems).length > 0) return { ok: false, problems };
  return {
    ok: true,
    action: {
      type: "creature.save",
      entity: draft.type,
      ...(draft.stored ?? {}),
      ...(draft.copyOf ? { copyOf: { pack: draft.copyOf.pack, key: draft.copyOf.key } } : {}),
      name: draft.name.trim(),
      ...(level === undefined ? {} : { level }),
      tags,
      body,
      parts,
    },
  };
}

const LEVEL: FieldDef = {
  type: "int",
  label: "",
  min: 0,
  max: CREATURE_LIMITS.level,
  visibility: "gm",
  editableBy: "gm",
};

// ---- How the form is laid out ----

/** The most characters a text field takes on one line; a longer one, or one without a limit, gets a box. */
const SHORT_TEXT = 200;
/** A group this long or longer starts folded while most of it is empty. */
const LONG_GROUP = 7;

/** Whether a field stands in the grid of small boxes, not on a line of its own. */
export const isSmall = (def: FieldDef): boolean =>
  def.type === "int" ||
  def.type === "enum" ||
  def.type === "bool" ||
  (def.type === "text" && def.maxLength !== undefined && def.maxLength <= SHORT_TEXT);

/** Fields drawn together: those with no group of their own (`prefix` null), or those that share an id's first part. */
export type FieldGroup = { prefix: string | null; title: string | null; fields: string[] };

/**
 * A type's fields in the order the ruleset gives them, as a form reads best: the small loose ones, each group whose ids
 * share a first part (`attr.*`), then what takes a line of its own: long texts and lists, and last the lists of lines
 * and of parts. A group's title is a layout's word for it, else its first and last label.
 */
export function fieldGroups({ ruleset, type }: { ruleset: Ruleset; type: string }): FieldGroup[] {
  const defs = fieldsOf({ ruleset, type });
  const prefixOf = (id: string) => (id.includes(".") ? id.slice(0, id.indexOf(".")) : null);
  const shared = new Map<string, string[]>();
  for (const id of Object.keys(defs)) {
    const prefix = prefixOf(id);
    if (prefix !== null) shared.set(prefix, [...(shared.get(prefix) ?? []), id]);
  }
  const groups = [...shared].filter(([, ids]) => ids.length > 1);
  const grouped = new Set(groups.flatMap(([, ids]) => ids));
  const loose = Object.keys(defs).filter((id) => !grouped.has(id));
  const rank = (id: string) => {
    const def = defs[id];
    return def?.type !== "list" ? 0 : def.parts !== undefined ? 2 : def.lines ? 1 : 0;
  };
  const wide = loose.filter((id) => !isSmall(defs[id]!)).sort((a, b) => rank(a) - rank(b));
  const small = loose.filter((id) => isSmall(defs[id]!));
  return [
    ...(small.length > 0 ? [{ prefix: null, title: null, fields: small }] : []),
    ...groups.map(([prefix, fields]) => ({ prefix, title: groupTitle({ ruleset, type, prefix, fields }), fields })),
    ...(wide.length > 0 ? [{ prefix: null, title: null, fields: wide }] : []),
  ];
}

function groupTitle({
  ruleset,
  type,
  prefix,
  fields,
}: {
  ruleset: Ruleset;
  type: string;
  prefix: string;
  fields: readonly string[];
}): string {
  const layouts = [ruleset.layout[type], ...Object.values(ruleset.layout)];
  for (const section of layouts.flatMap((l) => l?.sections ?? [])) {
    const first = section.show[0];
    // A grid's own values are its ratings: the rest are beside them (a Skill's Attribute).
    const path =
      typeof first === "string" ? first : first && [first.bind.ratings ?? Object.values(first.bind)].flat(2)[0];
    if (path?.startsWith(`${prefix}.`)) return section.label;
  }
  const defs = fieldsOf({ ruleset, type });
  return [fields[0], fields.at(-1)].map((id) => (id ? defs[id]?.label : undefined) ?? prefix).join(" … ");
}

/** A long group most of which is empty starts folded, so the filled ones are seen first. */
export function startsFolded({ group, draft }: { group: FieldGroup; draft: Values }): boolean {
  const filled = group.fields.filter((id) => isSet(draft.fields[id])).length;
  return group.prefix !== null && group.fields.length >= LONG_GROUP && filled * 2 < group.fields.length;
}

const isSet = (d: FieldDraft | undefined): boolean => {
  switch (d?.as) {
    case "word":
    case "list":
      return d.text.trim() !== "";
    case "flag":
      return d.on === true;
    case "lines":
    case "parts":
      return d.items.length > 0;
    default:
      return false;
  }
};

/** The set numbers (and, in a group, choices) of some fields, as a folded block's summary names them. */
export function filledIn({
  defs,
  fields,
  draft,
}: {
  defs: Record<string, FieldDef>;
  fields: readonly string[];
  draft: Values;
}): { label: string; value: string }[] {
  return fields.flatMap((id) => {
    const def = defs[id];
    const d = draft.fields[id];
    if (def === undefined || d?.as !== "word" || d.text.trim() === "") return [];
    if (def.type === "int") return [{ label: def.label, value: d.text.trim() }];
    if (def.type === "enum") {
      const label = def.labels && Object.hasOwn(def.labels, d.text) ? def.labels[d.text] : undefined;
      return [{ label: def.label, value: label ?? d.text }];
    }
    return [];
  });
}

// ---- What the room's creatures are after a save ----

/** The GM's own creatures: the ones written here can be changed (house decision #241). */
export const isOwn = ({ spawnable, pack }: { spawnable: Spawnable | null; pack: string }): boolean =>
  spawnable?.packs.some((p) => p.slug === pack && p.own === true) ?? false;

/** The page's creatures with one saved or deleted since they were read, until the page brings its own. */
export function withCreature({
  spawnable,
  packs,
  saved,
  gone,
}: {
  spawnable: Spawnable | null;
  packs: RulesReply["packs"];
  saved?: RulesEntry;
  gone?: { pack: string; key: string };
}): Spawnable {
  const base = spawnable ?? { packs: [], entries: [], complete: false };
  const out = saved ?? gone;
  const rest = <T extends { pack: string; key: string }>(list: readonly T[]) =>
    list.filter((e) => e.pack !== out?.pack || e.key !== out.key);
  const byName = <T extends { name: string }>(list: readonly T[]) =>
    [...list].sort((a, b) => a.name.localeCompare(b.name));
  return {
    ...base,
    packs: packs.map(({ slug, id, name, own }) => ({ slug, id, name, own })),
    entries: saved ? byName([...rest(base.entries), saved]) : rest(base.entries),
    own: saved ? byName([...rest(base.own ?? []), saved]) : rest(base.own ?? []),
  };
}
