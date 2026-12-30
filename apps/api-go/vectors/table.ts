// Writes what the TypeScript side answers for the table socket, for the Go tests to match (docs/adr/0008-go-api.md):
// the Seat view (reference/, the TypeScript view the Go one is held to) over synthetic snapshots and every kind of
// seat, and the core Action union and the book schemas on valid and broken input. Generated on every run and never committed. Every snapshot here is made up.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { z } from "zod";

import { ownerStrikeProblems, seatManifest, seatView, type Snapshot } from "./reference/view.ts";
import { CRAFTED_SEAT_CUTS, SAMPLE_RULESETS } from "./reference/samples.ts";
import {
  Action,
  BookAck,
  BookPage,
  BookServing,
  type Ctx,
  HandoutLayout,
  type Seat,
} from "../../../packages/core-schema/src/index.ts";
import { sightOf } from "./reference/view.sight.ts";
import { compileRuleset } from "../../../packages/rules-engine/src/compile.ts";
import { SAMPLE_D20 } from "../../../packages/rules-engine/src/fixtures/sample-d20.ts";
import { SAMPLE_HARM } from "../../../packages/rules-engine/src/fixtures/sample-harm.ts";
import { SAMPLE_SKIRMISH } from "../../../packages/rules-engine/src/fixtures/sample-skirmish.ts";
import { SAMPLE_WORDS, SAMPLE_WORDS_VI } from "../../../packages/rules-engine/src/fixtures/sample-words.ts";
import { type Ruleset, RulesetDocument, type RulesetInput } from "../../../packages/rules-engine/src/manifest.ts";

const VIEW_OUT = join(import.meta.dirname, "../internal/coreschema/testdata/views.json");
const ACTION_OUT = join(import.meta.dirname, "../internal/coreschema/testdata/actions.json");
const SERVED_OUT = join(import.meta.dirname, "../internal/coreschema/testdata/served-manifests.json");

// ---- Seat views ----

// SAMPLE_D20 with spends on a party pool, a gm pool, both, and a resource, for who sees an ask (house decision #84),
// and records a character holds (house decision #88): marks only the holder and the GM side read by name, and boons
// every seat that sees the character reads. Its codex has sample-skirmish's party road log and two reminders on a
// person (house decision #89): one reads only a `party` field, one a `gm` field, so a seat without the GM's notes is
// sent the first and never the second.
const cost = (over: object) => ({ amount: "1", ...over });
const [character, ...entities] = SAMPLE_D20.entities ?? [];
const VIEW_MANIFEST: RulesetInput = {
  ...SAMPLE_D20,
  // The sides fixture's checklist reaches the side that reads GM notes only (house decision #90).
  campaignFields: { ...SAMPLE_D20.campaignFields, ...SAMPLE_SKIRMISH.campaignFields },
  checklist: SAMPLE_SKIRMISH.checklist?.filter((s) => s.done.count !== "pool"),
  codex: {
    kinds: {
      ...SAMPLE_D20.codex?.kinds,
      quest: SAMPLE_SKIRMISH.codex?.kinds.quest,
      npc: {
        fields: SAMPLE_D20.codex?.kinds.npc?.fields ?? {},
        reminders: [
          { id: "chilly", if: 'fields.mood == "cold"', text: "Chilly" },
          { id: "backed", if: "has(fields.patron)", text: "Backed" },
          // Reads only the campaign, which every seat reads (house decision #97): the party is sent it.
          { id: "late", if: "campaign.season > 3", text: "Late" },
        ],
      },
    },
  },
  // A `party` spawn option (house decision #245): its effects are readable, its label and effects stay the spawning
  // side's.
  spawn: {
    options: [
      {
        id: "towering",
        label: "Towering",
        cite: "p.1",
        visibility: "party",
        entities: ["creature"],
        effects: [{ path: "vigor", mode: "add", value: "3" }],
      },
      // What the companion a player holds was spawned with: its holder is served this one alone.
      { id: "hardy", label: "Hardy", cite: "p.1", effects: [] },
    ],
  },
  spends: [
    { id: "onParty", label: "On the party", cite: "p.1", cost: [cost({ pool: "luck" })] },
    { id: "onGm", label: "On the GM", cite: "p.1", cost: [cost({ pool: "menace" })] },
    { id: "onBoth", label: "On both", cite: "p.1", cost: [cost({ pool: "luck" }), cost({ pool: "menace" })] },
    { id: "onMe", label: "On me", cite: "p.1", cost: [cost({ resource: "focus" })] },
  ],
  entities: [
    {
      ...character!,
      fields: {
        ...character!.fields,
        marks: { type: "list", label: "Marks", visibility: "owner" },
        boons: { type: "list", label: "Boons", visibility: "party" },
      },
    },
    // A creature's traits are the GM's (house decision #117): a shown creature reaches every seat, its traits do not.
    ...entities.map((e) =>
      e.id === "creature"
        ? {
            ...e,
            fields: {
              ...e.fields,
              traits: { type: "list" as const, label: "Traits" },
              vigor: { type: "int" as const, label: "Vigor", visibility: "party" as const },
            },
            derived: [
              ...(e.derived ?? []),
              { id: "reach", label: "Reach", expr: "vigor * 2", visibility: "party" as const, cite: "p.1" },
            ],
          }
        : e,
    ),
    { id: "mark", label: "Mark", base: "ability", fields: {} },
  ],
  held: {
    trait: { label: "Traits", entry: "mark", field: "traits", entities: ["creature"], cite: "Sample p.30" },
    mark: {
      label: "Marks",
      entry: "mark",
      field: "marks",
      entities: ["character"],
      unseen: "Unseen",
      cite: "Sample p.30",
    },
    boon: { label: "Boons", entry: "mark", field: "boons", entities: ["character"], cite: "Sample p.30" },
  },
};

const compiled = (() => {
  const r = compileRuleset(VIEW_MANIFEST);
  if (!r.ok) throw new Error(`the view manifest does not compile: ${JSON.stringify(r.problems)}`);
  return r.compiled;
})();

// A record of each kind, as the live snapshot carries them.
const heldRecord = (kind: string, key: string, name: string) => ({
  kind,
  key,
  name,
  cite: "Sample p.31",
  effects: [{ path: "derived.defense", mode: "add", value: "1", phase: "derived" }],
});
const HELD = [
  heldRecord("mark", "third-eye", "Third Eye"),
  heldRecord("boon", "lucky", "Lucky"),
  heldRecord("gone", "x", "X"),
];

// Items a character holds (house decision #95), one with the GM's private note, fitted to the other.
const ITEMS = [
  {
    id: "i1",
    kind: "arms",
    entry: "staff",
    name: "Staff",
    cite: "Sample p.40",
    note: "",
    quantity: null,
    fittedTo: null,
    source: "give",
    entryId: null,
    rev: 3,
    tags: ["weapon"],
    effects: [],
  },
  {
    id: "i2",
    kind: "fittings",
    entry: null,
    name: "Old Lens",
    cite: null,
    note: "cracked: the GM knows",
    quantity: null,
    fittedTo: "i1",
    source: "hand",
    entryId: null,
    rev: 4,
    tags: [],
    effects: [],
  },
  // Fitted to a line of the saved build (house decision #102), with an effect on its host's card.
  {
    id: "i3",
    kind: "fittings",
    entry: "sight",
    name: "Sight",
    cite: "Sample p.41",
    note: "",
    quantity: null,
    fittedTo: null,
    fittedLine: "weapons/Staff",
    source: "acquire",
    entryId: null,
    rev: 5,
    tags: ["upgrade"],
    effects: [{ path: "host.ed", mode: "add", value: "1", phase: "base" }],
  },
];

