"use client";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { useEditorEnv } from "@/components/gm/creature-editor/editor-context";

type BoxProps = { id: string; "aria-invalid": boolean; "aria-describedby": string | undefined };
type FieldBoxProps = {
  /** The value's place in the form (`fieldPath`): its problem is told here. */
  path: string;
  label: string;
  /** A line under the box for what the label does not say. */
  hint?: ReactNode;
  /** Takes the whole width of the grid it stands in. */
  wide?: boolean;
  children: (box: BoxProps) => ReactNode;
};

// One labelled box of the creature form, with what is wrong with its value under it.
export function FieldBox({ path, label, hint, wide = false, children }: FieldBoxProps) {
  const t = useTranslations("creatureEditor.problem");
  const problem = useEditorEnv().problems[path];
  const id = `creature-${path}`;
  const told = `${id}-told`;
  const described = problem !== undefined || hint !== undefined;
  return (
    <div className={wide ? "creature-field wide" : "creature-field"}>
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-invalid": problem !== undefined, "aria-describedby": described ? told : undefined })}
      {described && (
        <div id={told} className="small">
          {problem && <p className="creature-problem">{t(problem.key, problem.values)}</p>}
          {hint && <div className="dim">{hint}</div>}
        </div>
      )}
    </div>
  );
}
