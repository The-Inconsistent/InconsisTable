"use client";
import { useTranslations } from "next-intl";
import type { ChangeEvent } from "react";

import type { FieldDef } from "@inconsistable/rules-engine";

import { RefPicker } from "@/components/gm/codex/components/entry-fields-form/components/ref-picker/ref-picker";
import { FieldBox } from "@/components/gm/creature-editor/components/field-box/field-box";
import { LinesField } from "@/components/gm/creature-editor/components/lines-field/lines-field";
import { PartsField } from "@/components/gm/creature-editor/components/parts-field/parts-field";
import { useEditorEnv } from "@/components/gm/creature-editor/editor-context";
import { isSmall, type FieldDraft } from "@/lib/creature-editor/creature-editor";
import { enumWords } from "@/lib/entry-fields/entry-fields";
import { longTextWarning } from "@/lib/manifest-form/manifest-form";

type FieldInputProps = {
  path: string;
  def: FieldDef;
  value: FieldDraft;
  onChange: (value: FieldDraft) => void;
};

// One field of a creature or of a part of it, drawn from its definition: a number, a choice, a yes or no, a text, a ref,
// a plain list, a list of lines or a list of parts.
export function FieldInput({ path, def, value, onChange }: FieldInputProps) {
  const t = useTranslations("creatureEditor");
  const tForm = useTranslations("manifestForm");
  const { campaignId, disabled } = useEditorEnv();
  // A value written as text: a number, a choice, a text or a plain list.
  const handleText = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    if (value.as === "word" || value.as === "list") onChange({ ...value, text: e.target.value });
  };

  if (value.as === "parts") return <PartsField path={path} def={def} items={value.items} onChange={onChange} />;
  if (value.as === "lines") return <LinesField path={path} def={def} items={value.items} onChange={onChange} />;
  if (value.as === "flag")
    return (
      <div className="creature-field">
        <label className="creature-check">
          <input
            type="checkbox"
            checked={value.on === true}
            onChange={(e) => onChange({ as: "flag", on: e.target.checked })}
          />
          {def.label}
        </label>
      </div>
    );
  if (value.as === "list")
    return (
      <FieldBox path={path} label={def.label} hint={t(value.separator === "," ? "commas" : "onePerLine")} wide>
        {(box) => <textarea {...box} rows={1} value={value.text} onChange={handleText} />}
      </FieldBox>
    );
  if (def.type === "ref")
    return (
      <div className="creature-field wide">
        <RefPicker
          id={`creature-${path}`}
          label={def.label}
          campaignId={campaignId}
          entity={def.entity}
          value={value.text === "" ? null : value.text}
          name={null}
          disabled={disabled}
          onPick={(entry) => onChange({ as: "word", text: entry?.key ?? "" })}
          onOpen={() => {}}
        />
      </div>
    );
  if (def.type === "enum") {
    // A stored choice the ruleset no longer has stays listed, so it is seen before it is changed.
    const choices = value.text === "" || def.values.includes(value.text) ? def.values : [value.text, ...def.values];
    return (
      <FieldBox path={path} label={def.label}>
        {(box) => (
          <select {...box} value={value.text} onChange={handleText}>
            <option value="">{tForm("choose")}</option>
            {choices.map((v) => (
              <option key={v} value={v}>
                {enumWords({ def, value: v }).label}
              </option>
            ))}
          </select>
        )}
      </FieldBox>
    );
  }
  if (def.type === "int")
    return (
      <FieldBox path={path} label={def.label}>
        {/* Not a number input: what it can't read it would hand over as nothing, and the value would be lost unsaid. */}
        {(box) => (
          <input
            {...box}
            inputMode={def.min !== undefined && def.min >= 0 ? "numeric" : "text"}
            className="creature-number"
            value={value.text}
            onChange={handleText}
            autoComplete="off"
          />
        )}
      </FieldBox>
    );
  if (isSmall(def))
    return (
      <FieldBox path={path} label={def.label} wide>
        {(box) => <input {...box} value={value.text} onChange={handleText} autoComplete="off" />}
      </FieldBox>
    );
  const long = longTextWarning({ text: value.text, priv: true });
  return (
    <FieldBox path={path} label={def.label} hint={long ? tForm("longText") : tForm("summaryHint")} wide>
      {(box) => <textarea {...box} rows={3} value={value.text} onChange={handleText} />}
    </FieldBox>
  );
}
