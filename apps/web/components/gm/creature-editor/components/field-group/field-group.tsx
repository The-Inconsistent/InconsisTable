"use client";
import { useState } from "react";

import type { FieldDef } from "@inconsistable/rules-engine";

import { FieldInput } from "@/components/gm/creature-editor/components/field-input/field-input";
import { Filled } from "@/components/gm/creature-editor/components/filled/filled";
import {
  startsFolded,
  type CreatureDraft,
  type FieldDraft,
  type FieldGroup as Group,
} from "@/lib/creature-editor/creature-editor";

type FieldGroupProps = {
  group: Group;
  defs: Record<string, FieldDef>;
  values: Pick<CreatureDraft, "fields" | "kept" | "named">;
  onChange: (id: string, value: FieldDraft) => void;
};

// Fields drawn together in a grid of small boxes. A group with a name folds; a long one most of which is empty starts
// folded, its line naming the values it holds.
export function FieldGroup({ group, defs, values, onChange }: FieldGroupProps) {
  const [open] = useState(() => !startsFolded({ group, draft: values }));
  const grid = (
    <div className="creature-grid">
      {group.fields.map((id) => {
        const def = defs[id];
        const value = values.fields[id];
        return (
          def && value && <FieldInput key={id} path={id} def={def} value={value} onChange={(v) => onChange(id, v)} />
        );
      })}
    </div>
  );
  if (group.title === null) return grid;
  return (
    <details className="creature-fold" open={open}>
      <summary>
        <strong>{group.title}</strong>
        <Filled defs={defs} fields={group.fields} values={values} />
      </summary>
      {grid}
    </details>
  );
}