const U = (n: number) => `0190a000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const [PC1, PC2, PAL, NPC, GOB, GHOST] = [1, 2, 3, 4, 5, 6].map(U) as [string, string, string, string, string, string];
const [CB1, CB2, CB3, CB4, CB5] = [11, 12, 13, 14, 15].map(U) as [string, string, string, string, string];

const values = (over: Record<string, unknown> = {}) => ({
  entity: "character",
  fields: {
    name: "A",
    level: 3,
    "attr.str": 12,
    "attr.dex": 14,
    "attr.con": 10,
    diary: "mine",
    secret: "gm only",
    tags: ["x", "y"],
  },
  resources: { hp: 7, tempHp: 0, focus: 1, menace: 2 },
  derived: { maxHp: 20, baseHp: 6, initBonus: 2, defense: 12 },
  conditions: ["dazed", "marked", "unknownCondition"],
  conditionTimers: [
    { id: "dazed", expiresOn: "roundEnd", expiresAfter: 2 },
    { id: "marked", expiresOn: "manual", expiresAfter: null },
    { id: "unknownCondition", expiresOn: "manual", expiresAfter: null },
  ],
  ledger: null,
  held: [],
  items: [],
  xpAwards: [],
  ...over,
});

const actor = (id: string, kind: string, name: string, owner: string | null, over: Record<string, unknown> = {}) => ({
  id,
  kind,
  name,
  status: "active",
  ownerUserId: owner,
  ...values(over),
});

// A saved ledger build and sheet (house decision #63): the GM side and the seat holding the character read it.
const ledger = (archetypeId: string) => ({
  build: { tier: 1, archetypeId, gm: { approved: ["x/y"] } },
  sheet: { species: "Heron-kin", archetype: archetypeId, attributes: { MGT: 2 } },
  draft: null,
  // In play (house decision #64).
  xpSpent: 12,
  xpAtAscension: 40,
  packageWaived: true,
});
// An unfinished draft and no build yet: it reaches the same seats.
const draftOnly = (archetypeId: string) => ({
  build: null,
  sheet: null,
  draft: { tier: 1, archetypeId, gm: {} },
  xpSpent: 0,
  xpAtAscension: 0,
  packageWaived: false,
});
// A row that holds only an Ascension's bookkeeping: the documents are null, the figures set.
const playOnly = { build: null, sheet: null, draft: null, xpSpent: 0, xpAtAscension: 25, packageWaived: true };

const XP_AWARDS = [
  { id: U(1201), amount: 3, reason: null, session: null, at: "2026-09-30T09:00:00.000Z" },
  { id: U(1202), amount: 4, reason: "Kept the secret pact", session: 3, at: "2026-11-01T10:00:00.000Z" },
];

const ACTORS = [
  // Pictures (house decision #155): One's held back, Two's shown to the table, the Goblin's held back.
  actor(PC1, "pc", "One", "player1", {
    ledger: ledger("one"),
    held: HELD,
    items: ITEMS,
    imageId: U(1101),
    // XP given to One alone (house decision #233): the reasons reach the seat holding One and the GM side, nobody else.
    xpAwards: XP_AWARDS,
  }),
  actor(PC2, "pc", "Two", null, { ledger: draftOnly("two"), imageId: U(1102), imageRevealed: true }),
  actor(PAL, "companion", "Pal", "player1", {
    conditions: ["staggered"],
    conditionTimers: [],
    ledger: playOnly,
    spawnOptions: ["hardy"],
  }),
  actor(NPC, "npc", "Keeper", null, {
    entity: "creature",
    fields: { name: "K", level: 2, "attr.con": 12 },
    ledger: ledger("keeper"),
    // House decision #92: the GM side's only.
    spawnOptions: ["hardened", "quick"],
  }),
  actor(GOB, "creature", "Goblin", null, {
    entity: "creature",
    fields: { name: "G", level: 1, healthState: "ok", traits: ["venom"], vigor: 7 },
    // It took the `party` option (house decision #245): the numbers are read, the option is not.
    spawnOptions: ["towering"],
    held: [...HELD, heldRecord("trait", "venom", "Venom")],
    resources: { hp: 4 },
    derived: { maxHp: 7, reach: 14 },
    imageId: U(1103),
    // House decision #231: fielded from a codex entry, which only the GM side is told.
    codexEntryId: U(543),
  }),
  actor(GHOST, "creature", "Ghost", null, { entity: "noSuchEntity" }),
];

const combatant = (id: string, actorId: string, visibility: string, over: Record<string, unknown> = {}) => ({
  id,
  actorId,
  name: actorId,
  side: "foe",
  ord: 0,
  initiative: 12,
  visibility,
  keep: true,
  hp: { value: 4, max: 7 },
  bar: 0.5,
  states: [{ id: "hurt", label: "Hurt" }],
  members: null,
  conditions: [
    { id: "dazed", left: 1, expiresOn: "roundEnd", stacks: 2 },
    { id: "marked", left: null, expiresOn: "manual" },
  ],
  controllerId: null,
  ...over,
});

const report = (natural: number) => ({
  natural,
  total: natural + 2,
  outcome: "success",
  margin: 3,
  shifts: 1,
  flags: ["wrath"],
});

const call = (id: string, over: Record<string, unknown>) => ({
  id,
  testId: "check",
  dice: "1d20",
  advantage: true,
  pool: null,
  outcomes: null,
  status: "open",
  createdAt: "2026-11-01T10:00:00.000Z",
  inputs: { ability: "dex", dc: 15 },
  secretInputs: ["dc"],
  showTarget: false,
  showModifier: true,
  showOutcome: false,
  revealed: false,
  called: 2,
  reported: 1,
  targets: [
    {
      actorId: PC1,
      modifier: 2,
      target: 15,
      pool: null,
      report: report(11),
      // The GM side's only (house decision #80): no seat below it, nor the screen, receives them.
      offers: [
        { id: "shaken", label: "Shaken", changes: [{ pool: "menace", label: "Menace", by: 1 }], applied: false },
        { id: "strain", label: "Strain", changes: [{ resource: "tempHp", label: "Spare", by: 4 }], applied: true },
      ],
    },
    { actorId: PC2, modifier: 1, target: 15, pool: 3, report: null },
  ],
  ...over,
});

const STATE = {
  campaign: {
    id: U(100),
    name: "Room",
    ownerUserId: "owner",
    archived: false,
    nextSessionAt: null,
    nextSessionPlace: "",
    tableMode: "gm",
    safety: { lines: ["Line one"], veils: ["Veil one"], xCard: true },
    fields: { danger: 2, edge: "open", dark: false },
    worldVersionId: U(990),
  },
  stateVersion: 9,
  session: {
    id: U(101),
    number: 3,
    title: "Two",
    startedAt: "2026-11-01T09:00:00.000Z",
    endedAt: null,
    recap: "",
    notes: "GM notes",
  },
  journal: [
    {
      id: U(101),
      number: 3,
      title: "Two",
      startedAt: "2026-11-01T09:00:00.000Z",
      endedAt: null,
      recap: "",
      notes: "GM notes",
      abandoned: false,
      award: null,
      // The sum of the awards to single characters counted toward it (house decision #233).
      awarded: 4,
    },
    // An ended session with its award (house decision #120).
    {
      id: U(103),
      number: 2,
      title: "The road",
      startedAt: "2026-10-15T09:00:00.000Z",
      endedAt: "2026-10-15T13:00:00.000Z",
      recap: "They took the road.",
      notes: "",
      abandoned: false,
      award: 4,
      awarded: 0,
    },
    {
      id: U(102),
      number: 1,
      title: "",
      startedAt: "2026-10-01T09:00:00.000Z",
      endedAt: "2026-10-01T12:00:00.000Z",
      recap: `They met @[Hidden one](${U(500)}) and @[Shown](${U(501)}).`,
      notes: "Old notes",
      abandoned: true,
      award: null,
      awarded: 0,
    },
  ],
  actors: ACTORS,
  clocks: [
    { id: U(700), name: "Ritual", segments: 6, filled: 2, visibility: "party", entryId: U(501), position: 1 },
    { id: U(701), name: "Reinforcements", segments: 4, filled: 4, visibility: "gm", entryId: null, position: 2 },
    { id: U(702), name: "Cult", segments: 8, filled: 0, visibility: "party", entryId: U(500), position: 3 },
    { id: U(703), name: "Heist", segments: 12, filled: 7, visibility: "gm", entryId: U(503), position: 4 },
    { id: U(704), name: "Storm", segments: 2, filled: 1, visibility: "party", entryId: U(503), position: 5 },
  ],
  requests: [
    // An acquisition asked for (house decision #102): the asker and the answering side read it, nobody else.
    {
      id: U(810),
      userId: "player1",
      actorId: PC1,
      resourceId: null,
      amount: null,
      spendId: null,
      inputs: { push: 1 },
      note: "",
      createdAt: "2026-11-01T09:04:00.000Z",
      acquire: { type: "gear", entry: "rope", name: "Rope", line: "weapons/Axe" },
    },
    {
      id: U(800),
      userId: "player1",
      actorId: PC1,
      resourceId: "luck",
      amount: 2,
      spendId: null,
      inputs: null,
      note: "for the jump",
      createdAt: "2026-11-01T09:05:00.000Z",
    },
    {
      id: U(801),
      userId: "player2",
      actorId: PC2,
      resourceId: "luck",
      amount: 1,
      spendId: null,
      inputs: null,
      note: "",
      createdAt: "2026-11-01T09:06:00.000Z",
    },
    {
      id: U(802),
      userId: "owner",
      actorId: null,
      resourceId: "doom",
      amount: 3,
      spendId: null,
      inputs: null,
      note: "",
      createdAt: "2026-11-01T09:07:00.000Z",
    },
    // A guest's asks (house decision #43): the one holding that character reads it, no other seat.
    ...[PC1, PC2].map((actorId, i) => ({
      id: U(812 + i),
      userId: null,
      actorId,
      resourceId: "luck",
      amount: 1,
      spendId: null,
      inputs: null,
      note: "",
      createdAt: `2026-11-01T09:1${i}:00.000Z`,
    })),
    ...["onParty", "onGm", "onBoth", "onMe", "gone"].map((spendId, i) => ({
      id: U(803 + i),
      userId: "player2",
      actorId: PC2,
      resourceId: null,
      amount: null,
      spendId,
      inputs: i === 0 ? { dice: 2 } : null,
      note: "",
      createdAt: `2026-11-01T09:0${8 + i}:00.000Z`,
    })),
  ],
  requestAnswers: [
    // A guest's answer has no user: it is the guest seat's by the character it holds (house decision #43).
    {
      id: U(814),
      userId: null,
      actorId: PC2,
      resourceId: "luck",
      amount: 1,
      spendId: null,
      status: "approved",
      reason: "",
    },
    {
      id: U(810),
      userId: "player1",
      actorId: PC1,
      resourceId: "luck",
      amount: 1,
      spendId: null,
      status: "denied",
      reason: "not now",
    },
    {
      id: U(811),
      userId: "player2",
      actorId: PC2,
      resourceId: null,
      amount: null,
      spendId: "onParty",
      status: "approved",
      reason: "",
    },
  ],
  rolls: [
    {
      id: U(820),
      tableId: "season",
      entryId: "frost",
      label: "Frost",
      value: 5,
      visibility: "party",
      at: "2026-11-01T09:10:00.000Z",
    },
    {
      id: U(821),
      tableId: "omen",
      entryId: "dread",
      label: "Dread",
      value: 2,
      visibility: "gm",
      at: "2026-11-01T09:11:00.000Z",
    },
  ],
  dealt: [
    { tableId: "role", actorId: PC1, entryId: "mole", label: "Mole", visibility: "owner" },
    { tableId: "role", actorId: PC2, entryId: "host", label: "Host", visibility: "owner" },
    { tableId: "scenario", actorId: PC1, entryId: "famine", label: "Famine", visibility: "party" },
    { tableId: "fate", actorId: PAL, entryId: "doom", label: "Doom", visibility: "gm" },
  ],
  myDraft: null,
  tests: [
    call(U(200), {}),
    call(U(201), { showTarget: true, secretInputs: [], showOutcome: true }),
    call(U(202), { status: "closed", revealed: true, showModifier: false }),
    call(U(203), { targets: [{ actorId: PC2, modifier: 1, target: 9, pool: null, report: report(4) }], called: 1 }),
    // Choices made while reporting (house decision #170): told as the total is, so an own seat reads its own while the
    // modifier is shown, never another character's, even revealed.
    call(U(206), {
      choices: [
        { id: "wrath", label: "Wrath spent", max: 2 },
        { id: "brace", label: "Braced" },
      ],
      revealed: true,
      status: "closed",
      reported: 2,
      targets: [
        {
          actorId: PC1,
          modifier: 2,
          target: 14,
          pool: null,
          report: { ...report(9), choices: { wrath: 1, brace: true } },
        },
        {
          actorId: PC2,
          modifier: 1,
          target: 15,
          pool: null,
          report: { ...report(5), choices: { wrath: 0, brace: false } },
        },
      ],
    }),
    call(U(207), {
      choices: [{ id: "brace", label: "Braced" }],
      showModifier: false,
      targets: [
        { actorId: PC2, modifier: 1, target: 9, pool: null, report: { ...report(6), choices: { brace: true } } },
      ],
      called: 1,
    }),
    // A call made for an acquisition (house decision #102): its taker's seat reads what it asks, the table screen does not.
    call(U(205), {
      targets: [{ actorId: PC2, modifier: 0, target: 11, pool: null, report: null }],
      called: 1,
      // The Test's word for an input travels with it (the phone has no Test definition); a yes-or-no input is one part.
      acquire: {
        name: "Rope",
        kind: "kit",
        inputs: {
          dn: { total: 11, parts: [{ label: "Base", value: 11 }], label: "Number to beat" },
          rare: { total: false, parts: [{ label: "Rated 3 up", value: false }] },
        },
      },
    }),
    call(U(204), { status: "closed", targets: [] }),
  ],
  testDefs: [
    {
      id: "check",
      dice: "1d20",
      advantage: true,
      pool: null,
      outcomes: null,
      entities: ["character"],
      inputs: [
        { id: "ability", type: "text", options: ["str", "dex"] },
        { id: "dc", type: "int" },
      ],
      label: "Check",
      inputLabels: { ability: "Ability" },
      inputOptionLabels: { ability: { str: "Strength" } },
      inputDefaults: { dc: 12 },
    },
  ],
  encounter: {
    id: U(300),
    round: 2,
    currentId: CB3,
    firstId: CB1,
    phaseId: null,
    phases: [],
    done: [CB1, CB3],
    firstPlayer: null,
    paused: false,
    health: { resource: "hp", temp: "tempHp", deathSaves: true },
    conditionDefs: [{ id: "dazed", label: "Dazed", duration: "roundEnd" }],
    endMet: [],
    scoring: null,
    combatants: [
      combatant(CB1, PC1, "full", { side: "party", ord: 0 }),
      combatant(CB2, GOB, "full", { ord: 1 }),
      combatant(CB3, GOB, "hidden", { ord: 2 }),
      combatant(CB4, NPC, "bar", { ord: 3, hp: null, bar: 0.25, members: { value: 3, max: 12 } }),
      // An ally run by a player (house decision #230): its runner reaches every seat that receives it.
      combatant(CB5, GHOST, "full", { ord: 4, side: "party", controllerId: PC1 }),
    ],
    // A line naming the hidden combatant's actor: the combat side's only (house decision #81).
    reminders: [{ at: "roundEnd", source: "reminder", id: "heldLost", text: "Held", cite: null, actorIds: [GOB] }],
    // TURN BACK's step, naming whoever's turn it was: the combat side's only (house decision #82).
    turnBack: { kind: "turnStart", name: "Goblin", round: 2, later: 3 },
    // The fight's log, naming the hidden combatant's actor: the combat side's only (house decision #100).
    log: [
      {
        id: U(410),
        round: 2,
        actorId: GOB,
        undone: false,
        strike: {
          strikeId: "blow",
          attackerId: GOB,
          targetId: PC1,
          means: "Claw",
          total: 6,
          outcome: "wounded",
          wounds: 4,
          shock: 0,
        },
        writes: [{ target: { actorId: PC1, resource: "hp" }, kind: "add", before: 9, after: 5 }],
      },
      {
        id: U(411),
        round: 2,
        actorId: null,
        undone: true,
        writes: [
          { target: { turn: "currentId" }, kind: "set", before: PC1, after: null },
          // An XP award made in the fight: the combat side off the GM side gets the line without it (house decision #233).
          {
            target: { award: U(1202) },
            kind: "set",
            before: null,
            after: { actorId: PC1, amount: 4, reason: "Kept the secret pact", sessionId: U(101) },
          },
        ],
      },
    ],
  },
  games: [],
  access: {
    members: [{ userId: "player1", name: "P", role: "player", scopes: [], characterIds: [PC1, PAL] }],
    invites: [
      {
        id: U(400),
        mode: "room",
        role: "player",
        actorId: null,
        allowGuests: true,
        expiresAt: "2026-11-02T00:00:00.000Z",
        uses: 0,
        maxUses: null,
      },
    ],
    guests: [{ actorId: PC2 }],
    screens: 1,
    transfer: null,
  },
  pools: [
    {
      id: "pub",
      label: "pub",
      scope: "party",
      value: 2,
      min: 0,
      max: 6,
      capped: true,
      visibility: "public",
      editableBy: "gm",
    },
    {
      id: "luck",
      label: "luck",
      scope: "party",
      value: 2,
      min: 0,
      max: 6,
      capped: true,
      visibility: "party",
      editableBy: "owner",
    },
    {
      id: "menace",
      label: "menace",
      scope: "gm",
      value: 2,
      min: 0,
      max: 6,
      capped: true,
      visibility: "gm",
      editableBy: "gm",
    },
    {
      id: "shared",
      label: "shared",
      scope: "party",
      value: 2,
      min: 0,
      max: 6,
      capped: true,
      visibility: "party",
      editableBy: "gm",
    },
    {
      id: "mine",
      label: "mine",
      scope: "party",
      value: 2,
      min: 0,
      max: 6,
      capped: true,
      visibility: "owner",
      editableBy: "gm",
    },
    {
      id: "secret",
      label: "secret",
      scope: "party",
      value: 2,
      min: 0,
      max: 6,
      capped: true,
      visibility: "gm",
      editableBy: "gm",
    },
    {
      id: "hoard",
      label: "hoard",
      scope: "gm",
      value: 2,
      min: 0,
      max: 6,
      capped: true,
      visibility: "gm",
      editableBy: "gm",
    },
    {
      id: "gmOwner",
      label: "gmOwner",
      scope: "gm",
      value: 2,
      min: 0,
      max: 6,
      capped: true,
      visibility: "owner",
      editableBy: "gm",
    },
    {
      id: "camp",
      label: "camp",
      scope: "campaign",
      value: 2,
      min: 0,
      max: 6,
      capped: true,
      visibility: "owner",
      editableBy: "gm",
    },
    {
      id: "campPub",
      label: "campPub",
      scope: "campaign",
      value: 2,
      min: 0,
      max: 6,
      capped: true,
      visibility: "public",
      editableBy: "gm",
    },
    {
      id: "free",
      label: "free",
      scope: "party",
      value: 9,
      min: 0,
      max: null,
      capped: false,
      visibility: "party",
      editableBy: "owner",
    },
  ],
  // Whispers (house decision #93): one to two seats' characters, each with a reply; one to a companion, unread.
  whispers: [
    {
      id: U(950),
      text: "You hear a voice.",
      createdAt: "2026-11-01T10:00:00.000Z",
      readers: [
        { actorId: PC1, reply: "Mine", repliedAt: "2026-11-01T10:01:00.000Z", readAt: "2026-11-01T10:01:00.000Z" },
        { actorId: PC2, reply: "Theirs", repliedAt: "2026-11-01T10:02:00.000Z", readAt: "2026-11-01T10:00:30.000Z" },
      ],
    },
    {
      id: U(951),
      text: "The pet is restless.",
      createdAt: "2026-11-01T09:00:00.000Z",
      readers: [{ actorId: PAL, reply: null, repliedAt: null, readAt: null }],
    },
  ],
  // HISTORY (house decision #133): the combat side's, each action cut to the writes of values the seat sees.
  history: [
    {
      id: U(960),
      at: "2026-11-01T10:05:00.000Z",
      undone: false,
      strike: {
        strikeId: "blow",
        attackerId: GOB,
        targetId: PC1,
        means: null,
        total: 6,
        outcome: "wounded",
        wounds: 4,
        shock: 0,
      },
      writes: [{ target: { actorId: PC1, resource: "hp" }, kind: "add", before: 9, after: 5 }],
    },
    {
      id: U(961),
      at: "2026-11-01T10:04:00.000Z",
      undone: true,
      writes: [
        { target: { actorId: PC1, field: "secret" }, kind: "set", before: "a", after: "b" },
        { target: { actorId: PC1, field: "diary" }, kind: "set", before: "a", after: "b" },
        { target: { actorId: PC2, field: "diary" }, kind: "set", before: "a", after: "b" },
        { target: { actorId: GOB, resource: "hp" }, kind: "add", before: 7, after: 4 },
        { target: { actorId: PC1, resource: "menace" }, kind: "add", before: 2, after: 3 },
      ],
    },
    {
      id: U(962),
      at: "2026-11-01T10:03:00.000Z",
      undone: false,
      writes: [
        { target: { pool: "menace" }, kind: "add", before: 1, after: 2 },
        { target: { pool: "luck" }, kind: "add", before: 1, after: 2 },
        { target: { clock: U(701) }, kind: "add", before: 3, after: 4 },
        { target: { clock: U(700) }, kind: "add", before: 1, after: 2 },
      ],
    },
    {
      id: U(963),
      at: "2026-11-01T10:02:00.000Z",
      undone: false,
      writes: [
        {
          target: { actorId: PC1, condition: U(990) },
          kind: "set",
          before: null,
          // The source may hold the GM's words: the GM side's only.
          after: { conditionId: "dazed", stacks: 1, source: "the GM's words", expiresOn: "roundEnd", expiresAfter: 2 },
        },
        {
          target: { actorId: PC2, condition: U(991) },
          kind: "set",
          before: { conditionId: "unknownCondition", stacks: 1, source: "", expiresOn: "manual", expiresAfter: null },
          after: null,
        },
      ],
    },
    {
      id: U(964),
      at: "2026-11-01T10:01:00.000Z",
      undone: false,
      writes: [
        { target: { turn: "currentId" }, kind: "set", before: null, after: CB1 },
        { target: { test: "k" }, kind: "set", before: null, after: 1 },
        { target: { item: U(992) }, kind: "set", before: null, after: { name: "Rope" } },
        // An XP award: its reason stays on the GM side (house decision #233).
        {
          target: { award: U(1202) },
          kind: "set",
          before: null,
          after: {
            actorId: PC1,
            amount: 4,
            reason: "Kept the secret pact",
            sessionId: U(101),
            at: "2026-11-01T10:00:00.000Z",
          },
        },
        { target: { entry: U(500) }, kind: "create", before: true, after: null },
        { target: { entry: U(501) }, kind: "create", before: true, after: null },
      ],
    },
    {
      id: U(965),
      at: "2026-11-01T10:00:00.000Z",
      undone: false,
      writes: [{ target: { actorId: GHOST, field: "secret" }, kind: "set", before: null, after: 1 }],
    },
    // A spawn (house decision #238): the line stands on its own, its creatures' writes already left out by the api.
    {
      id: U(966),
      at: "2026-11-01T09:59:00.000Z",
      undone: false,
      spawn: { name: "Sample Goblin", count: 2 },
      writes: [],
    },
  ],
  // SHOW TO TABLE (house decision #139): a shown entry for everyone; the snapshots below show a listed one and a hidden one.
  spotlight: { entryId: U(501), audience: [] as string[], at: "2026-11-01T10:05:00.000Z" },
};

const entry = (
  id: string,
  visibility: string,
  audienceMode: string,
  audience: string[],
  over: Record<string, unknown> = {},
) => ({
  id,
  kind: "handout",
  title: id,
  body: "text",
  gmNotes: "notes",
  visibility,
  audienceMode,
  audience,
  status: null,
  parentId: null,
  position: 0,
  links: [] as string[],
  plannedTests: [] as string[],
  imageId: null as string | null,
  imageRevealed: false,
  // When it reached the party or a reader (house decision #86): it travels with the entry, to whoever reads it.
  revealedAt: visibility === "gm" ? null : "2026-11-01T10:00:00.000Z",
  fields: {} as Record<string, unknown>,
  // A handout's layout and header (house decision #72); null on every other kind.
  layout: (over.kind ?? "handout") === "handout" ? "tablet" : null,
  header: (over.kind ?? "handout") === "handout" ? "Read aloud" : null,
  prep: null as unknown,
  source: null as unknown,
  followsId: null as string | null,
  ...over,
});

const CODEX = {
  entries: [
    entry(U(500), "gm", "all", []),
    // Made from a pack entry (house decision #97): where it came from reaches the codex and secrets sides only.
    entry(U(501), "party", "all", [], { source: { entity: "site", key: "old-mill", cite: "Sample p.60" } }),
    entry(U(502), "public", "listed", [PC1, PC2], { layout: "transcript", header: "" }),
    entry(U(503), "party", "listed", [PC2], { layout: "proclamation" }),
    entry(U(504), "gm", "listed", [PC1]),
    // A hidden adventure with a shown scene, a shown adventure, and a quest: a link or a parent to a hidden entry must
    // not reach a seat that can't see it, and planned Tests never reach one without the GM side.
    entry(U(505), "gm", "all", [], { kind: "adventure" }),
    entry(U(506), "party", "all", [], { kind: "adventure", position: 1 }),
    entry(U(507), "party", "all", [], {
      kind: "scene",
      parentId: U(505),
      links: [U(500), U(501), U(502), U(504)],
      plannedTests: ["check", "gone"],
      // Prepared lines and the active status reach the codex and secrets sides only (house decision #73).
      status: "active",
      prep: {
        roster: [{ id: "r", pack: "sample", key: "ember-wisp", count: 2, visibility: "hidden", temporary: true }],
        tests: [],
        pools: [{ id: "p", pool: "menace", amount: 2, text: "" }],
        exits: [{ id: "x", label: "On", sceneId: U(508) }],
        reveals: [{ id: "v", entryId: U(500) }],
      },
    }),
    // Mentions in a body: a hidden entry's title never reaches a seat that can't see it, nor does a deleted id's.
    entry(U(508), "party", "all", [], {
      kind: "scene",
      status: "planned",
      parentId: U(506),
      position: 1,
      links: [U(501)],
      body: `see @[Hidden one](${U(500)}), @[Shown](${U(501)}) and @[Gone](${U(999)})`,
    }),
    entry(U(509), "party", "all", [], { kind: "quest", status: "done" }),
    // A tree of places with its middle hidden (house decision #69): below it, a seat that can't read it gets a root.
    entry(U(510), "party", "all", [], { kind: "location" }),
    entry(U(511), "gm", "all", [], { kind: "location", parentId: U(510) }),
    entry(U(512), "party", "all", [], { kind: "location", parentId: U(511) }),
    entry(U(513), "party", "listed", [PC1], { kind: "location", parentId: U(512), position: 1 }),
    // Pictures (house decision #70): held back, shown, shown on a hidden entry, shown to a listed reader.
    entry(U(520), "party", "all", [], { kind: "npc", imageId: U(700) }),
    entry(U(521), "party", "all", [], { kind: "location", imageId: U(701), imageRevealed: true }),
    entry(U(522), "gm", "all", [], { kind: "npc", imageId: U(702), imageRevealed: true }),
    entry(U(523), "party", "listed", [PC1], { imageId: U(703), imageRevealed: true }),
    entry(U(524), "party", "all", [], { imageRevealed: true }),
    // Declared fields (house decision #71): a `gm` one reaches only the side that reads GM notes; one the ruleset does
    // not declare for the kind, or that no longer fits, reaches nobody.
    entry(U(530), "party", "all", [], {
      kind: "npc",
      fields: { mood: "cold", disposition: -2, patron: "ember-wisp", gone: "x", standing: "ally", home: U(510) },
    }),
    entry(U(531), "gm", "all", [], { kind: "npc", fields: { mood: "sulky", disposition: 9, patron: "" } }),
    entry(U(532), "party", "listed", [PC1], { kind: "faction", fields: { standing: "rival", seat: U(510) } }),
    // Links between entries (house decision #76): a party link to a hidden place, to a place only one reader reads, to
    // an entry deleted, and to an entry of another kind; only a link to an entry the seat receives reaches it.
    entry(U(533), "party", "all", [], { kind: "npc", fields: { home: U(511), mood: "warm" } }),
    entry(U(534), "party", "all", [], { kind: "npc", fields: { home: U(513) } }),
    entry(U(535), "party", "all", [], { kind: "npc", fields: { home: U(999) } }),
    entry(U(536), "gm", "all", [], { kind: "npc", fields: { home: U(532) } }),
    entry(U(537), "gm", "all", [], { kind: "faction", fields: { seat: U(511) } }),
    // Tags and rows (house decision #89): a party place's gm dangers and a faction's gm marks reach only the side that
    // reads GM notes; a quest's party road log reaches whoever reads the quest; a stored row keeps what still fits.
    entry(U(538), "party", "all", [], {
      kind: "location",
      fields: {
        dangers: [
          {
            id: "d1",
            from: { entity: "creature", key: "ember-wisp", cite: "Sample p.40" },
            values: {
              name: "Ember Wisp",
              threat: 1,
              strength: "fierce",
              check: { testId: "check", inputs: { dc: 12 } },
            },
          },
          { id: "d2", values: { name: "Loose stones", threat: 99, gone: "x", effect: "Slide" } },
          { id: "d1", values: {} },
        ],
      },
    }),
    entry(U(539), "party", "all", [], {
      kind: "faction",
      fields: { standing: "ally", marks: ["Outsider", "Reedfolk"], seat: U(510) },
    }),
    entry(U(540), "party", "all", [], {
      kind: "quest",
      fields: {
        log: [
          { id: "l1", values: { day: "Day 1", what: "Crossed the ford" } },
          { id: "l2", values: { when: "x" } },
        ],
      },
    }),
    entry(U(541), "gm", "all", [], { kind: "quest", fields: { log: [{ id: "l1", values: { day: "Day 9" } }] } }),
    entry(U(542), "party", "all", [], { kind: "faction", fields: { marks: ["a", "a"] } }),
    // Followers (house decision #229): a sealed person given to a character reaches every seat, cut as a revealed one
    // is (its party fields, no notes, source, hidden parent or picture held back, readers only the seat's own); a sealed
    // one given to nobody reaches only the codex side.
    entry(U(543), "gm", "listed", [PC2], {
      kind: "npc",
      parentId: U(505),
      fields: { mood: "cold", disposition: 1, patron: "ember-wisp" },
      imageId: U(704),
      source: { entity: "creature", key: "ember-wisp", cite: "Sample p.40" },
      followsId: PC1,
    }),
    entry(U(544), "gm", "all", [], { kind: "npc", fields: { mood: "wary" } }),
    // A shown place that holds a shown and a hidden entry and prepared lines (house decision #248): who and what is there
    // reaches the codex and secrets sides only, the shown one included.
    entry(U(545), "party", "all", [], {
      kind: "location",
      links: [U(500), U(501)],
      prep: {
        roster: [],
        tests: [],
        pools: [],
        exits: [{ id: "x", label: "Out", sceneId: U(546) }],
        reveals: [{ id: "v", entryId: U(501) }],
        picks: [],
      },
    }),
    entry(U(546), "gm", "all", [], { kind: "location" }),
  ],
  recaps: [
    {
      sessionId: U(600),
      number: 2,
      title: "The bridge",
      endedAt: "2026-02-01T10:00:00.000Z",
      recap: `They crossed with @[Hidden one](${U(500)}) and @[Shown](${U(501)}).`,
    },
    { sessionId: U(601), number: 1, title: "", endedAt: "2026-01-01T10:00:00.000Z", recap: "They met." },
  ],
  latestBegin: { id: U(610), sceneId: U(540), locationId: U(546), revealed: [U(541)] },
  // The shown place, a sealed one, the shown one again, then more sealed stops than a trail holds (house decision #248).
  arrival: { id: U(611), locationId: U(546), revealed: [U(501)] },
  trail: [U(545), U(546), U(545), ...Array.from({ length: 31 }, (_, i) => U(i % 2 ? 500 : 546))],
};

const DRAFTS = { player1: { actorId: PC1, answers: { name: "One" } }, owner: { actorId: PC2, answers: {} } };

const member = (role: "gm" | "cogm" | "player", scopes: string[], characterIds: string[]): Seat =>
  ({ kind: "member", role, scopes, characterIds }) as Seat;
const SEATS: { name: string; userId: string | null; seat: Seat }[] = [
  { name: "owner as player", userId: "owner", seat: member("player", [], []) },
  { name: "gm", userId: "gm1", seat: member("gm", [], []) },
  { name: "cogm none", userId: "c0", seat: member("cogm", [], []) },
  { name: "cogm combat", userId: "c1", seat: member("cogm", ["combat"], []) },
  { name: "cogm codex", userId: "c2", seat: member("cogm", ["codex"], []) },
  { name: "cogm secrets", userId: "c3", seat: member("cogm", ["codex.secrets"], []) },
  { name: "cogm party", userId: "c4", seat: member("cogm", ["party"], []) },
  { name: "cogm session", userId: "c5", seat: member("cogm", ["session"], []) },
  { name: "cogm combat party", userId: "c6", seat: member("cogm", ["combat", "party"], [PC2]) },
  { name: "player with characters", userId: "player1", seat: member("player", [], [PC1, PAL]) },
  { name: "player without", userId: "player2", seat: member("player", [], []) },
  { name: "guest", userId: null, seat: { kind: "token", role: "player", characterIds: [PC2] } },
  { name: "screen", userId: null, seat: { kind: "token", role: "screen", characterIds: [] } },
  { name: "admin", userId: null, seat: { kind: "admin" } },
];

const BASE_SNAPSHOTS: {
  name: string;
  state: unknown;
  codex: unknown;
  drafts: Record<string, unknown>;
  ruleset: boolean;
}[] = [
  { name: "full", state: STATE, codex: CODEX, drafts: DRAFTS, ruleset: true },
  { name: "no ruleset", state: STATE, codex: CODEX, drafts: DRAFTS, ruleset: false },
  // Shown to one of the entry's two readers: the other's seat reads the entry but gets no spotlight.
  {
    name: "spotlight listed",
    state: { ...STATE, spotlight: { ...STATE.spotlight, entryId: U(502), audience: [PC1] } },
    codex: CODEX,
    drafts: {},
    ruleset: true,
  },
  // Shown on an entry no player reads: only the codex and secrets sides get it.
  {
    name: "spotlight hidden",
    state: { ...STATE, spotlight: { ...STATE.spotlight, entryId: U(500) } },
    codex: CODEX,
    drafts: {},
    ruleset: true,
  },
  {
    name: "quiet",
    state: {
      ...STATE,
      campaign: { ...STATE.campaign, worldVersionId: null },
      session: null,
      encounter: null,
      tests: [],
      actors: [],
    },
    codex: { entries: [], recaps: [], latestBegin: null, arrival: null, trail: [] },
    drafts: {},
    ruleset: true,
  },
  {
    name: "no health track",
    state: { ...STATE, encounter: { ...STATE.encounter, health: null, currentId: CB1, firstId: CB3 } },
    codex: CODEX,
    drafts: {},
    ruleset: true,
  },
  {
    // A sides order (house decision #60) with a hidden combatant: the side ids are public and the flags travel with the
    // combatant, so a seat that may not see the hidden one is told nothing of it.
    name: "sides fight",
    state: {
      ...STATE,
      encounter: {
        ...STATE.encounter,
        currentId: CB3,
        done: [CB1],
        combatants: STATE.encounter.combatants.map((c, i) => ({
          ...c,
          side: i < 2 ? "wardens" : "raiders",
          held: i === 1,
          barred: i === 2,
          unable: i === 3,
          // House decision #91: the uses limited per round travel with the combatant, a hidden one's with it.
          ...(i % 2 === 0 ? { used: ["channel"] } : {}),
          // House decision #92: a marker goes to whoever sees the combatant.
          ...(i < 3 ? { marker: ["red", "white", "blue"][i] } : {}),
        })),
        begun: true,
        lastSide: "wardens",
        outOfTurnSide: null,
        sideUp: "raiders",
      },
    },
    codex: CODEX,
    drafts: {},
    ruleset: true,
  },
  {
    // A sides fight that has not begun, with nobody up yet.
    name: "sides fight not begun",
    state: {
      ...STATE,
      encounter: {
        ...STATE.encounter,
        currentId: null,
        done: [],
        combatants: STATE.encounter.combatants.map((c) => ({
          ...c,
          side: "wardens",
          held: false,
          barred: true,
          unable: false,
        })),
        begun: false,
        lastSide: null,
        outOfTurnSide: "wardens",
        sideUp: null,
      },
    },
    codex: CODEX,
    drafts: {},
    ruleset: true,
  },
  {
    // An ended game beside a scored, phased fight, and an open Dice pool Test whose number stays hidden.
    name: "ended game",
    state: {
      ...STATE,
      tests: [
        call(U(205), {
          dice: "d6 pool",
          advantage: false,
          pool: { die: 6, bands: [{ id: "hit", from: 4, to: 6, worth: 1 }], special: null, shift: null },
          targets: [{ actorId: PC1, modifier: 1, target: 3, pool: 5, report: null }],
          called: 1,
          reported: 0,
        }),
      ],
      encounter: {
        ...STATE.encounter,
        phaseId: "plan",
        phases: [
          { id: "plan", label: "Plan", mode: "simultaneous" },
          { id: "act", label: "Act", mode: "turns" },
        ],
        endMet: [0],
        scoring: { mode: "compete" },
      },
      games: [
        {
          encounterId: U(301),
          endedAt: "2026-11-01T11:00:00.000Z",
          endedEarly: false,
          mode: "compete",
          rows: [
            { resultId: U(600), actorId: PC1, name: "One", score: 9, tiebreaks: [2], place: 1, outcome: null },
            { resultId: U(601), actorId: null, name: "Gone", score: 4, tiebreaks: [1], place: 2, outcome: null },
          ],
        },
        {
          encounterId: U(302),
          endedAt: "2026-11-01T10:30:00.000Z",
          endedEarly: true,
          mode: "coop",
          rows: [
            { resultId: U(602), actorId: PC2, name: "Two", score: 0, tiebreaks: [], place: null, outcome: "lose" },
          ],
        },
      ],
    },
    codex: CODEX,
    drafts: {},
    ruleset: true,
  },
];

// Each snapshot once per table mode: the mode is the campaign row's, so it rides in the snapshot
// (docs/adr/0009-table-modes.md).
const MODES = ["gm", "gmless", "solo"] as const;
const SNAPSHOTS = BASE_SNAPSHOTS.flatMap((s) =>
  MODES.map((mode) => ({
    ...s,
    name: mode === "gm" ? s.name : `${s.name} (${mode})`,
    state: { ...(s.state as typeof STATE), campaign: { ...(s.state as typeof STATE).campaign, tableMode: mode } },
  })),
);

// Every seat reads every snapshot. A room not run by a GM is also read through a Ctx still holding the mode it was
// handed before the table changed: the snapshot's mode wins, so the view comes out the same.
const views = SNAPSHOTS.flatMap((snap) =>
  SEATS.flatMap(({ name, userId, seat }) =>
    (snap.state.campaign.tableMode === "gm" ? ["fresh"] : ["fresh", "stale"]).map((handed) => {
      const tableMode = handed === "fresh" ? snap.state.campaign.tableMode : "gm";
      const ctx: Ctx = { campaignId: U(100), userId, campaignOwnerId: "owner", tableMode, seat };
      const snapshot = {
        state: snap.state,
        codex: snap.codex,
        drafts: new Map(Object.entries(snap.drafts)),
      } as unknown as Snapshot;
      const v = seatView({ snapshot, compiled: snap.ruleset ? compiled : null, ctx });
      return {
        snapshot: snap.name,
        seatName: handed === "fresh" ? name : `${name} (stale ctx)`,
        ctx,
        packVisibilities: v.packVisibilities,
        state: v.state,
        codex: v.codex,
        manifest: v.manifest,
      };
    }),
  ),
);

// House decision #245: a seat that is told of the Goblin, shown in full, and is not on its GM side reads what its
// `party` option changed, and its actors name the option nowhere; neither does a manifest served without the spawn
// block (the loop below holds which seats are served it).
const optionReaders = views.filter((v) => {
  const goblin = v.state.actors.find((a) => a.id === GOB);
  // Without a pinned ruleset no value is sent at all.
  if (goblin === undefined || goblin.entity === "" || goblin.spawnOptions !== undefined) return false;
  if (goblin.fields.vigor !== 7 || goblin.derived.reach !== 14) {
    throw new Error(`${v.snapshot}, ${v.seatName}: the party option's numbers are not sent`);
  }
  const unserved = v.manifest?.spawn === undefined;
  if (/towering/i.test(JSON.stringify(unserved ? [v.state, v.manifest] : v.state))) {
    throw new Error(`${v.snapshot}, ${v.seatName}: the spawn option is named`);
  }
  return true;
});
if (!optionReaders.some((v) => v.seatName === "player without" && v.manifest?.spawn === undefined))
  throw new Error("no player was checked for #245");

