import type { FieldDef } from "@inconsistable/rules-engine";

import { filledIn, type CreatureDraft } from "@/lib/creature-editor/creature-editor";

type FilledProps = {
  defs: Record<string, FieldDef>;
  fields: readonly string[];
  values: Pick<CreatureDraft, "fields" | "kept" | "named">;
};

// The numbers and choices a folded block holds, on its line; hidden while it is open (the stylesheet's part).
export function Filled({ defs, fields, values }: FilledProps) {
  const filled = filledIn({ defs, fields, draft: values });
  if (filled.length === 0) return null;
  return (
    <span className="creature-filled small dim">
      {filled.map((f) => (
        <span key={f.label}>
          {f.label} <b>{f.value}</b>
        </span>
      ))}
    </span>
  );
}
