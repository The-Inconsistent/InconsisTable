"use client";
import { useTranslations } from "next-intl";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { canInCampaign, type Me } from "@inconsistable/core-schema";
import type { ChecklistAnchor, ChecklistStep, Ruleset } from "@inconsistable/rules-engine";

import { GM_TABS, GOTO_FRAMES, type GmTab } from "@/components/gm/gm-app/constants";
import { ClocksButton } from "@/components/gm/header/clocks-button/clocks-button";
import { HeaderItems } from "@/components/gm/gm-app/components/header-items/header-items";
import { CreatureDesk } from "@/components/gm/creature-editor/creature-desk";
import { CallBand } from "@/components/gm/header/call-band/call-band";
import { CallButton } from "@/components/gm/header/call-button/call-button";
import { HeaderPools } from "@/components/gm/header/header-pools/header-pools";
import { TablesButton } from "@/components/gm/header/tables-button/tables-button";
import { HistoryButton } from "@/components/gm/header/history-button/history-button";
import { BookShelf } from "@/components/gm/book-shelf/book-shelf";
import { Codex } from "@/components/gm/codex/codex";
import { Party } from "@/components/gm/party/party";
import { Prep } from "@/components/gm/prep/prep";
import { RequestBar } from "@/components/gm/request-bar/request-bar";
import { RequestCount } from "@/components/gm/request-count/request-count";
import { RulesPanel } from "@/components/gm/rules/rules-panel";
import { RulesReader } from "@/components/rules/rules-reader/rules-reader";
import { SetupChecklist } from "@/components/gm/setup-checklist/setup-checklist";
import { PeekActions } from "@/components/gm/scene/components/peek-actions/peek-actions";
import { Scene } from "@/components/gm/scene/scene";
import { WhisperButton } from "@/components/gm/whisper-button/whisper-button";
import { ActionNotices } from "@/components/ui/action-notices/action-notices";
import { ArchivedBanner } from "@/components/ui/archived-banner/archived-banner";
import { CiteProvider } from "@/components/ui/cite/cite";
import { Peek } from "@/components/ui/peek/peek";
import { ShowingBar } from "@/components/gm/codex/components/showing-bar/showing-bar";
import { TableModePicker } from "@/components/player/run-table/table-mode-picker";
import { Tests } from "@/components/gm/tests/tests";
import { Standings } from "@/components/ui/standings/standings";
import { XCardOverlay } from "@/components/ui/xcard/xcard-overlay";
import { SettingsMenu } from "@/components/ui/settings-menu/settings-menu";
import { StatusScreen } from "@/components/ui/status-screen/status-screen";
import { TransferOffer } from "@/components/ui/transfer-offer/transfer-offer";
import { useBookServer } from "@/hooks/use-book-server/use-book-server";
import { useOwnCreatures } from "@/hooks/use-own-creatures/use-own-creatures";
import { useSpent } from "@/hooks/use-spent/use-spent";
import { useTable } from "@/hooks/use-table/use-table";
import { useWorldRefresh } from "@/hooks/use-world-refresh/use-world-refresh";
import { showsFightBar, whereabouts } from "@/lib/area/area";
import { checklistRoom, revealAnchor } from "@/lib/checklist/checklist";
import { headerItems } from "@/lib/header/header";
import { gmAddress, parseGmAddress, type GmAddress } from "@/lib/gm-address/gm-address";
import type { RulesTabData } from "@/lib/library/library";
import { pictureCount } from "@/lib/room-export/room-export";
import type { RulesView } from "@/lib/rules-reader/rules-reader";
import type { Spawnable } from "@/lib/scene-prep/scene-prep";
import { resourceLabels } from "@/lib/spend-request/spend-request";
import { localizeTests } from "@/lib/test-inputs/localize-state";

type GmAppProps = {
  me: Me;
  rules: RulesTabData | null;
  view: RulesView | null;
  /** The attached packs' creatures, for PREP's roster lines; null when they could not be read. */
  spawnable: Spawnable | null;
  quick?: boolean;
};

