"use client";
import { ArrowRight, ArrowUpRight, ChevronDown, Image as ImageIcon, MoreHorizontal, Printer, Users } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { useRef, useState } from "react";

import { MARKER_VARS, PIP_MAX, SPRINGS } from "./constants";
import type {
  SpikeCharacter,
  SpikeClock,
  SpikeCombatant,
  SpikeCodexEntry,
  SpikeCondition,
  SpikeDataset,
  SpikeRatedRow,
  SpikeResource,
  SpikeStat,
} from "./data";
import { GameIcon, statIconFor } from "./icons";
import {
  ClockSvg,
  HoldButton,
  LiveDock,
  PipTrack,
  SpringSheet,
  StatusBadge,
  UndoToastStack,
  VitalMeter,
  type SpikeToast,
} from "./primitives";

type SheetPanel = "core" | "combat" | "gear";

type PlayerDrawer =
  | { kind: "table" }
  | { kind: "codexList" }
  | { kind: "codex"; entry: SpikeCodexEntry; fromList?: boolean }
  | { kind: "menu" }
  | { kind: "chars" }
  | { kind: "keypad"; resource: SpikeResource }
  | { kind: "stat"; title: string; cite?: string; breakdown: readonly { source: string; delta: string }[] }
  | { kind: "condition"; condition: SpikeCondition }
  | { kind: "test" }
  | null;

type PlayerViewProps = {
  dataset: SpikeDataset;
  inFight: boolean;
  openTest: boolean;
  offline: boolean;
  multiChar: boolean;
  longLabels: boolean;
  longOverrides: {
    turnLabel: string;
    offlineLabel: string;
    firstCondition: string;
    firstResource: string;
  };
  clocks: readonly SpikeClock[];
  combatants: readonly SpikeCombatant[];
  onNextTurn: () => void;
  onTickClock: (id: string) => void;
};

const QUICK_DELTAS = [-10, -5, -3, -1, 1, 3, 5, 10] as const;

