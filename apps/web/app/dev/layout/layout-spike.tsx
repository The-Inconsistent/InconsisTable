"use client";
import { Maximize2, Minimize2 } from "lucide-react";
import { domMax, LazyMotion, MotionConfig } from "motion/react";
import { useEffect, useMemo, useState } from "react";

import { ThemeSwitch } from "@/components/ui/theme-switch/theme-switch";
import { useTable } from "@/hooks/use-table/use-table";

import {
  MOCK_DATASETS,
  SURFACES,
  type MockDatasetMode,
  type SurfaceMode,
  type TvMode,
} from "./constants";
import {
  LONG_LABEL_OVERRIDES,
  SPIKE_DATASETS,
  type SpikeClock,
  type SpikeCombatant,
  type SpikeCondition,
  type SpikeDataset,
} from "./data";
import { GmView } from "./gm-view";
import "./layout-spike.css";
import { adaptLiveCampaign, type LiveCampaignSummary } from "./live-adapter";
import { PlayerView } from "./player-view";
import { TvView } from "./tv-view";

// Orders combatants: ACTING first, READY by initiative desc, DONE by initiative desc, DOWN last.
function sortCombatants(list: readonly SpikeCombatant[]): SpikeCombatant[] {
  const rank = { ACTING: 0, READY: 1, DONE: 2, DOWN: 3 } as const;
  return [...list].sort((a, b) => {
    const r = rank[a.state] - rank[b.state];
    return r !== 0 ? r : b.initiative - a.initiative;
  });
}

type SourceChoice =
  | { kind: "mock"; id: MockDatasetMode }
  | { kind: "live"; campaign: LiveCampaignSummary };

// Connects read-only to one live campaign via the app's real useTable socket hook and hands the adapted snapshot to the stage.
function LiveCampaignBridge({
  campaign,
  render,
}: {
  campaign: LiveCampaignSummary;
  render: (dataset: SpikeDataset | null, syncing: boolean) => React.ReactNode;
}) {
  const { state, codex } = useTable(campaign.id);
  const adapted = useMemo(
    () => (state ? adaptLiveCampaign({ state, codex, ruleset: campaign.ruleset }) : null),
    [state, codex, campaign.ruleset],
  );
  return <>{render(adapted, !state)}</>;
}

