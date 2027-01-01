"use client";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

import type { LiveState } from "@inconsistable/core-schema";

import { CallCard } from "@/components/gm/tests/components/call-card/call-card";
import { CallForm } from "@/components/gm/tests/components/call-form/call-form";
import { ClosedCall } from "@/components/gm/tests/components/closed-call/closed-call";
import type { Send } from "@/hooks/use-table/use-table";
import { anchorId } from "@/lib/checklist/checklist";
import { offersLeft } from "@/lib/test-inputs/test-inputs";

type TestsProps = { state: LiveState; send: Send; /** A Test to preselect (PREP's Call button). */ testId?: string };

/** With no call open, this many closed ones or fewer are shown without a tap. */
const FEW_CLOSED = 3;

// TESTS: the calls waiting for rolls, the form to call one, and what was rolled this session (house decision #258). The
// dice stay on the table; this tablet only records what the players read off them (docs/design.md §6.3).
export function Tests({ state, send, testId }: TestsProps) {
  const t = useTranslations("tests");
  const tForm = useTranslations("callForm");
  const tCard = useTranslations("callCard");
  const names = useMemo(() => new Map(state.actors.map((a) => [a.id, a.name])), [state.actors]);
  const defs = useMemo(() => new Map(state.testDefs.map((d) => [d.id, d])), [state.testDefs]);
  const open = state.tests.filter((c) => c.status === "open");
  const closed = state.tests.filter((c) => c.status === "closed"); // newest first, as the server sends them
  const left = offersLeft(closed);
  return (
    <div className="stack" style={{ gap: 24 }}>
      {/* Always mounted: a checklist's GO TO lands on it. */}
      <section className="open-calls" id={anchorId("open")} tabIndex={-1} aria-label={t("open")}>
        {open.map((c) => (
          <CallCard key={c.id} call={c} def={defs.get(c.testId)} names={names} send={send} />
        ))}
      </section>
      {/* An archived room with no ruleset has no Test to call and nothing to say about it. */}
      {(state.testDefs.length > 0 || !state.campaign.archived) && (
        <section className="stack">
          <h2 className="head">{tForm("title")}</h2>
          <CallForm
            key={`${testId ?? ""}${state.testDefs.map((d) => d.id).join()}`}
            state={state}
            send={send}
            initialTestId={testId}
          />
        </section>
      )}
      {closed.length > 0 && (
        <details className="fold closed-calls" open={open.length === 0 && closed.length <= FEW_CLOSED}>
          <summary className="act-label">
            {t("closedThisSession", { count: closed.length })}
            {left > 0 && ` · ${tCard("toApply", { count: left })}`}
          </summary>
          <div className="fold-list">
            {closed.map((c) => (
              <ClosedCall key={c.id} call={c} def={defs.get(c.testId)} names={names} send={send} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
