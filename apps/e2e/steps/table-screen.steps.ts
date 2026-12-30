import { expect, type Page } from "@playwright/test";
import type { ActionInput, LiveState } from "@inconsistable/core-schema";
import { call, table as seat } from "../../smoke/scripts/client.ts";
import { LOCALE_COOKIE } from "../../web/lib/locale/locale.ts";
import { SAMPLE_PACK } from "../../../packages/rules-engine/src/fixtures/sample-pack.ts";
import { SAMPLE_SKIRMISH_PACK } from "../../../packages/rules-engine/src/fixtures/sample-skirmish-pack.ts";
import { Given, Then, When, type Table } from "./table.ts";

// The TV is read from across the room: nothing in what it shows takes a press or a keystroke. (The Next dev overlay
// sits outside the page's main.)
Then("the TV has no control to press or type in", async ({ table }) => {
  const main = table.page("the TV").getByRole("main");
  await expect(main).toBeVisible();
  await expect(main.getByRole("button").or(main.getByRole("textbox")).or(main.getByRole("link"))).toHaveCount(0);
});

// The sample d20 ruleset calls the party tab Crew.
When("{string} revokes the table screens on her tablet", async ({ table }, gm: string) => {
  const page = await table.open(gm, "tablet");
  await page.goto(`/c/${table.campaignId}`);
  await page.getByRole("tab", { name: "Crew" }).click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: /^Revoke screens/ }).click();
});

// The page reloads once the api drops the socket, and the revoked cookie then gets either of two plain messages.
Then("the TV is dropped from the table", async ({ table }) => {
  const page = table.page("the TV");
  await expect(page.getByRole("status")).toHaveText(
    /^(No access\. Ask your GM for an invite\.|No signal\. Check the connection and retry\.)$/,
  );
});

Then("the server counts no table screens", async ({ table }) => {
  await expect.poll(async () => (await table.state()).access.screens).toBe(0);
});

// ---------- A fight on the TV (issue 407) ----------

const rowOf = (page: Page) => page.getByRole("main").locator(".combatant");
const boxOf = async (at: ReturnType<Page["locator"]>) => {
  const box = await at.boundingBox();
  if (!box) throw new Error("nothing drawn there");
  return box;
};
const combatant = (state: LiveState, name: string) => {
  const c = state.encounter?.combatants.find((x) => x.name.startsWith(name));
  if (!c) throw new Error(`${name} is not in the fight`);
  return c;
};

Given(
  "{string}, {string}, {string} and {string} have players too",
  async ({ table }, a: string, b: string, c: string, d: string) => {
    for (const name of [a, b, c, d]) await table.seat(`The player of ${name}`, name);
  },
);

Given("the table has read {string} and watches the clock {string}", async ({ table }, title: string, clock: string) => {
  const gm = await seat({ campaignId: table.campaignId!, cookie: table.owner!.cookie });
  try {
    const { id } = await gm.send({ type: "codex.save", kind: "lore", title, body: "Nine names, all crossed out." });
    await gm.send({ type: "codex.reveal", id: id!, visibility: "party" });
    await gm.send({ type: "clock.create", name: clock, segments: 6, visibility: "party" });
  } finally {
    gm.close();
  }
});

When("the TV joins the table in {string}", async ({ table, baseURL }, locale: string) => {
  const tv = await table.screen();
  await tv.context().addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL! }]);
  await tv.reload();
  await expect(tv.locator("html")).toHaveAttribute("lang", locale);
  await expect(tv.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
});

// Each foe's pack, and the characters' side in the order of the ruleset it belongs to.
const FOES = {
  "Ash Hound": { pack: SAMPLE_SKIRMISH_PACK, side: "wardens" },
  "Ember Wisp": { pack: SAMPLE_PACK, side: "party" },
};

// Foes the table sees by their bar, characters in full, as the GM's own buttons add them.
async function startFight(table: Table, count: number, foe: string) {
  const { pack, side } = FOES[foe as keyof typeof FOES];
  const key = pack.entries.find((e) => e.name === foe)!.key;
  const { versionId } = await call({ method: "POST", path: "/packs", body: pack, cookie: table.owner!.cookie });
  const packVersionId = versionId as string;
  const actorIds = (await table.state()).actors.filter((a) => a.kind === "pc").map((a) => a.id);
  await table.send(
    { type: "campaign.attachPack", packVersionId },
    { type: "encounter.start" },
    { type: "encounter.add", actorIds, side, visibility: "full" },
    { type: "actor.spawn", packVersionId, key, count, visibility: "bar" },
  );
}

