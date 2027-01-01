"use client";
import { useTranslations } from "next-intl";

import type { CodexEntry } from "@inconsistable/core-schema";

import { stepIndex } from "@/lib/prep/prep";

export type StepButtonsProps = {
  siblings: readonly CodexEntry[];
  entry: CodexEntry;
  onStep: (args: { siblings: readonly CodexEntry[]; id: string; step: -1 | 1 }) => void;
};

const STEPS = [
  { step: -1, word: "moveUp", arrow: "↑" },
  { step: 1, word: "moveDown", arrow: "↓" },
] as const;

// The arrows that move a scene or an adventure one step among its siblings, while REORDER is on.
export function StepButtons({ siblings, entry, onStep }: StepButtonsProps) {
  const t = useTranslations("prep");
  return (
    <span className="row">
      {STEPS.map(({ step, word, arrow }) => (
        <button
          key={step}
          className="act"
          aria-label={t(word, { title: entry.title })}
          disabled={stepIndex({ siblings, id: entry.id, step }) === null}
          onClick={() => onStep({ siblings, id: entry.id, step })}
        >
          {arrow}
        </button>
      ))}
    </span>
  );
}
