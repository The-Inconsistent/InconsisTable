// The phone's bottom tabs, in order; `playerTabs.<tab>` words them. MAP joins them when a phone has a map to show (P2).
export const PLAYER_TABS = ["sheet", "fight", "notebook", "rules", "standings", "run"] as const;
export type PlayerTab = (typeof PLAYER_TABS)[number];
