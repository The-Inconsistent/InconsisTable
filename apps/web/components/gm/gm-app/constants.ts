import type { Permission } from "@inconsistable/core-schema";

// The GM app's tabs, in order; `gmTabs.<tab>` words them. `perm`: a co-GM sees a tab only when one of its scopes grants
// it (canInCampaign). AREA is the first: where the party is, the scene being played, and the tracker as its FIGHT layer (house
// decisions #106 and #248); TRACK is no tab of its own. MAP and RULES fill in from P1 on (docs/p0-plan.md); PARTY works now.
export const GM_TABS = {
  area: { perm: "codex:read" },
  prep: { perm: "codex:write" },
  codex: { perm: "codex:read" },
  party: { perm: "member:invite" },
  tests: { perm: "test:call" },
  standings: { perm: "codex:read" }, // every GM seat; listed only once the campaign has a game
  map: { perm: "codex:read" },
  rules: { perm: "codex:read" },
  // The seats that may serve books (`mayServeBooks` in the api): with a GM, those that write the codex.
  books: { perm: "codex:write" },
} as const satisfies Record<string, { perm: Permission }>;
export type GmTab = keyof typeof GM_TABS;

// ?tab=party opens a tab directly (NEW ROOM lands on PARTY to invite the table); no ?tab= opens AREA. The old
// ?tab=scene opens AREA and ?tab=track its FIGHT layer, so links made before either moved keep working.
export const TAB_PARAM = "tab";
export const FIGHT_TAB = "track";

// How many frames a checklist step's GO TO looks for its place while the tab draws (about half a second), then gives up
// (house decision #200).
export const GOTO_FRAMES = 30;
