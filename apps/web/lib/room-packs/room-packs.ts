import { packLabel, type PackList, type RulesTabData } from "@/lib/library/library";

type Attached = RulesTabData["attached"][number];
type Version = PackList["packs"][number]["versions"][number];

export type PackRow = {
  key: string;
  label: string;
  license: string;
  /** The version attached to the room, else the newest one. */
  version: string | undefined;
  /** What is attached now, for DETACH; none for a pack that is not the caller's. */
  on: Attached | undefined;
  /** What ATTACH or UPDATE would attach; none when the room has the newest version or an admin took the pack down. */
  offer: Version | undefined;
  disabled: boolean;
};

/** RULES › Packs: the caller's packs for the room's ruleset, then what is attached but not theirs, to read only: once
 * detached, a pack they deleted from their library could not be attached again. */
export function packRows({
  mine,
  attached,
}: {
  mine: PackList["packs"];
  attached: RulesTabData["attached"];
}): PackRow[] {
  const own = new Set(mine.map((p) => p.slug));
  return [
    ...mine.map((p) => {
      const [latest] = p.versions;
      const on = attached.find((a) => a.slug === p.slug);
      return {
        key: p.id,
        label: packLabel(p),
        license: p.license,
        version: (on ?? latest)?.version,
        on,
        offer: p.disabled || on?.id === latest?.id ? undefined : latest,
        disabled: p.disabled,
      };
    }),
    ...attached
      .filter((a) => !own.has(a.slug))
      .map((a) => ({
        key: a.id,
        label: packLabel(a),
        license: a.license,
        version: a.version,
        on: undefined,
        offer: undefined,
        disabled: false,
      })),
  ];
}
