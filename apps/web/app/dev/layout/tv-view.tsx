"use client";
import { WifiOff } from "lucide-react";
import { AnimatePresence, LayoutGroup, m } from "motion/react";

import { MARKER_VARS, SPRINGS, type TvMode } from "./constants";
import type { SpikeClock, SpikeCombatant, SpikeDataset } from "./data";
import { GameIcon } from "./icons";
import { ClockSvg, StatusBadge } from "./primitives";

type TvViewProps = {
  dataset: SpikeDataset;
  tvMode: TvMode;
  openTest: boolean;
  offline: boolean;
  round: number;
  combatants: readonly SpikeCombatant[];
  clocks: readonly SpikeClock[];
  fullscreen?: boolean;
  onSwitchMode: (mode: TvMode) => void;
};

export function TvView({
  dataset,
  tvMode,
  openTest,
  offline,
  round,
  combatants,
  clocks,
  fullscreen = false,
  onSwitchMode,
}: TvViewProps) {
  const isBoard = dataset.kind === "board";
  const acting = combatants.find((c) => c.state === "ACTING") ?? combatants[0];
  const party = combatants.filter((c) => c.side === "ally");
  const sortedLeaders = [...combatants].sort((a, b) => b.hp - a.hp);
  const maxVp = Math.max(...sortedLeaders.map((c) => c.maxHp), 1);

  return (
    <div className="ls-tv-wrap" data-fullscreen={fullscreen || undefined}>
      {!fullscreen && (
        <div className="ls-tv-switcher" role="group" aria-label="TV board state">
          {(["combat", "between", "spotlight"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className="ls-chip-btn"
              aria-pressed={tvMode === mode}
              onClick={() => onSwitchMode(mode)}
            >
              {mode === "combat"
                ? isBoard
                  ? "Scoreboard Stage"
                  : "Combat Stage"
                : mode === "between"
                  ? "Between Fights"
                  : "Spotlight Takeover"}
            </button>
          ))}
          <span className="ls-muted ls-xs">10-foot living-room legibility · zero scroll</span>
        </div>
      )}

      <div className="ls-tv-stage surface-table" data-fullscreen={fullscreen || undefined}>
        {offline && (
          <div className="ls-dock-offline ls-tv-offline" role="status">
            <WifiOff size={18} aria-hidden="true" />
            <span>NO SIGNAL · HOLDING LAST TABLE STATE</span>
          </div>
        )}

        <header className="ls-tv-head">
          <div>
            <span className="ls-tv-kicker">{dataset.sessionLabel}</span>
            <h2 className="ls-tv-title">{dataset.campaignName}</h2>
          </div>
          <div className="ls-tv-meta">
            {openTest && dataset.openTest && (
              <span className="ls-tv-test-pill">
                <GameIcon name="d20" size={18} />
                <span>
                  TEST · {dataset.openTest.reported}/{dataset.openTest.called}
                </span>
              </span>
            )}
            <span className="ls-tv-round ls-num">ROUND {round}</span>
          </div>
        </header>

        <div className="ls-tv-body">
          <AnimatePresence mode="wait" initial={false}>
            {tvMode === "combat" && isBoard && (
              <m.div
                key="tv-board-race"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={SPRINGS.effect}
                className="ls-tv-combat-grid"
              >
                {/* Board Game 10-Foot Horizontal Bar Race */}
                <section className="ls-tv-race" aria-label="Scoreboard race">
                  <div className="ls-tv-kicker">VICTORY POINT STANDINGS</div>
                  <LayoutGroup>
                    <div className="ls-tv-race-list">
                      {sortedLeaders.slice(0, 5).map((player, idx) => {
                        const pct = Math.min(100, Math.round((player.hp / maxVp) * 100));
                        return (
                          <m.div
                            key={player.id}
                            layout
                            transition={SPRINGS.spatial}
                            className="ls-tv-race-row"
                            data-acting={player.state === "ACTING" || undefined}
                          >
                            <div className="ls-tv-race-head">
                              <span className="ls-tv-rank ls-num">
                                {idx === 0 ? <GameIcon name="crown" size={22} /> : `#${idx + 1}`}
                              </span>
                              <span className="ls-dot ls-dot-lg" style={{ background: MARKER_VARS[player.marker] }} />
                              <strong className="ls-tv-race-name">{player.name}</strong>
                              <strong className="ls-tv-race-score ls-num">
                                {player.hp} <span>VP</span>
                              </strong>
                            </div>
                            <div className="ls-tv-bar ls-tv-bar-lg">
                              <m.span
                                className="ls-tv-bar-fill"
                                animate={{ width: `${pct}%` }}
                                transition={SPRINGS.spatial}
                                style={{ background: MARKER_VARS[player.marker] }}
                              />
                            </div>
                          </m.div>
                        );
                      })}
                    </div>
                  </LayoutGroup>
                </section>

                <aside className="ls-tv-right">
                  {acting && (
                    <section className="ls-tv-hero">
                      <div className="ls-tv-kicker">ACTIVE TURN</div>
                      <h3 className="ls-tv-hero-name">{acting.name}</h3>
                    </section>
                  )}
                  <div className="ls-tv-clocks">
                    {clocks.slice(0, 2).map((clk) => (
                      <ClockSvg key={clk.id} clock={clk} size={52} />
                    ))}
                  </div>
                  <div className="ls-row-wrap">
                    {dataset.pools.map((p) => (
                      <div key={p.id} className="ls-tv-pool-chip">
                        <span>{p.label}</span>
                        <strong className="ls-num">{p.value}</strong>
                      </div>
                    ))}
                  </div>
                </aside>
              </m.div>
            )}

            {tvMode === "combat" && !isBoard && (
              <m.div
                key="tv-combat"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={SPRINGS.effect}
                className="ls-tv-combat-grid"
              >
                {/* Hero Active Turn + 10-Foot Party Vitals */}
                <div className="ls-tv-left">
                  {acting && (
                    <m.section
                      key={acting.id}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={SPRINGS.spatial}
                      className="ls-tv-hero"
                      data-side={acting.side}
                    >
                      <div className="ls-tv-kicker">NOW ACTING · INIT {acting.initiative}</div>
                      <h3 className="ls-tv-hero-name">{acting.name}</h3>
                      {acting.conditions.length > 0 && (
                        <div className="ls-cond-strip">
                          {acting.conditions.map((c) => (
                            <StatusBadge key={c.id} condition={c} />
                          ))}
                        </div>
                      )}
                    </m.section>
                  )}

                  <section className="ls-tv-party-strip" aria-label="Party vitals">
                    {party.slice(0, 4).map((p) => {
                      const pct = p.maxHp > 0 ? Math.round((p.hp / p.maxHp) * 100) : 0;
                      return (
                        <div key={p.id} className="ls-tv-party-card">
                          <div className="ls-tv-party-top">
                            <span className="ls-dot ls-dot-lg" style={{ background: MARKER_VARS[p.marker] }} />
                            <strong>{p.name.split(" ")[0]}</strong>
                          </div>
                          <div className="ls-tv-bar ls-tv-bar-lg">
                            <m.span
                              className="ls-tv-bar-fill"
                              animate={{ width: `${pct}%` }}
                              transition={SPRINGS.spatial}
                            />
                          </div>
                          <strong className="ls-num ls-tv-hp">
                            {p.hp} / {p.maxHp}
                          </strong>
                        </div>
                      );
                    })}
                  </section>
                </div>

                {/* Right Rail: 10-Foot Order + Thick Clocks */}
                <div className="ls-tv-right">
                  <LayoutGroup>
                    <div className="ls-tv-rail">
                      {combatants.slice(0, 5).map((c) => (
                        <m.div
                          key={c.id}
                          layout
                          transition={SPRINGS.spatial}
                          className="ls-tv-order-item"
                          data-state={c.state}
                          data-side={c.side}
                        >
                          <span className="ls-dot ls-dot-lg" style={{ background: MARKER_VARS[c.marker] }} />
                          <span className="ls-tv-order-name">{c.name}</span>
                          <span className="ls-state-word ls-tv-state" data-state={c.state}>
                            {c.state}
                          </span>
                        </m.div>
                      ))}
                    </div>
                  </LayoutGroup>

                  {clocks.length > 0 && (
                    <div className="ls-tv-clocks">
                      {clocks.slice(0, 2).map((clk) => (
                        <ClockSvg key={clk.id} clock={clk} size={50} />
                      ))}
                    </div>
                  )}
                </div>
              </m.div>
            )}

            {tvMode === "between" && (
              <m.div
                key="tv-between"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={SPRINGS.effect}
                className="ls-tv-between-grid"
              >
                <section className="ls-tv-hero">
                  <div className="ls-tv-kicker">LAST TIME AT THE TABLE</div>
                  <p className="ls-tv-recap">{dataset.recap}</p>
                </section>
                <section className="ls-tv-right">
                  <div className="ls-tv-kicker">CLOCKS &amp; POOLS</div>
                  {clocks.length > 0 && (
                    <div className="ls-tv-clocks">
                      {clocks.map((clk) => (
                        <ClockSvg key={clk.id} clock={clk} size={54} />
                      ))}
                    </div>
                  )}
                  <div className="ls-row-wrap">
                    {dataset.pools.map((p) => (
                      <div key={p.id} className="ls-tv-pool-chip">
                        <span>{p.label}</span>
                        <strong className="ls-num">{p.value}</strong>
                      </div>
                    ))}
                  </div>
                </section>
              </m.div>
            )}

            {tvMode === "spotlight" && (
              <m.section
                key="tv-spotlight"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={SPRINGS.spatial}
                className="ls-tv-spotlight"
              >
                <div className="ls-tv-kicker">{dataset.spotlight.kicker}</div>
                <h3 className="ls-tv-hero-name">{dataset.spotlight.title}</h3>
                <p className="ls-tv-recap">{dataset.spotlight.body}</p>
                {dataset.spotlight.clues.length > 0 && (
                  <div className="ls-row-wrap">
                    {dataset.spotlight.clues.map((clue) => (
                      <span key={clue} className="ls-tv-clue-pill">
                        ◆ {clue}
                      </span>
                    ))}
                  </div>
                )}
              </m.section>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
