"use client";
import { useTranslations } from "next-intl";
import { Suspense, use } from "react";

import type { Actor, CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { EntryFields } from "@/components/ui/entry-fields/entry-fields";
import { PackEntrySheet } from "@/components/ui/pack-entry-sheet/pack-entry-sheet";
import { readEntries, usePackEntry } from "@/hooks/use-pack-entry/use-pack-entry";
import { useRefusal } from "@/hooks/use-refusal/use-refusal";
import type { RulesEntry } from "@/lib/library/library";
import { followerUrl, readFollower } from "@/lib/runs/runs";

type FollowersProps = {
  /** The entries following one of the seat's characters (lib/runs `followersOf`). */
  followers: readonly CodexEntry[];
  actors: readonly Actor[];
  /** The seat holds more than one character: each card says whose it is. */
  several: boolean;
  ruleset: Ruleset | null;
  campaignId: string;
  entries: readonly CodexEntry[];
  known: readonly RulesEntry[];
  campaign: Readonly<Record<string, string | number | boolean>>;
  /** Opens an entry's peek. */
  onPeek: (entryId: string) => void;
};

// FOLLOWERS (house decisions #229 and #231): each entry the GM gave one of the seat's characters, as a card with the
// fields the party sees; its name opens its stat block, which the rules route serves this seat alone. Without one (none
// named, or the route refuses) the card is the entry alone.
export function Followers(props: FollowersProps) {
  const { followers, actors, several, ruleset, campaignId, entries, known, campaign, onPeek } = props;
  const t = useTranslations("followers");
  const { opened, openEntry, close } = usePackEntry();
  if (followers.length === 0) return null;
  return (
    <section className="stack" aria-label={t("label")}>
      <h2 className="head">{t("label")}</h2>
      <div className="grid">
        {followers.map((f) => (
          <article key={f.id} className="card stack">
            <Suspense fallback={<strong>{f.title}</strong>}>
              <FollowerName
                entry={f}
                url={followerUrl({ campaignId, entryId: f.id })}
                onOpen={(block) => openEntry({ url: "", title: f.title, known: block })}
              />
            </Suspense>
            {several && (
              <span className="chip" style={{ justifySelf: "start" }}>
                {t("follows", { name: actors.find((a) => a.id === f.followsId)?.name ?? "" })}
              </span>
            )}
            <EntryFields
              ruleset={ruleset}
              entry={f}
              campaignId={campaignId}
              known={known}
              entries={entries}
              onOpenEntry={onPeek}
              campaign={campaign}
            />
          </article>
        ))}
      </div>
      {opened && (
        <PackEntrySheet opened={opened} ruleset={ruleset} campaignId={campaignId} campaign={campaign} onClose={close} />
      )}
    </section>
  );
}

// The follower's name: a button opening its stat block once the route served one, else the name and a quiet line.
function FollowerName({ entry, url, onOpen }: { entry: CodexEntry; url: string; onOpen: (block: RulesEntry) => void }) {
  const t = useTranslations("followers");
  const tr = useRefusal();
  // The server never reads (its cache would outlive the request): it draws the name, as the client does until it knows.
  if (typeof window === "undefined") return <strong>{entry.title}</strong>;
  const block = use(readFollower({ url, read: (u) => readEntries({ url: u, fallback: "", tr }) }));
  if (block === null)
    return (
      <span className="stack">
        <strong>{entry.title}</strong>
        <span className="small dim">{t("noBlock")}</span>
      </span>
    );
  return (
    <button
      className="btn"
      style={{ justifySelf: "start" }}
      aria-label={t("open", { name: entry.title })}
      onClick={() => onOpen(block)}
    >
      {entry.title}
    </button>
  );
}
