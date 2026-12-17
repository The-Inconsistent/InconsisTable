import type { Actor, RefusalParams } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

// What a refused UNDO, REDO or TURN BACK is about, in the viewer's language (house decision #240): the api sends the
// kind of write (`what`), the ruleset's id for it (`key`) and the actor (`actorId`) beside its English `target`; the
// words come from here, with the ruleset's own labels and the room's names. Never an id.

/** What the words need: the room's actors by id and the localized ruleset. */
export type UndoLookup = {
  names: ReadonlyMap<string, Pick<Actor, "name">>;
  ruleset: Pick<Ruleset, "resources" | "conditions" | "entities"> | null;
};

/** A message of the `undoTarget` namespace and the values that fill it. */
export type TargetWords = { id: TargetId; values: { name?: string; label?: string } };

export type TargetId =
  | "named"
  | "pool"
  | "aValue"
  | "item"
  | "itemPlain"
  | "award"
  | "awardPlain"
  | "build"
  | "buildPlain"
  | "codexField"
  | "follow"
  | "runner"
  | "clock"
  | "turn"
  | "test";

const STATIC: ReadonlySet<string> = new Set(["codexField", "follow", "runner", "clock", "turn", "test"]);

/** The words for a refusal's target; null when the api sent no `what` (an older api), so its `target` stands. */
export function undoTarget(params: RefusalParams, lookup: UndoLookup | null): TargetWords | null {
  const { what, key, actorId } = params;
  if (typeof what !== "string") return null;
  if (STATIC.has(what)) return { id: what as TargetId, values: {} };
  const name = typeof actorId === "string" ? lookup?.names.get(actorId)?.name : undefined;
  const ruleset = lookup?.ruleset;
  const label =
    typeof key !== "string"
      ? undefined
      : what === "condition"
        ? ruleset?.conditions.find((c) => c.id === key)?.label
        : what === "field"
          ? ruleset?.entities.flatMap((e) => Object.entries(e.fields)).find(([id]) => id === key)?.[1].label
          : ruleset?.resources.find((r) => r.id === key)?.label;
  switch (what) {
    case "pool":
      return label === undefined ? { id: "aValue", values: {} } : { id: "pool", values: { label } };
    case "resource":
    case "field":
    case "condition":
      return name === undefined || label === undefined
        ? { id: "aValue", values: {} }
        : { id: "named", values: { name, label } };
    case "item":
    case "award":
    case "build":
      return name === undefined ? { id: `${what}Plain` as const, values: {} } : { id: what, values: { name } };
  }
  return { id: "aValue", values: {} };
}

// The refusals of an undo, a redo or a TURN BACK that name what they are about.
const ABOUT = new Set(["undoGone", "undoChanged", "undoChangedRow", "undoLaterFirst", "redoLaterFirst", "redoClamped"]);

/**
 * A refusal's params with its words filled in: `target` worded in this language, and a TURN BACK's `reason` worded from
 * the inner refusal's code and params (`say` words one refusal). Other refusals' params are returned as they are.
 */
export function wordParams({
  code,
  params,
  lookup,
  target,
  say,
}: {
  code: string;
  params: RefusalParams | undefined;
  lookup: UndoLookup | null;
  target: (w: TargetWords) => string;
  say: (r: { code: string; message: string; params: RefusalParams }) => string;
}): RefusalParams | undefined {
  if (params === undefined) return params;
  if (ABOUT.has(code)) {
    const about = undoTarget(params, lookup);
    return about === null ? params : { ...params, target: target(about) };
  }
  if (code === "turnBackRefused" && typeof params.reasonCode === "string")
    return { ...params, reason: say({ code: params.reasonCode, message: String(params.reason ?? ""), params }) };
  return params;
}
