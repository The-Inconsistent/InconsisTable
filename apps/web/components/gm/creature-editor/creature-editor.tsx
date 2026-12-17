"use client";
import { useTranslations } from "next-intl";
import { useRef, useState, type ChangeEvent } from "react";
import { flushSync } from "react-dom";

import type { Ruleset } from "@inconsistable/rules-engine";

import { FieldBox } from "@/components/gm/creature-editor/components/field-box/field-box";
import { FieldGroup } from "@/components/gm/creature-editor/components/field-group/field-group";
import { EditorProvider } from "@/components/gm/creature-editor/editor-context";
import { Cite } from "@/components/ui/cite/cite";
import { ConfirmButton } from "@/components/ui/confirm-button/confirm-button";
import { SideDrawer } from "@/components/ui/side-drawer/side-drawer";
import type { CreatureEditorState } from "@/hooks/use-creature-editor/use-creature-editor";
import {
  blankDraft,
  fieldGroups,
  fieldsOf,
  saveAction,
  undrawn,
  type CreatureDraft,
} from "@/lib/creature-editor/creature-editor";

type CreatureEditorProps = {
  editor: CreatureEditorState;
  opened: NonNullable<CreatureEditorState["opened"]>;
  ruleset: Ruleset;
  /** The creature types of the ruleset: a new creature picks one when there are several. */
  types: readonly string[];
  campaignId: string;
  /** A room without a GM: GM-only fields are hidden from every seat, so a stored value of one is kept unseen. */
  hides: boolean;
};

