"use client";
import { useTranslations } from "next-intl";

import { checklistTicks, type ChecklistRoom, type ChecklistStep } from "@inconsistable/rules-engine";

import { Cite } from "@/components/ui/cite/cite";
import { TermMark, type TermEnv } from "@/components/ui/term-card/term-card";

type SetupChecklistProps = {
  steps: readonly ChecklistStep[];
  room: ChecklistRoom;
  /** GO TO: opens the place of the GM's app where the step is done. */
  onGo: (goto: NonNullable<ChecklistStep["goto"]>) => void;
  /** Given, a step's note sits behind its ⓘ with its page (house decision #126); else the note is printed under it. */
  terms?: TermEnv;
};

// The setup checklist the ruleset declares (house decision #90), first under PARTY's MORE: how far it is on its line, and
// opened, each step in the book's order, ticked from what the room holds and never stored, the first step not done marked
// NEXT, its page, and a GO TO.
export function SetupChecklist({ steps, room, onGo, terms }: SetupChecklistProps) {
  const t = useTranslations("checklist");
  const tTabs = useTranslations("gmApp.tabs");
  const tKind = useTranslations("codex.kind");
  const tAnchor = useTranslations("checklist.anchors");
  const { ticks, next, doneCount } = checklistTicks({ steps, room });
  const where = (goto: NonNullable<ChecklistStep["goto"]>) => {
    // The old TRACK tab is AREA's FIGHT layer now, where GO TO lands.
    const tab = tTabs(goto.tab === "track" ? "area" : goto.tab);
    const place = goto.kind ? tKind(goto.kind) : goto.anchor ? tAnchor(goto.anchor) : null;
    return place ? `${tab} › ${place}` : tab;
  };

  return (
    <details className="fold" data-panel="checklist">
      <summary className="act-label">{t("progress", { done: doneCount, count: steps.length })}</summary>
      <ol className="list stack">
        {ticks.map(({ step, count, done, now }) => (
          <li
            key={step.id}
            className="row between tap-row"
            data-state={done ? "done" : step.id === next ? "next" : undefined}
            style={{ flexWrap: "wrap", alignItems: "start" }}
          >
            <span className="stack" style={{ flex: "1 1 240px", minWidth: 0, gap: 2 }}>
              <span className="row" style={{ gap: 6 }}>
                <span role="img" aria-label={done ? t("done") : t("toDo")} className="check-mark">
                  {done ? "✓" : "○"}
                </span>
                <strong style={{ overflowWrap: "anywhere" }}>{step.label}</strong>
                <TermMark term={{ label: step.label, summary: step.note, cite: step.cite }} env={terms} />
                {step.id === next && <span className="chip">{t("next")}</span>}
                {step.optional && !done && <span className="chip">{t("optional")}</span>}
              </span>
              <span className="small dim">
                {/* A step's room value in its place, when the ruleset gives one (house decision #173). */}
                {t("now", {
                  count: now === null ? String(count) : typeof now === "boolean" ? (now ? "✓" : "–") : String(now),
                })}
                {step.cite && (
                  <>
                    {" · "}
                    <Cite cite={step.cite} />
                  </>
                )}
              </span>
              {step.note && !terms && <span className="small">{step.note}</span>}
            </span>
            {step.goto && (
              <button
                className="act tap-go"
                aria-label={t("goTo", { step: step.label, place: where(step.goto) })}
                onClick={() => step.goto && onGo(step.goto)}
              >
                {where(step.goto)}
              </button>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}
