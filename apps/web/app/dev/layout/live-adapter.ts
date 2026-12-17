import type { Codex, CodexEntry, LiveState } from "@inconsistable/core-schema";
import { breakdownOf, campaignValues, compileRuleset, type Ruleset } from "@inconsistable/rules-engine";

import { harmOnly } from "@/lib/harm/harm";
import { sheetLinesOf } from "@/lib/ledger/table";
import { rangeOf, sectionsOf } from "@/lib/sheet/sheet";
import type { SheetRow } from "@/lib/sheet-widgets/sheet-widgets";

import type { ConditionShape, MarkerColor } from "./constants";
import type {
  SpikeCharacter,
  SpikeCodexEntry,
  SpikeCombatant,
  SpikeCondition,
  SpikeDataset,
  SpikeFeature,
  SpikeRatedRow,
  SpikeResource,
  SpikeSceneLink,
  SpikeStat,
  SpikeWeapon,
} from "./data";

export type LiveCampaignSummary = {
  id: string;
  name: string;
  ruleset: Ruleset | null;
};

const MARKER_CYCLE: readonly MarkerColor[] = ["blue", "amber", "green", "purple", "red", "white"];
const SHAPE_CYCLE: readonly ConditionShape[] = ["triangle", "diamond", "circle", "shield", "hex"];
const TONE_CYCLE: readonly ("danger" | "warn" | "ok" | "info")[] = ["danger", "warn", "info", "ok"];

const HONORIFIC_RE =
  /^(watch sergeant|sergeant|brother|sister|captain|lord|lady|commander|sir|dame|doctor|general|colonel|lieutenant|chief)\s+/i;

// Strips repeated honorific prefixes ("Brother Octavius Serren" -> "Octavius") so pills stay distinct.
export function shortNameOf(name: string): string {
  const stripped = name.trim().replace(HONORIFIC_RE, "").replace(HONORIFIC_RE, "").trim();
  const token = (stripped || name).split(/\s+/)[0] ?? name;
  return token.length > 14 ? `${token.slice(0, 13)}…` : token;
}

function initialsOf(name: string): string {
  const cleaned = name.trim().replace(HONORIFIC_RE, "").replace(HONORIFIC_RE, "").trim() || name.trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function formatFieldValue(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) return v.length > 0 ? v.join(", ") : "—";
  return String(v);
}

function firstSentence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  const dot = trimmed.search(/[.!?](\s|$)/);
  if (dot > 0 && dot < 120) return trimmed.slice(0, dot + 1);
  return trimmed.length > 110 ? `${trimmed.slice(0, 107)}…` : trimmed;
}

// Orders codex entries hierarchically by parentId so child locations/entries indent cleanly under parents.
function buildCodexTree(entries: readonly CodexEntry[]): SpikeCodexEntry[] {
  const byParent = new Map<string | null, CodexEntry[]>();
  const idSet = new Set(entries.map((e) => e.id));
  for (const e of entries) {
    const pid = e.parentId && idSet.has(e.parentId) ? e.parentId : null;
    const list = byParent.get(pid) ?? [];
    list.push(e);
    byParent.set(pid, list);
  }
  const out: SpikeCodexEntry[] = [];
  const visit = (parentId: string | null, depth: number) => {
    const children = byParent.get(parentId) ?? [];
    for (const e of children) {
      out.push({
        id: e.id,
        title: e.title,
        kind: e.kind,
        visibility: e.visibility === "gm" ? "GM Only" : "Table",
        parentId: e.parentId,
        depth: Math.min(depth, 3),
        summary: e.body || e.gmNotes || "No summary written yet.",
        fields: Object.entries(e.fields)
          .slice(0, 5)
          .map(([k, v]) => ({ label: k, value: formatFieldValue(v) })),
      });
      visit(e.id, depth + 1);
    }
  };
  visit(null, 0);
  return out;
}

