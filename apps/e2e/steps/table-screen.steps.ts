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

// The pack a scenario's fight came from, for foes that join later.
const attached = new WeakMap<Table, string>();

// Foes the table sees by their bar, characters in full, as the GM's own buttons add them.
async function startFight(table: Table, count: number, foe: string) {
  const { pack, side } = FOES[foe as keyof typeof FOES];
  const key = pack.entries.find((e) => e.name === foe)!.key;
  const { versionId } = await call({ method: "POST", path: "/packs", body: pack, cookie: table.owner!.cookie });
  const packVersionId = versionId as string;
  const actorIds = (await table.state()).actors.filter((a) => a.kind === "pc").map((a) => a.id);
  attached.set(table, packVersionId);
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
  expect(size).toBeGreaterThanOrEqual(page.viewportSize()!.width >= 1920 ? 24 : 16);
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

const LONG = ["Nguyen Thi Ngoc Huyen Dieu 1", "Tran Huu Phuoc Loc Tho Khang 2", "Le Do Quynh Huong An Si Rung 3"];
Given("five players play under long names", async ({ table }) => {
  for (const [i, name] of [...LONG, "Pham Vu Dang Y Thien Kiem 4", "Hoang Ngu Lao Dai Truong 5"].entries())
    await table.seat(`Player ${i}`, name);
});

Given("{string} plays a character with a name of {int} letters", async ({ table }, player: string, length: number) => {
  await table.seat(player, "Wilhelmina of the Lower Quay ".repeat(5).slice(0, length).trim().padEnd(length, "a"));
});

When("every foe carries {int} conditions", async ({ table }, count: number) => {
  const state = await table.state();
  const foes = state.actors.filter((a) => a.kind !== "pc");
  const conditions = state.encounter!.conditionDefs.slice(0, count);
  await table.send(
    ...foes.flatMap((a) =>
      conditions.map((c): ActionInput => ({ type: "condition.add", actorId: a.id, condition: c.id })),
    ),
  );
  // One of them may be kept from the table: at least all but that one show.
  await expect
    .poll(() => rowOf(table.page("the TV")).locator("[data-condition]").count())
    .toBeGreaterThanOrEqual(foes.length * (count - 1));
});

When("{int} more of {string} join unseen", async ({ table }, count: number, foe: string) => {
  const key = SAMPLE_SKIRMISH_PACK.entries.find((e) => e.name === foe)!.key;
  await table.send({ type: "actor.spawn", packVersionId: attached.get(table)!, key, count, visibility: "hidden" });
});

When("the TV's screen is {int} by {int}", async ({ table }, width: number, height: number) => {
  await table.page("the TV").setViewportSize({ width, height });
});

const moreOf = (page: Page) => page.getByRole("main").locator(".fight-more");

Then("the TV says nothing about rows not shown", async ({ table }) => {
  await expect(moreOf(table.page("the TV"))).toBeHidden();
});

Then(
  "the TV shows who is acting and says how many of the {int} it was sent are not shown",
  async ({ table }, sent: number) => {
    const page = table.page("the TV");
    const rows = rowOf(page);
    await expect(rows).toHaveCount(sent);
    await expect(moreOf(page)).toBeVisible();
    await expect(moreOf(page)).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.combatant[data-acting="true"]')).toBeInViewport({ ratio: 0.99 });
    // Every row is either whole on the screen or counted by the line.
    await expect
      .poll(async () => {
        const shown = rows.filter({ visible: true });
        const left = Number(/\d+/.exec(await moreOf(page).innerText())?.[0]);
        for (const row of await shown.all()) await expect(row).toBeInViewport({ ratio: 0.99 });
        return (await shown.count()) + left;
      })
      .toBe(sent);
    const size = await rows
      .first()
      .locator(".name")
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeGreaterThanOrEqual(16);
  },
);

Then("the TV's turn line is at most two lines", async ({ table }) => {
  const lines = await table
    .page("the TV")
    .getByRole("main")
    .getByRole("heading", { level: 1 })
    .evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight));
  expect(lines).toBeLessThan(2.3);
  const line = table.page("the TV").getByRole("main").getByRole("heading", { level: 1 }).locator("span");
  await expect(line).toContainText("is acting");
  expect(await line.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(2);
});

Then(
  "the TV's turn line and names are at least {int} and {int} pixels",
  async ({ table }, turn: number, name: number) => {
    const main = table.page("the TV").getByRole("main");
    const size = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
    await expect.poll(() => main.getByRole("heading", { level: 1 }).evaluate(size)).toBeGreaterThanOrEqual(turn);
    await expect.poll(() => main.locator(".combatant .name").first().evaluate(size)).toBeGreaterThanOrEqual(name);
  },
);

// Each measurement of the TV writes its size once, so the writes count how often a change made it lay itself out.
When(
  "{string} is renamed {string} and the TV's measurements are counted",
  async ({ table }, from: string, to: string) => {
    const page = table.page("the TV");
    await page.getByRole("main").evaluate((main) => {
      const w = window as unknown as { measured: number };
      w.measured = 0;
      new MutationObserver((all) => (w.measured += all.length)).observe(main, { attributeFilter: ["style"] });
    });
    const actor = (await table.state()).actors.find((a) => a.name === from)!;
    await table.send({ type: "actor.rename", id: actor.id, name: to });
    await expect(rowOf(page).filter({ hasText: to })).toHaveCount(1);
  },
);

Then("the TV measured itself at most {int} times", async ({ table }, most: number) => {
  const measured = await table.page("the TV").evaluate(() => (window as unknown as { measured: number }).measured);
  expect(measured).toBeGreaterThan(0);
  expect(measured).toBeLessThanOrEqual(most);
});

Then("no row of the {string} side is left out", async ({ table }, side: string) => {
  const region = table.page("the TV").getByRole("main").getByRole("region", { name: side, exact: true });
  await expect(region.locator(".combatant[hidden]")).toHaveCount(0);
});
