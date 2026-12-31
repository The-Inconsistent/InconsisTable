"use client";
import { useTranslations } from "next-intl";
import type { ChangeEvent } from "react";

import {
  HandoutLayout,
  type ActionInput,
  type ActionResult,
  type BookSource,
  type CodexEntry,
} from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import {
  EntryFieldsForm,
  type FieldsDraft,
} from "@/components/gm/codex/components/entry-fields-form/entry-fields-form";
import { RollInto } from "@/components/gm/codex/components/roll-into/roll-into";
import { EntryPicture } from "@/components/ui/entry-picture/entry-picture";
import { HandoutDoc } from "@/components/ui/handout-doc/handout-doc";
import { MentionTextarea } from "@/components/ui/mention-textarea/mention-textarea";
import { PictureField } from "@/components/ui/picture-field/picture-field";
import { useRoomHandouts } from "@/components/ui/room-handouts/room-handouts";
import type { RequestPage } from "@/hooks/use-table/use-table";
import { parentOptions, type EntryDraft } from "@/lib/codex/codex";
import { declaredFields, rollFor, type EntryFieldValue } from "@/lib/entry-fields/entry-fields";
import { offeredLayouts } from "@/lib/handout/handout";
import type { RulesEntry } from "@/lib/library/library";

type EntryFormProps = {
  campaignId: string;
  entry: CodexEntry;
  /** Every entry this seat reads: the `@` picker and INSIDE list them. */
  entries: readonly CodexEntry[];
  onOpenEntry: (entryId: string) => void;
  /** What is typed so far; the drawer keeps it and saves it. */
  draft: EntryDraft;
  onDraft: (draft: EntryDraft) => void;
  fieldsDraft: FieldsDraft;
  onFieldsDraft: (draft: FieldsDraft) => void;
  /** The seat may read and write GM notes. */
  secrets: boolean;
  act: (a: ActionInput) => Promise<ActionResult>;
  /** The manifest as this seat reads it: the entry's declared fields (house decision #71). */
  ruleset: Ruleset | null;
  /** Pack entries this seat already read, to name a ref. */
  known: readonly RulesEntry[];
  /** The campaign fields in play, which a kind's fields may read (house decision #97). */
  campaign?: Readonly<Record<string, string | number | boolean>>;
  /** Books a GM tablet serves: the page a term cites opens through them. */
  books?: readonly BookSource[];
  requestPage?: RequestPage;
};

