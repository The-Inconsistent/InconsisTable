import type { ConditionShape, GameKind, MarkerColor, MockDatasetMode, StatTier } from "./constants";

export type SpikeCondition = {
  id: string;
  label: string;
  shape: ConditionShape;
  tone: "danger" | "warn" | "ok" | "info";
  turnsLeft?: number;
  summary: string;
};

export type SpikeResource = {
  id: string;
  label: string;
  value: number;
  max: number;
  refill: string;
  /** "harm" counts up from 0 (0 = healthy, max = critical); "pool" counts down from max. */
  direction?: "pool" | "harm";
  /** Secondary tracks (e.g. ammo reserves) tuck below primary vitals / into Gear. */
  secondary?: boolean;
};

export type SpikeWeapon = {
  name: string;
  stats: string;
  traits: readonly string[];
};

export type SpikeFeature = {
  name: string;
  kind: "Talent" | "Ability" | "Power";
  cite?: string;
  meta?: string;
  summary?: string;
};

export type SpikeRatedRow = {
  id: string;
  label: string;
  rating: string;
  total?: string;
  derived?: boolean;
  breakdown?: readonly { source: string; delta: string }[];
  cite?: string;
};

export type SpikeStat = {
  id: string;
  label: string;
  value: string;
  tier: StatTier;
  derived?: boolean;
  breakdown?: readonly { source: string; delta: string }[];
  cite?: string;
};

export type SpikeCharacter = {
  id: string;
  name: string;
  shortName: string;
  role: string;
  initials: string;
  marker: MarkerColor;
  resources: readonly SpikeResource[];
  conditions: readonly SpikeCondition[];
  stats: readonly SpikeStat[];
  ratedRows?: readonly SpikeRatedRow[];
  weapons?: readonly SpikeWeapon[];
  features?: readonly SpikeFeature[];
  gear: readonly { name: string; tag: string; note: string }[];
};

export type SpikeCombatant = {
  id: string;
  actorId?: string;
  name: string;
  side: "ally" | "foe";
  marker: MarkerColor;
  initiative: number;
  state: "ACTING" | "READY" | "DONE" | "DOWN";
  hp: number;
  maxHp: number;
  hpLabel?: string;
  direction?: "pool" | "harm";
  ac: number;
  conditions: readonly SpikeCondition[];
  note: string;
  metrics?: readonly { label: string; value: string; band?: "ok" | "warn" | "crit" }[];
};

export type SpikeClock = {
  id: string;
  label: string;
  filled: number;
  segments: number;
};

export type SpikePool = {
  id: string;
  label: string;
  value: number;
};

export type SpikeCodexEntry = {
  id: string;
  title: string;
  kind: string;
  visibility: "Table" | "GM Only";
  parentId?: string | null;
  depth?: number;
  summary: string;
  fields: readonly { label: string; value: string }[];
};

export type SpikeSceneLink = {
  id: string;
  title: string;
  kind: string;
  visibility: "Table" | "GM Only";
  oneLiner: string;
};

export type SpikeSceneBeat = {
  id: string;
  title: string;
  text: string;
  mentionId?: string;
  mentionLabel?: string;
  triggerLabel?: string;
};

export type SpikeDataset = {
  kind: GameKind;
  isLive?: boolean;
  hasLiveEncounter?: boolean;
  campaignName: string;
  sessionLabel: string;
  round: number;
  openTest: { title: string; reported: number; called: number; targetNote: string } | null;
  spotlight: { title: string; kicker: string; body: string; clues: readonly string[] };
  recap: string;
  characters: readonly SpikeCharacter[];
  combatants: readonly SpikeCombatant[];
  conditionCatalog: readonly SpikeCondition[];
  clocks: readonly SpikeClock[];
  pools: readonly SpikePool[];
  codex: readonly SpikeCodexEntry[];
  sceneTitle: string;
  sceneBeats: readonly SpikeSceneBeat[];
  sceneLinks?: readonly SpikeSceneLink[];
  requests: readonly { id: string; actor: string; text: string }[];
};