// A seat off the GM side is served exactly the options its own actors took (house decision #245): the seat holding Pal
// its one, a seat holding nothing no spawn block.
const served245 = new Set<string>();
for (const v of views) {
  const { campaign, actors } = SNAPSHOTS.find((s) => s.name === v.snapshot)!.state as typeof STATE;
  const { combat, codex, secrets } = sightOf({ ...v.ctx, tableMode: campaign.tableMode as Ctx["tableMode"] });
  if (v.manifest === null || combat || codex || secrets) continue;
  const holds =
    v.ctx.seat.kind !== "admin" && v.ctx.seat.characterIds.includes(PAL) && actors.some((a) => a.id === PAL);
  const ids = v.manifest.spawn?.options?.map((o) => o.id).join() ?? "none";
  if (ids !== (holds ? "hardy" : "none")) throw new Error(`${v.snapshot}, ${v.seatName}: served the options ${ids}`);
  served245.add(ids);
}
if (served245.size !== 2) throw new Error("no holder or no other seat was checked for #245");

mkdirSync(dirname(VIEW_OUT), { recursive: true });
writeFileSync(
  VIEW_OUT,
  JSON.stringify({
    manifest: VIEW_MANIFEST,
    snapshots: Object.fromEntries(SNAPSHOTS.map((s) => [s.name, s])),
    views,
  }),
);

