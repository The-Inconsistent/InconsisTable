"use client";
import { useState } from "react";

import { canInCampaign, type ActionInput, type CodexEntry, type LiveState, type Me } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { EntryFollow } from "@/components/gm/codex/components/entry-follow/entry-follow";
import { ItemGive } from "@/components/gm/codex/components/item-give/item-give";
import { ShowButton } from "@/components/gm/codex/components/show-button/show-button";
import { TakeOut } from "@/components/gm/scene/components/take-out/take-out";
import type { Send } from "@/hooks/use-table/use-table";

type PeekActionsProps = {
  me: Me;
  entry: CodexEntry;
  /** The place the party is at; null when nowhere yet. */
  here: CodexEntry | null;
  state: LiveState;
  ruleset: Ruleset | null;
  send: Send;
  /** The entry was taken out of the place: the peek closes. */
  onDone: () => void;
};

// What can be done with somebody or something while playing, in the peek its name opens: SHOW it full-screen, GIVE an item
// or a follower (house decision #229), TAKE it OUT of the place. HERE NOW's rows keep only SHOW / SEAL.
export function PeekActions({ me, entry, here, state, ruleset, send, onDone }: PeekActionsProps) {
  const [error, setError] = useState<string | null>(null);
  const characters = state.actors.filter((a) => a.kind === "pc");
  const canWrite = canInCampaign({ ctx: me, perm: "codex:write" });
  const act = async (a: ActionInput) => {
    const r = await send(a);
    setError(r.ok ? null : r.error);
    return r;
  };
  return (
    <>
      {canInCampaign({ ctx: me, perm: "codex:reveal" }) && (
        <ShowButton entry={entry} characters={characters} act={act} />
      )}
      {canWrite && here?.links.includes(entry.id) && (
        <TakeOut place={here} entryId={entry.id} send={send} onDone={onDone} />
      )}
      {entry.kind === "item" && canWrite && ruleset?.items?.give && (
        <ItemGive entry={entry} characters={characters} act={act} />
      )}
      <EntryFollow
        entry={entry}
        ruleset={ruleset}
        state={state}
        act={act}
        can={{
          give: canInCampaign({ ctx: me, perm: "character:edit:any" }),
          field: canInCampaign({ ctx: me, perm: "encounter:run" }),
        }}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
