import { useTranslations } from "next-intl";

import type { LiveState } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { testWords } from "@/lib/test-inputs/test-inputs";

type OpenTestsProps = { calls: LiveState["tests"]; ruleset: Ruleset | null };

// The Tests in progress on the TV: that one is, and how far along. Never who, or any number (the state carries none).
export function OpenTests({ calls, ruleset }: OpenTestsProps) {
  const t = useTranslations("tableScreen");
  return calls
    .filter((c) => c.status === "open")
    .map((c) => (
      <p key={c.id} className="screen-test" role="status">
        <strong>{t("testInProgress")}</strong>{" "}
        <span>
          {t("rolledCount", {
            // The Test's label from the ruleset this screen already reads (house decision #77), else its id.
            test: testWords({ ...ruleset?.tests[c.testId], id: c.testId }).test,
            reported: c.reported,
            called: c.called,
          })}
        </span>
      </p>
    ));
}