// ---- Every sample's manifest as each seat is served it (house decision #101) ----

// Each served manifest must compile: the generator stops on one that does not, and Go must cut the same parts.
const SERVED_FIXTURES: Record<string, RulesetInput> = {
  ...SAMPLE_RULESETS,
  ...CRAFTED_SEAT_CUTS,
  view: VIEW_MANIFEST,
  words: SAMPLE_WORDS,
  wordsVi: SAMPLE_WORDS_VI,
};
// The stored document, every language of its labels kept (issue #159), as Go's Normalized is: what the rules route cuts
// for a seat. The cut reads ids and visibility only, never a label, so it takes the document as it takes a ruleset.
const documentOf = (input: unknown) => JSON.parse(JSON.stringify(RulesetDocument.parse(input))) as Ruleset;
const servedManifests = Object.entries(SERVED_FIXTURES).flatMap(([fixture, input]) => {
  const c = compileRuleset(input);
  if (!c.ok) throw new Error(`${fixture} does not compile: ${JSON.stringify(c.problems)}`);
  return SEATS.flatMap(({ name, userId, seat }) =>
    (["gm", "gmless"] as const).map((tableMode) => {
      const ctx: Ctx = { campaignId: U(100), userId, campaignOwnerId: "owner", tableMode, seat };
      const manifest = seatManifest({ ruleset: documentOf(input), ctx });
      // A GM-only pool's label, in either language, goes with the pool: never to a seat that is not sent the pool, and
      // never to a player at a table with a GM.
      const gmWord = JSON.stringify(manifest).includes("Hiểm hoạ");
      const pool = manifest.resources.some((r) => r.id === "menace");
      if (fixture === "words" && gmWord && (!pool || (name === "player with characters" && tableMode === "gm")))
        throw new Error(`${fixture}, ${name} (${tableMode}): the GM pool's label is served`);
      if (fixture === "words" && name === "gm" && tableMode === "gm" && !gmWord)
        throw new Error("the GM is not sent the GM pool's label");
      // The spawn block is sent only to the GM side (house decision #245).
      const { combat, codex, secrets } = sightOf(ctx);
      if (manifest.spawn !== undefined && !(combat || codex || secrets))
        throw new Error(`${fixture}, ${name} (${tableMode}): the spawn block is served`);
      const served = compileRuleset(manifest);
      if (!served.ok) throw new Error(`${fixture}, ${name} (${tableMode}): ${JSON.stringify(served.problems)}`);
      return { fixture, seatName: name, ctx, manifest };
    }),
  );
});
// has() of a `gm` resource is cut from a player's copy and kept in the GM's (house decision #166).
const clockShown = (seatName: string) =>
  servedManifests
    .find((m) => m.fixture === "duelHasCut" && m.seatName === seatName && m.ctx.tableMode === "gm")
    ?.manifest.strikes?.[0]?.shows?.some((x) => x.id === "clock");
