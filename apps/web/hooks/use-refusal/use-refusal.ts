"use client";
import { useTranslations } from "next-intl";
import { useCallback } from "react";
import { RefusalKey, type RefusalParams } from "@inconsistable/core-schema";

import { wordParams, type UndoLookup } from "@/lib/undo-target/undo-target";

/** What the api sent for a refusal: its code and params, and the English message to fall back on. */
export type RefusalText = { code?: string; message: string; params?: RefusalParams };

// The refusal in this device's language. A code this build has no words for (a newer api) shows the api's message.
// `lookup` reads the room's names and ruleset when a refusal needs them (a getter, so the callback stays the same).
export function useRefusal(lookup?: () => UndoLookup | null): (r: RefusalText) => string {
  const t = useTranslations("errors");
  const tTarget = useTranslations("undoTarget");
  return useCallback(
    function word(r: RefusalText): string {
      const code = RefusalKey.safeParse(r.code);
      if (!code.success) return r.message;
      const params = wordParams({
        code: code.data,
        params: r.params,
        lookup: lookup?.() ?? null,
        target: (w) => tTarget(w.id, w.values),
        say: word,
      });
      return t(code.data, params);
    },
    [t, tTarget, lookup],
  );
}
