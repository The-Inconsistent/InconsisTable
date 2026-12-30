// Room documents of our own invention (house decision #74), for the vectors, the Go import tests and the smoke suite: one
// on the d20 fixture using every part of the document, one for a room with no ruleset, one with a ledger-built
// character. Every name and number is made up; the second game rule of ADR 0012 is why there are three.
import type { RoomDocumentInput } from "../../../packages/core-schema/src/room-document.ts";
import type { RulesetInput } from "../../../packages/rules-engine/src/manifest.ts";
import { SAMPLE_D20 } from "../../../packages/rules-engine/src/fixtures/sample-d20.ts";
import { SAMPLE_PACK } from "../../../packages/rules-engine/src/fixtures/sample-pack.ts";
import { SAMPLE_WORLD } from "../../../packages/rules-engine/src/fixtures/sample-world.ts";
import { SAMPLE_LEDGER_PACK } from "../../../packages/rules-engine/src/fixtures/sample-ledger-pack.ts";
import { SAMPLE_LEDGER_RULESET } from "../../../packages/rules-engine/src/fixtures/sample-ledger-ruleset.ts";

// The d20 fixture with a place field, so the nested place can carry one (as the smoke suite's codex test does).
export const ROOM_D20: RulesetInput = (() => {
  const ruleset = structuredClone(SAMPLE_D20);
  ruleset.version = "0.1.10-room";
  ruleset.codex!.kinds.location = {
    fields: {
      ...ruleset.codex!.kinds.location?.fields,
      district: { type: "text", label: "District", maxLength: 40, visibility: "party", cite: "Sample p.17" },
    },
  };
  // A person may be made from a creature of the bestiary (house decision #97), so an entry carries where it came from.
  ruleset.codex!.kinds.npc = { ...ruleset.codex!.kinds.npc!, from: [{ entity: "creature" }] };
  // Charms a character holds in play (house decision #88): gear by key, only the holder and the GM side read by name.
  const character = ruleset.entities![0]!;
  character.fields = { ...character.fields, charms: { type: "list", label: "Charms", visibility: "owner" } };
  // Marked stacks here, so a document carries a condition's stacks (#232).
  ruleset.conditions = ruleset.conditions!.map((c) =>
    c.id === "marked" ? { ...c, stacking: "stack", maxStacks: 3 } : c,
  );
  ruleset.held = {
    charm: {
      label: "Charms",
      entry: "gear",
      field: "charms",
      entities: ["character"],
      unseen: "Unseen",
      max: 2,
      cite: "Sample p.18",
    },
  };
  return ruleset;
})();
export { SAMPLE_LEDGER_PACK, SAMPLE_LEDGER_RULESET, SAMPLE_PACK, SAMPLE_WORLD };

// A JPEG as the picture store sniffs one: its first bytes, nothing more.
export const TINY_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 7]).toString("base64");