// Interactive sandbox state scoped to one dataset key so switching sources cleanly resets local sandbox mutations.
function SpikeWorkspace({
  dataset,
  surface,
  inFight,
  openTest,
  offline,
  multiChar,
  longLabels,
  fullscreen,
  tvMode,
  onSetInFight,
  onSetTvMode,
}: {
  dataset: SpikeDataset;
  surface: SurfaceMode;
  inFight: boolean | null;
  openTest: boolean;
  offline: boolean;
  multiChar: boolean;
  longLabels: boolean;
  fullscreen: boolean;
  tvMode: TvMode;
  onSetInFight: (v: boolean) => void;
  onSetTvMode: (m: TvMode) => void;
}) {
  const [round, setRound] = useState(dataset.round);
  const effectiveFight = inFight !== null ? inFight : (dataset.hasLiveEncounter ?? true);
  const [combatants, setCombatants] = useState<SpikeCombatant[]>(() =>
    dataset.kind === "board" ? [...dataset.combatants] : sortCombatants(dataset.combatants),
  );
  const [clocks, setClocks] = useState<SpikeClock[]>(() => [...dataset.clocks]);

  // Advances turn order so FLIP spring animations visibly reorder rows.
  const handleNextTurn = () => {
    setCombatants((prev) => {
      const alive = prev.filter((c) => c.state !== "DOWN");
      if (alive.length === 0) return prev;
      const actingIdx = prev.findIndex((c) => c.state === "ACTING");
      const nextReadyIdx = prev.findIndex((c) => c.state === "READY");

      if (nextReadyIdx !== -1) {
        const updated = prev.map((c, i) => {
          if (i === actingIdx) return { ...c, state: "DONE" as const };
          if (i === nextReadyIdx) return { ...c, state: "ACTING" as const };
          return c;
        });
        return dataset.kind === "board" ? updated : sortCombatants(updated);
      }

      setRound((r) => r + 1);
      const reset = prev.map((c) => (c.state === "DOWN" ? c : { ...c, state: "READY" as const }));
      const ordered = dataset.kind === "board" ? reset : [...reset].sort((a, b) => b.initiative - a.initiative);
      let picked = false;
      const wrapped = ordered.map((c) => {
        if (!picked && c.state !== "DOWN") {
          picked = true;
          return { ...c, state: "ACTING" as const };
        }
        return c;
      });
      return dataset.kind === "board" ? wrapped : sortCombatants(wrapped);
    });
  };

  // Applies HP/Wounds/VP delta locally in the sandbox without writing to the database.
  const handleDamageCombatant = (id: string, delta: number) => {
    setCombatants((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const hp = Math.max(0, Math.min(c.maxHp, c.hp + delta));
        if (dataset.kind === "board") return { ...c, hp };
        const isDown = c.direction === "harm" ? hp >= c.maxHp && c.maxHp > 0 : hp === 0;
        const state = isDown ? "DOWN" : c.state === "DOWN" && !isDown ? "READY" : c.state;
        return { ...c, hp, state };
      }),
    );
  };

  // Toggles a condition badge on a combatant locally in the sandbox.
  const handleToggleCondition = (combatantId: string, cond: SpikeCondition) => {
    setCombatants((prev) =>
      prev.map((c) => {
        if (c.id !== combatantId) return c;
        const exists = c.conditions.some((x) => x.id === cond.id);
        return {
          ...c,
          conditions: exists ? c.conditions.filter((x) => x.id !== cond.id) : [...c.conditions, cond],
        };
      }),
    );
  };

  // Toggles DOWN status and re-sorts so row glides smoothly to bottom/back up.
  const handleToggleDown = (id: string) => {
    setCombatants((prev) =>
      sortCombatants(
        prev.map((c) => {
          if (c.id !== id) return c;
          return c.state === "DOWN"
            ? { ...c, state: "READY", hp: Math.max(1, c.hp) }
            : { ...c, state: "DOWN", hp: 0 };
        }),
      ),
    );
  };

  // Ticks a clock segment locally in the sandbox.
  const handleTickClock = (id: string) => {
    setClocks((prev) =>
      prev.map((clk) => (clk.id === id ? { ...clk, filled: (clk.filled + 1) % (clk.segments + 1) } : clk)),
    );
  };

  // Starts / ends encounter locally in the sandbox.
  const handleStartFight = () => {
    onSetInFight(true);
    onSetTvMode("combat");
  };
  const handleEndFight = () => {
    onSetInFight(false);
    onSetTvMode("between");
  };

  const handleSpotlightTv = () => {
    onSetTvMode("spotlight");
  };

  return (
    <div className="ls-stage" data-surface={surface} data-fullscreen={fullscreen || undefined}>
      {(surface === "phone" || surface === "responsive") && (
        <div
          className={
            fullscreen ? "ls-frame-fullscreen" : surface === "phone" ? "ls-frame-phone" : "ls-frame-fluid"
          }
        >
          <PlayerView
            dataset={dataset}
            inFight={effectiveFight}
            openTest={openTest}
            offline={offline}
            multiChar={multiChar}
            longLabels={longLabels}
            longOverrides={LONG_LABEL_OVERRIDES}
            clocks={clocks}
            combatants={combatants}
            onNextTurn={handleNextTurn}
            onTickClock={handleTickClock}
          />
        </div>
      )}

      {surface === "tablet" && (
        <div className={fullscreen ? "ls-frame-fullscreen" : "ls-frame-tablet"}>
          <GmView
            dataset={dataset}
            inFight={effectiveFight}
            openTest={openTest}
            offline={offline}
            longLabels={longLabels}
            longOverrides={LONG_LABEL_OVERRIDES}
            combatants={combatants}
            clocks={clocks}
            round={round}
            fullscreen={fullscreen}
            onStartFight={handleStartFight}
            onNextTurn={handleNextTurn}
            onDamageCombatant={handleDamageCombatant}
            onToggleCondition={handleToggleCondition}
            onToggleDown={handleToggleDown}
            onTickClock={handleTickClock}
            onEndFight={handleEndFight}
            onSpotlightTv={handleSpotlightTv}
          />
        </div>
      )}

      {surface === "tv" && (
        <div className={fullscreen ? "ls-frame-fullscreen" : "ls-frame-tv"}>
          <TvView
            dataset={dataset}
            tvMode={tvMode}
            openTest={openTest}
            offline={offline}
            round={round}
            combatants={combatants}
            clocks={clocks}
            fullscreen={fullscreen}
            onSwitchMode={onSetTvMode}
          />
        </div>
      )}
    </div>
  );
}