if (clockShown("player with characters") !== false || clockShown("gm") !== true)
  throw new Error("has() of a gm resource is not cut from a player's copy");
// A strike its owner sends that a player's copy does not carry as declared is refused at import (house decision #113):
// the samples (none is), and the harm sample's sweep made to read a brute's GM-only guard, or a note a hero's GM-only
// field, beside one that reads nothing hidden.
type StrikeInput = NonNullable<RulesetInput["strikes"]>[number];
const [blow, sweep] = SAMPLE_HARM.strikes! as [StrikeInput, StrikeInput];
const [heroType, ...otherTypes] = SAMPLE_HARM.entities!;
const OWNER_STRIKE_FIXTURES: Record<string, RulesetInput> = {
  ...SERVED_FIXTURES,
  sweepAtBrute: { ...SAMPLE_HARM, strikes: [blow, { ...sweep, targets: ["swarm", "brute"] }] },
  sweepNote: {
    ...SAMPLE_HARM,
    entities: [
      { ...heroType!, fields: { ...heroType!.fields, doom: { type: "int", label: "Doom", visibility: "gm" } } },
      ...otherTypes,
    ],
    strikes: [blow, { ...sweep, notes: [{ text: "Doomed", when: "doom > 0" }] }, { ...sweep, id: "shove" }],
  },
};
const ownerStrikes = Object.fromEntries(
  Object.entries(OWNER_STRIKE_FIXTURES).map(([fixture, input]) => {
    const c = compileRuleset(input);
    if (!c.ok) throw new Error(`${fixture} does not compile: ${JSON.stringify(c.problems)}`);
    return [fixture, ownerStrikeProblems(c.compiled.ruleset)];
  }),
);
if (
  ownerStrikes.sweepAtBrute?.length !== 1 ||
  ownerStrikes.sweepNote?.length !== 1 ||
  ownerStrikes.harmPanelCuts?.length !== 3
)
  throw new Error(`the crafted owner strikes are not refused: ${JSON.stringify(ownerStrikes)}`);
