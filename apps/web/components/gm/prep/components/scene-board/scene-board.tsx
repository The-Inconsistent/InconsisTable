"use client";
import { useTranslations } from "next-intl";

import type { CodexEntry } from "@inconsistable/core-schema";

import {
  SceneLine,
  type SceneLineProps,
} from "@/components/gm/prep/components/scene-board/components/scene-line/scene-line";
import { StepButtons, type StepButtonsProps } from "@/components/gm/prep/components/step-buttons/step-buttons";

type SceneBoardProps = Omit<SceneLineProps, "scene"> & {
  /** One adventure's scenes, in the order they are listed (or the scenes outside any adventure). */
  scenes: readonly CodexEntry[];
  onStep: StepButtonsProps["onStep"];
};

// REORDER: the scenes of one adventure as one list, numbered, each with its arrows. The order is only how they are listed:
// they are played in any (house decision #250).
export function SceneBoard({ scenes, onStep, ...line }: SceneBoardProps) {
  const t = useTranslations("prep");
  return (
    <ol className="scene-order" aria-label={t("reorder")}>
      {scenes.map((s) => (
        <li key={s.id}>
          <SceneLine {...line} scene={s} />
          <StepButtons siblings={scenes} entry={s} onStep={onStep} />
        </li>
      ))}
    </ol>
  );
}