// The document's own ids: any UUID will do, and these read as what they are.
const id = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, "0")}`;
export const IDS = {
  mara: id(1),
  harbourmaster: id(2),
  bram: id(3),
  town: id(10),
  quay: id(11),
  npc: id(12),
  notice: id(13),
  quest: id(14),
  road: id(15),
  quayScene: id(16),
  hill: id(17),
  tides: id(18),
  guild: id(19),
  picture: id(30),
  maraPicture: id(31),
  oylePicture: id(32),
  wren: id(40),
  lanternEntry: id(41),
  bow: id(42),
  lens: id(43),
  pellets: id(44),
  staff: id(45),
  longSight: id(46),
} as const;

export const d20Document = (): RoomDocumentInput => ({
  format: "inconsistable-room",
  version: 1,
  exportedAt: "2026-11-20T12:00:00.000Z",
  room: {
    name: "Harbour Watch",
    nextSessionAt: "2026-12-01T18:00:00.000Z",
    nextSessionPlace: "The back room",
    safety: { lines: ["Drowning"], veils: ["Spiders"], xCard: true },
  },
  expects: {
    ruleset: { slug: "sample-d20", version: "0.1.10-room" },
    packs: [{ slug: "sample-bestiary", version: "0.1.0" }],
    world: { slug: "sample-tidewater", version: "0.1.0" },
  },
  // Menace counts the party (its max is two per character), so it holds 2 only once Mara exists.
  pools: { luck: 2, menace: 2 },
  actors: [
    {
      id: IDS.mara,
      kind: "pc",
      name: "Mara",
      entityType: "character",
      fields: {
        name: "Mara",
        level: 2,
        "attr.str": 10,
        "attr.dex": 14,
        "attr.con": 12,
        guard: 11,
        size: "medium",
        charms: ["coil-rope"],
      },
      resources: { hp: 8, tempHp: 2 },
      conditions: ["marked"],
      // Pictures (house decision #155): Mara's shown to the table, the Harbourmaster's held back.
      imageId: IDS.maraPicture,
      imageRevealed: true,
    },
    {
      id: IDS.harbourmaster,
      kind: "npc",
      name: "Harbourmaster Oyle",
      entityType: "creature",
      fields: { level: 1, "attr.con": 10, guard: 12 },
      imageId: IDS.oylePicture,
      codexEntryId: IDS.npc, // fielded from the codex (house decision #231)
    },
    // A character whose seat went (#232): retired, still marked twice.
    {
      id: IDS.bram,
      kind: "pc",
      name: "Bram",
      entityType: "character",
      status: "retired",
      conditions: [{ id: "marked", stacks: 2 }],
    },
  ],
  codex: [
    { id: IDS.town, kind: "location", title: "Harbour town", visibility: "party" },
    {
      id: IDS.quay,
      kind: "location",
      title: "Quay",
      body: "Wet stones below @[Harbour town](" + IDS.town + ").",
      parentId: IDS.town,
      position: 0,
      // A danger a creature filled and one written by hand (house decision #89); the quay scene picks both.
      fields: {
        district: "Docks",
        dangers: [
          {
            id: "d1",
            from: { entity: "creature", key: "ember-wisp", cite: "Sample p.40" },
            values: { name: "Ember Wisp", threat: 1, check: { testId: "check", inputs: { ability: "dex", dc: 12 } } },
          },
          { id: "d2", values: { name: "Slick stones", strength: "faint", effect: "A slip" } },
        ],
      },
      imageId: IDS.picture,
      imageRevealed: true,
      visibility: "party",
      // A place holds links and prepared lines, an exit to another place among them (house decision #248).
      links: [IDS.npc],
      prep: { exits: [{ id: "x1", label: "Back to town", sceneId: IDS.town }] },
    },
    {
      id: IDS.npc,
      kind: "npc",
      title: "Harbourmaster Oyle",
      body: "Counts every crate twice.",
      gmNotes: "Owes the guild; see @[The Salt Guild](" + IDS.guild + ").",
      fields: { mood: "wary", disposition: 1, home: IDS.quay },
      source: { entity: "creature", key: "ember-wisp", cite: "Sample p.40" },
      visibility: "party",
      revealedAt: "2026-03-01T19:30:00+01:00", // kept, as the same instant
      follows: IDS.mara, // given to Mara (house decision #229)
    },
    {
      id: IDS.notice,
      kind: "handout",
      title: "Notice",
      body: "By order of the harbour, @[Quay](" + IDS.quay + ") is closed at dusk.",
      layout: "proclamation",
      header: "By order",
      visibility: "party",
      audienceMode: "listed",
      audience: [IDS.mara],
    },
    { id: IDS.quest, kind: "quest", title: "Find the lost ledger", status: "open", visibility: "party" },
    { id: IDS.road, kind: "adventure", title: "The Salt Road", revealedAt: "2026-03-01T18:00:00Z" }, // sealed: ignored
    {
      id: IDS.quayScene,
      kind: "scene",
      title: "Trouble on the quay",
      parentId: IDS.road,
      position: 0,
      status: "active",
      links: [IDS.quay, IDS.npc],
      plannedTests: ["check"],
      prep: {
        // A roster line carries its marker and spawn options (house decision #92).
        roster: [
          {
            id: "r1",
            pack: "sample-bestiary",
            key: "ember-wisp",
            count: 2,
            label: "Wisps",
            marker: "amber",
            options: ["hardened"],
          },
        ],
        tests: [
          { id: "t1", testId: "check", inputs: { ability: "dex", dc: 12 }, takers: "listed", actorIds: [IDS.mara] },
        ],
        pools: [{ id: "p1", pool: "luck", amount: 1, text: "For the crate" }],
        exits: [{ id: "e1", label: "Up the hill", sceneId: IDS.hill }],
        reveals: [{ id: "v1", entryId: IDS.notice }],
        picks: [{ id: "k1", entryId: IDS.quay, field: "dangers", rows: [{ rowId: "d1", on: true }, { rowId: "d2" }] }],
      },
    },
    { id: IDS.hill, kind: "scene", title: "The hill road", parentId: IDS.road, position: 1, status: "planned" },
    {
      id: IDS.tides,
      kind: "lore",
      title: "Old tides",
      body: "Twice a day.",
      gmNotes: "Not on the night of the storm.",
    },
    {
      id: IDS.guild,
      kind: "faction",
      title: "The Salt Guild",
      fields: { standing: "rival", seat: IDS.town, marks: ["Reedfolk", "Outsider"] },
    },
  ],
  // Each with when it was played (#232).
  sessions: [
    {
      title: "Arrival",
      recap: "The crew came ashore at @[Harbour town](" + IDS.town + ").",
      notes: "Slow start.",
      startedAt: "2026-02-20T18:00:00.000Z",
      endedAt: "2026-02-20T21:30:00.000Z",
    },
    {
      title: "The crates",
      recap: "A crate went missing.",
      notes: "",
      startedAt: "2026-03-01T18:00:00.000Z",
      endedAt: "2026-03-01T22:00:00.000Z",
    },
  ],
  clocks: [{ name: "The tide rises", segments: 6, filled: 2, visibility: "party", entryId: IDS.quay }],
  // Where the party has been, back at the quay now (house decision #248).
  trail: [IDS.quay, IDS.town, IDS.quay],
  images: [
    { id: IDS.picture, mime: "image/jpeg", base64: TINY_JPEG },
    { id: IDS.maraPicture, mime: "image/jpeg", base64: TINY_JPEG },
    { id: IDS.oylePicture, mime: "image/jpeg", base64: TINY_JPEG },
  ],
});

// A room with no ruleset: the codex, sessions, clocks and pictures only.
export const bareDocument = (): RoomDocumentInput => ({
  format: "inconsistable-room",
  version: 1,
  room: { name: "Kitchen Table" },
  codex: [
    { id: IDS.town, kind: "location", title: "The village", imageId: IDS.picture, visibility: "party" },
    {
      id: IDS.quay,
      kind: "location",
      title: "The mill",
      parentId: IDS.town,
      body: "Near @[The village](" + IDS.town + ").",
    },
    { id: IDS.notice, kind: "handout", title: "A letter", layout: "form", header: "To whom it may concern" },
    { id: IDS.tides, kind: "lore", title: "The old road" },
  ],
  sessions: [{ title: "One", recap: "We met." }, { recap: "We left." }],
  clocks: [{ name: "Winter comes", filled: 1, entryId: IDS.town }],
  images: [{ id: IDS.picture, mime: "image/jpeg", base64: TINY_JPEG }],
});

// A ready build of the ledger fixture's catalogue, keys in an order of their own.
export const LEDGER_BUILD = JSON.stringify({
  skills: { Lore: 3, Brawl: 1 },
  tier: 1,
  archetypeId: "lamplighter",
  fills: { "[GUILD]": { id: "ironhand" } },
  background: {
    tableId: "warden-roots",
    roots: "Lowland",
    deed: "Held the Gate",
    dream: "A Quiet Hearth",
    bonus: "dream",
  },
  languages: { picks: ["trade-tongue"] },
  wealth: 1,
});

// A room of the ledger fixture: its Tier, one character built by the ledger builder with part of an advance paid, and a
// session that gave an award.
export const ledgerDocument = (): RoomDocumentInput => ({
  format: "inconsistable-room",
  version: 1,
  room: { name: "Lamplight" },
  expects: {
    ruleset: { slug: "sample-ledger", version: SAMPLE_LEDGER_RULESET.version },
    packs: [{ slug: "sample-ledger-catalogue", version: SAMPLE_LEDGER_PACK.version }],
  },
  campaignFields: { tier: 1 },
  actors: [
    {
      id: IDS.wren,
      kind: "pc",
      name: "Wren",
      build: LEDGER_BUILD,
      fields: { xp: 12 },
      // She has earned 2 XP since the last Ascension, which waived its package (#232).
      xpAtAscension: 10,
      packageWaived: true,
      // Single awards (house decision #233): one dated to the session with its reason, one to none.
      xpAwards: [
        { amount: 3, reason: "Held the ford", session: 0, at: "2026-04-02T19:00:00.000Z" },
        { amount: 2, at: "2026-04-03T09:00:00.000Z" },
      ],
      // Items she holds (house decision #95): a bow with a lens fitted, stores, a staff a GIVE handed her, and a sight on
      // the staff her build gives.
      items: [
        { id: IDS.lens, kind: "fittings", entry: "wargear.sight-lens", fittedTo: IDS.bow, source: "acquire" },
        { id: IDS.bow, kind: "arms", entry: "wargear.hunting-bow", note: "her father's" },
        { id: IDS.pellets, kind: "stores", entry: "supply.pellets", quantity: 3 },
        { id: IDS.staff, kind: "arms", entry: "wargear.lantern-staff", source: "give", entryId: IDS.lanternEntry },
        // A fitting on the staff her build gives (house decision #102).
        { id: IDS.longSight, kind: "fittings", entry: "wargear.long-sight", fittedLine: "weapons/Lantern Staff" },
      ],
    },
  ],
  codex: [
    { id: IDS.npc, kind: "npc", title: "The lamplighter", visibility: "party" },
    { id: IDS.lanternEntry, kind: "item", title: "The old staff", fields: { of: "wargear.lantern-staff" } },
  ],
  sessions: [
    {
      title: "First light",
      recap: "The lamps were lit.",
      startedAt: "2026-04-02T17:00:00.000Z",
      endedAt: "2026-04-02T20:00:00.000Z",
      award: 4,
    },
  ],
});
