"use client";
import { createContext, use, useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";

import { canInCampaign, roleOf, type Me } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { CreatureEditor } from "@/components/gm/creature-editor/creature-editor";
import { useCreatureEditor, type CreatureDone } from "@/hooks/use-creature-editor/use-creature-editor";
import type { CreatureChange } from "@/hooks/use-own-creatures/use-own-creatures";
import type { Send } from "@/hooks/use-table/use-table";
import { creatureTypes } from "@/lib/creatures/creatures";
import type { CreatureStart } from "@/lib/creature-editor/creature-editor";
import type { Spawnable } from "@/lib/scene-prep/scene-prep";

type Open = (args: { start: CreatureStart; onDone: CreatureDone }) => void;
type Desk = {
  /** The room's creatures as they are now; null when they could not be read. */
  spawnable: Spawnable | null;
  /** Opens the editor; null for a seat that writes no creature here. */
  open: Open | null;
  /** The editor is open: NEW, EDIT and COPY wait, so what is typed in it is never thrown away. */
  editing: boolean;
};

// A picker outside a table (or on a seat with no editor) offers none, so the context has a default.
const DeskContext = createContext<Desk>({ spawnable: null, open: null, editing: false });

export const useCreatureDesk = () => use(DeskContext);

type CreatureDeskProps = {
  me: Me;
  ruleset: Ruleset | null;
  archived: boolean;
  send: Send;
  spawnable: Spawnable | null;
  onChange: (change: CreatureChange) => void;
  children: ReactNode;
};

// Where a creature is written (house decision #241): one editor over the whole app, opened from any creature picker
// inside, so it stays open while the GM looks at another tab. The seat that may attach packs and runs the room gets it.
export function CreatureDesk({ me, ruleset, archived, send, spawnable, onChange, children }: CreatureDeskProps) {
  const types = useMemo(() => (ruleset ? creatureTypes(ruleset) : []), [ruleset]);
  // The api's rule: the owner, as GM, or in a room without a GM. An admin who opened the room has no packs of their own.
  const writes =
    me.seat.kind !== "admin" &&
    canInCampaign({ ctx: me, perm: "campaign:ruleset" }) &&
    (me.tableMode !== "gm" || roleOf(me) === "gm") &&
    !archived &&
    types.length > 0;
  const editor = useCreatureEditor({ campaignId: me.campaignId, ruleset, types, send, onChange });
  // The pickers draw again when a creature changes or the editor opens, not at each letter typed in it.
  const latest = useRef(editor.open);
  useEffect(() => {
    latest.current = editor.open;
  });
  const open = useCallback<Open>((args) => void latest.current(args), []);
  const editing = editor.opened !== null;
  const desk = useMemo(() => ({ spawnable, open: writes ? open : null, editing }), [spawnable, writes, open, editing]);
  return (
    <DeskContext value={desk}>
      {children}
      {editor.opened && ruleset && (
        <CreatureEditor
          editor={editor}
          opened={editor.opened}
          ruleset={ruleset}
          types={types}
          campaignId={me.campaignId}
          hides={me.tableMode !== "gm"}
        />
      )}
    </DeskContext>
  );
}
