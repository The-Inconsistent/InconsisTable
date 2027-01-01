import type { CodexEntry } from "@inconsistable/core-schema";

import { EntryFields } from "@/components/ui/entry-fields/entry-fields";
import { EntryPath } from "@/components/ui/entry-path/entry-path";
import { EntryPicture } from "@/components/ui/entry-picture/entry-picture";
import { HandoutDoc } from "@/components/ui/handout-doc/handout-doc";
import { MentionText } from "@/components/ui/mention-text/mention-text";

import type { CardScope } from "../entry-card/entry-card";

type EntryBodyProps = {
  entry: CodexEntry;
  scope: CardScope;
  /** Whether it may read its refs' names: not while its card is closed. */
  readNames: boolean;
};

// What an entry says, under its title: path, picture, the fields the party sees, then the body or the handout.
export function EntryBody({ entry: e, scope, readNames }: EntryBodyProps) {
  const { entries, ruleset, campaignId, campaign, known, onPeek } = scope;
  return (
    <>
      <EntryPath entries={entries} entry={e} onOpen={onPeek} />
      <EntryPicture campaignId={campaignId} entry={e} />
      <EntryFields
        ruleset={ruleset}
        entry={e}
        campaignId={campaignId}
        known={known}
        enumChips={false}
        entries={entries}
        onOpenEntry={onPeek}
        readNames={readNames}
        campaign={campaign}
      />
      {e.layout !== null ? (
        <HandoutDoc
          layout={e.layout}
          header={e.header ?? ""}
          title={e.title}
          body={e.body}
          entries={entries}
          onOpen={onPeek}
        />
      ) : (
        <p style={{ whiteSpace: "pre-wrap" }}>
          <MentionText body={e.body} entries={entries} onOpen={onPeek} self={e.id} />
        </p>
      )}
    </>
  );
}
