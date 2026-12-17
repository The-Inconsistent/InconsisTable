"use client";
import { Suspense, use } from "react";

import { readEntries } from "@/hooks/use-pack-entry/use-pack-entry";
import { useRefusal } from "@/hooks/use-refusal/use-refusal";
import { entryUrl, keyReads } from "@/lib/entry-fields/entry-fields";
import { readNames } from "@/lib/ref-name/ref-name";

type PartNamesProps = {
  campaignId: string;
  label: string;
  /** The parts' entity type and their keys (house decision #242). */
  type: string;
  keys: readonly string[];
};

// The names of what belongs to an entry (a creature's weapons), read by key. No row for a seat that may read none of
// them: a key says nothing to a reader.
export function PartNames(props: PartNamesProps) {
  return (
    <Suspense fallback={null}>
      <ReadNames {...props} />
    </Suspense>
  );
}

function ReadNames({ campaignId, label, type, keys }: PartNamesProps) {
  const tr = useRefusal();
  const read = (u: string) => readEntries({ url: u, fallback: "", tr });
  const names = new Map(
    keyReads(keys).flatMap((some) => [
      ...use(readNames({ url: entryUrl({ campaignId, type, key: some, limit: 500 }), read })),
    ]),
  );
  const known = keys.flatMap((key) => names.get(key) ?? []);
  if (known.length === 0) return null;
  return (
    <div className="sheet-row">
      <span>{label}</span>
      <strong>{known.join(", ")}</strong>
    </div>
  );
}
