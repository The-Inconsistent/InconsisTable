"use client";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import type { FieldDef } from "@inconsistable/rules-engine";

import { FieldBox } from "@/components/gm/creature-editor/components/field-box/field-box";
import { FieldInput } from "@/components/gm/creature-editor/components/field-input/field-input";
import { Filled } from "@/components/gm/creature-editor/components/filled/filled";
import { useEditorEnv } from "@/components/gm/creature-editor/editor-context";
import {
  blankPart,
  CREATURE_LIMITS,
  fieldPath,
  isSmall,
  nextId,
  partFieldsOf,
  type FieldDraft,
  type PartDraft,
} from "@/lib/creature-editor/creature-editor";

type PartsFieldProps = {
  path: string;
  def: FieldDef;
  items: readonly PartDraft[];
  onChange: (value: FieldDraft) => void;
};

// A list of parts (house decision #242): the creature's own weapons, each a folded block with its name and numbers on
// its line and its type's fields inside.
export function PartsField({ path, def, items, onChange }: PartsFieldProps) {
  const t = useTranslations("creatureEditor");
  const { ruleset } = useEditorEnv();
  const add = useRef<HTMLButtonElement>(null);
  const type = def.type === "list" ? (def.parts ?? "") : "";
  const word = ruleset.entities.find((e) => e.id === type)?.label ?? type;

  const handleChange = (part: PartDraft) =>
    onChange({ as: "parts", items: items.map((p) => (p.id === part.id ? part : p)) });
  const handleAdd = () => onChange({ as: "parts", items: [...items, blankPart({ ruleset, type, id: nextId(items) })] });
  // REMOVE: the focus goes to ADD, as the block it was in is gone.
  const handleRemove = (id: number) => {
    onChange({ as: "parts", items: items.filter((p) => p.id !== id) });
    add.current?.focus();
  };

  return (
    <section className="creature-list wide" aria-label={def.label}>
      <h3 className="creature-list-head">{def.label}</h3>
      {items.map((part, i) => (
        <Part
          key={part.id}
          path={fieldPath(path, part.id)}
          part={part}
          name={part.name.trim() || t("unnamed", { number: i + 1 })}
          defs={partFieldsOf({ ruleset, type })}
          onChange={handleChange}
          onRemove={() => handleRemove(part.id)}
        />
      ))}
      <button
        ref={add}
        type="button"
        className="btn sm"
        disabled={items.length >= CREATURE_LIMITS.parts}
        onClick={handleAdd}
      >
        {t("addPart", { what: word })}
      </button>
    </section>
  );
}

type PartProps = {
  path: string;
  part: PartDraft;
  name: string;
  defs: Record<string, FieldDef>;
  onChange: (part: PartDraft) => void;
  onRemove: () => void;
};

function Part({ path, part, name, defs, onChange, onRemove }: PartProps) {
  const t = useTranslations("creatureEditor");
  const [fresh] = useState(part.name === "");
  // Small boxes first, as on the creature's own form.
  const fields = Object.entries(defs).sort(([, a], [, b]) => Number(isSmall(b)) - Number(isSmall(a)));
  return (
    <details className="creature-fold creature-part" open={fresh}>
      <summary>
        <strong>{name}</strong>
        <Filled defs={defs} fields={Object.keys(defs)} values={part} />
      </summary>
      <div className="creature-grid">
        <FieldBox path={fieldPath(path, "name")} label={t("name")} wide>
          {(box) => (
            <input
              {...box}
              value={part.name}
              onChange={(e) => onChange({ ...part, name: e.target.value })}
              autoComplete="off"
              autoFocus={fresh}
            />
          )}
        </FieldBox>
        {fields.map(([id, def]) => {
          const value = part.fields[id];
          return (
            value && (
              <FieldInput
                key={id}
                path={fieldPath(path, id)}
                def={def}
                value={value}
                onChange={(v) => onChange({ ...part, fields: { ...part.fields, [id]: v } })}
              />
            )
          );
        })}
      </div>
      <button type="button" className="btn sm" aria-label={t("removeLabel", { name })} onClick={onRemove}>
        {t("remove")}
      </button>
    </details>
  );
}
