"use client";
import { useTranslations } from "next-intl";

import type { CodexEntry } from "@inconsistable/core-schema";

import { followsLine } from "@/lib/runs/runs";

import type { CardScope } from "../entry-card/entry-card";

// "Follows <name>" on a followed entry's card (house decision #229), in the kind's own word when the seat has it.
export function FollowsChip({ entry, scope }: { entry: CodexEntry; scope: CardScope }) {
  const t = useTranslations("notebook");
  const line = followsLine({ entry, ruleset: scope.ruleset, actors: scope.actors });
  if (line === null) return null;
  return (
    <span className="chip" data-follows="true">
      {line.label === null ? t("follows", { name: line.name }) : t("followsAs", { label: line.label, name: line.name })}
    </span>
  );
}
