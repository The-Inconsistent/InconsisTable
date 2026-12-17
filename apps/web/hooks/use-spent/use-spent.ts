"use client";
import { useCallback, useState } from "react";

import { spentKey, type Spent, type SpentInputs } from "@/lib/spends/spends";

// What each spend was last taken with on this screen, so one used up still opens its next table with those numbers.
// ponytail: kept by this screen only, so a reload or a co-GM's screen offers no table; keep it beside the round's used
// spends on the server if that is missed at a table.
export function useSpent() {
  const [spent, setSpent] = useState<SpentInputs>({});
  const onSpent = useCallback((s: Spent) => setSpent((all) => ({ ...all, [spentKey(s)]: s.inputs })), []);
  return { spent, onSpent };
}
