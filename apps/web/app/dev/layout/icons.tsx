"use client";
import { Icon, type IconifyIcon } from "@iconify/react/offline";
import backpack from "@iconify-icons/game-icons/backpack";
import blackFlag from "@iconify-icons/game-icons/black-flag";
import bleedingWound from "@iconify-icons/game-icons/bleeding-wound";
import boots from "@iconify-icons/game-icons/boots";
import bullseye from "@iconify-icons/game-icons/bullseye";
import coins from "@iconify-icons/game-icons/coins";
import crossedChains from "@iconify-icons/game-icons/crossed-chains";
import crossedSwords from "@iconify-icons/game-icons/crossed-swords";
import deathSkull from "@iconify-icons/game-icons/death-skull";
import diceTwenty from "@iconify-icons/game-icons/dice-twenty-faces-twenty";
import gears from "@iconify-icons/game-icons/gears";
import hearts from "@iconify-icons/game-icons/hearts";
import hourglass from "@iconify-icons/game-icons/hourglass";
import lantern from "@iconify-icons/game-icons/lantern";
import laurelCrown from "@iconify-icons/game-icons/laurel-crown";
import lightningTrio from "@iconify-icons/game-icons/lightning-trio";
import meepleGroup from "@iconify-icons/game-icons/meeple-group";
import openBook from "@iconify-icons/game-icons/open-book";
import quillInk from "@iconify-icons/game-icons/quill-ink";
import scrollUnfurled from "@iconify-icons/game-icons/scroll-unfurled";
import shield from "@iconify-icons/game-icons/shield";
import shieldReflect from "@iconify-icons/game-icons/shield-reflect";
import sparkles from "@iconify-icons/game-icons/sparkles";
import trophy from "@iconify-icons/game-icons/trophy";
import wingfoot from "@iconify-icons/game-icons/wingfoot";

import type { ConditionShape } from "./constants";

// Offline-bundled game-icons.net SVGs (CC-BY 3.0 — Lorc, Delapouite & contributors).
export const GAME_ICONS = {
  bleeding: bleedingWound,
  hasted: wingfoot,
  marked: bullseye,
  warded: shieldReflect,
  pinned: crossedChains,
  combat: crossedSwords,
  d20: diceTwenty,
  skull: deathSkull,
  heart: hearts,
  shield,
  boots,
  init: lightningTrio,
  codex: openBook,
  party: meepleGroup,
  setup: gears,
  sheet: scrollUnfurled,
  notes: quillInk,
  gear: backpack,
  clock: hourglass,
  trophy,
  crown: laurelCrown,
  coin: coins,
  flag: blackFlag,
  sparkles,
  lantern,
} as const satisfies Record<string, IconifyIcon>;

export type GameIconName = keyof typeof GAME_ICONS;

const SHAPE_TO_ICON: Record<ConditionShape, GameIconName> = {
  triangle: "bleeding",
  diamond: "hasted",
  circle: "marked",
  shield: "warded",
  hex: "pinned",
};

export function conditionIconFor(shape: ConditionShape, id?: string): GameIconName {
  if (id === "charter") return "crown";
  if (id === "embargo") return "flag";
  return SHAPE_TO_ICON[shape];
}

export function statIconFor(statId: string): GameIconName | null {
  const s = statId.toLowerCase();
  if (s.includes("guard") || s.includes("armor") || s.includes("ac") || s.includes("def")) return "shield";
  if (s.includes("evasion") || s.includes("dodge")) return "hasted";
  if (s.includes("speed") || s.includes("move")) return "boots";
  if (s.includes("init")) return "init";
  if (s.includes("income") || s.includes("coin")) return "coin";
  if (s.includes("fleet")) return "flag";
  return null;
}

export function GameIcon({
  name,
  size = 16,
  className,
}: {
  name: GameIconName;
  size?: number;
  className?: string;
}) {
  return <Icon icon={GAME_ICONS[name]} width={size} height={size} className={className} aria-hidden="true" />;
}