// EDIT on an entry's page (house decision #256): its title, what the table reads, the GM notes, then its declared fields,
// where it sits, a handout's layout and header, and its picture.
export function EntryForm({
  campaignId,
  entry,
  entries,
  onOpenEntry,
  draft,
  onDraft,
  fieldsDraft,
  onFieldsDraft,
  secrets,
  act,
  ruleset,
  known,
  campaign,
  books,
  requestPage,
}: EntryFormProps) {
  const t = useTranslations("codex");
  const tHandout = useTranslations("handout");
  const handouts = useRoomHandouts();
  const titleRoll = ruleset?.codex?.kinds[entry.kind]?.titleRoll;
  const parents = parentOptions({ entries, entry });

  // A text field of the draft.
  const handleField =
    (field: "title" | "gmNotes" | "header") => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onDraft({ ...draft, [field]: e.target.value });

  // A handout's layout, from the layouts the room's World offers.
  const handleLayout = (e: ChangeEvent<HTMLSelectElement>) => {
    const layout = HandoutLayout.safeParse(e.target.value);
    if (layout.success) onDraft({ ...draft, layout: layout.data });
  };

  // A declared field of the draft.
  const handleDeclared = ({ id, value }: { id: string; value: EntryFieldValue | null }) =>
    onFieldsDraft({ ...fieldsDraft, [id]: value });

  // INSIDE moves the entry as soon as a parent is picked, to the end of its new siblings; a refusal shows above.
  const handleParent = async (e: ChangeEvent<HTMLSelectElement>) => {
    const parentId = e.target.value || null;
    const position = entries.filter(
      (s) => s.kind === entry.kind && s.parentId === parentId && s.id !== entry.id,
    ).length;
    await act({ type: "codex.move", id: entry.id, parentId, position });
  };

  return (
    <div className="stack">
      <label className="stack">
        {t("titleLabel")}
        <input id="codex-title" value={draft.title} onChange={handleField("title")} maxLength={200} />
      </label>
      {titleRoll && (
        <RollInto
          key={rollFor({ roll: titleRoll, fields: fieldsDraft }).tables.join()}
          roll={rollFor({ roll: titleRoll, fields: fieldsDraft })}
          ruleset={ruleset}
          label={t("titleLabel")}
          act={act}
          disabled={false}
          onRolled={(title) => title && onDraft({ ...draft, title: title.slice(0, 200) })}
        />
      )}
      {draft.layout !== undefined && (
        <>
          <label className="stack">
            {tHandout("layoutLabel")}
            <select id="codex-layout" value={draft.layout} onChange={handleLayout}>
              {offeredLayouts({ handouts, current: entry.layout }).map((l) => (
                <option key={l} value={l}>
                  {handouts?.names[l] ?? tHandout(`layout.${l}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="stack">
            {tHandout("headerLabel")}
            <input id="codex-header" value={draft.header ?? ""} onChange={handleField("header")} maxLength={120} />
          </label>
        </>
      )}
      <label className="stack">
        {t("body")}
        <MentionTextarea
          id="codex-body"
          rows={6}
          value={draft.body}
          onChange={(body) => onDraft({ ...draft, body })}
          entries={entries}
          selfId={entry.id}
          maxLength={20_000}
          disabled={false}
        />
      </label>
      {draft.layout !== undefined && (
        <section className="stack" aria-label={tHandout("preview")}>
          <span className="dim small">{tHandout("preview")}</span>
          {/* Its names open nothing here: leaving the form would drop what is typed. */}
          <HandoutDoc
            layout={draft.layout}
            header={draft.header ?? ""}
            title={draft.title}
            body={draft.body}
            entries={entries}
          />
        </section>
      )}
      {secrets && (
        <label className="stack sealed">
          {t("gmNotes")}
          <textarea
            id="codex-gm-notes"
            rows={4}
            value={draft.gmNotes}
            onChange={handleField("gmNotes")}
            maxLength={20_000}
          />
        </label>
      )}
      <EntryFieldsForm
        ruleset={ruleset}
        fields={declaredFields({ ruleset, kind: entry.kind })}
        draft={fieldsDraft}
        onChange={handleDeclared}
        campaignId={campaignId}
        known={known}
        disabled={false}
        entryId={entry.id}
        entries={entries}
        onOpenEntry={onOpenEntry}
        act={act}
        campaign={campaign}
        terms={ruleset && books && requestPage ? { ruleset, books, requestPage } : undefined}
      />
      {(parents.length > 0 || entry.parentId !== null) && (
        <label className="stack">
          {t("insideLabel")}
          <select id="codex-parent" value={entry.parentId ?? ""} onChange={handleParent}>
            <option value="">{t("insideNone")}</option>
            {parents.map(({ entry: p, depth }) => (
              <option key={p.id} value={p.id}>
                {" ".repeat(depth * 3)}
                {p.title}
              </option>
            ))}
          </select>
        </label>
      )}
      <PictureField
        imageId={entry.imageId}
        shown={entry.imageRevealed}
        preview={<EntryPicture campaignId={campaignId} entry={entry} />}
        uploadUrl={`/api/campaigns/${encodeURIComponent(campaignId)}/images`}
        can={{ write: true, reveal: false }}
        onAttach={(imageId) => act({ type: "codex.save", id: entry.id, kind: entry.kind, imageId })}
        onShow={(imageRevealed) => act({ type: "codex.reveal", id: entry.id, imageRevealed })}
      />
    </div>
  );
}