export const RPG_CONDITIONS: Record<string, SpikeCondition> = {
  bleeding: {
    id: "bleeding",
    label: "Bleeding",
    shape: "triangle",
    tone: "danger",
    turnsLeft: 2,
    summary: "Lose 3 Health at the start of your turn until bound.",
  },
  hasted: {
    id: "hasted",
    label: "Hasted",
    shape: "diamond",
    tone: "ok",
    turnsLeft: 1,
    summary: "Gain one extra quick action this round; +2 Evasion.",
  },
  marked: {
    id: "marked",
    label: "Marked",
    shape: "circle",
    tone: "warn",
    turnsLeft: 3,
    summary: "The Bell Warden has advantage on strikes against you.",
  },
  warded: {
    id: "warded",
    label: "Warded",
    shape: "shield",
    tone: "info",
    summary: "Absorb the next 4 arcane harm, then clear this ward.",
  },
  pinned: {
    id: "pinned",
    label: "Pinned",
    shape: "hex",
    tone: "danger",
    turnsLeft: 1,
    summary: "Speed is 0 until you break free with a Might test.",
  },
};

export const SPIKE_DATASETS: Record<MockDatasetMode, SpikeDataset> = {
  rpg: {
    kind: "rpg",
    campaignName: "The Sunken Reliquary",
    sessionLabel: "Session 14",
    round: 3,
    openTest: {
      title: "Wits — Resist the Bell Toll",
      reported: 2,
      called: 4,
      targetNote: "Difficulty 14 · On fail, gain Shaken (1 round)",
    },
    spotlight: {
      title: "Torn Ledger of the Third Bell",
      kicker: "REVEALED HANDOUT · ROOM ARCHIVE",
      body: "The flooded crypt was sealed during the fourth tide. Whoever rings the bronze clapper wakes the cistern watch.",
      clues: ["Seal breaks on 6th chime", "North sluice gate holds dry footing", "Warden reacts to iron light"],
    },
    recap:
      "The party crossed the drowned nave, bargained two lanterns to the Ferryman, and woke the Bell Warden guarding the reliquary vault.",
    conditionCatalog: Object.values(RPG_CONDITIONS),
    characters: [
      {
        id: "pc-kaelen",
        name: "Kaelen Voss",
        shortName: "Kaelen",
        role: "Lantern-Bearer · Rank 4",
        initials: "KV",
        marker: "blue",
        resources: [
          { id: "hp", label: "Health", value: 28, max: 42, refill: "Long rest" },
          { id: "resolve", label: "Resolve", value: 4, max: 6, refill: "Short rest" },
          { id: "wards", label: "Wards", value: 2, max: 3, refill: "Dawn" },
        ],
        conditions: [RPG_CONDITIONS.bleeding!, RPG_CONDITIONS.hasted!, RPG_CONDITIONS.marked!, RPG_CONDITIONS.warded!],
        stats: [
          {
            id: "guard",
            label: "Guard",
            value: "16",
            tier: "anchor",
            derived: true,
            cite: "Core p.84",
            breakdown: [
              { source: "Base Defense", delta: "10" },
              { source: "Agility", delta: "+2" },
              { source: "Brigandine Coat", delta: "+2" },
              { source: "Hasted", delta: "+2" },
            ],
          },
          {
            id: "evasion",
            label: "Evasion",
            value: "14",
            tier: "anchor",
            derived: true,
            cite: "Core p.85",
            breakdown: [
              { source: "Base", delta: "10" },
              { source: "Agility", delta: "+2" },
              { source: "Hasted", delta: "+2" },
            ],
          },
          {
            id: "speed",
            label: "Speed",
            value: "6 sq",
            tier: "anchor",
            derived: true,
            breakdown: [
              { source: "Ancestry", delta: "5 sq" },
              { source: "Light Load", delta: "+1 sq" },
            ],
          },
          {
            id: "init",
            label: "Initiative",
            value: "+5",
            tier: "anchor",
            derived: true,
            breakdown: [
              { source: "Wits", delta: "+3" },
              { source: "Alert Trait", delta: "+2" },
            ],
          },
          { id: "might", label: "Might", value: "+3", tier: "modifier" },
          { id: "agility", label: "Agility", value: "+2", tier: "modifier" },
          { id: "wits", label: "Wits", value: "+3", tier: "modifier" },
          { id: "grit", label: "Grit", value: "+4", tier: "modifier" },
          { id: "presence", label: "Presence", value: "+1", tier: "modifier" },
          { id: "lore", label: "Lore", value: "+2", tier: "modifier" },
          {
            id: "armor",
            label: "Soak",
            value: "3",
            tier: "meta",
            derived: true,
            breakdown: [{ source: "Brigandine", delta: "3" }],
          },
          { id: "carry", label: "Load", value: "7 / 12", tier: "meta" },
          { id: "ancestry", label: "Origin", value: "Fen-Born", tier: "meta" },
        ],
        gear: [
          { name: "Silvered Halberd", tag: "Equipped", note: "Reach 2 · 1d10+3 piercing" },
          { name: "Storm Lantern", tag: "Belt", note: "4 hours oil · reveals damp wards" },
          { name: "Chalk & Salt Kit", tag: "Pack", note: "3 uses left" },
          { name: "Iron Reliquary Key", tag: "Quest", note: "Cold to the touch near bells" },
        ],
      },
      {
        id: "pc-mira",
        name: "Mira of the Bell",
        shortName: "Mira",
        role: "Cantor · Rank 4",
        initials: "MB",
        marker: "purple",
        resources: [
          { id: "hp", label: "Health", value: 24, max: 30, refill: "Long rest" },
          { id: "focus", label: "Focus", value: 5, max: 7, refill: "Short rest" },
        ],
        conditions: [RPG_CONDITIONS.warded!],
        stats: [
          {
            id: "guard",
            label: "Guard",
            value: "13",
            tier: "anchor",
            derived: true,
            breakdown: [
              { source: "Base", delta: "10" },
              { source: "Mantle", delta: "+3" },
            ],
          },
          { id: "speed", label: "Speed", value: "5 sq", tier: "anchor" },
          { id: "wits", label: "Wits", value: "+4", tier: "modifier" },
          { id: "presence", label: "Presence", value: "+4", tier: "modifier" },
          { id: "lore", label: "Lore", value: "+5", tier: "modifier" },
          { id: "might", label: "Might", value: "+0", tier: "modifier" },
          { id: "agility", label: "Agility", value: "+1", tier: "modifier" },
        ],
        gear: [
          { name: "Tuning Fork Staff", tag: "Equipped", note: "Disrupts resonant shields" },
          { name: "Wax Earplugs", tag: "Belt", note: "+3 vs sonic tests" },
        ],
      },
      {
        id: "pc-soot",
        name: "Soot (Hound)",
        shortName: "Soot",
        role: "Companion",
        initials: "SH",
        marker: "green",
        resources: [{ id: "hp", label: "Health", value: 11, max: 16, refill: "Short rest" }],
        conditions: [],
        stats: [
          {
            id: "guard",
            label: "Guard",
            value: "13",
            tier: "anchor",
            derived: true,
            breakdown: [{ source: "Nimble", delta: "13" }],
          },
          { id: "speed", label: "Speed", value: "8 sq", tier: "anchor" },
          { id: "bite", label: "Bite", value: "+4", tier: "modifier" },
          { id: "scent", label: "Track", value: "+6", tier: "modifier" },
        ],
        gear: [{ name: "Brass Collar", tag: "Worn", note: "+1 Guard" }],
      },
    ],
    combatants: [
      {
        id: "c-kaelen",
        name: "Kaelen Voss",
        side: "ally",
        marker: "blue",
        initiative: 19,
        state: "ACTING",
        hp: 28,
        maxHp: 42,
        ac: 16,
        conditions: [RPG_CONDITIONS.bleeding!, RPG_CONDITIONS.hasted!],
        note: "Holding north bridge choke; lantern lit.",
      },
      {
        id: "c-warden",
        name: "Bell Warden",
        side: "foe",
        marker: "red",
        initiative: 17,
        state: "READY",
        hp: 54,
        maxHp: 78,
        ac: 15,
        conditions: [RPG_CONDITIONS.marked!],
        note: "Recharges Bell Toll on 5–6. Vulnerable to dry lightning.",
      },
      {
        id: "c-mira",
        name: "Mira of the Bell",
        side: "ally",
        marker: "purple",
        initiative: 15,
        state: "READY",
        hp: 24,
        maxHp: 30,
        ac: 13,
        conditions: [RPG_CONDITIONS.warded!],
        note: "Concentrating on Resonance Dampener.",
      },
      {
        id: "c-thrall-1",
        name: "Cistern Thrall #1",
        side: "foe",
        marker: "amber",
        initiative: 12,
        state: "READY",
        hp: 14,
        maxHp: 18,
        ac: 12,
        conditions: [RPG_CONDITIONS.pinned!],
        note: "Trapped near sluice valve.",
      },
      {
        id: "c-tomas",
        name: "Tomas the Scribe",
        side: "ally",
        marker: "green",
        initiative: 10,
        state: "DONE",
        hp: 19,
        maxHp: 26,
        ac: 12,
        conditions: [],
        note: "Already spent reaction to pull lever.",
      },
      {
        id: "c-thrall-2",
        name: "Cistern Thrall #2",
        side: "foe",
        marker: "white",
        initiative: 7,
        state: "DOWN",
        hp: 0,
        maxHp: 18,
        ac: 12,
        conditions: [],
        note: "Out of fight on the stairs.",
      },
    ],
    clocks: [
      { id: "clk-flood", label: "Floodwaters Rise", filled: 4, segments: 6 },
      { id: "clk-chime", label: "Sixth Bell Chime", filled: 2, segments: 4 },
      { id: "clk-watch", label: "Cistern Watch", filled: 3, segments: 8 },
    ],
    pools: [
      { id: "pool-threat", label: "Threat", value: 5 },
      { id: "pool-momentum", label: "Momentum", value: 3 },
    ],
    codex: [
      {
        id: "cx-warden",
        title: "The Bell Warden",
        kind: "Creature",
        visibility: "GM Only",
        summary: "Bronze automaton anchored to the flooded belfry chain. Strikes sweep two adjacent squares.",
        fields: [
          { label: "Guard", value: "15" },
          { label: "Health", value: "78" },
          { label: "Weakness", value: "Dry lightning / shattered clapper" },
        ],
      },
      {
        id: "cx-sluice",
        title: "North Sluice Gate",
        kind: "Location",
        visibility: "Table",
        summary: "Rusted wheel opens a dry stone catwalk above the flooded basin. Requires two actions or Might 14.",
        fields: [
          { label: "Difficulty", value: "14 Might" },
          { label: "Effect", value: "Stops Floodwaters clock for 2 rounds" },
        ],
      },
      {
        id: "cx-ferryman",
        title: "Ferryman Orlov",
        kind: "NPC",
        visibility: "Table",
        summary: "Toll-keeper of the drowned nave. Owes Kaelen one safe passage back to upper docks.",
        fields: [
          { label: "Disposition", value: "Wary ally" },
          { label: "Debt", value: "2 brass lanterns" },
        ],
      },
    ],
    sceneTitle: "Act II — The Flooded Belfry",
    sceneBeats: [
      {
        id: "b1",
        title: "Opening Chime",
        text: "At Round 3, the belfry chain groans. Call a Wits test or advance Sixth Bell Chime by 1.",
        mentionId: "cx-warden",
        mentionLabel: "@The Bell Warden",
        triggerLabel: "Tick Chime +1",
      },
      {
        id: "b2",
        title: "Dry Escape Route",
        text: "If any player reaches the wheel, open the catwalk and reveal the North Sluice Gate.",
        mentionId: "cx-sluice",
        mentionLabel: "@North Sluice Gate",
        triggerLabel: "Reveal to TV",
      },
      {
        id: "b3",
        title: "Bargain Fallout",
        text: "If Floodwaters hits 6/6, Ferryman Orlov cuts the moorings unless signaled.",
        mentionId: "cx-ferryman",
        mentionLabel: "@Ferryman Orlov",
      },
    ],
    requests: [
      { id: "rq-1", actor: "Mira of the Bell", text: "Spend 2 Focus → Dampen Bell Toll" },
      { id: "rq-2", actor: "Kaelen Voss", text: "Spend 1 Resolve → Brace Bridge" },
    ],
  },
  board: {
    kind: "board",
    campaignName: "Harbor Barons",
    sessionLabel: "Round 3 · Autumn",
    round: 3,
    openTest: {
      title: "Harbor Auction — Blind Bid",
      reported: 3,
      called: 4,
      targetNote: "Reveal once all 4 houses lock their bids",
    },
    spotlight: {
      title: "Royal Charter: East Spice Monopoly",
      kicker: "PUBLIC CONTRACT · ROUND 3",
      body: "Highest Fleet power at end of Autumn claims +4 Victory Points and first pick of Winter contracts.",
      clues: ["Tie breaks by Coin", "Expires end of Round 3"],
    },
    recap: "House Valen seized the Spice Quay last season while House Mora built two brigs.",
    conditionCatalog: [
      {
        id: "charter",
        label: "Charter Holder",
        shape: "shield",
        tone: "ok",
        summary: "Wins ties during Autumn auctions.",
      },
      {
        id: "embargo",
        label: "Embargoed",
        shape: "triangle",
        tone: "danger",
        summary: "Cannot buy from Spice Market this round.",
      },
    ],
    characters: [
      {
        id: "bg-valen",
        name: "House Valen",
        shortName: "Valen",
        role: "First Player",
        initials: "HV",
        marker: "amber",
        resources: [
          { id: "vp", label: "Victory Points", value: 14, max: 25, refill: "Target 25 VP" },
          { id: "coin", label: "Treasury", value: 9, max: 20, refill: "Income phase" },
          { id: "actions", label: "Actions", value: 2, max: 3, refill: "Each round" },
        ],
        conditions: [
          {
            id: "charter",
            label: "Charter Holder",
            shape: "shield",
            tone: "ok",
            summary: "Wins ties during Autumn auctions.",
          },
        ],
        stats: [
          {
            id: "income",
            label: "Income",
            value: "+5",
            tier: "anchor",
            derived: true,
            breakdown: [
              { source: "Base Harbor", delta: "+2" },
              { source: "Spice Quay", delta: "+3" },
            ],
          },
          { id: "fleet", label: "Fleet", value: "3", tier: "anchor" },
          { id: "contracts", label: "Contracts", value: "2", tier: "modifier" },
          { id: "seat", label: "Seat Order", value: "#1", tier: "meta" },
        ],
        gear: [
          { name: "Spice Quay", tag: "Active", note: "+3 Coin each Autumn" },
          { name: "Fast Brig", tag: "Fleet", note: "Moves 2 sea zones" },
        ],
      },
    ],
    combatants: [
      {
        id: "bg-c1",
        name: "House Valen",
        side: "ally",
        marker: "amber",
        initiative: 1,
        state: "ACTING",
        hp: 14,
        maxHp: 25,
        ac: 9,
        conditions: [],
        note: "Holds Spice Quay & First Player token.",
        metrics: [
          { label: "Coin", value: "9" },
          { label: "Income", value: "+5" },
          { label: "Fleet", value: "3" },
        ],
      },
      {
        id: "bg-c2",
        name: "House Mora",
        side: "ally",
        marker: "blue",
        initiative: 2,
        state: "READY",
        hp: 12,
        maxHp: 25,
        ac: 11,
        conditions: [],
        note: "Two fast brigs positioned on East route.",
        metrics: [
          { label: "Coin", value: "11" },
          { label: "Income", value: "+4" },
          { label: "Fleet", value: "4" },
        ],
      },
      {
        id: "bg-c3",
        name: "House Kestrel",
        side: "ally",
        marker: "green",
        initiative: 3,
        state: "READY",
        hp: 11,
        maxHp: 25,
        ac: 6,
        conditions: [],
        note: "Holding two completed timber contracts.",
        metrics: [
          { label: "Coin", value: "6" },
          { label: "Income", value: "+6" },
          { label: "Fleet", value: "2" },
        ],
      },
      {
        id: "bg-c4",
        name: "House Dorn",
        side: "ally",
        marker: "purple",
        initiative: 4,
        state: "DONE",
        hp: 9,
        maxHp: 25,
        ac: 14,
        conditions: [],
        note: "Cash-rich; likely to sweep Autumn auction.",
        metrics: [
          { label: "Coin", value: "14" },
          { label: "Income", value: "+3" },
          { label: "Fleet", value: "2" },
        ],
      },
    ],
    clocks: [{ id: "clk-season", label: "Seasons Played", filled: 3, segments: 4 }],
    pools: [
      { id: "pool-spice", label: "Spice Market", value: 4 },
      { id: "pool-timber", label: "Timber Market", value: 6 },
    ],
    codex: [
      {
        id: "cx-charter",
        title: "Autumn Charter Rules",
        kind: "Rule",
        visibility: "Table",
        summary: "Score contracts in seat order, then refill market pools from the supply.",
        fields: [{ label: "Scoring", value: "End of Round 3" }],
      },
    ],
    sceneTitle: "Autumn Phase — Trade & Auction",
    sceneBeats: [
      {
        id: "bb1",
        title: "1. Market Refill",
        text: "Replenish Spice & Timber pools, then open blind bidding.",
        mentionId: "cx-charter",
        mentionLabel: "@Autumn Charter Rules",
        triggerLabel: "Refill Market",
      },
    ],
    requests: [],
  },
};

export const LONG_LABEL_OVERRIDES = {
  campaignName: "Hầm Mộ Chuông Chìm — Chiến Dịch Mùa Đông Kéo Dài",
  turnLabel: "Lượt hành động hiện tại",
  offlineLabel: "MẤT KẾT NỐI · DỮ LIỆU ĐANG GIỮ TẠM",
  firstCondition: "Chảy máu nặng kéo dài",
  firstResource: "Sinh lực tối đa (Hồi khi nghỉ dài)",
} as const;
