"use client";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState, type ComponentProps } from "react";
import { flushSync } from "react-dom";

import type { ActionInput, ActionResult, BookSource, CodexEntry } from "@inconsistable/core-schema";

import type { FieldsDraft } from "@/components/gm/codex/components/entry-fields-form/entry-fields-form";
import { EntryForm } from "@/components/gm/codex/components/entry-form/entry-form";
import { EntryMenu } from "@/components/gm/codex/components/entry-menu/entry-menu";
import { EntryPage } from "@/components/gm/codex/components/entry-page/entry-page";
import { RevealForm } from "@/components/gm/codex/components/reveal-form/reveal-form";
import { ShowButton } from "@/components/gm/codex/components/show-button/show-button";
import { EntryPath } from "@/components/ui/entry-path/entry-path";
import { RevealSwitch } from "@/components/ui/reveal-switch/reveal-switch";
import { SideDrawer } from "@/components/ui/side-drawer/side-drawer";
import type { RequestPage } from "@/hooks/use-table/use-table";
import { savePatch, type EntryDraft } from "@/lib/codex/codex";
import { declaredFields, fieldsPatch } from "@/lib/entry-fields/entry-fields";
import { swallowStrayTaps } from "@/lib/stray-taps/stray-taps";
import { useVisibilities } from "@/lib/table-mode/table-mode";

type EntryDrawerProps = ComponentProps<typeof EntryPage> & {
  act: (a: ActionInput) => Promise<ActionResult>;
  /** The entry stands on its form; EDIT, SAVE and CANCEL change it. */
  editing: boolean;
  onEditing: (editing: boolean) => void;
  /** The last action's refusal, said in the drawer. */
  error: string | null;
  /** CLOSE, Escape, and an entry just deleted. */
  onClose: () => void;
  /** Books a GM tablet serves: the page an entry made from a pack entry cites opens through them. */
  books?: readonly BookSource[];
  requestPage?: RequestPage;
};

// What the form starts from: the entry as it stands. A handout's draft also holds its layout and header.
const draftOf = (entry: CodexEntry): EntryDraft => ({
  title: entry.title,
  body: entry.body,
  gmNotes: entry.gmNotes,
  ...(entry.kind === "handout" ? { layout: entry.layout ?? "plain", header: entry.header ?? "" } : {}),
});