// A creature written at the table (house decision #241), in the side drawer: its name, level and tags, then its type's
// fields as the ruleset declares them, its ability texts and its weapons. New, copied from any creature, or the GM's own
// changed. No form shows, and nothing can be saved, before the creature and its parts were read whole.
export function CreatureEditor({ editor, opened, ruleset, types, campaignId, hides }: CreatureEditorProps) {
  const t = useTranslations("creatureEditor");
  const tSheet = useTranslations("bottomSheet");
  const body = useRef<HTMLDivElement>(null);
  // Set by a SAVE that found something wrong: from then on each field tells, until it is right.
  const [checked, setChecked] = useState(false);
  // The draft CLOSE was pressed on once already: pressed again with nothing typed since, it drops the changes.
  const [leaving, setLeaving] = useState<CreatureDraft | null>(null);
  const { start } = opened;
  const form = "draft" in opened ? opened : null;
  const draft = form?.draft ?? null;
  const changed = form !== null && form.draft !== form.seed;
  const busy = opened.stage === "busy";
  const title = draft && draft.name.trim() !== "" ? draft.name : start.from === "blank" ? t("new") : start.key;
  const result = checked && draft ? saveAction({ ruleset, draft, keeps: hides }) : null;
  const problems = result && !result.ok ? result.problems : {};
  const unseen = draft ? undrawn(draft) : [];

  // SAVE: with something wrong, opens and focuses the first field that says so; else sends the whole creature.
  const handleSave = async () => {
    if (!draft) return;
    const r = saveAction({ ruleset, draft, keeps: hides });
    if (!r.ok) {
      flushSync(() => setChecked(true));
      showProblem(body.current);
      return;
    }
    setChecked(false);
    await editor.save(r.action);
  };

  const handleClose = () => {
    if (changed && leaving !== draft) setLeaving(draft);
    else editor.close();
  };

  const patch = (over: Partial<CreatureDraft>) => {
    if (draft) editor.setDraft({ ...draft, ...over });
  };
  const handleText = (field: "name" | "level" | "tags") => (e: ChangeEvent<HTMLInputElement>) =>
    patch({ [field]: e.target.value });

  // Another type has other fields: the form starts over with the name, the level and the tags kept.
  const handleType = (e: ChangeEvent<HTMLSelectElement>) => {
    if (!draft) return;
    const { name, level, tags } = draft;
    editor.setDraft({ ...blankDraft({ ruleset, type: e.target.value }), name, level, tags });
  };

  return (
    <SideDrawer
      label={title}
      closeLabel={tSheet("closeLabel", { title })}
      onClose={handleClose}
      // Escape never throws away what was typed: then only CLOSE, pressed twice, puts the drawer away.
      paused={changed || busy}
      actions={
        form && (
          <button
            type="button"
            className="btn primary"
            disabled={busy || !(changed || draft?.copyOf)}
            onClick={handleSave}
          >
            {busy ? t("saving") : t("save")}
          </button>
        )
      }
      head={
        <>
          <h2 className="head">{title}</h2>
          {draft?.copyOf && (
            <p className="row small dim">
              <span>{t("copyOf", { name: draft.copyOf.name })}</span>
              {draft.copyOf.cite && <Cite cite={draft.copyOf.cite} />}
            </p>
          )}
          {/* Told here, not in the body: the form is long, and SAVE and DELETE are tapped from any place in it. */}
          {opened.saved && (
            <p className="small" role="status">
              {opened.stage === "unread" ? t("savedUnread") : t("saved")}
            </p>
          )}
          {changed && leaving === draft && (
            <p className="small" role="alert">
              {t("leaving")}
            </p>
          )}
          {opened.error && (
            <p className="error creature-refused" role="alert">
              {opened.error}
            </p>
          )}
        </>
      }
    >
      <div ref={body} className="side-drawer-body stack creature-form" aria-busy={busy || opened.stage === "reading"}>
        {opened.stage === "reading" && (
          <p className="dim" role="status">
            {t("reading")}
          </p>
        )}
        {opened.stage === "unread" && (
          <>
            <p className="dim">{t("unread")}</p>
            <button type="button" className="btn" style={{ justifySelf: "start" }} onClick={editor.retry}>
              {t("retry")}
            </button>
          </>
        )}
        {draft && (
          <EditorProvider ruleset={ruleset} campaignId={campaignId} problems={problems} disabled={busy}>
            <fieldset className="stack creature-fields" disabled={busy}>
              <div className="creature-head">
                <FieldBox path="name" label={t("name")}>
                  {(box) => <input {...box} value={draft.name} onChange={handleText("name")} autoComplete="off" />}
                </FieldBox>
                <FieldBox path="level" label={t("level")}>
                  {(box) => <input {...box} inputMode="numeric" value={draft.level} onChange={handleText("level")} />}
                </FieldBox>
              </div>
              {start.from === "blank" && types.length > 1 && (
                <FieldBox path="type" label={t("type")}>
                  {(box) => (
                    <select {...box} value={draft.type} onChange={handleType}>
                      {types.map((type) => (
                        <option key={type} value={type}>
                          {ruleset.entities.find((e) => e.id === type)?.label ?? type}
                        </option>
                      ))}
                    </select>
                  )}
                </FieldBox>
              )}
              <FieldBox path="tags" label={t("tags")} hint={t("tagsHint")}>
                {(box) => <input {...box} value={draft.tags} onChange={handleText("tags")} autoComplete="off" />}
              </FieldBox>
              {fieldGroups({ ruleset, type: draft.type }).map((group) => (
                <FieldGroup
                  key={`${draft.type}/${group.fields[0]}`}
                  group={group}
                  defs={fieldsOf({ ruleset, type: draft.type })}
                  values={draft}
                  onChange={(id, value) => patch({ fields: { ...draft.fields, [id]: value } })}
                />
              ))}
              {unseen.length > 0 && (
                <p className="small dim">{t(hides ? "unseenKept" : "unseenDropped", { fields: unseen.join(", ") })}</p>
              )}
              {draft.stored && (
                <div className="row">
                  <ConfirmButton
                    label={t("delete")}
                    ariaLabel={t("deleteLabel", { name: title })}
                    onConfirm={editor.remove}
                  />
                </div>
              )}
            </fieldset>
          </EditorProvider>
        )}
      </div>
    </SideDrawer>
  );
}

/** Puts the reader at the first field that tells what is wrong, out of any folded block it stands in. */
function showProblem(form: HTMLElement | null) {
  const first = form?.querySelector<HTMLElement>('[aria-invalid="true"], .creature-problem');
  for (let fold = first?.closest("details"); fold; fold = fold.parentElement?.closest("details")) fold.open = true;
  first?.focus();
  first?.scrollIntoView({ block: "center" });
}
