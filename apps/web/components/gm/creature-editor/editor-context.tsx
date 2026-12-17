"use client";
import { createContext, use, useMemo, type ReactNode } from "react";

import type { Ruleset } from "@inconsistable/rules-engine";

import type { Problems } from "@/lib/creature-editor/creature-editor";

type EditorEnv = {
  ruleset: Ruleset;
  campaignId: string;
  /** What cannot be sent yet, by a value's place in the form (`fieldPath`). */
  problems: Problems;
  disabled: boolean;
};

const EditorContext = createContext<EditorEnv | null>(null);

// What every box of the creature form reads, at any depth: a weapon's field is drawn as the creature's own.
export function EditorProvider({
  children,
  ruleset,
  campaignId,
  problems,
  disabled,
}: EditorEnv & { children: ReactNode }) {
  const value = useMemo(() => ({ ruleset, campaignId, problems, disabled }), [ruleset, campaignId, problems, disabled]);
  return <EditorContext value={value}>{children}</EditorContext>;
}

export function useEditorEnv(): EditorEnv {
  const env = use(EditorContext);
  if (env === null) throw new Error("a creature field is drawn inside the creature editor only");
  return env;
}
