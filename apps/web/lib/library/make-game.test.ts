import assert from "node:assert/strict";
import { test } from "node:test";

import { validateModule } from "@inconsistable/rules-engine";

import type { ModuleList, PackList } from "./library.ts";
import { moduleDocument, nextVersion, packsFor, slugOf } from "./make-game.ts";

test("slugOf kebab-cases a name and drops accents and edges", () => {
  assert.equal(slugOf("  Tide & Salt! "), "tide-salt");
  assert.equal(slugOf("Sương Mù"), "suong-mu");
  assert.equal(slugOf("!!!"), "");
  const long = slugOf(`${"a".repeat(63)} b`);
  assert.ok(long.length <= 64 && !long.endsWith("-"));
});

test("the form's document is a game module the shared validator accepts", () => {
  const doc = moduleDocument({
    name: " Tide & Salt ",
    slug: "tide-salt",
    version: "1.0.0",
    ruleset: { slug: "sample-d20", version: "0.1.1" },
    packs: [{ slug: "sample-pack", version: "1.0.0" }],
    world: { slug: "sample-world", version: "0.1.0" },
  });
  const checked = validateModule(doc);
  assert.ok(checked.ok, JSON.stringify(checked));
  assert.equal(doc.name, "Tide & Salt");
  assert.deepEqual(doc.world, { slug: "sample-world", version: "0.1.0" });
});

test("without a World the document names none, and still validates", () => {
  const doc = moduleDocument({
    name: "Bare",
    slug: "bare",
    version: "1.0.0",
    ruleset: { slug: "sample-d20", version: "0.1.1" },
    packs: [],
    world: null,
  });
  assert.equal("world" in doc, false);
  assert.ok(validateModule(doc).ok);
});

test("a new module starts at 1.0.0; one the owner has gets its minor raised", () => {
  const modules = [{ id: "m", slug: "tide-salt", versions: [{ version: "1.2.3" }] }] as unknown as ModuleList;
  assert.equal(nextVersion({ modules, slug: "tide-salt" }), "1.3.0");
  assert.equal(nextVersion({ modules, slug: "other" }), "1.0.0");
});

test("only the owner's packs for that ruleset are offered, at their newest version, never a taken-down one", () => {
  const packs = [
    {
      slug: "a",
      name: "Tidewater Bestiary",
      license: "homebrew",
      disabled: false,
      rulesetSlug: "sample-d20",
      versions: [{ version: "2.0.0" }, { version: "1.0.0" }],
    },
    { slug: "b", license: "homebrew", disabled: false, rulesetSlug: "sample-pool", versions: [{ version: "1.0.0" }] },
    { slug: "c", license: "private", disabled: true, rulesetSlug: "sample-d20", versions: [{ version: "1.0.0" }] },
  ] as unknown as PackList["packs"];
  assert.deepEqual(packsFor({ packs, rulesetSlug: "sample-d20" }), [
    { slug: "a", name: "Tidewater Bestiary", version: "2.0.0", license: "homebrew" },
  ]);
});