// Adapts live Socket.IO state + codex + compiled ruleset into SpikeDataset using the app's own ruleset layout helpers.
export function adaptLiveCampaign({
  state,
  codex,
  ruleset,
}: {
  state: LiveState;
  codex: Codex | null;
  ruleset: Ruleset | null;
}): SpikeDataset {
  const compiledRes = ruleset ? compileRuleset(ruleset) : null;
  const compiled = compiledRes?.ok ? compiledRes.compiled : null;
  const pcCount = state.actors.filter((a) => a.kind === "pc").length;
  const inPlay = state.campaign.fields ?? (compiled ? campaignValues({ compiled, stored: {} }) : {});
  const isBoard = ruleset?.initiative?.strategy === "seated" || Boolean(state.encounter?.scoring);
  const harmIds = ruleset ? harmOnly(ruleset) : new Set<string>();
  const primaryHealthId =
    ruleset?.health.harm?.wounds ?? ruleset?.health.tracks?.[0]?.resource ?? null;
  const secondaryHealthId = ruleset?.health.harm?.shock ?? null;

  const conditionCatalog: SpikeCondition[] = (ruleset?.conditions ?? []).map((c, idx) => ({
    id: c.id,
    label: c.label,
    shape: SHAPE_CYCLE[idx % SHAPE_CYCLE.length]!,
    tone: TONE_CYCLE[idx % TONE_CYCLE.length]!,
    summary: c.summary || `Duration: ${c.duration}`,
  }));
  const condMap = new Map(conditionCatalog.map((c) => [c.id, c]));

  const characters: SpikeCharacter[] = state.actors.map((actor, idx) => {
    const entityDef = ruleset?.entities.find((e) => e.id === actor.entity);
    const sections = ruleset ? sectionsOf({ ruleset, actor }) : [];

    // Helper: read a SheetRow's display value and breakdown from the actor + ruleset.
    const valueOfRow = (row: SheetRow): string => {
      if (row.kind === "derived") return String(actor.derived[row.id] ?? "—");
      if (row.kind === "resource") return String(actor.resources[row.id] ?? 0);
      return formatFieldValue(actor.fields[row.id]);
    };
    const breakdownForRow = (row: SheetRow) => {
      if (row.kind !== "derived" || !compiled) return undefined;
      const lines = breakdownOf({
        compiled,
        entity: actor.entity,
        derivedId: row.id,
        values: {
          fields: actor.fields,
          resources: actor.resources,
          conditions: actor.conditions,
          options: actor.spawnOptions,
          entries: [],
          party: { characters: pcCount },
          campaign: inPlay,
        },
        total: actor.derived[row.id] ?? 0,
        viewer: { role: "gm", characterIds: [actor.id] },
        actorId: actor.id,
      });
      return lines?.map((l, i) => ({
        source: l.source,
        delta: i === 0 ? String(l.amount) : l.amount > 0 ? `+${l.amount}` : String(l.amount),
      }));
    };

    // 1. Resources ordered with health/harm tracks first, ammo/zero-stores marked secondary.
    const resourceOrder = (resId: string): number => {
      if (resId === primaryHealthId) return 0;
      if (resId === secondaryHealthId) return 1;
      if (harmIds.has(resId)) return 2;
      if (resId.includes("ammo") || resId.includes("store")) return 10;
      return 4;
    };

    const rawResIds = Object.keys(actor.resources).sort((a, b) => {
      const diff = resourceOrder(a) - resourceOrder(b);
      return diff !== 0 ? diff : a.localeCompare(b);
    });

    const resources: SpikeResource[] = rawResIds.map((resId) => {
      const val = actor.resources[resId] ?? 0;
      const def = ruleset?.resources.find((r) => r.id === resId);
      const rRange = compiled
        ? rangeOf({ compiled, resource: resId, actor, characters: pcCount, campaign: inPlay })
        : null;
      const max = rRange?.max ?? Math.max(val, 10);
      const isHarm = harmIds.has(resId) || resId === "corruption";
      const isAmmoOrStore = resId.includes("ammo") || resId.includes("store");
      return {
        id: resId,
        label: def?.label ?? resId,
        value: val,
        max,
        refill: def?.resetOn?.map((x) => x.event).join(", ") || "Manual",
        direction: isHarm ? "harm" : "pool",
        secondary: isAmmoOrStore || (resId === "corruption" && val === 0),
      };
    });

    // 2. Stats & Rated Grids driven strictly from the ruleset's declared layout sections (no raw internal bonus dump!).
    const stats: SpikeStat[] = [];
    const ratedRows: SpikeRatedRow[] = [];
    const seenStatIds = new Set<string>();

    const pushStat = (row: SheetRow, tier: "anchor" | "modifier" | "meta") => {
      const key = `${row.kind}:${row.id}`;
      if (seenStatIds.has(key) || row.kind === "resource") return;
      seenStatIds.add(key);
      stats.push({
        id: row.id,
        label: row.label,
        value: valueOfRow(row),
        tier,
        derived: row.kind === "derived",
        cite: row.cite ?? undefined,
        breakdown: breakdownForRow(row),
      });
    };

    for (const sec of sections) {
      for (const part of sec.parts) {
        if (part.kind === "rows") {
          for (const row of part.rows) {
            if (row.kind === "resource") continue;
            pushStat(row, row.kind === "derived" && stats.filter((s) => s.tier === "anchor").length < 4 ? "anchor" : "meta");
          }
        } else {
          const m = part.model;
          if (m.widget === "frames") {
            for (const row of m.values) pushStat(row, "anchor");
          } else if (m.widget === "sum") {
            pushStat(m.total, "anchor");
          } else if (m.widget === "strip") {
            if (m.title) pushStat(m.title, "meta");
            for (const row of m.values) pushStat(row, "meta");
          } else if (m.widget === "grid") {
            for (const gr of m.rows) {
              const targetRow = gr.total ?? gr.rating;
              ratedRows.push({
                id: `${gr.rating.id}`,
                label: gr.rating.label,
                rating: valueOfRow(gr.rating),
                total: gr.total ? valueOfRow(gr.total) : undefined,
                derived: targetRow.kind === "derived",
                cite: targetRow.cite ?? undefined,
                breakdown: breakdownForRow(targetRow),
              });
            }
          }
        }
      }
    }

    // Fallback only if a ruleset declares no layout at all: pick non-internal derived & fields.
    if (stats.length === 0 && ratedRows.length === 0) {
      for (const [dId, val] of Object.entries(actor.derived)) {
        if (dId.includes("bonus") || dId.includes("override")) continue;
        const def = entityDef?.derived.find((d) => d.id === dId);
        stats.push({
          id: dId,
          label: def?.label ?? dId,
          value: String(val),
          tier: stats.length < 4 ? "anchor" : "modifier",
          derived: true,
        });
      }
    }

    // 3. Real Ledger Sheet lines (Weapons, Armour, Talents, Abilities, Powers, Gear)
    const ledgerLines = sheetLinesOf(actor.ledger?.sheet);
    const weapons: SpikeWeapon[] = (ledgerLines?.weapons ?? []).map((w) => {
      const parts = [`Dmg ${w.damage} +${w.ed} ED`];
      if (w.ap !== undefined && w.ap !== 0) parts.push(`AP ${w.ap}`);
      if (w.range.length > 0) parts.push(`Rng ${w.range.join("/")}`);
      if (w.salvo !== null && w.salvo !== undefined) parts.push(`Salvo ${w.salvo}`);
      return {
        name: w.count && w.count > 1 ? `${w.name} ×${w.count}` : w.name,
        stats: parts.join(" · "),
        traits: w.traits,
      };
    });

    const features: SpikeFeature[] = [
      ...(ledgerLines?.talents ?? []).map((t) => ({
        name: t.name,
        kind: "Talent" as const,
        cite: t.page,
        summary: t.summary,
      })),
      ...(ledgerLines?.abilities ?? []).map((a) => ({
        name: a.name,
        kind: "Ability" as const,
        cite: a.page,
        summary: a.summary,
      })),
      ...(ledgerLines?.powers ?? []).map((p) => ({
        name: p.name,
        kind: "Power" as const,
        cite: p.page,
        meta: `DN ${p.dn} · ${p.activation} · ${p.range}`,
        summary: p.summary,
      })),
    ];

    const gear: { name: string; tag: string; note: string }[] = [
      ...(ledgerLines?.armour
        ? [
            {
              name: ledgerLines.armour.name,
              tag: `AR ${ledgerLines.armour.ar}`,
              note: ledgerLines.armour.traits.join(", "),
            },
          ]
        : []),
      ...(actor.items ?? []).map((it) => ({
        name: it.name,
        tag: it.kind,
        note: it.note || (it.quantity !== null ? `Qty ${it.quantity}` : it.cite ?? ""),
      })),
      ...(ledgerLines?.gear ?? []).map((g) => ({
        name: g,
        tag: "Gear",
        note: "",
      })),
    ];

    const conditions: SpikeCondition[] = actor.conditions.map((cid, cIdx) => {
      const base = condMap.get(cid);
      const timer = actor.conditionTimers?.find((t) => t.id === cid);
      return {
        id: cid,
        label: base?.label ?? cid,
        shape: base?.shape ?? SHAPE_CYCLE[cIdx % SHAPE_CYCLE.length]!,
        tone: base?.tone ?? TONE_CYCLE[cIdx % TONE_CYCLE.length]!,
        turnsLeft: timer?.expiresAfter ?? undefined,
        summary: base?.summary ?? "Active condition",
      };
    });

    const species = typeof actor.fields["species"] === "string" ? actor.fields["species"] : null;
    const archetype = typeof actor.fields["archetype"] === "string" ? actor.fields["archetype"] : null;
    const roleText = [archetype, species].filter(Boolean).join(" · ") || `${actor.kind.toUpperCase()} · ${entityDef?.label ?? actor.entity}`;

    return {
      id: actor.id,
      name: actor.name,
      shortName: shortNameOf(actor.name),
      role: roleText,
      initials: initialsOf(actor.name),
      marker: MARKER_CYCLE[idx % MARKER_CYCLE.length]!,
      resources:
        resources.length > 0 ? resources : [{ id: "hp", label: "Health", value: 10, max: 10, refill: "Manual" }],
      conditions,
      stats,
      ratedRows: ratedRows.length > 0 ? ratedRows : undefined,
      weapons: weapons.length > 0 ? weapons : undefined,
      features: features.length > 0 ? features : undefined,
      gear,
    };
  });

  const actorMap = new Map(state.actors.map((a) => [a.id, a]));
  const enc = state.encounter;
  const healthIsHarm = primaryHealthId !== null && harmIds.has(primaryHealthId);
  const primaryHealthLabel =
    (primaryHealthId && ruleset?.resources.find((r) => r.id === primaryHealthId)?.label) || (healthIsHarm ? "Wounds" : "HP");

  const combatants: SpikeCombatant[] = enc
    ? enc.combatants.map((c, idx) => {
        const actor = actorMap.get(c.actorId);
        const isCurrent = enc.currentId === c.id;
        const isDone = enc.done.includes(c.id);
        const hpVal = c.hp?.value ?? (c.bar !== null ? Math.round(c.bar * 100) : 0);
        const hpMax = c.hp?.max ?? Math.max(hpVal, 10);
        const isDown =
          (healthIsHarm ? hpVal >= hpMax && hpMax > 0 : hpVal <= 0) ||
          c.states.some((s) => s.id === "down" || s.id === "dead" || s.id === "dying");
        const stateWord = isDown ? "DOWN" : isCurrent ? "ACTING" : isDone ? "DONE" : "READY";
        const conds: SpikeCondition[] = c.conditions.map((cc, cIdx) => {
          const base = condMap.get(cc.id);
          return {
            id: cc.id,
            label: base?.label ?? cc.id,
            shape: base?.shape ?? SHAPE_CYCLE[cIdx % SHAPE_CYCLE.length]!,
            tone: base?.tone ?? TONE_CYCLE[cIdx % TONE_CYCLE.length]!,
            turnsLeft: cc.left ?? undefined,
            summary: base?.summary ?? `Expires: ${cc.expiresOn}`,
          };
        });
        const acVal = actor?.derived["defence"] ?? Object.values(actor?.derived ?? {})[0] ?? 10;
        const linkedChar = characters.find((ch) => ch.id === c.actorId);
        const shockRes = secondaryHealthId ? linkedChar?.resources.find((r) => r.id === secondaryHealthId) : undefined;
        const shockPct = shockRes && shockRes.max > 0 ? (shockRes.value / shockRes.max) * 100 : 0;
        const shockBand: "ok" | "warn" | "crit" =
          shockRes?.direction === "harm"
            ? shockPct >= 75
              ? "crit"
              : shockPct >= 45
                ? "warn"
                : "ok"
            : "ok";
        return {
          id: c.id,
          actorId: c.actorId,
          name: c.name,
          side: c.side === "foe" ? "foe" : "ally",
          marker: c.marker ?? MARKER_CYCLE[idx % MARKER_CYCLE.length]!,
          initiative: c.initiative ?? c.ord,
          state: stateWord,
          hp: hpVal,
          maxHp: hpMax,
          hpLabel: primaryHealthLabel,
          direction: healthIsHarm ? "harm" : "pool",
          ac: acVal,
          conditions: conds,
          note: c.states.map((s) => s.label).join(" · ") || `${c.side} · ${actor?.kind ?? "actor"}`,
          metrics: shockRes
            ? [{ label: shockRes.label, value: `${shockRes.value}/${shockRes.max}`, band: shockBand }]
            : undefined,
        };
      })
    : characters.map((ch, idx) => {
        const primaryRes =
          ch.resources.find((r) => r.id === primaryHealthId) ??
          ch.resources.find((r) => !r.secondary) ??
          ch.resources[0];
        const shockRes = secondaryHealthId ? ch.resources.find((r) => r.id === secondaryHealthId) : undefined;
        const shockPct = shockRes && shockRes.max > 0 ? (shockRes.value / shockRes.max) * 100 : 0;
        const shockBand: "ok" | "warn" | "crit" =
          shockRes?.direction === "harm"
            ? shockPct >= 75
              ? "crit"
              : shockPct >= 45
                ? "warn"
                : "ok"
            : "ok";
        return {
          id: ch.id,
          actorId: ch.id,
          name: ch.name,
          side: "ally" as const,
          marker: ch.marker,
          initiative: Math.max(1, 20 - idx),
          state: idx === 0 ? ("ACTING" as const) : ("READY" as const),
          hp: primaryRes?.value ?? 0,
          maxHp: primaryRes?.max ?? 10,
          hpLabel: primaryRes?.label ?? primaryHealthLabel,
          direction: primaryRes?.direction ?? (healthIsHarm ? "harm" : "pool"),
          ac: 10,
          conditions: ch.conditions,
          note: ch.role,
          metrics: shockRes
            ? [{ label: shockRes.label, value: `${shockRes.value}/${shockRes.max}`, band: shockBand }]
            : undefined,
        };
      });

  const entries = codex?.entries ?? [];
  const codexItems = buildCodexTree(entries);
  const activeScene =
    entries.find((e) => e.kind === "scene" && e.status === "active") ??
    entries.find((e) => e.kind === "scene") ??
    null;

  // Scene beat stays concise; linked NPCs/Locations become compact 1-line chips instead of stacked walls of prose.
  const sceneBeats = activeScene
    ? [
        {
          id: activeScene.id,
          title: activeScene.title,
          text: activeScene.body || activeScene.gmNotes || "Active scene running at the table.",
          mentionId: activeScene.id,
          mentionLabel: "Read full scene",
        },
      ]
    : [
        {
          id: "live-no-scene",
          title: "No Active Scene",
          text: `${state.actors.length} actor(s) and ${entries.length} codex entries loaded live from ${state.campaign.name}.`,
        },
      ];

  const sceneLinks: SpikeSceneLink[] = activeScene
    ? entries
        .filter((e) => activeScene.links.includes(e.id))
        .map((linked) => ({
          id: linked.id,
          title: linked.title,
          kind: linked.kind,
          visibility: linked.visibility === "gm" ? "GM Only" : "Table",
          oneLiner: firstSentence(linked.body || linked.gmNotes || ""),
        }))
    : [];

  const openCall = state.tests.find((t) => t.status === "open");
  const spotlightEntry = state.spotlight
    ? entries.find((e) => e.id === state.spotlight?.entryId)
    : entries.find((e) => e.visibility !== "gm" && e.kind === "handout") ??
      entries.find((e) => e.visibility !== "gm");

  return {
    kind: isBoard ? "board" : "rpg",
    isLive: true,
    hasLiveEncounter: enc !== null,
    campaignName: state.campaign.name,
    sessionLabel: state.session ? `Session ${state.session.number}` : "Between Sessions",
    round: enc?.round ?? 1,
    openTest: openCall
      ? {
          title: openCall.testId,
          reported: openCall.reported,
          called: openCall.called,
          targetNote: "Live test open at the table",
        }
      : null,
    spotlight: spotlightEntry
      ? {
          title: spotlightEntry.title,
          kicker: `LIVE ${spotlightEntry.kind.toUpperCase()}`,
          body: spotlightEntry.body || "Revealed to the table.",
          clues: Object.entries(spotlightEntry.fields)
            .slice(0, 3)
            .map(([k, v]) => `${k}: ${formatFieldValue(v)}`),
        }
      : {
          title: state.campaign.name,
          kicker: "LIVE CAMPAIGN",
          body: codex?.recaps[0]?.recap || "No revealed handout yet.",
          clues: [`${state.actors.length} actors`, `${entries.length} codex entries`],
        },
    recap: codex?.recaps[0]?.recap || `${state.campaign.name} — live snapshot (${state.actors.length} actors).`,
    characters:
      characters.length > 0
        ? characters
        : [
            {
              id: "empty-pc",
              name: "No Characters Yet",
              shortName: "None",
              role: state.campaign.name,
              initials: "IT",
              marker: "blue",
              resources: [{ id: "hp", label: "Health", value: 10, max: 10, refill: "Manual" }],
              conditions: [],
              stats: [],
              gear: [],
            },
          ],
    combatants,
    conditionCatalog:
      conditionCatalog.length > 0
        ? conditionCatalog
        : [{ id: "marked", label: "Marked", shape: "circle", tone: "warn", summary: "Marked condition" }],
    clocks: state.clocks.map((clk) => ({
      id: clk.id,
      label: clk.name,
      filled: clk.filled,
      segments: clk.segments,
    })),
    pools: state.pools.map((p) => ({
      id: p.id,
      label: p.label,
      value: p.value,
    })),
    codex: codexItems,
    sceneTitle: activeScene?.title ?? `${state.campaign.name} · Table`,
    sceneBeats,
    sceneLinks: sceneLinks.length > 0 ? sceneLinks : undefined,
    requests: state.requests.map((r) => ({
      id: r.id,
      actor: (r.actorId && actorMap.get(r.actorId)?.name) || "Table",
      text: `${r.resourceId ?? r.spendId ?? "Spend"}${r.amount !== null ? ` (${r.amount})` : ""}${r.note ? ` — ${r.note}` : ""}`,
    })),
  };
}
