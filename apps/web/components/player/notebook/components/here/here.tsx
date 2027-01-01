"use client";
import { useTranslations } from "next-intl";

import type { CodexEntry } from "@inconsistable/core-schema";

import { EntryFieldChips } from "@/components/ui/entry-fields/entry-fields";

import { EntryBody } from "../entry-body/entry-body";
import type { CardScope } from "../entry-card/entry-card";

type HereProps = {
  here: CodexEntry;
  /** The places before it, oldest first. */
  been: readonly CodexEntry[];
  scope: CardScope;
};

// HERE: the last place this seat was shown the party arrive at, its picture first, and the ones before it, latest first
// (house decision #248). The server sends only places the seat can read; somewhere sealed changes nothing here.
export function Here({ here, been, scope }: HereProps) {
  const t = useTranslations("notebook");
  return (
    <div className="stack">
      <section className="here-place" aria-label={t("youAreIn")}>
        <hgroup>
          <p className="small dim">{t("youAreIn")}</p>
          <h2 className="title">{here.title}</h2>
        </hgroup>
        <EntryFieldChips ruleset={scope.ruleset} entry={here} />
        <EntryBody key={here.id} entry={here} scope={scope} readNames />
      </section>
      {been.length > 0 && (
        <section>
          <h2 className="act-label">{t("youHaveBeen")}</h2>
          <ul className="who-list">
            {been.toReversed().map((p) => (
              <li key={p.id}>
                <button className="name-act" onClick={() => scope.onPeek(p.id)}>
                  {p.title}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
