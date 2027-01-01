"use client";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionInput, ActionResult, Codex } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { GoTo } from "@/components/gm/scene/components/go-to/go-to";
import { whereabouts } from "@/lib/area/area";

type GoToButtonProps = {
  codex: Codex | null;
  ruleset: Ruleset | null;
  /** The seat may show a place to the party (`codex:reveal`). */
  canReveal: boolean;
  act: (a: ActionInput) => Promise<ActionResult>;
};

// GO TO, the main action of AREA: any place, or one nobody prepared (house decision #248).
export function GoToButton({ codex, ruleset, canReveal, act }: GoToButtonProps) {
  const t = useTranslations("area");
  const [going, setGoing] = useState(false);
  const { here, been } = whereabouts(codex);
  return (
    <>
      <button className="btn primary" aria-expanded={going} onClick={() => setGoing(true)}>
        {t("goTo")}
      </button>
      {going && (
        <GoTo
          entries={codex?.entries ?? []}
          here={here}
          been={been}
          ruleset={ruleset}
          canReveal={canReveal}
          act={act}
          onClose={() => setGoing(false)}
        />
      )}
    </>
  );
}