When(
  "a fight breaks out between the five and {int} lines of {string}",
  async ({ table }, count: number, foe: string) => {
    await startFight(table, count, foe);
    await expect(rowOf(table.page("the TV"))).toHaveCount(5 + count);
  },
);

// Of a sides order, the character is picked; of a ranked one, it is given the highest score and the round starts.
When("it is the turn of {string}", async ({ table }, name: string) => {
  const state = await table.state();
  const { id, actorId } = combatant(state, name);
  const op = (primitive: string, op: string, input = {}): ActionInput => ({ type: "rule.op", primitive, op, input });
  if (state.encounter!.begun !== undefined)
    await table.send(op("initiative.sides", "begin"), op("initiative.sides", "pick", { id: actorId, force: true }));
  else
    await table.send({ type: "encounter.setInitiative", combatantId: id, score: 30 }, op("initiative.ranked", "next"));
});

When("the fight is over", async ({ table }) => {
  await table.send({ type: "encounter.end" });
});

When("{string} is held up to the table", async ({ table }, title: string) => {
  const gm = await seat({ campaignId: table.campaignId!, cookie: table.owner!.cookie });
  try {
    const entry = (await gm.codex()).entries.find((e) => e.title === title);
    await gm.send({ type: "spotlight.show", entryId: entry!.id });
  } finally {
    gm.close();
  }
});

// Nobody can scroll the TV: every row lies whole inside the screen, and nothing is cut off below it.
Then("the TV shows all {int} in the fight without scrolling", async ({ table }, count: number) => {
  const page = table.page("the TV");
  const rows = rowOf(page);
  await expect(rows).toHaveCount(count);
  for (const row of await rows.all()) await expect(row).toBeInViewport({ ratio: 0.99 });
  const over = await page.evaluate(() => {
    const el = document.querySelector("main")!;
    return Math.max(el.scrollHeight - el.clientHeight, document.documentElement.scrollHeight - window.innerHeight);
  });
  expect(over).toBeLessThanOrEqual(0);
  // Across the room, a name is still at least as large as the TV's small type.
  const size = await rows
    .first()
    .locator(".name")
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(size).toBeGreaterThanOrEqual(24);
});

Then("the TV shows the fight and nothing that waits for its end", async ({ table }) => {
  const main = table.page("the TV").getByRole("main");
  await expect(main).not.toContainText("The harbour ledger");
  await expect(main).not.toContainText("The tide comes in");
  await expect(main).not.toContainText("Ashfall");
  await expect(main.locator(".screen-card")).toHaveCount(0);
});

Then("the TV says {string} in its largest type", async ({ table }, text: string) => {
  const main = table.page("the TV").getByRole("main");
  const line = main.getByRole("heading", { level: 1 });
  await expect(line).toHaveText(text);
  const [turn, other] = await main.evaluate((el) => {
    const h1 = el.querySelector("h1")!;
    const size = (e: Element) => parseFloat(getComputedStyle(e).fontSize);
    return [size(h1), Math.max(...[...el.querySelectorAll("*")].filter((e) => !h1.contains(e)).map(size))];
  });
  expect(turn).toBeGreaterThanOrEqual(72);
  expect(turn).toBeGreaterThan(other!);
});

Then("the TV shows {string} and {string} side by side", async ({ table }, a: string, b: string) => {
  const main = table.page("the TV").getByRole("main");
  const left = await boxOf(main.getByRole("region", { name: a, exact: true }));
  const right = await boxOf(main.getByRole("region", { name: b, exact: true }));
  expect(right.x).toBeGreaterThanOrEqual(left.x + left.width);
  expect(Math.abs(right.y - left.y)).toBeLessThan(2);
});

Then("{string} covers the whole TV", async ({ table }, name: string) => {
  const dialog = table.page("the TV").getByRole("dialog", { name });
  await expect(dialog).toBeVisible();
  // Once it has risen in: the whole screen is its own, down to the corners.
  await expect
    .poll(() =>
      dialog.evaluate((el) =>
        [
          [2, 2],
          [innerWidth - 3, 2],
          [2, innerHeight - 3],
          [innerWidth - 3, innerHeight - 3],
          [innerWidth / 2, innerHeight / 2],
        ].every(([x, y]) => el.contains(document.elementFromPoint(x!, y!))),
      ),
    )
    .toBe(true);
});
