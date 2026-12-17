import { getLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { localRuleset } from "@inconsistable/rules-engine";

import { apiGet, readLobby } from "@/app/server-api";
import { RulesReply } from "@/lib/library/library";

import { LayoutSpike } from "./layout-spike";
import type { LiveCampaignSummary } from "./live-adapter";

export const metadata = {
  title: "Layout & Data Spike · InconsisTable",
};

// Loads the caller's active local campaigns and their pinned rulesets for read-only layout testing.
async function loadLiveCampaigns(): Promise<LiveCampaignSummary[]> {
  const lobby = await readLobby();
  if (!lobby) return [];
  const locale = await getLocale();
  const seen = new Set<string>();
  const rooms = [...lobby.mine, ...lobby.seated].filter((r) => {
    if (seen.has(r.id)) return false;
    seen.add(r.id);
    return true;
  });

  const summaries = await Promise.all(
    rooms.slice(0, 6).map(async (room): Promise<LiveCampaignSummary> => {
      try {
        const res = await apiGet(`/api/campaigns/${room.id}/rules?limit=1`);
        const parsed = RulesReply.safeParse(res.ok ? await res.json() : null);
        const ruleset = parsed.success ? localRuleset(parsed.data.ruleset?.manifest, locale) : null;
        return { id: room.id, name: room.name, ruleset };
      } catch {
        return { id: room.id, name: room.name, ruleset: null };
      }
    }),
  );
  return summaries;
}

// Dev only: interactive preview of the proposed Phone, GM Tablet/Desktop, and TV layouts.
// Answers 404 outside `next dev`, matching /dev/seed and /dev/world.
export default async function LayoutSpikePage() {
  if (process.env.NODE_ENV !== "development") notFound();
  const liveCampaigns = await loadLiveCampaigns();
  return <LayoutSpike liveCampaigns={liveCampaigns} />;
}