// One entry open (house decision #256): a page to read, with EDIT in the head, then who sees it, and what is done
// with it at the table in the foot. EDIT turns the same drawer into the form, and SAVE turns it back.
export function EntryDrawer({ editing, onEditing, error, onClose, books, requestPage, ...page }: EntryDrawerProps) {
  const { entry, entries, characters, state, can, act, ruleset, campaignId, onOpenEntry } = page;
  const t = useTranslations("codex");
  const tSheet = useTranslations("bottomSheet");
  const locale = useLocale();
  // A room without a GM has no way back to `gm` (house decision #137).
  const canSeal = useVisibilities(["gm"]).length > 0;
  const fieldsOf = (): FieldsDraft =>
    Object.fromEntries(
      declaredFields({ ruleset, kind: entry.kind }).map(({ id }) => [
        id,
        Object.hasOwn(entry.fields, id) ? (entry.fields[id] ?? null) : null,
      ]),
    );
  const [draft, setDraft] = useState(() => draftOf(entry));
  const [fieldsDraft, setFieldsDraft] = useState(fieldsOf);
  const patch = savePatch({ entry, draft, canSecrets: can.secrets });
  const fields = fieldsPatch({ entry, draft: fieldsDraft });
  const dirty = editing && (Object.keys(patch).length > 0 || fields !== null);

  const canReveal = can.reveal && !state.campaign.archived;
  const listed = entry.visibility !== "gm" && entry.audienceMode === "listed";
  const names = state.actors.filter((a) => entry.audience.includes(a.id)).map((a) => a.name);
  const who = t("seenBy", {
    who: listed && names.length > 0 ? new Intl.ListFormat(locale).format(names) : t(`visibility.${entry.visibility}`),
  });

  // EDIT starts from the entry as it stands now. Its button goes, so the focus goes to the title, and back after SAVE.
  const editButton = useRef<HTMLButtonElement>(null);
  const handleEdit = () => {
    flushSync(() => {
      setDraft(draftOf(entry));
      setFieldsDraft(fieldsOf());
      onEditing(true);
    });
    document.getElementById("codex-title")?.focus();
  };

  // SAVE sends only the texts and fields that changed, then goes back to the page; a refusal keeps the form.
  const handleSave = async () => {
    const r = await act({
      type: "codex.save",
      id: entry.id,
      kind: entry.kind,
      ...patch,
      ...(fields ? { fields } : {}),
    });
    if (!r.ok) return;
    // REVEAL can stand where SAVE was: the second tap of a double tap shows nobody a secret.
    swallowStrayTaps();
    flushSync(() => onEditing(false));
    editButton.current?.focus({ preventScroll: true });
  };

  return (
    <SideDrawer
      label={entry.title}
      closeLabel={editing ? t("cancel") : tSheet("closeLabel", { title: entry.title })}
      closeText={editing ? t("cancel") : undefined}
      onClose={editing ? () => onEditing(false) : onClose}
      // Escape never throws away what was typed: with something to save, only CANCEL leaves the form.
      paused={dirty}
      actions={
        editing ? (
          <button className="btn primary" disabled={!dirty || draft.title.trim() === ""} onClick={handleSave}>
            {t("save")}
          </button>
        ) : (
          <>
            {canReveal && <ShowButton primary entry={entry} characters={characters} act={act} />}
            {/* A chosen reach is changed in WHO SEES IT, never by a tap here (house decision #137). */}
            {canReveal && !listed && (entry.visibility === "gm" || canSeal) && (
              <RevealSwitch entry={entry} act={act} words={t(entry.visibility === "gm" ? "revealIt" : "hideIt")} />
            )}
          </>
        )
      }
      head={
        editing ? (
          <h2 className="head">{t("editOf", { kind: t(`kind.${entry.kind}`) })}</h2>
        ) : (
          <>
            <div className="entry-over small">
              <span>{t(`kind.${entry.kind}`)}</span>
              <EntryPath entries={entries} entry={entry} onOpen={onOpenEntry} />
            </div>
            <div className="entry-title">
              <h2 className="head">{entry.title}</h2>
              <span className="entry-tools">
                {can.write && (
                  <button
                    ref={editButton}
                    className="act"
                    onClick={handleEdit}
                    aria-label={t("editLabel", { title: entry.title })}
                  >
                    {t("edit")}
                  </button>
                )}
                <EntryMenu
                  campaignId={campaignId}
                  entry={entry}
                  entries={entries}
                  ruleset={ruleset}
                  canWrite={can.write}
                  act={act}
                  onDeleted={onClose}
                />
              </span>
            </div>
          </>
        )
      }
    >
      <div className="side-drawer-body stack">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {editing ? (
          <EntryForm
            campaignId={campaignId}
            entry={entry}
            entries={entries}
            draft={draft}
            onDraft={setDraft}
            fieldsDraft={fieldsDraft}
            onFieldsDraft={setFieldsDraft}
            secrets={can.secrets}
            act={act}
            ruleset={ruleset}
            known={page.known}
            campaign={page.campaign}
            books={books}
            requestPage={requestPage}
          />
        ) : (
          <>
            {canReveal ? (
              <details className="fold entry-who">
                <summary className="small">{who}</summary>
                {/* A tap in the foot changes who sees it: the form starts again from what the server says. */}
                <RevealForm
                  key={[entry.visibility, entry.audienceMode, ...entry.audience].join()}
                  entry={entry}
                  characters={characters}
                  act={act}
                />
              </details>
            ) : (
              <p className="small dim">{who}</p>
            )}
            <EntryPage {...page} />
          </>
        )}
      </div>
    </SideDrawer>
  );
}