export function PlayerView({
  dataset,
  inFight,
  openTest,
  offline,
  multiChar,
  longLabels,
  longOverrides,
  clocks,
  combatants,
  onNextTurn,
  onTickClock,
}: PlayerViewProps) {
  const [subtab, setSubtab] = useState<SheetPanel>("core");
  const [charIdx, setCharIdx] = useState(0);
  const [showEmptyAmmo, setShowEmptyAmmo] = useState(false);
  const [resourceOverrides, setResourceOverrides] = useState<Record<string, number>>({});
  const [drawer, setDrawer] = useState<PlayerDrawer>(null);
  const [toasts, setToasts] = useState<SpikeToast[]>([]);
  const nextToastId = useRef(1);
  const [testDone, setTestDone] = useState(false);

  const visibleChars = multiChar ? dataset.characters : dataset.characters.slice(0, 1);
  const activeChar: SpikeCharacter = visibleChars[charIdx % visibleChars.length] ?? dataset.characters[0]!;
  const acting = combatants.find((c) => c.state === "ACTING") ?? combatants[0];
  const isMyTurn = inFight && acting?.name === activeChar.name;
  const activeTest = openTest && !testDone ? dataset.openTest : null;

  // Pushes a temporary Undo toast with a monotonic id.
  const pushToast = (message: string, onUndo?: () => void) => {
    const id = nextToastId.current++;
    setToasts((prev) => [...prev.slice(-2), { id, message, onUndo }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  };

  // Sets a resource to an exact clamped value with Undo.
  const setResourceValue = (res: SpikeResource, nextRaw: number) => {
    const key = `${activeChar.id}:${res.id}`;
    const current = resourceOverrides[key] ?? res.value;
    const next = Math.max(0, Math.min(res.max, nextRaw));
    if (next === current) return;
    setResourceOverrides((prev) => ({ ...prev, [key]: next }));
    const delta = next - current;
    const sign = delta > 0 ? `+${delta}` : `${delta}`;
    pushToast(`${res.label} ${sign} (${next}/${res.max})`, () => {
      setResourceOverrides((prev) => ({ ...prev, [key]: current }));
    });
  };

  const applyDelta = (res: SpikeResource, delta: number) => {
    const key = `${activeChar.id}:${res.id}`;
    const current = resourceOverrides[key] ?? res.value;
    setResourceValue(res, current + delta);
  };

  const primaryResources = activeChar.resources.filter((r) => !r.secondary);
  const secondaryResources = activeChar.resources.filter((r) => r.secondary);
  const shownSecondary = showEmptyAmmo
    ? secondaryResources
    : secondaryResources.filter((r) => (resourceOverrides[`${activeChar.id}:${r.id}`] ?? r.value) > 0);

  const anchors = activeChar.stats.filter((s) => s.tier === "anchor");
  const modifiers = activeChar.stats.filter((s) => s.tier === "modifier");
  const metaStats = activeChar.stats.filter((s) => s.tier === "meta");
  const hasCombatLedger = (activeChar.weapons?.length ?? 0) > 0 || (activeChar.features?.length ?? 0) > 0;
  const sheetTabs: readonly SheetPanel[] = hasCombatLedger ? ["core", "combat", "gear"] : ["core", "gear"];
  const effectiveSubtab: SheetPanel = sheetTabs.includes(subtab) ? subtab : "core";

  const openStatBreakdown = (item: SpikeStat | SpikeRatedRow) => {
    if (!item.breakdown || item.breakdown.length === 0) return;
    const val = "value" in item ? item.value : (item.total ?? item.rating);
    setDrawer({ kind: "stat", title: `${item.label} (${val})`, cite: item.cite, breakdown: item.breakdown });
  };

  const turnText = inFight
    ? isMyTurn
      ? `R${dataset.round} · ${longLabels ? longOverrides.turnLabel : "YOUR TURN"}`
      : `R${dataset.round} · ${acting?.name ?? "Acting"}`
    : dataset.sessionLabel;

  const hasThumbAction = isMyTurn || activeTest !== null;
  const tableCodex = dataset.codex.filter((e) => e.visibility === "Table");

  return (
    <div className="ls-phone-shell surface-table">
      <LiveDock
        turnText={turnText}
        turnActive={isMyTurn}
        offline={offline}
        offlineText={longLabels ? longOverrides.offlineLabel : "NO SIGNAL · SHOWING LAST SYNCED STATE"}
        openTestCount={activeTest ? 1 : 0}
        clocksCount={clocks.length}
        onExpand={() => setDrawer((curr) => (curr?.kind === "table" ? null : { kind: "table" }))}
      />

      {/* Compact Identity & Top-Pinned Conditions Header + Drawer Triggers */}
      <header className="ls-char-head">
        <div className="ls-char-top">
          <div className="ls-avatar" style={{ borderColor: MARKER_VARS[activeChar.marker] }} aria-hidden="true">
            {activeChar.initials}
          </div>
          <div className="ls-char-id">
            <h2 className="ls-char-name">{activeChar.name}</h2>
            <p className="ls-char-role">{activeChar.role}</p>
          </div>
          {isMyTurn && <span className="ls-turn-tag">ACTING</span>}
          <div className="ls-phone-head-actions">
            <button
              type="button"
              className="ls-icon-btn ls-head-icon-btn"
              aria-label="Open table codex and handouts"
              aria-pressed={drawer?.kind === "codexList" || drawer?.kind === "codex"}
              title="Codex & Handouts"
              onClick={() =>
                setDrawer((curr) => (curr?.kind === "codexList" || curr?.kind === "codex" ? null : { kind: "codexList" }))
              }
            >
              <GameIcon name="codex" size={17} />
            </button>
            <button
              type="button"
              className="ls-icon-btn ls-head-icon-btn"
              aria-label="Sheet options"
              aria-pressed={drawer?.kind === "menu"}
              title="Sheet Options"
              onClick={() => setDrawer((curr) => (curr?.kind === "menu" ? null : { kind: "menu" }))}
            >
              <MoreHorizontal size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Smart Character Switcher: inline pills for 2-3 chars; compact sheet trigger for >3 chars */}
        {visibleChars.length > 1 && visibleChars.length <= 3 && (
          <div className="ls-char-switch" role="tablist" aria-label="Held characters">
            {visibleChars.map((c, idx) => {
              const active = c.id === activeChar.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className="ls-char-pill"
                  onClick={() => setCharIdx(idx)}
                >
                  <span className="ls-dot" style={{ background: MARKER_VARS[c.marker] }} aria-hidden="true" />
                  <span>{c.shortName}</span>
                </button>
              );
            })}
          </div>
        )}

        {visibleChars.length > 3 && (
          <button
            type="button"
            className="ls-char-picker-btn"
            onClick={() => setDrawer({ kind: "chars" })}
          >
            <Users size={14} aria-hidden="true" />
            <span className="ls-char-picker-text">
              Switch Character ({(charIdx % visibleChars.length) + 1} of {visibleChars.length})
            </span>
            <ChevronDown size={15} aria-hidden="true" />
          </button>
        )}

        {activeChar.conditions.length > 0 && (
          <div className="ls-cond-strip" aria-label="Active conditions">
            {activeChar.conditions.map((cond, idx) => {
              const displayCond =
                longLabels && idx === 0 ? { ...cond, label: longOverrides.firstCondition } : cond;
              return (
                <StatusBadge
                  key={cond.id}
                  condition={displayCond}
                  compact
                  onClick={() => setDrawer({ kind: "condition", condition: displayCond })}
                />
              );
            })}
          </div>
        )}
      </header>

      {/* Single-Screen Character Sheet Canvas (No Bottom Tab Bar) */}
      <main className="ls-phone-main" data-thumb-bar={hasThumbAction || undefined}>
        <AnimatePresence mode="wait" initial={false}>
          <m.div
            key={`sheet-${activeChar.id}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={SPRINGS.effect}
            className="ls-stack"
          >
            {/* Primary Vitals Only */}
            <section className="ls-panel" aria-label="Primary vitals">
              {(primaryResources.length > 0 ? primaryResources : activeChar.resources.slice(0, 3)).map((res, idx) => {
                const key = `${activeChar.id}:${res.id}`;
                const liveVal = resourceOverrides[key] ?? res.value;
                const label = longLabels && idx === 0 ? longOverrides.firstResource : res.label;
                if (res.max <= PIP_MAX) {
                  return (
                    <PipTrack
                      key={res.id}
                      label={label}
                      value={liveVal}
                      max={res.max}
                      note={res.refill}
                      direction={res.direction}
                      onSet={(next) => setResourceValue(res, next)}
                    />
                  );
                }
                return (
                  <VitalMeter
                    key={res.id}
                    label={label}
                    value={liveVal}
                    max={res.max}
                    note={res.refill}
                    direction={res.direction}
                    icon={dataset.kind === "board" ? (res.id === "coin" ? "coin" : "trophy") : "heart"}
                    onDelta={(d) => applyDelta(res, d)}
                    onOpenKeypad={() => setDrawer({ kind: "keypad", resource: { ...res, value: liveVal, label } })}
                  />
                );
              })}
            </section>

            {/* Clean Inline Sheet Switcher (Stats | Loadout | Gear) */}
            <div
              className="ls-seg-bar"
              data-cols={sheetTabs.length}
              role="tablist"
              aria-label="Sheet sections"
            >
              {sheetTabs.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="tab"
                  aria-selected={effectiveSubtab === s}
                  className="ls-seg-btn"
                  onClick={() => setSubtab(s)}
                >
                  {effectiveSubtab === s && (
                    <m.span layoutId="player-subtab-pill" className="ls-seg-pill" transition={SPRINGS.snappy} />
                  )}
                  <span className="ls-seg-label">
                    {s === "core" ? "Stats" : s === "combat" ? "Loadout" : `Gear (${activeChar.gear.length})`}
                  </span>
                </button>
              ))}
            </div>

            {effectiveSubtab === "core" && (
              <div className="ls-stack">
                {anchors.length > 0 && (
                  <section className="ls-anchor-grid" aria-label="Combat anchors">
                    {anchors.map((stat) => {
                      const icon = statIconFor(stat.id);
                      return stat.derived && stat.breakdown ? (
                        <m.button
                          key={stat.id}
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          transition={SPRINGS.snappy}
                          className="ls-anchor-tile is-derived"
                          onClick={() => openStatBreakdown(stat)}
                        >
                          <span className="ls-metric-label">
                            {icon && <GameIcon name={icon} size={13} className="ls-inline-icon" />}
                            {stat.label}
                          </span>
                          <strong className="ls-anchor-val ls-num">{stat.value}</strong>
                          <span className="ls-metric-cue">
                            Math <ArrowUpRight size={11} aria-hidden="true" />
                          </span>
                        </m.button>
                      ) : (
                        <div key={stat.id} className="ls-anchor-tile">
                          <span className="ls-metric-label">
                            {icon && <GameIcon name={icon} size={13} className="ls-inline-icon" />}
                            {stat.label}
                          </span>
                          <strong className="ls-anchor-val ls-num">{stat.value}</strong>
                        </div>
                      );
                    })}
                  </section>
                )}

                {activeChar.ratedRows && activeChar.ratedRows.length > 0 && (
                  <section className="ls-panel ls-stack" aria-label="Attributes and skills">
                    <div className="ls-kicker">ATTRIBUTES &amp; SKILLS (TAP FOR MATH)</div>
                    <div className="ls-rated-grid">
                      {activeChar.ratedRows.map((row) => (
                        <button
                          key={row.id}
                          type="button"
                          className="ls-rated-row"
                          onClick={() => openStatBreakdown(row)}
                        >
                          <span className="ls-rated-name">{row.label}</span>
                          <span className="ls-rated-nums ls-num">
                            {row.total && row.total !== row.rating && (
                              <span className="ls-rated-base">{row.rating}</span>
                            )}
                            <strong>{row.total ?? row.rating}</strong>
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {modifiers.length > 0 && (
                  <section className="ls-mod-grid" aria-label="Attributes and modifiers">
                    {modifiers.map((stat) =>
                      stat.derived && stat.breakdown ? (
                        <button
                          key={stat.id}
                          type="button"
                          className="ls-mod-tile is-derived"
                          onClick={() => openStatBreakdown(stat)}
                        >
                          <span className="ls-metric-label">{stat.label}</span>
                          <strong className="ls-mod-val ls-num">{stat.value}</strong>
                        </button>
                      ) : (
                        <div key={stat.id} className="ls-mod-tile">
                          <span className="ls-metric-label">{stat.label}</span>
                          <strong className="ls-mod-val ls-num">{stat.value}</strong>
                        </div>
                      ),
                    )}
                  </section>
                )}

                {metaStats.length > 0 && (
                  <section className="ls-meta-strip" aria-label="Secondary details">
                    {metaStats.map((stat) => (
                      <div key={stat.id} className="ls-meta-chip">
                        <span className="ls-muted ls-xs">{stat.label}</span>
                        <strong className="ls-num">{stat.value}</strong>
                      </div>
                    ))}
                  </section>
                )}
              </div>
            )}

            {effectiveSubtab === "combat" && (
              <div className="ls-stack">
                {activeChar.weapons && activeChar.weapons.length > 0 && (
                  <section className="ls-panel ls-list-stack" aria-label="Weapons">
                    <div className="ls-kicker">WEAPONS</div>
                    {activeChar.weapons.map((w, i) => (
                      <div key={`${w.name}-${i}`} className="ls-weapon-card">
                        <div className="ls-weapon-head">
                          <GameIcon name="combat" size={14} className="ls-inline-icon" />
                          <strong>{w.name}</strong>
                        </div>
                        <div className="ls-weapon-stats ls-num">{w.stats}</div>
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
                  </section>
                )}

                {activeChar.features && activeChar.features.length > 0 && (
                  <section className="ls-panel ls-list-stack" aria-label="Talents and abilities">
                    <div className="ls-kicker">TALENTS · ABILITIES · POWERS</div>
                    {activeChar.features.map((f, i) => (
                      <div key={`${f.name}-${i}`} className="ls-weapon-card">
                        <div className="ls-section-head">
                          <strong>{f.name}</strong>
                          <span className="ls-pill">{f.cite ? `${f.kind} · ${f.cite}` : f.kind}</span>
                        </div>
                        {f.meta && <div className="ls-muted ls-xs ls-num">{f.meta}</div>}
                        {f.summary && <p className="ls-item-note">{f.summary}</p>}
                      </div>
                    ))}
                  </section>
                )}
              </div>
            )}

            {effectiveSubtab === "gear" && (
              <div className="ls-stack">
                {secondaryResources.length > 0 && (
                  <section className="ls-panel ls-stack" aria-label="Ammo and stores">
                    <div className="ls-section-head">
                      <div className="ls-kicker">AMMO &amp; STORES</div>
                      <button
                        type="button"
                        className="ls-chip-btn"
                        onClick={() => setShowEmptyAmmo((v) => !v)}
                      >
                        {showEmptyAmmo ? "Hide empty" : `Show all (${secondaryResources.length})`}
                      </button>
                    </div>
                    {shownSecondary.length === 0 ? (
                      <p className="ls-muted ls-xs">All ammo/stores at 0. Tap Show all to adjust.</p>
                    ) : (
                      shownSecondary.map((res) => {
                        const key = `${activeChar.id}:${res.id}`;
                        const liveVal = resourceOverrides[key] ?? res.value;
                        return (
                          <VitalMeter
                            key={res.id}
                            label={res.label}
                            value={liveVal}
                            max={res.max}
                            direction={res.direction}
                            icon="gear"
                            onDelta={(d) => applyDelta(res, d)}
                            onOpenKeypad={() => setDrawer({ kind: "keypad", resource: { ...res, value: liveVal } })}
                          />
                        );
                      })
                    )}
                  </section>
                )}

                <section className="ls-panel ls-list-stack" aria-label="Equipment and items">
                  <div className="ls-kicker">ARMOUR &amp; GEAR</div>
                  {activeChar.gear.length === 0 ? (
                    <p className="ls-muted">No carried gear listed.</p>
                  ) : (
                    activeChar.gear.map((item, idx) => (
                      <div key={`${item.name}-${idx}`} className="ls-item-row">
                        <div>
                          <strong className="ls-item-name">{item.name}</strong>
                          {item.note && <p className="ls-item-note">{item.note}</p>}
                        </div>
                        <span className="ls-pill">{item.tag}</span>
                      </div>
                    ))
                  )}
                </section>
              </div>
            )}
          </m.div>
        </AnimatePresence>
      </main>

      {/* Floating Bottom Thumb-Zone Action Pill (Directly at Bottom Edge) */}
      <AnimatePresence>
        {hasThumbAction && (
          <m.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 20, opacity: 0 }}
            transition={SPRINGS.snappy}
            className="ls-thumb-bar"
          >
            {activeTest && (
              <m.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={SPRINGS.snappy}
                className="ls-thumb-btn is-accent"
                onClick={() => setDrawer({ kind: "test" })}
              >
                <GameIcon name="d20" size={17} />
                <span>Roll: {activeTest.title}</span>
              </m.button>
            )}
            {isMyTurn && (
              <m.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={SPRINGS.snappy}
                className="ls-thumb-btn is-primary"
                onClick={() => {
                  onNextTurn();
                  pushToast("Ended turn");
                }}
              >
                <span>Done Turn</span>
                <ArrowRight size={16} aria-hidden="true" />
              </m.button>
            )}
          </m.div>
        )}
      </AnimatePresence>

      <UndoToastStack toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />

      {/* Single Non-Stacking Bottom Sheet Drawer for Table, Codex, Menu, Switcher & Breakdowns */}
      <SpringSheet
        open={drawer !== null}
        tall={drawer?.kind === "table" || drawer?.kind === "codexList" || drawer?.kind === "codex"}
        onBack={
          drawer?.kind === "codex" && drawer.fromList
            ? () => setDrawer({ kind: "codexList" })
            : undefined
        }
        title={
          drawer?.kind === "table"
            ? dataset.kind === "board"
              ? `Standings · Round ${dataset.round}`
              : inFight
                ? `Table · Round ${dataset.round}`
                : "Table Status"
            : drawer?.kind === "codexList"
              ? "Codex & Handouts"
              : drawer?.kind === "menu"
                ? "Sheet Options"
                : drawer?.kind === "chars"
                  ? `Switch Character (${visibleChars.length})`
                  : drawer?.kind === "keypad"
                    ? drawer.resource.label
                    : drawer?.kind === "stat"
                      ? drawer.title
                      : drawer?.kind === "condition"
                        ? drawer.condition.label
                        : drawer?.kind === "codex"
                          ? drawer.entry.title
                          : drawer?.kind === "test"
                            ? activeTest?.title ?? "Called Test"
                            : ""
        }
        kicker={
          drawer?.kind === "table"
            ? dataset.sceneTitle
            : drawer?.kind === "codexList"
              ? `${tableCodex.length} SHARED ENTRIES`
              : drawer?.kind === "stat"
                ? drawer.cite ?? "DERIVED BREAKDOWN"
                : drawer?.kind === "codex"
                  ? drawer.entry.kind
                  : drawer?.kind === "test"
                    ? "PHYSICAL DICE ROLL"
                    : undefined
        }
        onClose={() => setDrawer(null)}
      >
        {drawer?.kind === "table" && (
          <div className="ls-stack">
            {activeTest && (
              <div className="ls-callout">
                <div className="ls-kicker">OPEN TEST</div>
                <strong>{activeTest.title}</strong>
                <p className="ls-muted">{activeTest.targetNote}</p>
                <button
                  type="button"
                  className="ls-btn is-primary ls-btn-sm"
                  onClick={() => setDrawer({ kind: "test" })}
                >
                  <GameIcon name="d20" size={15} />
                  <span>Report Roll</span>
                </button>
              </div>
            )}

            <section className="ls-stack">
              <div className="ls-kicker">
                {dataset.kind === "board"
                  ? "STANDINGS"
                  : inFight
                    ? "INITIATIVE ORDER"
                    : "PARTY SNAPSHOT"}
              </div>
              <div className="ls-list-stack">
                {combatants.map((c) => (
                  <div key={c.id} className="ls-order-row" data-side={c.side} data-state={c.state}>
                    <span className="ls-dot" style={{ background: MARKER_VARS[c.marker] }} aria-hidden="true" />
                    <span className="ls-order-init ls-num">{c.initiative}</span>
                    <div className="ls-order-body">
                      <strong className="ls-order-name">{c.name}</strong>
                      {c.conditions.length > 0 && (
                        <span className="ls-muted ls-xs">{c.conditions.map((x) => x.label).join(" · ")}</span>
                      )}
                    </div>
                    {dataset.kind === "board" ? (
                      <strong className="ls-num">{c.hp} VP</strong>
                    ) : (
                      <span className="ls-state-word" data-state={c.state}>
                        {inFight ? c.state : `${c.hp}/${c.maxHp}`}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {clocks.length > 0 && (
              <>
                <div className="ls-divider" />
                <section className="ls-stack">
                  <div className="ls-kicker">SHARED CLOCKS</div>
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

            {dataset.recap && (
              <>
                <div className="ls-divider" />
                <section className="ls-stack">
                  <div className="ls-kicker">SESSION RECAP</div>
                  <p className="ls-muted">{dataset.recap}</p>
                </section>
              </>
            )}
          </div>
        )}

        {drawer?.kind === "codexList" && (
          <div className="ls-stack">
            <section className="ls-beat-card">
              <div className="ls-kicker">{dataset.spotlight.kicker}</div>
              <strong>{dataset.spotlight.title}</strong>
              <p className="ls-muted">{dataset.spotlight.body}</p>
              {dataset.spotlight.clues.length > 0 && (
                <ul className="ls-clue-list">
                  {dataset.spotlight.clues.map((clue) => (
                    <li key={clue}>{clue}</li>
                  ))}
                </ul>
              )}
            </section>

            <section className="ls-stack">
              <div className="ls-kicker">SHARED CODEX</div>
              <div className="ls-list-stack">
                {tableCodex.slice(0, 18).map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="ls-codex-item"
                    onClick={() => setDrawer({ kind: "codex", entry, fromList: true })}
                  >
                    <strong>{entry.title}</strong>
                    <span className="ls-pill">{entry.kind}</span>
                  </button>
                ))}
                {tableCodex.length === 0 && <p className="ls-muted">No handouts shared to table yet.</p>}
              </div>
            </section>
          </div>
        )}

        {drawer?.kind === "menu" && (
          <div className="ls-stack">
            <p className="ls-muted">Housekeeping stays tucked in this drawer instead of taking up sheet space.</p>
            <div className="ls-row-wrap">
              <button
                type="button"
                className="ls-btn"
                onClick={() => {
                  setDrawer(null);
                  pushToast("Prepared printable character sheet");
                }}
              >
                <Printer size={16} aria-hidden="true" />
                <span>Print Sheet</span>
              </button>
              <button
                type="button"
                className="ls-btn"
                onClick={() => {
                  setDrawer(null);
                  pushToast("Portrait picker opened");
                }}
              >
                <ImageIcon size={16} aria-hidden="true" />
                <span>Change Portrait</span>
              </button>
            </div>
            <HoldButton
              label="Hold to Leave Table"
              holdingLabel="Keep holding…"
              onConfirm={() => {
                setDrawer(null);
                pushToast("Left table (spike preview)");
              }}
            />
          </div>
        )}

        {drawer?.kind === "chars" && (
          <div className="ls-list-stack">
            {visibleChars.map((c, idx) => (
              <button
                key={c.id}
                type="button"
                className="ls-codex-item"
                data-selected={c.id === activeChar.id || undefined}
                onClick={() => {
                  setCharIdx(idx);
                  setDrawer(null);
                }}
              >
                <div className="ls-char-top">
                  <div className="ls-avatar" style={{ borderColor: MARKER_VARS[c.marker] }}>
                    {c.initials}
                  </div>
                  <div>
                    <strong>{c.name}</strong>
                    <span className="ls-muted ls-xs">{c.role}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}

        {drawer?.kind === "test" && activeTest && (
          <div className="ls-stack">
            <p className="ls-muted">{activeTest.targetNote}</p>
            <button
              type="button"
              className="ls-btn is-primary"
              onClick={() => {
                setTestDone(true);
                setDrawer(null);
                pushToast("Reported physical roll to GM", () => setTestDone(false));
              }}
            >
              Confirm Physical Roll Result
            </button>
          </div>
        )}

        {drawer?.kind === "keypad" && (
          <div className="ls-stack">
            <div className="ls-keypad-readout ls-num">
              {resourceOverrides[`${activeChar.id}:${drawer.resource.id}`] ?? drawer.resource.value}
              <span> / {drawer.resource.max}</span>
            </div>
            <div className="ls-keypad-grid">
              {QUICK_DELTAS.map((d) => {
                const isHarmful = drawer.resource.direction === "harm" ? d > 0 : d < 0;
                return (
                  <m.button
                    key={d}
                    type="button"
                    whileTap={{ scale: 0.94 }}
                    transition={SPRINGS.snappy}
                    className={isHarmful ? "ls-key-btn is-hurt" : "ls-key-btn is-heal"}
                    onClick={() => applyDelta(drawer.resource, d)}
                  >
                    {d > 0 ? `+${d}` : d}
                  </m.button>
                );
              })}
            </div>
            <p className="ls-muted">Drag sheet down or tap outside to close. Every change is undoable.</p>
          </div>
        )}

        {drawer?.kind === "stat" && (
          <dl className="ls-breakdown">
            {drawer.breakdown.map((line, i) => (
              <div key={`${line.source}-${i}`} className="ls-breakdown-row">
                <dt>{line.source}</dt>
                <dd className="ls-num">{line.delta}</dd>
              </div>
            ))}
          </dl>
        )}

        {drawer?.kind === "condition" && (
          <div className="ls-stack">
            <StatusBadge condition={drawer.condition} />
            <p>{drawer.condition.summary}</p>
          </div>
        )}

        {drawer?.kind === "codex" && (
          <div className="ls-stack">
            <p>{drawer.entry.summary}</p>
            {drawer.entry.fields.length > 0 && (
              <dl className="ls-breakdown">
                {drawer.entry.fields.map((f) => (
                  <div key={f.label} className="ls-breakdown-row">
                    <dt>{f.label}</dt>
                    <dd>{f.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        )}
      </SpringSheet>
    </div>
  );
}
