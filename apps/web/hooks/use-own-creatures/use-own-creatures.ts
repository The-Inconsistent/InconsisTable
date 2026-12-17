"use client";
import { useState } from "react";

import type { RulesEntry, RulesReply } from "@/lib/library/library";
import { withCreature } from "@/lib/creature-editor/creature-editor";
import type { Spawnable } from "@/lib/scene-prep/scene-prep";

/** One creature saved, or one deleted, and the room's packs read after it. */
export type CreatureChange = { packs: RulesReply["packs"] } & (
  { saved: RulesEntry } | { gone: { pack: string; key: string } }
);

// The page's creatures with what was saved or deleted here since the page read them, so a list and a spawn have the new
// creature and its pack's new version at once. The page's next read takes its place.
export function useOwnCreatures(served: Spawnable | null) {
  const [local, setLocal] = useState<{ over: Spawnable | null; spawnable: Spawnable } | null>(null);
  const onChange = (change: CreatureChange) =>
    setLocal((now) => ({
      over: served,
      spawnable: withCreature({ spawnable: now?.over === served ? now.spawnable : served, ...change }),
    }));
  return { spawnable: local?.over === served ? local.spawnable : served, onChange };
}
