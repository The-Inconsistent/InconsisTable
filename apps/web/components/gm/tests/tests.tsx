"use client";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

import type { LiveState } from "@inconsistable/core-schema";

import { CallCard } from "@/components/gm/tests/components/call-card/call-card";
import { ClosedCall } from "@/components/gm/tests/components/closed-call/closed-call";
import type { Send } from "@/hooks/use-table/use-table";
import { anchorId } from "@/lib/checklist/checklist";
import { offersLeft } from "@/lib/test-inputs/test-inputs";

type TestsProps = { state: LiveState; send: Send };

/** With no call open, this many closed ones or fewer are shown without a tap. */
const FEW_CLOSED = 3;

// TESTS: the calls waiting for rolls, and what was rolled this session (house decision #258); CALL A TEST is beside it
// (#261). The dice stay on the table; this tablet only records what the players read off them (docs/design.md §6.3).
export function Tests({ state, send }: TestsProps) {
  const t = useTranslations("tests");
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
      {state.tests.length === 0 && <p className="dim">{t("none")}</p>}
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
