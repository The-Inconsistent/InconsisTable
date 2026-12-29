"use client";
import { useTranslations } from "next-intl";

import type { CodexEntry } from "@inconsistable/core-schema";

import { EntryButton } from "../entry-button/entry-button";
import { EntryCard, type CardScope } from "../entry-card/entry-card";

type HereProps = {
  here: CodexEntry;
  /** The places before it, oldest first. */
  been: readonly CodexEntry[];
  scope: CardScope;
};

// HERE: the last place this seat was shown the party arrive at, open to read, and the ones before it, latest first
// (house decision #248). The server sends only places the seat can read; somewhere sealed changes nothing here.
export function Here({ here, been, scope }: HereProps) {
  const t = useTranslations("notebook");
  return (
    <div className="stack">
      <section className="stack">
        <h2 className="head">{t("youAreIn")}</h2>
        <EntryCard key={here.id} row={{ entry: here, depth: 0, inside: 0 }} scope={scope} defaultOpen />
      </section>
      {been.length > 0 && (
        <section className="stack">
          <h2 className="head">{t("youHaveBeen")}</h2>
          <ul className="list notebook-list">
            {been.toReversed().map((p) => (
              <li key={p.id}>
                <EntryButton entry={p} scope={scope} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
