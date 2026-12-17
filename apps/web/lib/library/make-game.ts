import type { GameModuleInput } from "@inconsistable/rules-engine";

import type { ModuleList, PackList } from "./library.ts";

// MAKE A GAME (ADR 0010 decision 4, ADR 0013): the library's form writes the same game module file a user would import,
// naming the owner's own parts by slug and version, and sends it to `POST /api/modules`. The server checks it exactly as
// an imported file (the parts are the caller's, a pack fits the ruleset, a private part stays private).

/** The core range the platform's own templates are written for (`lib/templates`, `lib/freeform`). */
const MODULE_CORE = "^0.1.0";

/** A kebab-case slug from a name ("Tide & Salt" becomes "tide-salt"), at most 64 characters; may be empty. */
export function slugOf(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "");
}

/** The version a new module under this slug gets: 1.0.0, or the owner's newest with the minor raised. */
export function nextVersion({ modules, slug }: { modules: ModuleList; slug: string }): string {
  const newest = modules.find((m) => m.slug === slug)?.versions[0]?.version;
  const parts = newest?.split(".").map(Number);
  if (!parts || parts.length !== 3 || parts.some((n) => !Number.isInteger(n))) return "1.0.0";
  return `${parts[0]}.${parts[1]! + 1}.0`;
}

/** The packs a game of this ruleset can take: each of the owner's packs written for it, at its newest version. */
export function packsFor({ packs, rulesetSlug }: { packs: PackList["packs"]; rulesetSlug: string }) {
  return packs.flatMap((p) => {
    const newest = p.versions[0];
    return !p.disabled && p.rulesetSlug === rulesetSlug && newest
      ? [{ slug: p.slug, name: p.name, version: newest.version, license: p.license }]
      : [];
  });
}

type Part = { slug: string; version: string };

/** The game module file the form sends. */
export function moduleDocument(input: {
  name: string;
  slug: string;
  version: string;
  ruleset: Part;
  packs: Part[];
  world: Part | null;
}): GameModuleInput {
  const { name, slug, version, ruleset, packs, world } = input;
  return {
    id: slug,
    version,
    core: MODULE_CORE,
    name: name.trim(),
    ruleset,
    packs,
    ...(world ? { world } : {}),
  };
}
