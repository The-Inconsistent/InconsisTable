import type { CharacterBuildInput } from "../schemas.ts";
import { SAMPLE_CREATION_RAW, SAMPLE_WARGEAR_RAW } from "./sample-ledger.ts";

// The invented ledger game with an unofficial record behind each choice an official one opens (house decision #246): a
// power, a discipline, a piece of gear, an option of an official group and a language. As written, before parsing.

type Raw = Record<string, unknown>;
const record = (source: string) => (id: string, name: string) => ({ id, name, source, page: 30 });
const base = record("base");
const extra = record("extra");

const additions: Record<string, Raw[]> = {
  archetypes: [
    {
      ...base("scavenger", "Scavenger"),
      factionId: "wardens",
      tier: 1,
      speciesIds: ["heron-kin"],
      xp: 10,
      attributes: { MGT: 2, AGI: 3, WIT: 3, PRE: 2 },
      skills: {},
      keywords: ["WARDEN"],
      abilities: [{ name: "Sharp Eyes" }],
      grants: [
        { choose: 1, fromDisciplines: ["embers"] },
        { chooseDisciplines: 1 },
        { xpDiscount: { multiplier: 0.5 } },
      ],
      wargear: [{ pick: 1, wargearOf: { kinds: ["equipment"] } }],
    },
  ],
  disciplines: [extra("static", "Static")],
  powers: [
    {
      ...extra("flare", "Flare"),
      disciplineId: "embers",
      xp: 4,
      dn: 3,
      activation: "Action",
      duration: "Instant",
      range: "8 m",
      multiTarget: false,
    },
  ],
  languages: [{ ...extra("scrap-cant", "Scrap-cant"), keywords: ["WARDEN"] }],
};

const scrapMark = { name: "Scrap Mark", source: "extra", mods: { guard: 1 } };
export const HOMEBREW_CREATION_RAW: Record<string, Raw[]> = Object.fromEntries(
  Object.entries(SAMPLE_CREATION_RAW as Record<string, Raw[]>).map(([kind, list]) => [
    kind,
    kind === "option-groups"
      ? list.map((g) => ({ ...g, options: [...(g.options as Raw[]), scrapMark] }))
      : [...list, ...(additions[kind] ?? [])],
  ]),
);
export const HOMEBREW_WARGEAR_RAW: Raw[] = [
  ...SAMPLE_WARGEAR_RAW,
  { ...extra("junk-horn", "Junk Horn"), category: "Kit", kind: "equipment", value: 1, rarity: "Common" },
];

const scavenger = (pick: { power: string; discipline: string; gear: string; option: string; language: string }) =>
  ({
    tier: 1,
    archetypeId: "scavenger",
    choices: {
      "archetype/scavenger/0": [pick.power],
      "archetype/scavenger/1": [pick.discipline],
      "archetype/scavenger/2": [pick.discipline],
      "archetype/scavenger/wargear/0": [pick.gear],
    },
    options: [{ groupId: "marks", name: pick.option }],
    languages: { picks: [pick.language] },
  }) satisfies CharacterBuildInput;

/** One build answering every choice with the unofficial record, and one answering them with official ones. */
export const HOMEBREW_PICKS = scavenger({
  power: "flare",
  discipline: "static",
  gear: "junk-horn",
  option: "Scrap Mark",
  language: "scrap-cant",
});
export const OFFICIAL_PICKS = scavenger({
  power: "spark",
  discipline: "tides",
  gear: "rope",
  option: "Wing Mark",
  language: "trade-tongue",
});