writeFileSync(
  SERVED_OUT,
  JSON.stringify({
    inputs: SERVED_FIXTURES,
    manifests: servedManifests,
    owner: { OWNER_STRIKE_FIXTURES, ownerStrikes },
  }),
);

// ---- Actions and book schemas ----

const ID = U(900);
const VALID: Record<string, Record<string, unknown>> = {
  "campaign.update": { name: " Room ", nextSessionAt: "2026-11-20T19:00:00+07:00", nextSessionPlace: " Here " },
  "campaign.archive": {},
  "campaign.unarchive": {},
  "campaign.delete": { name: "Room" },
  "campaign.transfer": { toUserId: "u2" },
  "campaign.transferCancel": {},
  "campaign.transferAccept": {},
  "campaign.setRuleset": { rulesetVersionId: ID },
  "campaign.unpinRuleset": {},
  "campaign.setTableMode": { mode: "gmless" },
  "campaign.setField": { fieldId: "danger", value: 3 },
  "campaign.attachPack": { packVersionId: ID },
  "campaign.detachPack": { packVersionId: ID },
  "creature.save": {
    entity: "brute",
    copyOf: { pack: "sample-foes", key: "ogre" },
    name: " Grik ",
    level: 3,
    tags: ["big"],
    body: { hide: 3, feats: ["Roar\nAll hear it"], note: null },
    parts: {
      arms: [
        { key: "own-grik.maul", name: "Maul", body: { damage: 4 } },
        { name: " Claw ", body: {} },
      ],
    },
  },
  "creature.delete": { pack: "own-x", key: "own-grik" },
  "campaign.setWorld": { worldVersionId: ID },
  "campaign.unsetWorld": {},
  "session.start": { title: " Night " },
  "session.end": { recap: "done", award: 20 },
  "character.awardXp": { actorId: ID, amount: 4, reason: "  Held the gate  " },
  "character.takeBackXp": { awardId: ID },
  "session.edit": { sessionId: ID, title: "t", recap: "r", notes: "n" },
  "session.abandon": { recap: "left open" },
  "session.delete": { sessionId: ID },
  "actor.create": { kind: "npc", name: " Keeper ", entityType: "creature" },
  "actor.build": { actorId: ID, answers: { name: "x", n: 1 } },
  "build.save": { actorId: ID, build: '{"tier":1,"archetypeId":"a"}', draft: true },
  "build.ascend": { kind: "milestone", waivePackage: true },
  "actor.spawn": { packVersionId: ID, key: "goblin", count: 3, temporary: true, visibility: "bar", name: " Wisps " },
  "draft.save": { body: { actorId: ID, answers: { a: [1, 2] } } },
  "draft.discard": {},
  "actor.rename": { id: ID, name: "New" },
  "actor.picture": { actorId: ID, imageId: ID, imageRevealed: true },
  "actor.delete": { id: ID },
  "rule.op": { primitive: "resource.capped", op: "adjust", input: { delta: -1 } },
  "field.set": { actorId: ID, field: "level", value: 3 },
  "condition.add": { actorId: ID, condition: "dazed", source: "x", expiresAfter: 2 },
  "condition.remove": { actorId: ID, condition: "dazed" },
  "actor.rest": { event: "longRest", actorId: ID },
  "event.undo": { actionId: ID },
  "event.redo": { actionId: ID },
  "event.turnBack": {},
  "encounter.start": {},
  "encounter.end": {},
  "encounter.add": { actorIds: [ID], side: "foe", visibility: "hidden" },
  "encounter.remove": { combatantId: ID },
  "encounter.setInitiative": { combatantId: ID, score: 12 },
  "encounter.move": { combatantId: ID, direction: "up" },
  "encounter.setVisibility": { combatantId: ID, visibility: "full" },
  "encounter.keep": { combatantId: ID, keep: true },
  "encounter.mark": { combatantId: ID, marker: "amber" },
  "encounter.setController": { combatantId: ID, actorId: ID },
  "turn.next": {},
  "turn.prev": {},
  "turn.first": { combatantId: ID },
  "phase.done": { actorId: ID },
  "game.end": {},
  "result.set": { resultId: ID, score: -5 },
  "test.call": { testId: "check", actorIds: [ID], inputs: { dc: 15, ability: "dex", flag: true }, hideTarget: true },
  "test.report": { callId: ID, actorId: ID, advantage: "advantage", roll: { faces: [12, 4] } },
  "test.close": { callId: ID, reveal: true },
  "test.applyOffer": { callId: ID, actorId: ID, offerId: "shaken" },
  "invite.create": { mode: "character", role: "cogm", actorId: ID, allowGuests: false, hours: 24 },
  "invite.revoke": { id: ID },
  "member.remove": { userId: "u2" },
  "member.appoint": { userId: "u2", role: "cogm", scopes: ["combat", "codex.secrets"] },
  "member.seat": { userId: "u2" },
  "seat.leave": {},
  "token.issue": { actorId: ID },
  "token.revoke": { actorId: ID },
  "screen.issue": {},
  "screen.revoke": {},
  "codex.save": {
    id: ID,
    kind: "npc",
    title: " T ",
    body: "b",
    gmNotes: "g",
    status: "failed",
    plannedTests: ["check", "x".repeat(100)],
    imageId: ID,
    fields: { mood: "cold", disposition: -2, patron: null, flag: true },
    layout: "proclamation",
    header: " Notice ",
    prep: { exits: [{ id: "e", label: " On ", sceneId: ID }] },
    source: { entity: "site", key: "old-mill", cite: "Sample p.60" },
    linkFrom: ID,
  },
  "codex.fromPack": { kind: "location", entity: "site", key: "old-mill", parentId: ID },
  "codex.generate": {
    generatorId: "warren",
    values: {
      rooms: { value: 2 },
      origin: { rows: ["built", "monks"] },
      keeper: { key: "rat" },
      name: { value: " N " },
    },
    each: [{ chamber: { rows: ["pit"] } }],
    parentId: ID,
  },
  "codex.move": { id: ID, parentId: null, position: 2 },
  "codex.link": { id: ID, targetId: ID },
  "codex.unlink": { id: ID, targetId: ID },
  "codex.follow": { id: ID, actorId: ID },
  "codex.unfollow": { id: ID },
  "scene.begin": { sceneId: ID, locationId: ID, show: true },
  "scene.undoBegin": { beginId: ID },
  "area.enter": { locationId: ID, show: true },
  "area.make": { title: " The mill ", parentId: ID, show: false },
  "area.undoEnter": { visitId: ID },
  "codex.reveal": { id: ID, visibility: "party", audienceMode: "listed", audience: [ID], imageRevealed: true },
  "codex.delete": { id: ID, withScenes: true },
  "spotlight.show": { entryId: ID, audience: [ID] },
  "spotlight.clear": {},
  "clock.create": { name: " Ritual ", segments: 6, visibility: "party", entryId: ID },
  "clock.tick": { id: ID, delta: -3 },
  "clock.update": { id: ID, name: " Cult ", segments: 8, visibility: "gm", entryId: ID },
  "clock.delete": { id: ID },
  "request.send": { actorId: ID, resourceId: "luck", amount: 3, note: " please " },
  "spend.do": { spendId: "rally", actorId: ID, inputs: { dice: 2 } },
  "request.cancel": { id: ID },
  "request.approve": { id: ID },
  "request.deny": { id: ID, reason: " not now " },
  "campaign.setSafety": { lines: [" Line one ", "Line two"], veils: [], xCard: false },
  "safety.suggest": { kind: "veil", text: " Veil one " },
  "safety.xcard": {},
  "table.roll": { tableId: "season", result: 4, actorId: ID, inputs: { on: true, n: 2 } },
  "table.apply": { tableId: "blow", result: 44, actorId: ID, inputs: { past: true, press: 1 } },
  "strike.apply": {
    strikeId: "blow",
    attackerId: ID,
    means: { source: 0, ref: "maul" },
    targetId: ID,
    inputs: { aim: true, far: 2 },
    total: 7,
  },
  "held.remove": { actorId: ID, held: "mark", entry: "third-eye" },
  "item.give": { entryId: ID, actorId: ID },
  "item.take": { entryId: ID },
  "item.add": { actorId: ID, kind: "stores", name: " Odd Shot ", quantity: 3 },
  "item.edit": { itemId: ID, rev: 2, note: "worn", remove: false },
  "item.fit": { itemId: ID, to: null },
  "item.adjust": { itemId: ID, by: -1 },
  "table.deal": { tableId: "role", actorIds: [ID] },
  "table.reshuffle": { tableId: "role" },
  "whisper.send": { to: [ID], text: " Psst " },
  "whisper.reply": { whisperId: ID, actorId: ID, text: " Yes " },
  "whisper.read": { whisperId: ID, actorId: ID },
  "whisper.delete": { id: ID },
};

