import type { CodexEntry } from "@inconsistable/core-schema";
import type { Ruleset } from "@inconsistable/rules-engine";

import { EntryFields } from "@/components/ui/entry-fields/entry-fields";
import { HandoutDoc } from "@/components/ui/handout-doc/handout-doc";
import { MentionText } from "@/components/ui/mention-text/mention-text";
import type { RulesEntry } from "@/lib/library/library";

type ScreenEntryProps = {
  entry: CodexEntry;
  ruleset: Ruleset | null;
  /** The entries everyone was shown, for the names a text mentions. */
  entries: readonly CodexEntry[];
  known: readonly RulesEntry[];
  campaign: Readonly<Record<string, string | number | boolean>>;
};

// The one entry the table screen holds up: its name and what everyone may read of it. No picture: the screen's seat is
// served none of an entry's (house decision #70).
export function ScreenEntry({ entry: e, ruleset, entries, known, campaign }: ScreenEntryProps) {
  return (
    <section className="screen-entry stack" aria-label={e.title}>
      <h2 className="title">{e.title}</h2>
      {/* No room to ask with: the screen's seat is served no names for an entry's links. */}
      <EntryFields {...{ ruleset, entry: e, campaignId: null, known, entries, campaign }} />
      {e.layout !== null ? (
        <HandoutDoc layout={e.layout} header={e.header ?? ""} title={e.title} body={e.body} entries={entries} />
      ) : (
        <p className="screen-text">
          <MentionText body={e.body} entries={entries} />
        </p>
      )}
    </section>
  );
}
