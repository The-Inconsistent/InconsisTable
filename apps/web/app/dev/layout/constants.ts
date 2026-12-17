import type { Transition } from "motion/react";

export const SURFACES = ["phone", "tablet", "tv", "responsive"] as const;
export type SurfaceMode = (typeof SURFACES)[number];

export const MOCK_DATASETS = ["rpg", "board"] as const;
export type MockDatasetMode = (typeof MOCK_DATASETS)[number];

export const TV_MODES = ["combat", "between", "spotlight"] as const;
export type TvMode = (typeof TV_MODES)[number];

export const CONDITION_SHAPES = ["diamond", "triangle", "circle", "hex", "shield"] as const;
export type ConditionShape = (typeof CONDITION_SHAPES)[number];

export const STAT_TIERS = ["anchor", "modifier", "meta"] as const;
export type StatTier = (typeof STAT_TIERS)[number];

export const GAME_KINDS = ["rpg", "board"] as const;
export type GameKind = (typeof GAME_KINDS)[number];

// Resources with max <= PIP_MAX render as direct-tap Pip/Box tracks instead of progress bars.
export const PIP_MAX = 8;

export const MARKER_VARS = {
  red: "var(--marker-red)",
  amber: "var(--marker-amber)",
  green: "var(--marker-green)",
  blue: "var(--marker-blue)",
  purple: "var(--marker-purple)",
  white: "var(--marker-white)",
} as const;
export type MarkerColor = keyof typeof MARKER_VARS;

// Dual-track spring presets (Material 3 Expressive + Emil/Rauno motion rules).
export const SPRINGS = {
  snappy: { type: "spring", stiffness: 520, damping: 38, mass: 0.7 } satisfies Transition,
  spatial: { type: "spring", stiffness: 360, damping: 30, mass: 0.9 } satisfies Transition,
  sheet: { type: "spring", stiffness: 410, damping: 34, mass: 0.85 } satisfies Transition,
  effect: { duration: 0.18, ease: [0.2, 0.8, 0.2, 1] } satisfies Transition,
} as const;

export const HOLD_CONFIRM_MS = 1400;
