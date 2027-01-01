"use client";
import { useTranslations } from "next-intl";

import type { TestCall, TestDef, TestResult } from "@inconsistable/core-schema";

import { CallCard } from "@/components/gm/tests/components/call-card/call-card";
import type { Send } from "@/hooks/use-table/use-table";
import { outcomeLabel } from "@/lib/outcome-label/outcome-label";
import { outcomeKey } from "@/lib/roll-slots/roll-slots";
import { callWords, offersLeft } from "@/lib/test-inputs/test-inputs";

type ClosedCallProps = { call: TestCall; def: TestDef | undefined; names: ReadonlyMap<string, string>; send: Send };

// A closed Test as one line: what it was, and who rolled with how it went. Opened, the line gives way to the full card.
export function ClosedCall({ call, def, names, send }: ClosedCallProps) {
  const t = useTranslations("callCard");
  // How a roll went in a word: the result the table picked, the outcome, or the total of a Test without one.
  const went = (r: TestResult): string => {
    if (call.outcomes) return outcomeLabel({ outcomes: call.outcomes, id: r.outcome }) ?? "?";
    const key = outcomeKey(r.outcome);
    return key ? t(`outcome.${key}`) : t("total", { total: r.total ?? r.natural ?? "?" });
  };
  const rolled = call.targets.flatMap((x) =>
    x.report ? [t("wentLine", { name: names.get(x.actorId) ?? "?", result: went(x.report) })] : [],
  );
  const left = offersLeft([call]);
  return (
    <details className="fold closed-call">
      <summary>
        <strong>{callWords({ call, def }).title}</strong>
        <span className="closed-went">{rolled.length > 0 ? rolled.join(" · ") : t("nobodyRolled")}</span>
        {left > 0 && <span className="closed-left small">{t("toApply", { count: left })}</span>}
        {call.revealed && <span className="closed-shown dim small">{t("shown")}</span>}
      </summary>
      <CallCard call={call} def={def} names={names} send={send} headless />
    </details>
  );
}
