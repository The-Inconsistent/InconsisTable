import { expect, type Page } from "@playwright/test";
import type { LiveState } from "@inconsistable/core-schema";
import { call } from "../../smoke/scripts/client.ts";
import { LOCALE_COOKIE } from "../../web/lib/locale/locale.ts";
import { SAMPLE_PACK } from "../../../packages/rules-engine/src/fixtures/sample-pack.ts";
import { Given, Then, When, type Table } from "./table.ts";

const actorId = (state: LiveState, name: string) => {
  const actor = state.actors.find((a) => a.name === name);
  if (!actor) throw new Error(`no actor ${name}`);
  return actor.id;
};
const named = (state: LiveState, name: string) => state.encounter?.combatants.find((c) => c.name.startsWith(name));
const nowActing = (state: LiveState) => state.encounter?.combatants.find((c) => c.id === state.encounter?.currentId);

async function attachBestiary(table: Table) {
  const pack = await call({ method: "POST", path: "/packs", body: SAMPLE_PACK, cookie: table.owner!.cookie });
  await table.send({ type: "campaign.attachPack", packVersionId: pack.versionId as string });
  return pack.versionId as string;
}

Given("the sample bestiary is attached to the room", async ({ table }) => {
  await attachBestiary(table);
});

// A small fight fits the screen; this many make its page long.
Given("a dozen more Ember Wisps are in the fight", async ({ table }) => {
  const packVersionId = await attachBestiary(table);
  await table.send({ type: "actor.spawn", packVersionId, key: "ember-wisp", count: 12 });
});

// ponytail: initiative is typed by the order of the names, 20 down by 5; a ruleset that rolls for it needs its own step.
Given(
  "a fight is running between {string}, {string} and the hidden {string}",
  async ({ table }, a: string, b: string, foe: string) => {
    const packVersionId = await attachBestiary(table);
    await table.send({ type: "encounter.start" });
    await table.send({ type: "actor.spawn", packVersionId, key: "ember-wisp", count: 1 });
    let state = await table.state();
    await table.send({
      type: "encounter.add",
      actorIds: [actorId(state, a), actorId(state, b)],
      side: "party",
      visibility: "full",
    });
    state = await table.state();
    for (const [i, name] of [a, b, foe].entries()) {
      await table.send({ type: "encounter.setInitiative", combatantId: named(state, name)!.id, score: 20 - i * 5 });
    }
  },
);

When("{string} starts a fight without a scene", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("button", { name: "Start a fight without a moment" }).click();
});

When("{string} adds the crew to the fight", async ({ table }, gm: string) => {
  await table
    .page(gm)
    .getByRole("button", { name: /^Add the Crew/ })
    .click();
});

When("{string} adds {string} from the bestiary", async ({ table }, gm: string, creature: string) => {
  const page = table.page(gm);
  await page.getByRole("textbox", { name: "Search creatures by name" }).fill(creature);
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("button", { name: new RegExp(`^${creature}`) }).click();
  await page.getByRole("button", { name: "Fewer creatures" }).click({ clickCount: 2 });
  await page.getByRole("button", { name: `Spawn 1 × ${creature}` }).click();
});

When("{string} moves the fight on to the next turn", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("button", { name: "Next turn" }).click();
});

When("{string} takes the last turn step back", async ({ table }, gm: string) => {
  await table
    .page(gm)
    .getByRole("button", { name: /^Turn back: (?!no turn step)/ })
    .click();
});

// The pad opens under the row whose number is tapped.
async function typeDamage({ page, amount, name }: { page: Page; amount: number; name: string }) {
  await page.getByRole("button", { name: new RegExp(`^Vigour of ${name}`) }).click();
  for (const digit of String(amount)) await page.getByRole("button", { name: digit, exact: true }).click();
}

