import type { FieldDef } from "@inconsistable/rules-engine";

// A list whose items are `lines` (house decision #242): each item is a name on its first line and the writer's own text
// under it, or a name alone. One reading of it for the editor, the sheets and the print.

/** One item: its name, and the text under it ("" when it is a name alone). */
export type NamedLine = { name: string; text: string };

/** Whether a field's items are drawn one by one, name over text, instead of with commas. */
export const isLines = (def: FieldDef | undefined): boolean => def?.type === "list" && def.lines === true;

/** Whether a field holds keys of entries of its own: a key says nothing to a reader. */
export const isParts = (def: FieldDef | undefined): boolean => def?.type === "list" && def.parts !== undefined;

export function splitLine(item: string): NamedLine {
  const at = item.indexOf("\n");
  return at < 0 ? { name: item.trim(), text: "" } : { name: item.slice(0, at).trim(), text: item.slice(at + 1).trim() };
}

/** The item as it is stored: the text goes under the name, and a name alone has no second line. */
export const joinLine = ({ name, text }: NamedLine): string =>
  text.trim() === "" ? name.trim() : `${name.trim()}\n${text.trim()}`;

/** The lines a stored value holds; none for a value that is no list. */
export const linesOf = (value: unknown): NamedLine[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim() !== "").map(splitLine) : [];
