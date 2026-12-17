"use client";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Maximize2,
  Minimize2,
  Pin,
  PinOff,
  RotateCcw,
  Settings,
  Tv,
  X,
} from "lucide-react";
import { AnimatePresence, LayoutGroup, m } from "motion/react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { MARKER_VARS, SPRINGS } from "./constants";
import type {
  SpikeCharacter,
  SpikeClock,
  SpikeCodexEntry,
  SpikeCombatant,
  SpikeCondition,
  SpikeDataset,
} from "./data";
import { conditionIconFor, GameIcon } from "./icons";
import {
  ClockSvg,
  GlanceBar,
  HoldButton,
  LiveDock,
  StatusBadge,
  UndoToastStack,
  type SpikeToast,
} from "./primitives";

type GmDrawer =
  | { kind: "world"; detailId: string | null }
  | { kind: "table" }
  | { kind: "setup" }
  | { kind: "test" }
  | null;

type VisibilityFilter = "all" | "Table" | "GM Only";

type GmViewProps = {
  dataset: SpikeDataset;
  inFight: boolean;
  openTest: boolean;
  offline: boolean;
  longLabels: boolean;
  longOverrides: {
    campaignName: string;
    offlineLabel: string;
  };
  combatants: readonly SpikeCombatant[];
  clocks: readonly SpikeClock[];
  round: number;
  fullscreen: boolean;
  onStartFight: () => void;
  onNextTurn: () => void;
  onDamageCombatant: (id: string, delta: number) => void;
  onToggleCondition: (combatantId: string, cond: SpikeCondition) => void;
  onToggleDown: (id: string) => void;
  onTickClock: (id: string) => void;
  onEndFight: () => void;
  onSpotlightTv: () => void;
};