When("{string} deals {int} damage to {string}", async ({ table }, gm: string, amount: number, name: string) => {
  const page = table.page(gm);
  await typeDamage({ page, amount, name });
  await page.getByRole("button", { name: "Damage" }).click();
});

When("{string} ends the fight", async ({ table }, gm: string) => {
  // The button asks first: it turns into "End fight and clear temporary creatures", and the second tap ends it.
  const page = table.page(gm);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "End fight", exact: true }).click();
  await page.getByRole("button", { name: "End fight and clear temporary creatures" }).click();
});

Then("{string} has {int} in the fight", async ({ table }, gm: string, count: number) => {
  await expect(table.page(gm).getByRole("list", { name: "Turn order" }).getByRole("listitem")).toHaveCount(count);
});

Then("the server has {int} in the fight", async ({ table }, count: number) => {
  await expect.poll(async () => (await table.state()).encounter?.combatants.length).toBe(count);
});

Then("the server has {string} acting in round {int}", async ({ table }, name: string, round: number) => {
  await expect
    .poll(async () => {
      const state = await table.state();
      return [state.encounter?.round, nowActing(state)?.name.startsWith(name)];
    })
    .toEqual([round, true]);
});

Then(
  "the server has {string} on {int} Vigour of {int}",
  async ({ table }, name: string, value: number, max: number) => {
    await expect.poll(async () => named(await table.state(), name)?.hp).toEqual({ value, max });
  },
);

Then("the server has no fight", async ({ table }) => {
  await expect.poll(async () => (await table.state()).encounter).toBeNull();
});

// What a seat is told about whose turn it is.
Then("{string} is told it is their turn as {string}", async ({ table }, name: string, character: string) => {
  const page = table.page(name);
  await expect(page.getByRole("status").filter({ hasText: /^Your turn/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: character, level: 1 })).toBeAttached();
});

Then("{string} is told that {string} is acting", async ({ table }, name: string, who: string) => {
  const page = table.page(name);
  await expect(page.getByRole("status", { name: "Now acting" })).toContainText(who);
});

Then("{string} is told that someone unseen is acting", async ({ table }, name: string) => {
  await expect(table.page(name).getByRole("status", { name: "Now acting" })).toContainText("Someone unseen");
});

Then("{string} is in round {int}", async ({ table }, name: string, round: number) => {
  await expect(table.page(name).getByRole("heading", { name: `Round ${round}` })).toBeVisible();
});

When("{string} opens the Fight tab", async ({ table }, name: string) => {
  await table
    .page(name)
    .getByRole("tab", { name: /^Fight/ })
    .click();
});

// A built character has a sheet, and on it what its player may ask to spend. Needs the sample bestiary's pack.
Given("{string} is a finished character", async ({ table }, name: string) => {
  await table.send({
    type: "actor.build",
    actorId: actorId(await table.state(), name),
    answers: {
      lineage: ["reedfolk"],
      calling: ["wayfinder"],
      scores: { "attr.str": 12, "attr.dex": 9, "attr.con": 15 },
      identity: { name, level: 3 },
    },
  });
});

// The GM's tablet at its narrowest supported size, in a language the device chose before.
When(
  "{string} reads the table in {string} on a screen {int} by {int}",
  async ({ table, baseURL }, gm: string, locale: string, width: number, height: number) => {
    const page = table.page(gm);
    await page.setViewportSize({ width, height });
    await page.context().addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL! }]);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(page.getByRole("toolbar")).toBeVisible();
  },
);

When("{string} scrolls to the foot of the fight", async ({ table }, gm: string) => {
  const page = table.page(gm);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.getByRole("tablist").first()).not.toBeInViewport();
});

// ASK: the player's phone, on their character's sheet.
async function ask(page: Page, resource: string) {
  await page.getByRole("button", { name: `Ask the GM to spend ${resource}` }).click();
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByRole("button", { name: "Send request" })).toBeHidden();
}
When("{string} asks to spend a {string}", ({ table }, name: string, resource: string) =>
  ask(table.page(name), resource),
);