const LONG_KEYS = new Set(["recap", "notes", "body", "gmNotes", "value"]);
const lengths = (key: string) => [
  0,
  1,
  ...[20, 40, 60, 64, 80, 100, 120, 200, 1000].flatMap((n) => [n, n + 1]),
  ...(LONG_KEYS.has(key) ? [10_000, 10_001, 20_000, 20_001] : []),
];
const NUMBERS = [
  -2147483649, -1000001, -1001, -1, 0, 1, 1.5, 12, 20, 21, 50, 720, 721, 1000, 1001, 5001, 2147483648, 1e300,
];
const JUNK: unknown[] = [null, true, 0, "", "not-a-uuid", [], {}, ["x"], { k: 1 }];

const mutations = (key: string, sample: unknown): unknown[] => {
  const out: unknown[] = [...JUNK];
  if (typeof sample === "string") out.push(...lengths(key).map((n) => "x".repeat(n)), " ", ID.toUpperCase());
  if (typeof sample === "number") out.push(...NUMBERS);
  if (Array.isArray(sample)) {
    out.push(
      Array.from({ length: 51 }, () => sample[0]),
      Array.from({ length: 6 }, () => sample[0]),
      [1],
      [null],
    );
  }
  if (sample !== null && typeof sample === "object" && !Array.isArray(sample)) {
    out.push({ ["k".repeat(121)]: 1 }, { ["k".repeat(64)]: "x".repeat(101) }, { k: [1, "a", true, null] });
  }
  return out;
};

const ACTION_SCHEMAS: Record<string, z.ZodType> = { Action, BookPage, BookServing, BookAck };
const actions: unknown[] = [];
const record = (schema: string, input: unknown) => {
  const r = (ACTION_SCHEMAS[schema] as z.ZodType).safeParse(input);
  actions.push({ schema, input, ok: r.success, ...(r.success ? { output: r.data } : {}) });
};

for (const [type, sample] of Object.entries(VALID)) {
  record("Action", { type, ...sample });
  record("Action", { type });
  record("Action", { type, ...sample, extra: 1 });
  for (const [key, value] of Object.entries(sample)) {
    const { [key]: _gone, ...rest } = sample;
    record("Action", { type, ...rest });
    for (const m of mutations(key, value)) record("Action", { type, ...sample, [key]: m });
  }
}
for (const junk of [null, 1, "x", [], {}, { type: "nope" }, { type: 1 }]) record("Action", junk);
// creature.save (house decision #241): a pack and a key come together, and never with copyOf; a part's own shape.
for (const over of [
  { pack: "own-x", key: "own-grik" },
  { pack: "own-x" },
  { key: "own-grik" },
  { copyOf: { pack: "a", key: "b" } },
  { copyOf: { pack: "a", key: "b" }, pack: "own-x", key: "own-grik" },
  { copyOf: { pack: "a" } },
  { name: "n".repeat(121) },
  { level: 101 },
  { tags: Array.from({ length: 21 }, () => "t") },
  { tags: ["t".repeat(41)] },
  { body: { hide: 1.5 } },
  { body: { hide: ["a", 1] } },
  { body: { hide: { a: 1 } } },
  { body: { "": 1 } },
  { body: { ["f".repeat(121)]: 1 } },
  { parts: { arms: Array.from({ length: 50 }, () => ({ name: "A", body: {} })) } },
  { parts: { arms: Array.from({ length: 51 }, () => ({ name: "A", body: {} })) } },
  { parts: { arms: [{ name: " ", body: {} }] } },
  { parts: { arms: [{ name: "A" }] } },
  { parts: { arms: [{ key: "", name: "A", body: {} }] } },
]) {
  record("Action", { type: "creature.save", entity: "brute", name: "Grik", body: {}, ...over });
}
// The lines and veils stop at 30 items of 1 to 80 characters.
for (const n of [29, 30, 31]) {
  record("Action", { type: "campaign.setSafety", lines: Array.from({ length: n }, () => "a"), veils: [], xCard: true });
}
for (const text of ["", " ", "a".repeat(80), "a".repeat(81), ` ${"a".repeat(80)} `]) {
  record("Action", { type: "safety.suggest", kind: "line", text });
  record("Action", { type: "campaign.setSafety", lines: [text], veils: [text], xCard: true });
}
record("Action", { type: "safety.suggest", kind: "other", text: "a" });
// A whisper is 1 to 500 characters to 1 to 30 characters, each once; a reply 1 to 200 (house decision #93).
for (const n of [499, 500, 501]) record("Action", { type: "whisper.send", to: [ID], text: ` ${"w".repeat(n)} ` });
for (const n of [199, 200, 201]) {
  record("Action", { type: "whisper.reply", whisperId: ID, actorId: ID, text: ` ${"r".repeat(n)} ` });
}
for (const n of [29, 30, 31]) {
  record("Action", { type: "whisper.send", to: Array.from({ length: n }, (_, i) => U(2000 + i)), text: "a" });
}
record("Action", { type: "whisper.send", to: [ID, ID], text: "a" });
// An entry's declared fields (house decision #71): at most 20 keys of 1 to 64 characters, each a field value or null.
for (const fields of [
  Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`f${i}`, i])),
  Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`f${i}`, i])),
  { "": 1 },
  { ["x".repeat(64)]: 1 },
  { ["x".repeat(65)]: 1 },
  { a: 1.5 },
  { a: 2 ** 31 },
  { a: "x".repeat(10_001) },
  { a: ["x"] },
  { a: { b: 1 } },
  // A rows field's rows (house decision #89): objects, at most 30; their shape is the declaration's to check.
  { a: [{ id: "r", values: { n: 1 } }] },
  { a: [{}] },
  { a: Array.from({ length: 30 }, () => ({})) },
  { a: Array.from({ length: 31 }, () => ({})) },
  { a: [{ id: "r" }, "x"] },
  { a: [[1]] },
  [],
  "x",
]) {
  record("Action", { type: "codex.save", kind: "npc", fields });
}
// Every handout layout the platform draws, and one it does not (house decision #72).
for (const layout of [...HandoutLayout.options, "scroll", "PLAIN"]) {
  record("Action", { type: "codex.save", kind: "handout", title: "H", layout });
}
// A reported Test's report carries an outcome id and no dice (house decision #41).
const reportBase = { type: "test.report", callId: ID, actorId: ID };
for (const extra of [
  { outcome: "clean" },
  { outcome: "" },
  { outcome: "x".repeat(64) },
  { outcome: "x".repeat(65) },
  { outcome: 1 },
  { outcome: "clean", roll: { faces: [1] } },
  { outcome: "clean", advantage: "none" },
  { roll: { faces: [1] } },
  { roll: { faces: [1] }, advantage: "advantage" },
  {},
  // Choices made while reporting (house decision #170): a switch or a whole number from 0 to 20 at the boundary.
  { roll: { faces: [1] }, choices: { wrath: 1, brace: true } },
  { outcome: "clean", choices: {} },
  { roll: { faces: [1] }, choices: { wrath: 21 } },
  { roll: { faces: [1] }, choices: { wrath: -1 } },
  { roll: { faces: [1] }, choices: { wrath: 1.5 } },
  { roll: { faces: [1] }, choices: { wrath: "1" } },
  { roll: { faces: [1] }, choices: [true] },
  { roll: { faces: [1] }, choices: { ["x".repeat(65)]: true } },
]) {
  record("Action", { ...reportBase, ...extra });
}
// A scene's prepared lines (house decision #73): every kind, every limit, the size cap, an unknown kind, null.
const LINES: Record<string, Record<string, unknown>> = {
  roster: { id: "r", pack: "sample", key: "ember-wisp", count: 3, mob: 12, visibility: "bar", temporary: false },
  tests: {
    id: "t",
    testId: "check",
    inputs: { dc: 12, ability: "dex", flag: true },
    takers: "listed",
    actorIds: [ID],
    hideTarget: true,
    outcomes: [{ label: "Pass", text: "It opens." }],
  },
  pools: { id: "p", pool: "menace", amount: -3, text: "Spend" },
  exits: { id: "e", label: "Down", sceneId: ID },
  reveals: { id: "v", entryId: ID },
  picks: { id: "k", entryId: ID, field: "dangers", rows: [{ rowId: "a", on: true }, { rowId: "b" }] },
};
const prepSave = (prep: unknown) => record("Action", { type: "codex.save", id: ID, kind: "scene", prep });
for (const prep of [null, {}, { roster: [] }, { hazards: [] }, { roster: [], extra: 1 }, [], "x", 1]) prepSave(prep);
for (const [kind, sample] of Object.entries(LINES)) {
  prepSave({ [kind]: [sample] });
  prepSave({ [kind]: [{ id: "only" }] });
  prepSave({ [kind]: [{ ...sample, label: "l".repeat(80), note: "n".repeat(500) }] });
  prepSave({ [kind]: [{ ...sample, label: "l".repeat(81) }] });
  prepSave({ [kind]: [{ ...sample, note: "n".repeat(501) }] });
  prepSave({ [kind]: [{ ...sample, unknown: 1 }] });
  for (const n of [40, 41]) prepSave({ [kind]: Array.from({ length: n }, (_, i) => ({ ...sample, id: `l${i}` })) });
  prepSave({ [kind]: [sample, sample] }); // two lines, one id
  for (const [key, value] of Object.entries(sample)) {
    const { [key]: _gone, ...rest } = sample;
    prepSave({ [kind]: [rest] });
    for (const m of mutations(key, value)) prepSave({ [kind]: [{ ...sample, [key]: m }] });
  }
}
for (const count of [0, 1, 50, 51]) prepSave({ roster: [{ ...LINES.roster, count }] });
// A Test line's taker picked when it is sent (house decision #75).
for (const takers of ["party", "listed", "pick", "each", ""]) prepSave({ tests: [{ ...LINES.tests, takers }] });
// actor.spawn (house decision #75): up to 50, every view and hidden when none is said, a name of 1 to 80 trimmed.
const spawn = { type: "actor.spawn", packVersionId: ID, key: "goblin" };
for (const count of [1, 20, 21, 49, 50, 51]) record("Action", { ...spawn, count });
for (const visibility of ["hidden", "bar", "full", "stats", undefined])
  record("Action", { ...spawn, count: 1, visibility });
