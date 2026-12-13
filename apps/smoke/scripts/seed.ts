// The local sample data: a GM with rooms, players, characters, two rulesets and a pack, all made through the api like
// any client (one mutation path, every check applies). Everything in it is the engine's own made-up test fixtures: no
// game content (CLAUDE.md). Idempotent: a room that exists by name is left alone, an import that is unchanged stays.
//
// Run against a running api: `bun run seed`. Then open http://localhost:3000/dev/seed in a browser to become the
// sample GM; its device secret is kept in `.seed-device` at the repo root (never committed).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { deviceSecret, isDeviceSecret } from "@inconsistable/auth/api";
import { Lobby } from "@inconsistable/core-schema";
import { call, person, room } from "./client.ts";
import { SAMPLE_D20 } from "../../../packages/rules-engine/src/fixtures/sample-d20.ts";
import { SAMPLE_PACK } from "../../../packages/rules-engine/src/fixtures/sample-pack.ts";
import { SAMPLE_POOL } from "../../../packages/rules-engine/src/fixtures/sample-pool.ts";

const SECRET_FILE = new URL("../../../.seed-device", import.meta.url);
const DAY_MS = 24 * 3600 * 1000;

const saved = existsSync(SECRET_FILE) ? readFileSync(SECRET_FILE, "utf8").trim() : "";
const gmSecret = isDeviceSecret(saved) ? saved : deviceSecret();
writeFileSync(SECRET_FILE, `${gmSecret}\n`);
const gm = await person({ secret: gmSecret, name: "Sample GM" });

const d20 = await call({ method: "POST", path: "/rulesets", body: SAMPLE_D20, cookie: gm });
const pool = await call({ method: "POST", path: "/rulesets", body: SAMPLE_POOL, cookie: gm });
const pack = await call({ method: "POST", path: "/packs", body: SAMPLE_PACK, cookie: gm });
console.log(
  `rulesets ${d20.slug} ${d20.version}, ${pool.slug} ${pool.version}; pack ${SAMPLE_PACK.id} ${pack.version}`,
);

const lobby = Lobby.parse(await call({ method: "GET", path: "/lobby", cookie: gm }));
const have = [...lobby.mine, ...lobby.seated, ...lobby.archived];
// A room counts only while it runs the version just imported: one left on an older sample is replaced by a fresh room
// beside it. An old manifest the engine now refuses makes the rules read fail, which counts as stale too.
async function missing(name: string, versionId?: unknown) {
  for (const g of have.filter((g) => g.name === name)) {
    if (versionId === undefined) return false;
    try {
      const rules = (await call({ method: "GET", path: `/campaigns/${g.id}/rules`, cookie: gm })) as {
        ruleset: { versionId: string } | null;
      };
      if (rules.ruleset?.versionId === versionId) return false;
    } catch {
      // stale: look at the next room of that name
    }
  }
  return true;
}

if (await missing("Crypt of Ash", d20.versionId))
  await room({
    owner: gm,
    name: "Crypt of Ash",
    rulesetVersionId: d20.versionId as string,
    players: [
      { cookie: await person({ name: "Ana" }), character: "Mira" },
      { cookie: await person({ name: "Ben" }), character: "Tobin" },
    ],
    setup: async (send) => {
      await send({ type: "campaign.attachPack", packVersionId: pack.versionId as string });
      await send({ type: "actor.create", kind: "npc", name: "Sexton Hale" });
      await send({ type: "campaign.update", nextSessionAt: new Date(Date.now() + 3 * DAY_MS).toISOString() });
      await send({ type: "session.start", title: "The sealed door" });
    },
  });
if (await missing("Sunday table", pool.versionId))
  await room({
    owner: gm,
    name: "Sunday table",
    rulesetVersionId: pool.versionId as string,
    players: [{ cookie: await person({ name: "Cleo" }), character: "Iris" }],
    setup: async (send) => {
      await send({ type: "campaign.update", nextSessionAt: new Date(Date.now() + 6 * DAY_MS).toISOString() });
    },
  });
if (await missing("Old one-shot", d20.versionId))
  await room({
    owner: gm,
    name: "Old one-shot",
    rulesetVersionId: d20.versionId as string,
    setup: async (send) => {
      await send({ type: "campaign.archive" });
    },
  });
// A table someone else runs, where the sample GM plays: fills "Where you play" and the Characters page.
if (await missing("Lantern Keep"))
  await room({
    owner: await person({ name: "Rook" }),
    name: "Lantern Keep",
    players: [{ cookie: gm, character: "Wren" }],
  });

console.log(`done. Open http://localhost:3000/dev/seed to become the sample GM.`);
