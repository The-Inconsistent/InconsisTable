"use client";
import { useTranslations } from "next-intl";
import { useRef } from "react";

import { MAX_LIST_ITEM_CHARS, type FieldDef } from "@inconsistable/rules-engine";

import { FieldBox } from "@/components/gm/creature-editor/components/field-box/field-box";
import { fieldPath, nextId, type FieldDraft, type LineDraft } from "@/lib/creature-editor/creature-editor";
import { joinLine } from "@/lib/creature-lines/creature-lines";
import { longTextWarning } from "@/lib/manifest-form/manifest-form";

type LinesFieldProps = {
  path: string;
  def: FieldDef;
  items: readonly LineDraft[];
  onChange: (value: FieldDraft) => void;
};

// A list of lines (house decision #242): an ability's name and, under it, what it does in the GM's own words.
export function LinesField({ path, def, items, onChange }: LinesFieldProps) {
  const t = useTranslations("creatureEditor");
  const tForm = useTranslations("manifestForm");
  const add = useRef<HTMLButtonElement>(null);
  const full = def.type === "list" && items.length >= (def.maxItems ?? Number.POSITIVE_INFINITY);

  const change = (id: number, over: Partial<LineDraft>) =>
    onChange({ as: "lines", items: items.map((l) => (l.id === id ? { ...l, ...over } : l)) });
  const handleAdd = () => onChange({ as: "lines", items: [...items, { id: nextId(items), name: "", text: "" }] });
  // REMOVE: the focus goes to ADD, as the line it was on is gone.
  const handleRemove = (id: number) => {
    onChange({ as: "lines", items: items.filter((l) => l.id !== id) });
    add.current?.focus();
  };

  return (
    <section className="creature-list wide" aria-label={def.label}>
      <h3 className="creature-list-head">{def.label}</h3>
      <p className="small dim">{tForm("summaryHint")}</p>
      {items.map((line, i) => {
        const at = fieldPath(path, line.id);
        const name = line.name.trim() || t("unnamed", { number: i + 1 });
        const length = joinLine(line).length;
        return (
          <div key={line.id} className="creature-item" role="group" aria-label={name}>
            <FieldBox path={at} label={t("lineName")} wide>
              {(box) => (
                <input
                  {...box}
                  value={line.name}
                  onChange={(e) => change(line.id, { name: e.target.value })}
                  autoComplete="off"
                  autoFocus={line.name === "" && line.text === ""}
                />
              )}
            </FieldBox>
            <FieldBox
              path={fieldPath(at, "text")}
              label={t("lineText")}
              wide
              hint={
                line.text === "" ? undefined : (
                  <>
                    {t("length", { count: length, max: MAX_LIST_ITEM_CHARS })}
                    {longTextWarning({ text: line.text, priv: true }) && ` · ${tForm("longText")}`}
                  </>
                )
              }
            >
              {(box) => (
                <textarea
                  {...box}
                  rows={2}
                  value={line.text}
                  onChange={(e) => change(line.id, { text: e.target.value })}
                />
              )}
            </FieldBox>
            <button
              type="button"
              className="btn sm"
              aria-label={t("removeLabel", { name })}
              onClick={() => handleRemove(line.id)}
            >
              {t("remove")}
            </button>
          </div>
        );
      })}
      <button ref={add} type="button" className="btn sm" disabled={full} onClick={handleAdd}>
        {t("addLine", { what: def.label })}
      </button>
    </section>
  );
}