for (const name of ["", " ", " a ", "x".repeat(80), "x".repeat(81), ` ${"x".repeat(80)} `])
  record("Action", { ...spawn, count: 1, name });
for (const mob of [1, 2, 500, 501]) prepSave({ roster: [{ ...LINES.roster, mob }] });
// House decision #228: the side a spawn joins a running fight on, as encounter.add's.
for (const side of ["wardens", "party", "", "x".repeat(64), "x".repeat(65), 3, undefined])
  record("Action", { ...spawn, count: 1, side });
// House decision #230: who runs an ally, named on a spawn, on encounter.add, or set (null for the GM).
for (const controllerId of [ID, null, "", "not-a-uuid", 3, undefined]) {
  record("Action", { ...spawn, count: 1, side: "party", controllerId });
  record("Action", { type: "encounter.add", actorIds: [ID], side: "party", controllerId });
  record("Action", { type: "encounter.setController", combatantId: ID, actorId: controllerId });
}
record("Action", { type: "encounter.setController", actorId: ID });
// House decision #231: a pack entry or one codex entry fielded, never both, never neither, never a part of the first.
for (const shape of [
  { fromEntry: ID, count: 1 },
  { fromEntry: ID, count: 2 },
  { fromEntry: ID, count: 1, mob: 3, name: "Pell", side: "party", marker: "red" },
  { fromEntry: "x", count: 1 },
  { fromEntry: ID, packVersionId: ID, count: 1 },
  { fromEntry: ID, key: "goblin", count: 1 },
  { fromEntry: ID, packVersionId: ID, key: "goblin", count: 1 },
  { packVersionId: ID, count: 1 },
  { key: "goblin", count: 1 },
  { count: 1 },
  { fromEntry: ID, count: 1, side: "party", controllerId: ID },
])
  record("Action", { type: "actor.spawn", ...shape });
// House decision #92: a spawn's and a roster line's options (ids, each once, at most 10) and marker; encounter.mark.
const OPTION_LISTS = [
  [],
  ["a"],
  ["a", "b"],
  ["a", "a"],
  [""],
  ["x".repeat(65)],
  Array.from({ length: 11 }, (_, i) => `o${i}`),
  "a",
];
for (const options of OPTION_LISTS) {
  record("Action", { ...spawn, count: 1, options });
  prepSave({ roster: [{ ...LINES.roster, options }] });
}
for (const marker of ["red", "amber", "green", "blue", "purple", "white", "black", "", null, undefined]) {
  record("Action", { ...spawn, count: 1, marker });
  prepSave({ roster: [{ ...LINES.roster, marker }] });
  record("Action", { type: "encounter.mark", combatantId: ID, marker });
}
for (const amount of [-1001, -1000, -1, 0, 1, 1000, 1001, 1.5]) prepSave({ pools: [{ ...LINES.pools, amount }] });
for (const n of [6, 7]) {
  const outcomes = Array.from({ length: n }, () => ({ label: "x".repeat(40), text: "y".repeat(500) }));
  prepSave({ tests: [{ ...LINES.tests, outcomes }] });
}
for (const label of ["", "x".repeat(40), "x".repeat(41)])
  prepSave({ tests: [{ ...LINES.tests, outcomes: [{ label, text: "" }] }] });
for (const label of ["", " ", " a ", "x".repeat(80), "x".repeat(81)]) prepSave({ exits: [{ ...LINES.exits, label }] });
for (const id of ["", "x".repeat(40), "x".repeat(41)]) prepSave({ reveals: [{ ...LINES.reveals, id }] });
prepSave({ roster: [{ ...LINES.roster, id: "same" }], reveals: [{ ...LINES.reveals, id: "same" }] });
// A pick line's rows (house decision #89): up to 30, each once, a switch off when it does not say.
for (const n of [30, 31]) {
  prepSave({ picks: [{ ...LINES.picks, rows: Array.from({ length: n }, (_, i) => ({ rowId: `r${i}` })) }] });
}
for (const rows of [
  [{ rowId: "a" }, { rowId: "a", on: true }],
  [{ rowId: "" }],
  [{ rowId: "x".repeat(41) }],
  [{ rowId: "a", on: "yes" }],
  [{ rowId: "a", extra: 1 }],
  [{}],
])
  prepSave({ picks: [{ ...LINES.picks, rows }] });
for (const field of ["", "x".repeat(64), "x".repeat(65)]) prepSave({ picks: [{ ...LINES.picks, field }] });
// Just under and just over 32 KB, serialized: forty pool lines of a long text, with a note that tips it.
for (const n of [370, 380, 383, 384, 385, 386, 390, 400]) {
  prepSave({ pools: Array.from({ length: 40 }, (_, i) => ({ ...LINES.pools, id: `p${i}`, text: "é".repeat(n) })) });
}
// Every status codex.save takes; the api decides which a kind may hold.
for (const status of ["open", "done", "failed", "planned", "active", "waiting", "skipped", "nope", null]) {
  record("Action", { type: "codex.save", id: ID, kind: "scene", status });
}
// A draft just under and just over 64 KB, serialized.
const pad = (n: number) => ({ type: "draft.save", body: { actorId: ID, answers: { p: "é".repeat(n) } } });
for (const n of [32_700, 32_730, 32_740, 32_760, 32_800, 40_000]) record("Action", pad(n));
// A ledger build's text just under and just over 64 KB in UTF-8 (text that is not JSON is the handler's to refuse).
for (const n of [32_767, 32_768, 32_769, 65_536])
  record("Action", { type: "build.save", actorId: ID, build: "é".repeat(n) });
for (const n of [65_535, 65_536, 65_537]) record("Action", { type: "build.save", actorId: ID, build: "x".repeat(n) });
// `draft` is a boolean, false when it is left out.
for (const draft of [false, "yes", 1, null]) record("Action", { type: "build.save", actorId: ID, build: "{}", draft });
record("Action", { type: "build.save", actorId: ID, build: "{}" });
for (const nextSessionAt of [
  "2026-11-20T19:00:00Z",
  "2026-11-20T19:00Z",
  "2026-11-20T19:00:00.123+07:00",
  "2026-02-29T00:00:00Z",
  "2024-02-29T00:00:00Z",
  "2026-11-20 19:00:00Z",
  null,
]) {
  record("Action", { type: "campaign.update", nextSessionAt });
}

for (const source of ["sample", "a-b-9", "coreRules", "-a", "A", "", "x".repeat(64), "x".repeat(65), 1, null]) {
  for (const page of [1, 0, 5000, 5001, 1.5, "1", null]) record("BookPage", { source, page });
  record("BookServing", { sources: [source] });
}
record("BookServing", { sources: [] });
record("BookServing", { sources: Array.from({ length: 101 }, () => "a") });
record("BookServing", {});
for (const error of ["no", "x".repeat(250), 1]) {
  for (const code of [undefined, "bookNoReply", "notAKey", 3]) {
    for (const params of [undefined, { a: "b", n: 2 }, { a: "x".repeat(201) }, "bad"]) {
      record("BookAck", {
        ok: false,
        error,
        ...(code === undefined ? {} : { code }),
        ...(params === undefined ? {} : { params }),
      });
    }
  }
}
record("BookAck", { ok: "maybe" });
record("BookAck", null);

mkdirSync(dirname(ACTION_OUT), { recursive: true });
writeFileSync(ACTION_OUT, JSON.stringify({ actions }));
console.log(`table vectors: ${views.length} seat views, ${actions.length} action inputs`);