// The GM side of a table: the room's owner, its GMs, co-GMs (tabs filtered by scope), or an admin who opened it.
export function GmApp({ me, rules, view, spawnable: read, quick = false }: GmAppProps) {
  const t = useTranslations("gmApp");
  const tTable = useTranslations("table");
  const tStatus = useTranslations("status");
  const { spawnable, onChange: handleCreature } = useOwnCreatures(read);
  const {
    state: served,
    codex,
    online,
    send,
    draftRecap,
    books,
    requestPage,
    serveBooks,
    xcard,
    notices,
    dismissNotices,
    history,
    watchHistory,
  } = useTable(me.campaignId, view?.ruleset);
  // The api words Tests without a language; the page has the ruleset in the reader's.
  const state = useMemo(
    () => localizeTests({ state: served, ruleset: view?.ruleset ?? null }),
    [served, view?.ruleset],
  );
  const sources = view?.ruleset?.sources ?? NO_SOURCES;
  // Mounted here, not in BOOKS, so serving goes on while the GM is on another tab.
  const bookServer = useBookServer({ serveBooks, sources });
  useWorldRefresh({ rendered: view?.first.world?.versionId ?? null, live: state?.campaign.worldVersionId });
  const tabs = (Object.keys(GM_TABS) as GmTab[]).filter(
    (k) => canInCampaign({ ctx: me, perm: GM_TABS[k].perm }) && (k !== "standings" || (state?.games.length ?? 0) > 0),
  );

  // The address (house decision #111) is the state: the tab and what is open in it are read from the query. A tab the
  // seat may not open, or an id the seat does not hold, falls back (the first allowed tab, the list).
  const pathname = usePathname();
  const params = useSearchParams();
  const requested = parseGmAddress(params);
  const ids = new Set(codex?.entries.map((e) => e.id));
  const holds = (id?: string) => id === undefined || codex === null || ids.has(id);
  const address: GmAddress = !tabs.includes(requested.tab)
    ? { tab: tabs.includes("party") ? "party" : (tabs[0] ?? "rules") }
    : {
        ...requested,
        ...(holds(requested.entry) ? {} : { entry: undefined }),
        ...(holds(requested.scene) ? {} : { scene: undefined }),
        ...(holds(requested.preview) ? {} : { preview: undefined }),
      };
  const tab = address.tab;
  const query = (a: GmAddress) => gmAddress(a, params.entries());
  const settled = gmAddress(address) === gmAddress(requested);

  // Keeps the history in step with the fallback once the room is read (STANDINGS depends on it): replaced, not pushed,
  // so Back does not loop. The history is the external system this syncs with.
  useEffect(() => {
    if (state && !settled) window.history.replaceState(null, "", `${pathname}?${gmAddress(address, params.entries())}`);
  });

  // Moves the address: one step of the browser's history. Not router.push: that would re-run the server page.
  const navigate = (next: GmAddress) => {
    const to = query(next);
    if (to !== query(address)) window.history.pushState(null, "", `${pathname}?${to}`);
  };
  const openTab = (next: GmTab, inner: Omit<GmAddress, "tab"> = {}) => navigate({ tab: next, ...inner });
  // A change inside the open tab; a key left out stays as it is.
  const go = (patch: Omit<GmAddress, "tab">) => navigate({ ...address, ...patch });
  const checklist = view?.ruleset?.checklist ?? [];

  // PREP's CALL: opens TESTS with that Test selected.
  const handleCall = (testId: string) => openTab("tests", { test: testId });

  // An entry a scene, a mention or a search names: its peek over the current tab (#218); GO TO leaves for CODEX.
  const [peekId, setPeekId] = useState<string | null>(null);
  // Above the tabs: an ask is approved from any of them, and its next table is opened in the fight.
  const { spent, onSpent } = useSpent();
  const { here } = whereabouts(codex);
  const peeked = codex?.entries.find((e) => e.id === peekId);
  const handleOpenCodex = (entryId: string) => setPeekId(entryId);
  // GO TO under a peek: CODEX with that entry open, where it is edited.
  const handleGoTo = (entryId: string) => {
    setPeekId(null);
    openTab("codex", { entry: entryId });
  };

  // A checklist step's GO TO (house decision #90): its tab, the codex listing its kind, the place inside it (#200).
  const [anchor, setAnchor] = useState<ChecklistAnchor | null>(null);
  const handleGo = (goto: NonNullable<ChecklistStep["goto"]>) => {
    // A checklist step may still name the old TRACK tab: it is AREA's FIGHT layer now.
    if (goto.tab === "track") openTab("area", { layer: "fight" });
    else openTab(goto.tab, goto.kind ? { kind: goto.kind } : {});
    setAnchor(goto.anchor ?? null);
  };
  // Syncs with the DOM: looks for the place GO TO named for a few frames while its tab draws, scrolls to it, and gives up
  // when the tab never draws it (a place this seat's scopes leave out), so a later visit does not jump there.
  useEffect(() => {
    if (anchor === null) return;
    let frame = 0;
    let tries = 0;
    const look = () => {
      tries++;
      if (revealAnchor(anchor) || tries >= GOTO_FRAMES) setAnchor(null);
      else frame = requestAnimationFrame(look);
    };
    frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
  }, [anchor]);
  // A tab picked by hand: no GO TO is waiting any more.
  const handleTab = (name: GmTab) => {
    setAnchor(null);
    openTab(name);
  };

  if (!state) return <StatusScreen text={tStatus("syncing")} />;
  const inFight =
    tab === "area" &&
    showsFightBar({
      asked: address.layer,
      fighting: state.encounter !== null,
      canFight: canInCampaign({ ctx: me, perm: "encounter:run" }),
      ruleset: view?.ruleset ?? null,
    });
  return (
    <CiteProvider ruleset={view?.ruleset ?? null} books={books} requestPage={requestPage}>
      <div className="surface-table gm-shell">
        <header className="band">
          {!online && (
            <span className="badge-offline" role="status">
              {tTable("offline")}
            </span>
          )}
          <span className="header-place">
            <a href="/" aria-label={t("campaigns")}>
              ←
            </a>
            <span className="header-name">
              <span className="small">
                {[state.session && tTable("session", { number: state.session.number }), here && state.campaign.name]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <strong>{here?.title ?? state.campaign.name}</strong>
            </span>
          </span>
          <HeaderItems
            items={headerItems({
              ruleset: view?.ruleset ?? null,
              campaign: state.campaign.fields,
              encounter: state.encounter,
            })}
          />
          <span className="row">
            <HeaderPools
              me={me}
              state={state}
              codex={codex}
              ruleset={view?.ruleset ?? null}
              spawnable={spawnable}
              send={send}
            />
            {/* TESTS has the form on its page. */}
            {tab !== "tests" && canInCampaign({ ctx: me, perm: "test:call" }) && (
              <CallButton state={state} send={send} />
            )}
            {me.seat.kind === "admin" && <span className="chip">{t("header.admin")}</span>}
            {/* Whispers need a GM (house decision #93); the side that runs the session sends them. */}
            {state.campaign.tableMode === "gm" &&
              canInCampaign({ ctx: { ...me, tableMode: "gm" }, perm: "session:run" }) && (
                <WhisperButton campaignId={me.campaignId} state={state} send={send} />
              )}
            <SettingsMenu>
              {/* HISTORY is Undo's (house decision #133): the seats that may undo, event.undo's permission. */}
              {canInCampaign({ ctx: me, perm: "encounter:run" }) && (
                <HistoryButton
                  state={state}
                  ruleset={view?.ruleset ?? null}
                  send={send}
                  history={history}
                  watch={watchHistory}
                  entries={codex?.entries ?? []}
                />
              )}
              {canInCampaign({ ctx: me, perm: "encounter:run" }) && (
                <>
                  <ClocksButton clocks={state.clocks} entries={codex?.entries ?? []} send={send} />
                  {view?.ruleset && (
                    <TablesButton
                      me={me}
                      state={state}
                      ruleset={view.ruleset}
                      books={books}
                      requestPage={requestPage}
                      send={send}
                    />
                  )}
                </>
              )}
            </SettingsMenu>
          </span>
        </header>
        <XCardOverlay signal={xcard} />
        <TransferOffer me={me} state={state} send={send} />
        <nav className="tabs gm-tabs" role="tablist" aria-label={t("tabsLabel")}>
          {tabs.map((name) => (
            <button key={name} className="tab" role="tab" aria-selected={tab === name} onClick={() => handleTab(name)}>
              {t(`tabs.${name}`)}
            </button>
          ))}
        </nav>
        {!inFight && (
          <RequestBar
            me={me}
            state={state}
            labels={resourceLabels(view?.ruleset ?? null)}
            ruleset={view?.ruleset ?? null}
            send={send}
            onSpent={onSpent}
          />
        )}
        {tab !== "tests" && canInCampaign({ ctx: me, perm: "test:call" }) && (
          <CallBand state={state} send={send} onMore={() => openTab("tests")} />
        )}
        <ActionNotices notices={notices} onDismiss={dismissNotices} />
        {canInCampaign({ ctx: me, perm: "codex:reveal" }) && (
          <ShowingBar spotlight={state.spotlight} entries={codex?.entries ?? []} actors={state.actors} send={send} />
        )}
        {state.campaign.archived && (
          <ArchivedBanner
            onReopen={canInCampaign({ ctx: me, perm: "campaign:archive" }) ? () => openTab("party") : undefined}
          />
        )}
        {peekId && (
          <Peek
            entryId={peekId}
            entries={codex?.entries ?? []}
            ruleset={view?.ruleset ?? null}
            campaignId={me.campaignId}
            campaign={state.campaign.fields}
            known={view?.first.entries ?? []}
            held={[]}
            onOpen={setPeekId}
            onClose={() => setPeekId(null)}
            onGoTo={canInCampaign({ ctx: me, perm: "codex:write" }) ? handleGoTo : undefined}
            actions={
              tab === "area" &&
              peeked && (
                <PeekActions
                  key={peeked.id}
                  me={me}
                  entry={peeked}
                  here={here}
                  state={state}
                  ruleset={view?.ruleset ?? null}
                  send={send}
                  onDone={() => setPeekId(null)}
                />
              )
            }
          />
        )}
        <CreatureDesk
          me={me}
          ruleset={view?.ruleset ?? null}
          archived={state.campaign.archived}
          send={send}
          spawnable={spawnable}
          onChange={handleCreature}
        >
          <main className="page">
            {tab === "party" ? (
              <Party
                me={me}
                state={state}
                send={send}
                draftRecap={draftRecap}
                autoQr={quick}
                sheet={{ ruleset: view?.ruleset ?? null, books, requestPage }}
                entries={codex?.entries}
                setup={
                  <>
                    {checklist.length > 0 && (
                      <SetupChecklist
                        steps={checklist}
                        room={checklistRoom({ state, entries: codex?.entries ?? [], packs: view?.first.packs ?? [] })}
                        onGo={handleGo}
                        terms={view?.ruleset ? { ruleset: view.ruleset, books, requestPage } : undefined}
                      />
                    )}
                    <TableModePicker me={me} state={state} ruleset={view?.ruleset ?? null} send={send} />
                  </>
                }
              />
            ) : tab === "area" ? (
              <Scene
                me={me}
                state={state}
                codex={codex}
                send={send}
                ruleset={view?.ruleset ?? null}
                spawnable={spawnable}
                known={view?.first.entries ?? []}
                sheet={{ ruleset: view?.ruleset ?? null, books, requestPage }}
                spent={spent}
                onSpent={onSpent}
                address={address}
                onNav={go}
                onOpenCodex={handleOpenCodex}
                onOpenPrep={tabs.includes("prep") ? (scene) => openTab("prep", { scene }) : undefined}
              />
            ) : tab === "standings" ? (
              <Standings games={state.games} />
            ) : tab === "prep" ? (
              <Prep
                me={me}
                state={state}
                codex={codex}
                send={send}
                ruleset={view?.ruleset ?? null}
                spawnable={spawnable}
                onCall={handleCall}
                onOpenCodex={handleOpenCodex}
                known={view?.first.entries ?? []}
                onPlay={() => openTab("area", { layer: "area" })}
                openId={address.scene ?? null}
                onNav={go}
              />
            ) : tab === "codex" ? (
              <Codex
                kind={address.kind ?? null}
                openId={address.entry ?? null}
                onNav={go}
                me={me}
                state={state}
                codex={codex}
                send={send}
                ruleset={view?.ruleset ?? null}
                known={view?.first.entries}
                books={books}
                requestPage={requestPage}
                spawnable={spawnable}
              />
            ) : tab === "tests" ? (
              <Tests state={state} send={send} testId={address.test} />
            ) : tab === "rules" ? (
              <RulesPanel
                me={me}
                send={send}
                data={rules}
                state={state}
                ruleset={view?.ruleset ?? null}
                books={books}
                requestPage={requestPage}
                pictures={pictureCount(codex?.entries ?? [])}
              >
                {view && (
                  <RulesReader
                    campaignId={me.campaignId}
                    ruleset={view.ruleset}
                    first={view.first}
                    books={books}
                    requestPage={requestPage}
                  />
                )}
              </RulesPanel>
            ) : tab === "books" ? (
              <BookShelf server={bookServer} sources={sources} />
            ) : (
              <p className="dim">{t(`coming.${tab}`)}</p>
            )}
          </main>
        </CreatureDesk>
        <RequestCount count={state.requests.length} />
      </div>
    </CiteProvider>
  );
}

const NO_SOURCES: Ruleset["sources"] = [];