export function LayoutSpike({ liveCampaigns }: { liveCampaigns: readonly LiveCampaignSummary[] }) {
  const [surface, setSurface] = useState<SurfaceMode>("tablet");
  const [source, setSource] = useState<SourceChoice>(() =>
    liveCampaigns[0] ? { kind: "live", campaign: liveCampaigns[0] } : { kind: "mock", id: "rpg" },
  );
  const [fightOverride, setFightOverride] = useState<boolean | null>(null);
  const [openTest, setOpenTest] = useState(true);
  const [offline, setOffline] = useState(false);
  const [multiChar, setMultiChar] = useState(true);
  const [longLabels, setLongLabels] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [tvMode, setTvMode] = useState<TvMode>("combat");

  // Syncs with window keyboard events so Escape exits fullscreen only when no drawer dialog is open.
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector('[role="dialog"]')) {
        setFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen]);

  const toolbarInFight = fightOverride ?? (source.kind === "mock");

  const workspaceKey =
    source.kind === "mock" ? `mock-${source.id}` : `live-${source.campaign.id}`;

  return (
    <LazyMotion features={domMax}>
      <MotionConfig reducedMotion={reducedMotion ? "always" : "user"}>
        <div className="ls-root surface-app" data-fullscreen={fullscreen || undefined}>
          {/* Spike Control Toolbar (hidden in Fullscreen) */}
          {!fullscreen && (
            <header className="ls-toolbar">
              <div className="ls-toolbar-row">
                <div className="ls-toolbar-brand">
                  <strong>Layout &amp; Data Spike</strong>
                  <span className="ls-pill">Part 1 · Read-Only Sandbox</span>
                </div>

                <div className="ls-toolbar-group" role="group" aria-label="Surface preview">
                  {SURFACES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="ls-chip-btn"
                      aria-pressed={surface === s}
                      onClick={() => setSurface(s)}
                    >
                      {s === "phone"
                        ? "Phone 390px"
                        : s === "tablet"
                          ? "GM Tablet / Desktop"
                          : s === "tv"
                            ? "TV 16:9"
                            : "Player Fluid"}
                    </button>
                  ))}
                </div>

                <button type="button" className="ls-btn is-primary ls-btn-sm" onClick={() => setFullscreen(true)}>
                  <Maximize2 size={14} aria-hidden="true" />
                  <span>Fullscreen</span>
                </button>

                <ThemeSwitch />
              </div>

              <div className="ls-toolbar-row" role="group" aria-label="Data source">
                {liveCampaigns.map((c) => {
                  const selected = source.kind === "live" && source.campaign.id === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className="ls-chip-btn"
                      aria-pressed={selected}
                      onClick={() => {
                        setSource({ kind: "live", campaign: c });
                        setFightOverride(null);
                      }}
                    >
                      ● Live: {c.name}
                    </button>
                  );
                })}
                {MOCK_DATASETS.map((d) => {
                  const selected = source.kind === "mock" && source.id === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      className="ls-chip-btn"
                      aria-pressed={selected}
                      onClick={() => {
                        setSource({ kind: "mock", id: d });
                        setFightOverride(null);
                      }}
                    >
                      {d === "rpg" ? "Mock: Crunchy RPG" : "Mock: Harbor Barons"}
                    </button>
                  );
                })}
                {liveCampaigns.length === 0 && (
                  <a className="ls-mention-btn" href="/dev/seed">
                    Seed local room →
                  </a>
                )}
              </div>

              <div className="ls-toolbar-row ls-toolbar-toggles" role="group" aria-label="Stress-test toggles">
                <button
                  type="button"
                  className="ls-chip-btn"
                  aria-pressed={toolbarInFight}
                  onClick={() => {
                    const next = !toolbarInFight;
                    setFightOverride(next);
                    setTvMode(next ? "combat" : "between");
                  }}
                >
                  In Fight
                </button>
                <button
                  type="button"
                  className="ls-chip-btn"
                  aria-pressed={openTest}
                  onClick={() => setOpenTest((v) => !v)}
                >
                  Open Test
                </button>
                <button
                  type="button"
                  className="ls-chip-btn"
                  aria-pressed={offline}
                  onClick={() => setOffline((v) => !v)}
                >
                  No Signal
                </button>
                <button
                  type="button"
                  className="ls-chip-btn"
                  aria-pressed={multiChar}
                  onClick={() => setMultiChar((v) => !v)}
                >
                  Multi-Char
                </button>
                <button
                  type="button"
                  className="ls-chip-btn"
                  aria-pressed={longLabels}
                  onClick={() => setLongLabels((v) => !v)}
                >
                  Long VI Labels
                </button>
                <button
                  type="button"
                  className="ls-chip-btn"
                  aria-pressed={reducedMotion}
                  onClick={() => setReducedMotion((v) => !v)}
                >
                  Reduce Motion
                </button>
              </div>
            </header>
          )}

          {fullscreen && (
            <div className="ls-fs-fab">
              <button type="button" className="ls-chip-btn" onClick={() => setFullscreen(false)}>
                <Minimize2 size={14} aria-hidden="true" />
                <span>Exit Fullscreen (Esc)</span>
              </button>
            </div>
          )}

          {source.kind === "mock" ? (
            <SpikeWorkspace
              key={workspaceKey}
              dataset={SPIKE_DATASETS[source.id]}
              surface={surface}
              inFight={fightOverride}
              openTest={openTest}
              offline={offline}
              multiChar={multiChar}
              longLabels={longLabels}
              fullscreen={fullscreen}
              tvMode={tvMode}
              onSetInFight={setFightOverride}
              onSetTvMode={setTvMode}
            />
          ) : (
            <LiveCampaignBridge
              key={workspaceKey}
              campaign={source.campaign}
              render={(liveData, syncing) =>
                syncing || !liveData ? (
                  <div className="ls-stage">
                    <div className="ls-panel ls-stack">
                      <strong>Syncing live room “{source.campaign.name}”…</strong>
                      <p className="ls-muted">
                        Reading live snapshot via Socket.IO (read-only sandbox; edits here never mutate your DB).
                      </p>
                    </div>
                  </div>
                ) : (
                  <SpikeWorkspace
                    key={`${workspaceKey}-${liveData.combatants.length}`}
                    dataset={liveData}
                    surface={surface}
                    inFight={fightOverride}
                    openTest={openTest}
                    offline={offline}
                    multiChar={multiChar}
                    longLabels={longLabels}
                    fullscreen={fullscreen}
                    tvMode={tvMode}
                    onSetInFight={setFightOverride}
                    onSetTvMode={setTvMode}
                  />
                )
              }
            />
          )}
        </div>
      </MotionConfig>
    </LazyMotion>
  );
}
