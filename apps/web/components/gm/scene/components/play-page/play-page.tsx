"use client";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import type { CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { LineList } from "@/components/gm/prep/components/scene-run/components/line-list/line-list";
import { StatusBar } from "@/components/gm/prep/components/scene-run/components/status-bar/status-bar";
import { FieldBlocks } from "@/components/gm/scene/components/play-page/components/field-blocks/field-blocks";
import { Missions } from "@/components/gm/scene/components/play-page/components/missions/missions";
import { PAGE_LINE_KINDS } from "@/components/gm/scene/constants";
import { MentionText } from "@/components/ui/mention-text/mention-text";
import type { LineSender } from "@/hooks/use-line-sender/use-line-sender";
import type { RulesEntry } from "@/lib/library/library";
import { pageFields } from "@/lib/scene-play/scene-play";
import type { LineNames, PrepWorld } from "@/lib/scene-prep/scene-prep";

type PlayPageProps = {
  scene: CodexEntry;
  /** Over the title; without it, the kind, and a scene's adventure. */
  label?: string;
  ruleset: Ruleset | null;
  entries: readonly CodexEntry[];
  known: readonly RulesEntry[];
  campaignId: string;
  /** The seat holds `codex:read_secret`: only then are the closed fields and the GM notes drawn at all. */
  secrets: boolean;
  sender: LineSender;
  world: PrepWorld;
  names: LineNames;
  /** A preview: the same page with no status buttons, no line button and no switch. */
  readOnly?: boolean;
  /** Drawn over the text: where a place with none yet is written. */
  children?: ReactNode;
  onOpenEntry: (entryId: string) => void;
};

/** Playing it, a scene is only finished: beginning another leaves it waiting (house decision #250). */
const FINISH = ["done"] as const;

// The scene being played as a page, or the place the party is at (issue #216, house decision #248): its label, the fields
// it reads aloud, the closed notes, the body, then the lines to send. Exits and the roster are the side panel's and the footer's.
export function PlayPage({
  scene,
  label,
  ruleset,
  entries,
  known,
  campaignId,
  secrets,
  sender,
  world,
  names,
  readOnly = false,
  children,
  onOpenEntry,
}: PlayPageProps) {
  const t = useTranslations("scene");
  const tCodex = useTranslations("codex");
  const { open, closed } = pageFields({ ruleset, entry: scene });
  const kind = tCodex(`kind.${scene.kind}`);
  const adventure = entries.find((e) => e.id === scene.parentId && e.kind === "adventure");
  const fieldProps = {
    ruleset,
    entry: scene,
    entries,
    known,
    campaignId,
    onOpenEntry,
    campaign: world.state.campaign.fields,
  };
  return (
    <article className="card stack scene-page" aria-label={scene.title} style={{ minWidth: 0 }}>
      <p className="small dim">{label ?? (adventure ? t("label", { adventure: adventure.title, kind }) : kind)}</p>
      <h2 className="title" style={{ overflowWrap: "anywhere" }}>
        {scene.title}
      </h2>
      {!readOnly && scene.kind === "scene" && <StatusBar scene={scene} sender={sender} statuses={FINISH} />}
      {scene.kind !== "scene" && sender.sent && (
        <p className="small" role="status">
          {sender.sent}
        </p>
      )}
      <FieldBlocks {...fieldProps} fields={open} reminders />
      {children}
      {scene.body && (
        <p className="scene-body">
          <MentionText body={scene.body} entries={entries} onOpen={onOpenEntry} />
        </p>
      )}
      {secrets && (closed.length > 0 || scene.gmNotes) && (
        <details className="scene-closed sealed">
          <summary>{t("closed")}</summary>
          <div className="stack">
            <FieldBlocks {...fieldProps} fields={closed} />
            {scene.gmNotes && (
              <section className="scene-text" data-field="gm-notes">
                <h3 className="w-label">{t("gmNotes")}</h3>
                <p>
                  <MentionText body={scene.gmNotes} entries={entries} onOpen={onOpenEntry} />
                </p>
              </section>
            )}
          </div>
        </details>
      )}
      <Missions scene={scene} entries={entries} actors={world.state.actors} onOpenEntry={onOpenEntry} />
      <LineList sender={sender} world={world} names={names} kinds={PAGE_LINE_KINDS} readOnly={readOnly} />
    </article>
  );
}