// Where each button of the fight stands on the screen, the count itself left out.
const fightButtons = (page: Page) =>
  page.locator(".fight-keys > .btn, .fight-pad .btn, .combatant-panel .btn").evaluateAll((all) =>
    all.map((b) => {
      const { x, y, width, height } = b.getBoundingClientRect();
      return [b.textContent, Math.round(x), Math.round(y), Math.round(width), Math.round(height)];
    }),
  );
const middleOfDamage = (page: Page) =>
  page.getByRole("button", { name: "Damage" }).evaluate((b) => {
    const { x, y, width, height } = b.getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  });

When(
  "{string} readies {int} damage to {string} with the button at the foot of the screen",
  async ({ table }, gm: string, amount: number, name: string) => {
    const page = table.page(gm);
    await typeDamage({ page, amount, name });
    // 12px clear of the fight's bar, where the thumb rests
    await page.getByRole("button", { name: "Damage" }).evaluate((b) => {
      const foot = document.querySelector(".fightbar")!.getBoundingClientRect().top;
      window.scrollBy(0, b.getBoundingClientRect().bottom - foot + 12);
    });
  },
);

When(
  "{string} asks to spend a {string} and nothing moves under the finger of {string}",
  async ({ table }, name: string, resource: string, gm: string) => {
    const page = table.page(gm);
    const before = await fightButtons(page);
    await ask(table.page(name), resource);
    await expect(page.getByRole("button", { name: "See 1 spend request" })).toBeVisible();
    expect(await fightButtons(page)).toEqual(before);
  },
);

// By place, not by name: a tap lands on whatever is on top there.
When("{string} taps where the damage button was", async ({ table }, gm: string) => {
  const page = table.page(gm);
  const { x, y } = await middleOfDamage(page);
  await page.touchscreen.tap(x, y);
});

When("{string} opens the sheet of {string} from down in the fight", async ({ table }, gm: string, name: string) => {
  const page = table.page(gm);
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.locator(".combatant-panel").getByRole("button", { name: "Sheet", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  // After the click, which would scroll the panel's button back up: the fighter's panel stands at the head of the fight.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
});

When("{string} opens the {string} tab and scrolls to its foot", async ({ table }, gm: string, tab: string) => {
  const page = table.page(gm);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole("tab", { name: tab, exact: true }).click();
  await expect(page.locator(".fightbar")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
});

// In a live region, so a screen reader hears it, and wholly on the screen where the GM is, with nothing over it.
Then("{string} hears {string} without scrolling", async ({ table }, gm: string, text: string) => {
  const button = table.page(gm).getByRole("status").getByRole("button", { name: text, exact: true });
  await expect(button).toBeInViewport({ ratio: 1 });
  await button.click({ trial: true });
  await expect(table.page(gm).locator(".request-bar")).not.toBeInViewport();
});

When("{string} taps {string}", async ({ table }, name: string, button: string) => {
  await table.page(name).getByRole("button", { name: button, exact: true }).tap();
});

Then("{string} is at the spend requests", async ({ table }, gm: string) => {
  const bar = table.page(gm).locator(".request-bar");
  await expect(bar).toBeInViewport({ ratio: 1 });
  await expect(bar).toBeFocused();
});

When("{string} denies every spend request", async ({ table }, gm: string) => {
  const items = table.page(gm).locator(".request-item");
  for (let left = await items.count(); left > 0; left--) {
    const item = items.first();
    await item.getByRole("button", { name: /^(Deny|Từ chối) / }).click();
    await item.locator("form button").click();
    await expect(items).toHaveCount(left - 1);
  }
});

Then("{string} has no word of a spend request", async ({ table }, gm: string) => {
  const page = table.page(gm);
  await expect(page.locator(".request-bar")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /spend request|yêu cầu tiêu/ })).toHaveCount(0);
});
