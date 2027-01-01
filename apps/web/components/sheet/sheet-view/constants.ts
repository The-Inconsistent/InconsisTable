/** What a SheetView draws: the whole sheet, or one of PARTY's drawer tabs (house decision #222). */
export const SHEET_VIEW_PARTS = ["all", "gear", "advance"] as const;
export type SheetViewPart = (typeof SHEET_VIEW_PARTS)[number];

/** The two pages of a player's sheet: what the ruleset marks for a glance, and all of it (house decision #252). */
export const SHEET_PAGES = ["glance", "full"] as const;
export type SheetPage = (typeof SHEET_PAGES)[number];
