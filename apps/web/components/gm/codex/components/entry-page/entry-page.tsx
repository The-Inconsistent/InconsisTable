"use client";
import { useTranslations } from "next-intl";
import type { ChangeEvent } from "react";

import {
  QuestStatus,
  type ActionInput,
  type ActionResult,
  type Actor,
  type CodexEntry,
  type LiveState,
} from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { AddToScene } from "@/components/gm/codex/components/add-to-scene/add-to-scene";
import { EntryFollow } from "@/components/gm/codex/components/entry-follow/entry-follow";
import { ItemGive } from "@/components/gm/codex/components/item-give/item-give";
import { Cite } from "@/components/ui/cite/cite";
import { EntryFields } from "@/components/ui/entry-fields/entry-fields";
import { EntryPicture } from "@/components/ui/entry-picture/entry-picture";
import { HandoutDoc } from "@/components/ui/handout-doc/handout-doc";
import { MentionText } from "@/components/ui/mention-text/mention-text";
import type { RulesEntry } from "@/lib/library/library";
import type { Spawnable } from "@/lib/scene-prep/scene-prep";

type EntryPageProps = {
  campaignId: string;
  entry: CodexEntry;
  /** Every entry this seat reads: a name in the text opens one. */
  entries: readonly CodexEntry[];
  onOpenEntry: (entryId: string) => void;
  characters: readonly Actor[];
  /** The room's characters and its fight, for a follower's GIVE and ADD TO FIGHT (house decisions #229, #231). */
  state: Pick<LiveState, "actors" | "campaign" | "encounter">;
  /** `give`: GIVE and TAKE BACK a follower (`character:edit:any`); `field`: ADD TO FIGHT (`encounter:run`). */
  can: { write: boolean; secrets: boolean; reveal: boolean; give: boolean; field: boolean };
  act: (a: ActionInput) => Promise<ActionResult>;
  ruleset: Ruleset | null;
  known: readonly RulesEntry[];
  /** The campaign fields in play, which a kind's reminders may read (house decision #97). */
  campaign?: Readonly<Record<string, string | number | boolean>>;
  /** The attached packs' creatures: an entry made from one offers ADD TO SCENE. Null when they could not be read. */
  spawnable?: Spawnable | null;
};

// An entry as a page to read (house decision #256): what the table gets of it, its picture and its words, then what is
// the GM's: the declared fields, the notes, and what can be done with it while playing. An empty part is not drawn.
export function EntryPage({
  campaignId,
  entry,
  entries,
  onOpenEntry,
  characters,
  state,
  can,
  act,
  ruleset,
  known,
  campaign,
  spawnable,
}: EntryPageProps) {
  const t = useTranslations("codex");
  const canShowPicture = can.reveal && !state.campaign.archived;

  // A quest's status is saved as soon as it is picked.
  const handleStatus = async (e: ChangeEvent<HTMLSelectElement>) => {
    const status = QuestStatus.safeParse(e.target.value);
    if (status.success) await act({ type: "codex.save", id: entry.id, kind: entry.kind, status: status.data });
  };

  // The picture's own switch: it reaches the table apart from the words (house decision #70).
  const handlePicture = (e: ChangeEvent<HTMLInputElement>) =>
    act({ type: "codex.reveal", id: entry.id, imageRevealed: e.target.checked });

  return (
    <div className="entry-page">
      <section className="stack" aria-label={t("said")}>
        {entry.imageId && (
          <>
            <EntryPicture campaignId={campaignId} entry={entry} />
            {canShowPicture && (
              <label className="row small entry-tick">
                <input type="checkbox" role="switch" checked={entry.imageRevealed} onChange={handlePicture} />
                {t("showPicture")}
              </label>
            )}
          </>
        )}
        {entry.layout !== null ? (
          <HandoutDoc
            layout={entry.layout}
            header={entry.header ?? ""}
            title={entry.title}
            body={entry.body}
            entries={entries}
            onOpen={onOpenEntry}
          />
        ) : entry.body ? (
          <>
            <h3 className="act-label">{t("said")}</h3>
            <p className="entry-said">
              <MentionText body={entry.body} entries={entries} onOpen={onOpenEntry} self={entry.id} />
            </p>
          </>
        ) : (
          !entry.imageId && <p className="dim">{t("noText")}</p>
        )}
      </section>
      <section className="stack" aria-label={t("details")}>
        {entry.kind === "quest" && entry.status && (
          <label className="row small">
            {t("statusLabel")}
            <select id="codex-status" value={entry.status} onChange={handleStatus} disabled={!can.write}>
              {QuestStatus.options.map((s) => (
                <option key={s} value={s}>
                  {t(`status.${s}`)}
                </option>
              ))}
            </select>
          </label>
        )}
        <EntryFields
          ruleset={ruleset}
          entry={entry}
          campaignId={campaignId}
          known={known}
          entries={entries}
          onOpenEntry={onOpenEntry}
          campaign={campaign}
        />
        {can.secrets && entry.gmNotes && (
          <div className="sealed">
            <h3 className="act-label">{t("notes")}</h3>
            <p className="entry-said">
              <MentionText body={entry.gmNotes} entries={entries} onOpen={onOpenEntry} self={entry.id} />
            </p>
          </div>
        )}
        {entry.source && (
          <p className="row small dim" data-field="source">
            <span>{t("madeFrom", { key: entry.source.key })}</span>
            {entry.source.cite && <Cite cite={entry.source.cite} />}
          </p>
        )}
        {entry.kind === "item" && can.write && ruleset?.items?.give && (
          <ItemGive entry={entry} characters={characters} act={act} />
        )}
        <EntryFollow
          entry={entry}
          ruleset={ruleset}
          state={state}
          act={act}
          can={{ give: can.give, field: can.field }}
        />
        {can.write && spawnable && <AddToScene entry={entry} entries={entries} spawnable={spawnable} act={act} />}
      </section>
    </div>
  );
}