// Compact tucked Stats & Skills or Weapons & Features quick-check for the GM (used in row trays and Inspector).
function ActorSheetQuickView({
  character,
  tab,
}: {
  character: SpikeCharacter;
  tab: "stats" | "weapons";
}) {
  const [skillFilter, setSkillFilter] = useState("");
  const anchors = character.stats.filter((s) => s.tier === "anchor");
  const extraStats = character.stats.filter((s) => s.tier !== "anchor");
  const rated = character.ratedRows ?? [];
  const q = skillFilter.trim().toLowerCase();
  const filteredRated = q ? rated.filter((r) => r.label.toLowerCase().includes(q)) : rated;

  if (tab === "weapons") {
    const weapons = character.weapons ?? [];
    const features = character.features ?? [];
    return (
      <div className="ls-gm-sheet-peek ls-stack">
        {weapons.length > 0 && (
          <div className="ls-list-stack">
            <div className="ls-kicker">WEAPONS ({weapons.length})</div>
            {weapons.map((w, i) => (
              <div key={`${w.name}-${i}`} className="ls-gm-weapon-line">
                <div className="ls-gm-weapon-top">
                  <strong>{w.name}</strong>
                  <span className="ls-weapon-stats ls-num">{w.stats}</span>
                </div>
                {w.traits.length > 0 && (
                  <div className="ls-row-wrap">
                    {w.traits.map((tr) => (
                      <span key={tr} className="ls-pill">
                        {tr}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {features.length > 0 && (
          <div className="ls-list-stack">
            <div className="ls-kicker">TALENTS &amp; ABILITIES ({features.length})</div>
            <div className="ls-gm-feature-list">
              {features.map((f, i) => (
                <div key={`${f.name}-${i}`} className="ls-gm-feature-chip">
                  <strong>{f.name}</strong>
                  <span className="ls-muted ls-xs">{f.meta || f.cite || f.kind}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        {weapons.length === 0 && features.length === 0 && (
          <p className="ls-muted ls-xs">No weapons or abilities listed on sheet.</p>
        )}
      </div>
    );
  }

  return (
    <div className="ls-gm-sheet-peek ls-stack">
      {anchors.length > 0 && (
        <div className="ls-gm-anchor-row">
          {anchors.map((a) => (
            <div key={a.id} className="ls-gm-anchor-cell">
              <span className="ls-muted ls-xs">{a.label}</span>
              <strong className="ls-num">{a.value}</strong>
            </div>
          ))}
        </div>
      )}

      {rated.length > 0 && (
        <div className="ls-stack">
          {rated.length > 6 && (
            <input
              type="search"
              className="ls-input ls-input-compact"
              placeholder="Filter stats & skills (e.g. Awareness, Stealth)…"
              value={skillFilter}
              onChange={(e) => setSkillFilter(e.target.value)}
            />
          )}
          <div className="ls-gm-skill-grid">
            {filteredRated.map((row) => (
              <div key={row.id} className="ls-gm-skill-cell">
                <span className="ls-truncate">{row.label}</span>
                <strong className="ls-num">{row.total ?? row.rating}</strong>
              </div>
            ))}
            {filteredRated.length === 0 && <p className="ls-muted ls-xs">No matching skill.</p>}
          </div>
        </div>
      )}

      {rated.length === 0 && extraStats.length > 0 && (
        <div className="ls-gm-skill-grid">
          {extraStats.map((s) => (
            <div key={s.id} className="ls-gm-skill-cell">
              <span className="ls-truncate">{s.label}</span>
              <strong className="ls-num">{s.value}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Shared GM actor row used in both Exploration (Party Snapshot) and Combat (Turn Order).
// Shows anchors, conditions, and severity-coded vitals at a glance; supports multi-expand and tucked Stats/Skills.
function GmActorRow({
  combatant: c,
  character,
  isBoard,
  inFight,
  rankIndex,
  expanded,
  sheetTab,
  conditionCatalog,
  onToggleExpand,
  onToggleSheet,
  onDelta,
  onToggleCondition,
  onToggleDown,
}: {
  combatant: SpikeCombatant;
  character?: SpikeCharacter;
  isBoard: boolean;
  inFight: boolean;
  rankIndex: number;
  expanded: boolean;
  sheetTab: "stats" | "weapons" | null;
  conditionCatalog: readonly SpikeCondition[];
  onToggleExpand: () => void;
  onToggleSheet: (tab: "stats" | "weapons") => void;
  onDelta: (delta: number) => void;
  onToggleCondition: (cond: SpikeCondition) => void;
  onToggleDown: () => void;
}) {
  const [showAllConds, setShowAllConds] = useState(false);
  const glanceAnchors = character ? character.stats.filter((s) => s.tier === "anchor").slice(0, 4) : [];
  const hasStats = Boolean(
    character && (character.stats.length > 0 || (character.ratedRows && character.ratedRows.length > 0)),
  );
  const hasWeapons = Boolean(
    character &&
      ((character.weapons && character.weapons.length > 0) || (character.features && character.features.length > 0)),
  );
  const skillCount = (character?.ratedRows?.length ?? 0) || (character?.stats.length ?? 0);
  const weaponCount = (character?.weapons?.length ?? 0) + (character?.features?.length ?? 0);
  const visibleConds = showAllConds ? conditionCatalog : conditionCatalog.slice(0, 6);

  return (
    <m.div
      layout
      transition={SPRINGS.spatial}
      className="ls-combatant-row"
      data-side={c.side}
      data-state={inFight ? c.state : undefined}
      data-expanded={expanded || undefined}
    >
      <button type="button" className="ls-glance-row" aria-expanded={expanded} onClick={onToggleExpand}>
        <span className="ls-dot" style={{ background: MARKER_VARS[c.marker] }} aria-hidden="true" />
        {(inFight || isBoard) && (
          <span className="ls-order-init ls-num">{isBoard ? `#${rankIndex + 1}` : c.initiative}</span>
        )}
        <div className="ls-glance-identity">
          <div className="ls-combatant-line">
            <strong className="ls-order-name">{c.name}</strong>
            {(inFight || isBoard) && (
              <span className="ls-state-word" data-state={c.state}>
                {c.state}
              </span>
            )}
          </div>

          {/* High-frequency GM glance anchors (Defence, Resilience, Speed, etc.) or board metrics */}
          {isBoard && c.metrics ? (
            <div className="ls-board-metrics">
              {c.metrics.map((mItem) => (
                <span key={mItem.label} className="ls-board-metric">
                  {mItem.label} <strong className="ls-num">{mItem.value}</strong>
                </span>
              ))}
            </div>
          ) : glanceAnchors.length > 0 ? (
            <div className="ls-glance-anchors" aria-label="Key stats">
              {glanceAnchors.map((a) => (
                <span key={a.id} className="ls-glance-anchor">
                  {a.label} <strong className="ls-num">{a.value}</strong>
                </span>
              ))}
            </div>
          ) : (
            <span className="ls-muted ls-xs ls-truncate">
              {c.ac ? `AC ${c.ac} · ` : ""}
              {c.note}
            </span>
          )}

          {/* Active status effects ALWAYS visible at a glance in both Exploration & Combat */}
          {!isBoard && c.conditions.length > 0 && (
            <div className="ls-cond-mini">
              {c.conditions.map((cond) => (
                <StatusBadge key={cond.id} condition={cond} compact />
              ))}
            </div>
          )}
        </div>

        <div className="ls-row-vitals">
          {!isBoard && c.metrics && c.metrics[0] && (
            <span className="ls-pill ls-metric-pill ls-num" data-band={c.metrics[0].band ?? "ok"}>
              {c.metrics[0].label} {c.metrics[0].value}
            </span>
          )}
          <GlanceBar
            value={c.hp}
            max={c.maxHp}
            direction={c.direction}
            suffix={isBoard ? " VP" : ""}
            icon={
              isBoard
                ? "trophy"
                : c.state === "DOWN"
                  ? "skull"
                  : c.direction === "harm"
                    ? "bleeding"
                    : "heart"
            }
          />
          <m.span
            className="ls-row-chevron"
            animate={{ rotate: expanded ? 180 : 0 }}
            transition={SPRINGS.snappy}
            aria-hidden="true"
          >
            <ChevronDown size={16} />
          </m.span>
        </div>
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <m.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={SPRINGS.spatial}
            className="ls-inline-tray"
          >
            <div className="ls-inline-tray-inner">
              <div className="ls-tray-actions">
                <div className="ls-tray-deltas">
                  {(isBoard ? [-2, -1, 1, 2, 4] : [-10, -5, -1, 1, 5]).map((d) => {
                    const isHarmful = c.direction === "harm" ? d > 0 : d < 0;
                    return (
                      <m.button
                        key={d}
                        type="button"
                        whileTap={{ scale: 0.94 }}
                        transition={SPRINGS.snappy}
                        className={isHarmful ? "ls-tray-delta is-hurt" : "ls-tray-delta is-heal"}
                        onClick={() => onDelta(d)}
                      >
                        {d > 0 ? `+${d}` : d}
                      </m.button>
                    );
                  })}
                </div>

                <div className="ls-tray-utils">
                  {hasStats && (
                    <button
                      type="button"
                      className="ls-chip-btn"
                      aria-pressed={sheetTab === "stats"}
                      onClick={() => onToggleSheet("stats")}
                    >
                      <GameIcon name="sheet" size={14} />
                      <span>Stats &amp; Skills ({skillCount})</span>
                    </button>
                  )}
                  {hasWeapons && (
                    <button
                      type="button"
                      className="ls-chip-btn"
                      aria-pressed={sheetTab === "weapons"}
                      onClick={() => onToggleSheet("weapons")}
                    >
                      <GameIcon name="combat" size={14} />
                      <span>Gear ({weaponCount})</span>
                    </button>
                  )}
                  {!isBoard && inFight && (
                    <button type="button" className="ls-chip-btn" onClick={onToggleDown}>
                      {c.state === "DOWN" ? (
                        <RotateCcw size={14} aria-hidden="true" />
                      ) : (
                        <GameIcon name="skull" size={14} />
                      )}
                      <span>{c.state === "DOWN" ? "Revive" : "DOWN"}</span>
                    </button>
                  )}
                </div>
              </div>

              {!isBoard && conditionCatalog.length > 0 && (
                <div className="ls-cond-strip">
                  {visibleConds.map((cond) => {
                    const active = c.conditions.some((x) => x.id === cond.id);
                    return (
                      <button
                        key={cond.id}
                        type="button"
                        className="ls-chip-btn ls-cond-toggle"
                        aria-pressed={active}
                        onClick={() => onToggleCondition(cond)}
                      >
                        <GameIcon name={conditionIconFor(cond.shape, cond.id)} size={13} />
                        <span>{cond.label}</span>
                      </button>
                    );
                  })}
                  {conditionCatalog.length > 6 && (
                    <button
                      type="button"
                      className="ls-chip-btn ls-cond-toggle"
                      onClick={() => setShowAllConds((v) => !v)}
                    >
                      {showAllConds ? "Less" : `+${conditionCatalog.length - 6} more`}
                    </button>
                  )}
                </div>
              )}

              {/* Tucked Stats & Skills / Weapons quick-check right inside this actor's card */}
              <AnimatePresence initial={false}>
                {character && sheetTab !== null && (
                  <m.div
                    key={sheetTab}
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={SPRINGS.spatial}
                    className="ls-inline-tray"
                  >
                    <ActorSheetQuickView character={character} tab={sheetTab} />
                  </m.div>
                )}
              </AnimatePresence>

              {c.note && <p className="ls-muted ls-xs">{c.note}</p>}
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </m.div>
  );
}

// Renders a Codex entry body with optional TV spotlight and World jump actions.
function CodexDetailBody({
  entry,
  onSpotlight,
  onBrowseWorld,
}: {
  entry: SpikeCodexEntry;
  onSpotlight: () => void;
  onBrowseWorld?: () => void;
}) {
  return (
    <div className="ls-stack">
      <p>{entry.summary}</p>
      {entry.fields.length > 0 && (
        <dl className="ls-breakdown">
          {entry.fields.map((f) => (
            <div key={f.label} className="ls-breakdown-row">
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="ls-row-wrap">
        <button type="button" className="ls-btn is-primary ls-btn-sm" onClick={onSpotlight}>
          <Tv size={14} aria-hidden="true" />
          <span>Show on TV</span>
        </button>
        {onBrowseWorld && (
          <button type="button" className="ls-btn ls-btn-sm" onClick={onBrowseWorld}>
            <GameIcon name="codex" size={14} />
            <span>Browse World</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function GmView({
  dataset,
  inFight,
  openTest,
  offline,
  longLabels,
  longOverrides,
  combatants,
  clocks,
  round,
  fullscreen,
  onStartFight,
  onNextTurn,
  onDamageCombatant,
  onToggleCondition,
  onToggleDown,
  onTickClock,
  onEndFight,
  onSpotlightTv,
}: GmViewProps) {
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const [rowSheetTabs, setRowSheetTabs] = useState<Record<string, "stats" | "weapons" | null>>({});
  const [expandedSceneLinks, setExpandedSceneLinks] = useState<string[]>([]);
  const [expandedSceneBeats, setExpandedSceneBeats] = useState<string[]>([]);
  const [drawer, setDrawer] = useState<GmDrawer>(null);
  const [pinned, setPinned] = useState(false);
  const [worldExpanded, setWorldExpanded] = useState(false);
  const [codexFilter, setCodexFilter] = useState("");
  const [codexKind, setCodexKind] = useState<string>("all");
  const [codexVis, setCodexVis] = useState<VisibilityFilter>("all");
  const [selectedCodexId, setSelectedCodexId] = useState(dataset.codex[0]?.id ?? "");
  const [dismissedReqs, setDismissedReqs] = useState<string[]>([]);
  const [toasts, setToasts] = useState<SpikeToast[]>([]);
  const nextToastId = useRef(1);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const edgePanelRef = useRef<HTMLElement | null>(null);

  // Clears pending hover-intent open/close timers.
  const clearHoverTimers = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  // Cleans up hover timers on unmount.
  useEffect(() => () => clearHoverTimers(), []);

  // Closes active drawer on Escape key.
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        clearHoverTimers();
        setDrawer(null);
        setPinned(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  const closeDrawer = () => {
    clearHoverTimers();
    setDrawer(null);
    setPinned(false);
  };

  // Opens a drawer explicitly (click/tap or entity inspect) and pins it open.
  const openPinnedDrawer = (target: NonNullable<GmDrawer>) => {
    clearHoverTimers();
    setDrawer(target);
    setPinned(true);
  };

  // Clicking an edge tab: pins a hovered/closed tab; closes if already pinned on that tab.
  const handleTabClick = (target: NonNullable<GmDrawer>) => {
    clearHoverTimers();
    if (drawer?.kind === target.kind && pinned) {
      setDrawer(null);
      setPinned(false);
      return;
    }
    setDrawer(target);
    setPinned(true);
  };

  // Hovering an edge tab peeks the drawer open — NEVER hijacks an already-pinned drawer.
  const handleTabHover = (e: ReactPointerEvent<HTMLButtonElement>, target: NonNullable<GmDrawer>) => {
    if (e.pointerType !== "mouse") return;
    if (pinned) return;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    // Instant swap when scrubbing across tabs while a peek drawer is open; 110ms intent delay from closed.
    const delay = drawer !== null ? 0 : 110;
    if (delay === 0) {
      setDrawer(target);
      return;
    }
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      setDrawer(target);
    }, delay);
  };

  // Keeps hover-peek open while pointer is anywhere on the rail or drawer panel.
  const handleDockEnter = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  // Glides unpinned peek drawer shut after a short grace period unless user is typing inside it.
  const handleDockLeave = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (pinned || drawer === null) return;
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      const active = document.activeElement;
      const typingInside =
        active instanceof HTMLElement &&
        edgePanelRef.current?.contains(active) &&
        (active.tagName === "INPUT" || active.tagName === "TEXTAREA");
      if (!typingInside) setDrawer(null);
    }, 320);
  };

  const isBoard = dataset.kind === "board";
  const acting = combatants.find((c) => c.state === "ACTING") ?? combatants[0];

  // Resolves a combatant back to its full character sheet (anchors, skills, weapons).
  const characterFor = (c: SpikeCombatant): SpikeCharacter | undefined =>
    dataset.characters.find((ch) => ch.id === (c.actorId ?? c.id) || ch.name === c.name);

  // Multi-expand toggle: opening one actor row never closes any other open actor rows.
  const toggleRowExpanded = (id: string) => {
    setExpandedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  // Multi-expand toggles for Active Scene linked cast/places and full beat text.
  const toggleSceneLink = (id: string) => {
    setExpandedSceneLinks((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };
  const toggleSceneBeat = (id: string) => {
    setExpandedSceneBeats((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  // Toggles a tucked sheet tab ("stats" | "weapons") inside an expanded row.
  const toggleRowSheet = (id: string, tab: "stats" | "weapons") => {
    setRowSheetTabs((prev) => ({ ...prev, [id]: prev[id] === tab ? null : tab }));
  };

  const allExpanded = combatants.length > 0 && expandedIds.length >= combatants.length;
  const toggleExpandAll = () => {
    setExpandedIds(allExpanded ? [] : combatants.map((c) => c.id));
  };

  const pendingRequests = useMemo(
    () => dataset.requests.filter((r) => !dismissedReqs.includes(r.id)),
    [dataset.requests, dismissedReqs],
  );

  const codexKinds = useMemo(
    () => ["all", ...Array.from(new Set(dataset.codex.map((e) => e.kind)))],
    [dataset.codex],
  );

  const filteredCodex = useMemo(() => {
    const q = codexFilter.trim().toLowerCase();
    return dataset.codex.filter((e) => {
      if (codexKind !== "all" && e.kind !== codexKind) return false;
      if (codexVis !== "all" && e.visibility !== codexVis) return false;
      if (q && !`${e.title} ${e.kind} ${e.summary}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [dataset.codex, codexFilter, codexKind, codexVis]);

  const activeWorldCodex = filteredCodex.find((e) => e.id === selectedCodexId) ?? filteredCodex[0] ?? null;
  const drilledWorldCodex =
    drawer?.kind === "world" && drawer.detailId
      ? dataset.codex.find((e) => e.id === drawer.detailId) ?? null
      : null;

  // Pushes a temporary Undo toast with a monotonic id.
  const pushToast = (message: string, onUndo?: () => void) => {
    const id = nextToastId.current++;
    setToasts((prev) => [...prev.slice(-2), { id, message, onUndo }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  };

  // Applies HP/Wounds/VP delta to a combatant with an Undo toast.
  const handleCombatantDelta = (c: SpikeCombatant, delta: number) => {
    onDamageCombatant(c.id, delta);
    const unit = isBoard ? "VP" : (c.hpLabel ?? "HP");
    const sign = delta > 0 ? `+${delta}` : `${delta}`;
    pushToast(`${c.name} ${sign} ${unit}`, () => onDamageCombatant(c.id, -delta));
  };

  const drawerTitle =
    drawer?.kind === "test"
      ? "Call Table Test"
      : drawer?.kind === "table"
        ? "Table & Requests"
        : drawer?.kind === "setup"
          ? "Room Setup"
          : drawer?.kind === "world"
            ? !worldExpanded && drilledWorldCodex
              ? drilledWorldCodex.title
              : "World Codex"
            : "";

  const drawerKicker =
    drawer?.kind === "world"
      ? !worldExpanded && drilledWorldCodex
        ? `${drilledWorldCodex.kind} · ${drilledWorldCodex.visibility}`
        : `${filteredCodex.length} OF ${dataset.codex.length} ENTRIES`
      : drawer?.kind === "table"
        ? `${pendingRequests.length} PENDING · ${clocks.length} CLOCKS`
        : drawer?.kind === "setup"
          ? "PREP · RULES · BOOKS"
          : "TABLE PROMPT";

  const isWideDrawer = drawer?.kind === "world" && worldExpanded;

  const codexIndexBlock = (
    <div className="ls-stack">
      <div className="ls-row-wrap" role="group" aria-label="Visibility filter">
        {(["all", "Table", "GM Only"] as const).map((v) => (
          <button
            key={v}
            type="button"
            className="ls-chip-btn ls-filter-chip"
            aria-pressed={codexVis === v}
            onClick={() => setCodexVis(v)}
          >
            {v === "all" ? "All Visibility" : v}
          </button>
        ))}
      </div>

      <input
        type="search"
        className="ls-input"
        placeholder="Filter codex entries…"
        value={codexFilter}
        onChange={(e) => setCodexFilter(e.target.value)}
      />

      <div className="ls-row-wrap" role="group" aria-label="Kind filter">
        {codexKinds.map((k) => (
          <button
            key={k}
            type="button"
            className="ls-chip-btn ls-filter-chip"
            aria-pressed={codexKind === k}
            onClick={() => setCodexKind(k)}
          >
            {k === "all" ? "All Kinds" : k}
          </button>
        ))}
      </div>

      <div className="ls-codex-scroll ls-list-stack">
        {filteredCodex.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className="ls-codex-item"
            data-depth={codexKind === "all" && !codexFilter ? entry.depth ?? 0 : 0}
            data-selected={(worldExpanded ? activeWorldCodex?.id : drilledWorldCodex?.id) === entry.id || undefined}
            onClick={() => {
              setSelectedCodexId(entry.id);
              if (!worldExpanded) setDrawer({ kind: "world", detailId: entry.id });
            }}
          >
            <div>
              <strong>{entry.title}</strong>
              <span className="ls-muted ls-xs">
                {entry.kind} · {entry.visibility}
              </span>
            </div>
            <span aria-hidden="true">›</span>
          </button>
        ))}
        {filteredCodex.length === 0 && <p className="ls-muted">No codex entries match.</p>}
      </div>
    </div>
  );

  const drawerBody = (
    <>

      {drawer?.kind === "test" && (
        <div className="ls-stack">
          <strong>{dataset.openTest?.title ?? "Custom Table Test"}</strong>
          <p className="ls-muted">{dataset.openTest?.targetNote ?? "Players roll physical dice and report results."}</p>
          <button
            type="button"
            className="ls-btn is-primary"
            onClick={() => {
              pushToast(`Called test: ${dataset.openTest?.title ?? "Table Test"}`);
              closeDrawer();
            }}
          >
            Send Prompt to Player Phones
          </button>
        </div>
      )}

      {drawer?.kind === "world" &&
        (worldExpanded ? (
          <div className="ls-split-list">
            {codexIndexBlock}
            <section className="ls-panel ls-stack" aria-label="Codex detail">
              {activeWorldCodex ? (
                <>
                  <div>
                    <div className="ls-kicker">
                      {activeWorldCodex.kind} · {activeWorldCodex.visibility}
                    </div>
                    <h3 className="ls-panel-title">{activeWorldCodex.title}</h3>
                  </div>
                  <CodexDetailBody
                    entry={activeWorldCodex}
                    onSpotlight={() => {
                      onSpotlightTv();
                      pushToast(`Spotlit ${activeWorldCodex.title} on TV`);
                    }}
                  />
                </>
              ) : (
                <p className="ls-muted">Select an entry to inspect.</p>
              )}
            </section>
          </div>
        ) : drilledWorldCodex ? (
          <CodexDetailBody
            entry={drilledWorldCodex}
            onSpotlight={() => {
              onSpotlightTv();
              pushToast(`Spotlit ${drilledWorldCodex.title} on TV`);
            }}
          />
        ) : (
          codexIndexBlock
        ))}

      {drawer?.kind === "table" && (
        <div className="ls-stack">
          <section className="ls-stack">
            <div className="ls-kicker">PLAYER SPEND REQUESTS</div>
            {pendingRequests.length === 0 ? (
              <p className="ls-muted">No pending requests.</p>
            ) : (
              <div className="ls-list-stack">
                {pendingRequests.map((req) => (
                  <div key={req.id} className="ls-beat-card">
                    <strong>{req.actor}</strong>
                    <p className="ls-muted">{req.text}</p>
                    <div className="ls-row-wrap">
                      <button
                        type="button"
                        className="ls-btn is-primary ls-btn-sm"
                        onClick={() => {
                          setDismissedReqs((p) => [...p, req.id]);
                          pushToast(`Approved: ${req.actor}`, () =>
                            setDismissedReqs((p) => p.filter((x) => x !== req.id)),
                          );
                        }}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="ls-btn ls-btn-sm"
                        onClick={() => {
                          setDismissedReqs((p) => [...p, req.id]);
                          pushToast(`Declined: ${req.actor}`, () =>
                            setDismissedReqs((p) => p.filter((x) => x !== req.id)),
                          );
                        }}
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {clocks.length > 0 && (
            <>
              <div className="ls-divider" />
              <section className="ls-stack">
                <div className="ls-kicker">SHARED CLOCKS (TAP TO TICK)</div>
                <div className="ls-clock-grid">
                  {clocks.map((clk) => (
                    <ClockSvg key={clk.id} clock={clk} onTick={() => onTickClock(clk.id)} />
                  ))}
                </div>
              </section>
            </>
          )}

          {dataset.pools.length > 0 && (
            <div className="ls-row-wrap">
              {dataset.pools.map((p) => (
                <div key={p.id} className="ls-pool-chip">
                  <span>{p.label}</span>
                  <strong className="ls-num">{p.value}</strong>
                </div>
              ))}
            </div>
          )}

          <div className="ls-divider" />
          <section className="ls-stack">
            <div className="ls-kicker">PARTY VITALS ({dataset.characters.length})</div>
            <div className="ls-list-stack">
              {dataset.characters.map((ch) => {
                const primary = ch.resources.find((r) => !r.secondary) ?? ch.resources[0];
                return (
                  <div key={ch.id} className="ls-party-row">
                    <div className="ls-char-top">
                      <div className="ls-avatar" style={{ borderColor: MARKER_VARS[ch.marker] }}>
                        {ch.initials}
                      </div>
                      <div className="ls-char-id">
                        <strong>{ch.name}</strong>
                        <p className="ls-muted ls-xs">{ch.role}</p>
                      </div>
                      {primary && (
                        <GlanceBar
                          value={primary.value}
                          max={primary.max}
                          direction={primary.direction}
                          icon={primary.direction === "harm" ? "bleeding" : "heart"}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {drawer?.kind === "setup" && (
        <div className="ls-stack">
          <div className="ls-kicker">PRE-SESSION CHECKLIST</div>
          <ul className="ls-clue-list">
            <li>{dataset.isLive ? `Live room connected: ${dataset.campaignName}` : "Ruleset pinned & packs attached"}</li>
            <li>PDF Book Relay stays local on GM device (never uploaded to server)</li>
            <li>TV Table Screen paired via read-only screen token</li>
          </ul>
          <div className="ls-divider" />
          <p className="ls-muted ls-xs">
            Room prep, invite links, and pack imports stay tucked here so live play keeps the full screen.
          </p>
        </div>
      )}
    </>
  );

  const orderedBoard = isBoard ? [...combatants].sort((a, b) => b.hp - a.hp) : combatants;

  // Compact Active Scene panel: concise beat + 1-line tappable linked NPC/Location chips.
  const scenePanel = (
    <section className="ls-panel ls-stack" aria-label="Active scene">
      <div>
        <div className="ls-kicker">
          {inFight ? "ACTIVE SCENE (VISIBLE DURING COMBAT)" : "EXPLORATION · ACTIVE SCENE"}
        </div>
        <h3 className="ls-panel-title">{dataset.sceneTitle}</h3>
      </div>

      <div className="ls-list-stack">
        {dataset.sceneBeats.map((beat) => {
          const beatExpanded = expandedSceneBeats.includes(beat.id);
          const mentionEntry = beat.mentionId ? dataset.codex.find((e) => e.id === beat.mentionId) : undefined;
          const isSelfScene = mentionEntry && mentionEntry.id === beat.id;
          return (
            <article key={beat.id} className="ls-beat-card">
              <strong>{beat.title}</strong>
              <p className="ls-muted ls-scene-prose" data-expanded={beatExpanded || undefined}>
                {beat.text}
              </p>
              {beatExpanded && mentionEntry && mentionEntry.fields.length > 0 && (
                <dl className="ls-breakdown">
                  {mentionEntry.fields.map((f) => (
                    <div key={f.label} className="ls-breakdown-row">
                      <dt>{f.label}</dt>
                      <dd>{f.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {(beat.mentionId || beat.triggerLabel) && (
                <div className="ls-row-wrap">
                  {beat.mentionId && beat.mentionLabel && (
                    <button
                      type="button"
                      className="ls-mention-btn"
                      aria-expanded={beatExpanded}
                      onClick={() => {
                        if (isSelfScene) {
                          toggleSceneBeat(beat.id);
                        } else if (mentionEntry) {
                          setSelectedCodexId(mentionEntry.id);
                          openPinnedDrawer({ kind: "world", detailId: worldExpanded ? null : mentionEntry.id });
                        }
                      }}
                    >
                      {isSelfScene ? (beatExpanded ? "Collapse scene" : beat.mentionLabel) : beat.mentionLabel}
                    </button>
                  )}
                  {beat.triggerLabel && (
                    <button
                      type="button"
                      className="ls-btn ls-btn-sm"
                      onClick={() => {
                        if (beat.triggerLabel?.includes("Chime") && clocks[1]) onTickClock(clocks[1].id);
                        if (beat.triggerLabel?.includes("TV")) onSpotlightTv();
                        pushToast(`Triggered: ${beat.triggerLabel}`);
                      }}
                    >
                      {beat.triggerLabel}
                    </button>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {dataset.sceneLinks && dataset.sceneLinks.length > 0 && (
        <div className="ls-stack">
          <div className="ls-kicker">LINKED CAST &amp; PLACES (TAP TO EXPAND)</div>
          <div className="ls-link-chips">
            {dataset.sceneLinks.map((lnk) => {
              const expanded = expandedSceneLinks.includes(lnk.id);
              const entry = dataset.codex.find((e) => e.id === lnk.id);
              return (
                <div key={lnk.id} className="ls-scene-link-card" data-expanded={expanded || undefined}>
                  <button
                    type="button"
                    className="ls-scene-link-chip"
                    aria-expanded={expanded}
                    onClick={() => toggleSceneLink(lnk.id)}
                  >
                    <div className="ls-scene-link-top">
                      <strong>{lnk.title}</strong>
                      <div className="ls-row-wrap">
                        <span className="ls-pill">{lnk.kind}</span>
                        <m.span
                          className="ls-row-chevron"
                          animate={{ rotate: expanded ? 180 : 0 }}
                          transition={SPRINGS.snappy}
                          aria-hidden="true"
                        >
                          <ChevronDown size={15} />
                        </m.span>
                      </div>
                    </div>
                    {!expanded && lnk.oneLiner && (
                      <span className="ls-muted ls-xs ls-truncate">{lnk.oneLiner}</span>
                    )}
                  </button>

                  <AnimatePresence initial={false}>
                    {expanded && entry && (
                      <m.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={SPRINGS.spatial}
                        className="ls-inline-tray"
                      >
                        <div className="ls-scene-link-body">
                          <CodexDetailBody
                            entry={entry}
                            onSpotlight={() => {
                              onSpotlightTv();
                              pushToast(`Spotlit ${entry.title} on TV`);
                            }}
                            onBrowseWorld={() => {
                              setSelectedCodexId(entry.id);
                              openPinnedDrawer({ kind: "world", detailId: worldExpanded ? null : entry.id });
                            }}
                          />
                        </div>
                      </m.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {clocks.length > 0 && (
        <>
          <div className="ls-divider" />
          <div>
            <div className="ls-kicker">TABLE CLOCKS (TAP TO TICK)</div>
            <div className="ls-clock-grid">
              {clocks.map((clk) => (
                <ClockSvg key={clk.id} clock={clk} onTick={() => onTickClock(clk.id)} />
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );

  return (
    <div className="ls-tablet-shell surface-table" data-fullscreen={fullscreen || undefined}>
      {/* Minimal Top Bar: Brand + TV Spotlight (Drawer Tabs live on Center-Right Edge Rail) */}
      <header className="ls-gm-bar">
        <div className="ls-gm-brand">
          <strong className="ls-gm-title">{longLabels ? longOverrides.campaignName : dataset.campaignName}</strong>
          <span className="ls-pill">{dataset.sessionLabel}</span>
          {dataset.isLive && <span className="ls-pill is-accent">LIVE DB</span>}
        </div>

        <div className="ls-gm-actions">
          <button
            type="button"
            className="ls-btn ls-btn-sm"
            onClick={() => {
              onSpotlightTv();
              pushToast("Sent spotlight to Table TV");
            }}
          >
            <Tv size={15} aria-hidden="true" />
            <span>TV Spotlight</span>
          </button>
        </div>
      </header>

      <LiveDock
        turnText={
          inFight
            ? `Round ${round} · ${isBoard ? "Turn" : "Acting"}: ${acting?.name ?? "None"}`
            : `Exploration · ${dataset.sceneTitle}`
        }
        turnActive={inFight}
        offline={offline}
        offlineText={longLabels ? longOverrides.offlineLabel : "NO SIGNAL · CHANGES PAUSED"}
        openTestCount={openTest && dataset.openTest ? 1 : 0}
        clocksCount={clocks.length}
        onExpand={() => handleTabClick({ kind: "table" })}
      />

      {/* Permanent Single-Screen Live Play Canvas (Never Unloaded by Edge Popouts) */}
      <div className="ls-gm-body">
        <main className="ls-gm-canvas">
          <AnimatePresence mode="wait" initial={false}>
            {!inFight && !isBoard ? (
              <m.div
                key="gm-play-explore"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={SPRINGS.effect}
                className="ls-play-grid"
              >
                {scenePanel}

                <section className="ls-panel ls-stack" aria-label="Party readiness">
                  <div className="ls-section-head">
                    <div>
                      <div className="ls-kicker">NO ACTIVE FIGHT · {combatants.length} ACTORS</div>
                      <h3 className="ls-panel-title">Party Snapshot</h3>
                    </div>
                    <div className="ls-row-wrap">
                      <button type="button" className="ls-chip-btn" onClick={toggleExpandAll}>
                        {allExpanded ? "Collapse All" : "Expand All"}
                      </button>
                      <button
                        type="button"
                        className="ls-btn is-primary ls-btn-sm"
                        onClick={() => {
                          onStartFight();
                          pushToast("Started encounter");
                        }}
                      >
                        <GameIcon name="combat" size={15} />
                        <span>Start Fight</span>
                      </button>
                    </div>
                  </div>

                  <LayoutGroup>
                    <div className="ls-list-stack">
                      {combatants.map((c, idx) => (
                        <GmActorRow
                          key={c.id}
                          combatant={c}
                          character={characterFor(c)}
                          isBoard={isBoard}
                          inFight={false}
                          rankIndex={idx}
                          expanded={expandedIds.includes(c.id)}
                          sheetTab={rowSheetTabs[c.id] ?? null}
                          conditionCatalog={dataset.conditionCatalog}
                          onToggleExpand={() => toggleRowExpanded(c.id)}
                          onToggleSheet={(tab) => toggleRowSheet(c.id, tab)}
                          onDelta={(d) => handleCombatantDelta(c, d)}
                          onToggleCondition={(cond) => {
                            const active = c.conditions.some((x) => x.id === cond.id);
                            onToggleCondition(c.id, cond);
                            pushToast(`${active ? "Removed" : "Added"} ${cond.label} (${c.name})`, () =>
                              onToggleCondition(c.id, cond),
                            );
                          }}
                          onToggleDown={() => {
                            onToggleDown(c.id);
                            pushToast(`Toggled DOWN on ${c.name}`);
                          }}
                        />
                      ))}
                    </div>
                  </LayoutGroup>
                </section>
              </m.div>
            ) : (
              <m.div
                key="gm-play-combat"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={SPRINGS.effect}
                className="ls-play-grid"
              >
                {/* Left Pane: High-Density Glance Rows + Multi-Expand Trays & Tucked Stats */}
                <section className="ls-panel ls-stack" aria-label={isBoard ? "Scoreboard" : "Encounter tracker"}>
                  <div className="ls-section-head">
                    <div>
                      <div className="ls-kicker">
                        {isBoard
                          ? `COMPARATIVE SCOREBOARD · ROUND ${round}`
                          : `LIVE ENCOUNTER · ROUND ${round}`}
                      </div>
                      <h3 className="ls-panel-title">{isBoard ? "Standings & Turn" : "Turn Order"}</h3>
                    </div>
                    <div className="ls-row-wrap">
                      <button type="button" className="ls-chip-btn" onClick={toggleExpandAll}>
                        {allExpanded ? "Collapse All" : "Expand All"}
                      </button>
                      <m.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        transition={SPRINGS.snappy}
                        className="ls-btn is-primary ls-btn-sm"
                        onClick={() => {
                          onNextTurn();
                          pushToast("Advanced turn order");
                        }}
                      >
                        <span>Next Turn</span>
                        <ArrowRight size={15} aria-hidden="true" />
                      </m.button>
                      {!isBoard && (
                        <HoldButton
                          label="Hold: End Fight"
                          holdingLabel="Ending…"
                          onConfirm={() => {
                            onEndFight();
                            pushToast("Encounter ended");
                          }}
                        />
                      )}
                    </div>
                  </div>

                  <LayoutGroup>
                    <div className="ls-list-stack">
                      {orderedBoard.map((c, idx) => (
                        <GmActorRow
                          key={c.id}
                          combatant={c}
                          character={characterFor(c)}
                          isBoard={isBoard}
                          inFight={true}
                          rankIndex={idx}
                          expanded={expandedIds.includes(c.id)}
                          sheetTab={rowSheetTabs[c.id] ?? null}
                          conditionCatalog={dataset.conditionCatalog}
                          onToggleExpand={() => toggleRowExpanded(c.id)}
                          onToggleSheet={(tab) => toggleRowSheet(c.id, tab)}
                          onDelta={(d) => handleCombatantDelta(c, d)}
                          onToggleCondition={(cond) => {
                            const active = c.conditions.some((x) => x.id === cond.id);
                            onToggleCondition(c.id, cond);
                            pushToast(`${active ? "Removed" : "Added"} ${cond.label} (${c.name})`, () =>
                              onToggleCondition(c.id, cond),
                            );
                          }}
                          onToggleDown={() => {
                            onToggleDown(c.id);
                            pushToast(`Toggled DOWN on ${c.name}`);
                          }}
                        />
                      ))}
                    </div>
                  </LayoutGroup>
                </section>

                {scenePanel}
              </m.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      {/* Pinned Backdrop (Hover-Peek stays backdrop-free so Live Play remains unobstructed) */}
      <AnimatePresence>
        {drawer !== null && pinned && (
          <m.button
            type="button"
            className="ls-edge-backdrop"
            aria-label="Close drawer"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={SPRINGS.effect}
            onClick={closeDrawer}
          />
        )}
      </AnimatePresence>

      {/* Center-Right Hover-Peek Edge Rail + Seamless Popout Drawer */}
      <div className="ls-edge-dock" data-fullscreen={fullscreen || undefined}>
        <div
          className="ls-edge-unit"
          onPointerEnter={handleDockEnter}
          onPointerLeave={handleDockLeave}
        >
          <nav className="ls-edge-rail" aria-label="GM drawer tabs">
            <button
              type="button"
              className="ls-edge-tab"
              data-active={drawer?.kind === "world" || undefined}
              data-pinned={(drawer?.kind === "world" && pinned) || undefined}
              aria-pressed={drawer?.kind === "world"}
              onPointerEnter={(e) => handleTabHover(e, { kind: "world", detailId: null })}
              onClick={() => handleTabClick({ kind: "world", detailId: null })}
            >
              <GameIcon name="codex" size={18} />
              <span className="ls-edge-tab-label">World</span>
              <span className="ls-edge-tab-badge ls-num">{dataset.codex.length}</span>
            </button>

            <button
              type="button"
              className="ls-edge-tab"
              data-active={drawer?.kind === "table" || undefined}
              data-pinned={(drawer?.kind === "table" && pinned) || undefined}
              aria-pressed={drawer?.kind === "table"}
              onPointerEnter={(e) => handleTabHover(e, { kind: "table" })}
              onClick={() => handleTabClick({ kind: "table" })}
            >
              <GameIcon name="party" size={18} />
              <span className="ls-edge-tab-label">Table</span>
              {pendingRequests.length > 0 && (
                <span className="ls-edge-tab-badge is-alert ls-num">{pendingRequests.length}</span>
              )}
            </button>

            <button
              type="button"
              className="ls-edge-tab"
              data-active={drawer?.kind === "test" || undefined}
              data-pinned={(drawer?.kind === "test" && pinned) || undefined}
              aria-pressed={drawer?.kind === "test"}
              onPointerEnter={(e) => handleTabHover(e, { kind: "test" })}
              onClick={() => handleTabClick({ kind: "test" })}
            >
              <GameIcon name="d20" size={18} />
              <span className="ls-edge-tab-label">Test</span>
            </button>

            <button
              type="button"
              className="ls-edge-tab"
              data-active={drawer?.kind === "setup" || undefined}
              data-pinned={(drawer?.kind === "setup" && pinned) || undefined}
              aria-pressed={drawer?.kind === "setup"}
              onPointerEnter={(e) => handleTabHover(e, { kind: "setup" })}
              onClick={() => handleTabClick({ kind: "setup" })}
            >
              <Settings size={17} aria-hidden="true" />
              <span className="ls-edge-tab-label">Setup</span>
            </button>
          </nav>

          <AnimatePresence>
            {drawer !== null && (
              <m.aside
                ref={edgePanelRef}
                role="dialog"
                aria-modal={pinned}
                aria-label={drawerTitle}
                className="ls-edge-panel"
                data-pinned={pinned || undefined}
                initial={{ width: 0, opacity: 0.4 }}
                animate={{ width: "auto", opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={SPRINGS.sheet}
              >
                <div
                  className="ls-edge-panel-inner"
                  data-wide={isWideDrawer || undefined}
                >
                  <div className="ls-inspector-head">
                    <div className="ls-drawer-title-group">
                      {drawer.kind === "world" && !worldExpanded && drilledWorldCodex && (
                        <button
                          type="button"
                          className="ls-icon-btn"
                          onClick={() => setDrawer({ kind: "world", detailId: null })}
                          aria-label="Back"
                        >
                          <ArrowLeft size={18} aria-hidden="true" />
                        </button>
                      )}
                      <div className="ls-drawer-titles">
                        <div className="ls-kicker">
                          {drawerKicker} · {pinned ? "PINNED" : "PEEK"}
                        </div>
                        <h3 className="ls-sheet-title">{drawerTitle}</h3>
                      </div>
                    </div>

                    <div className="ls-drawer-head-actions">
                      <button
                        type="button"
                        className="ls-icon-btn"
                        aria-pressed={pinned}
                        aria-label={pinned ? "Unpin drawer" : "Pin drawer open"}
                        title={pinned ? "Unpin drawer" : "Pin open"}
                        onClick={() => setPinned((p) => !p)}
                      >
                        {pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}
                      </button>

                      {drawer.kind === "world" && (
                        <button
                          type="button"
                          className="ls-icon-btn"
                          aria-label={worldExpanded ? "Compact drawer" : "Expand drawer for prep"}
                          title={worldExpanded ? "Compact drawer" : "Expand for prep"}
                          onClick={() => {
                            setWorldExpanded((v) => !v);
                            setPinned(true);
                          }}
                        >
                          {worldExpanded ? (
                            <Minimize2 size={16} aria-hidden="true" />
                          ) : (
                            <Maximize2 size={16} aria-hidden="true" />
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        className="ls-icon-btn"
                        onClick={closeDrawer}
                        aria-label="Close drawer"
                      >
                        <X size={18} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="ls-inspector-body">{drawerBody}</div>
                </div>
              </m.aside>
            )}
          </AnimatePresence>
        </div>
      </div>

      <UndoToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </div>
  );
}
