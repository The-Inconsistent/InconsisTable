import { expect, type Page } from "@playwright/test";
import type { LiveState } from "@inconsistable/core-schema";
import { call, table as seatAt } from "../../smoke/scripts/client.ts";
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
  const items = table.page(gm).locator(".request-item:not([inert])"); // a gone one keeps its row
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

When("{string} takes the next turn", async ({ table }, gm: string) => {
  const page = table.page(gm);
  const acting = page.locator('.fight-row[data-acting="true"] .name-act');
  const was = await acting.allTextContents();
  await page.getByRole("button", { name: /^Next/ }).click();
  await expect
    .poll(async () => (await acting.count()) === 1 && (await acting.allTextContents())[0] !== was[0])
    .toBe(true);
  // the row whose turn it is slides in
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished),
    ),
  );
});

// Where every button of the fight's page stands on the screen, by its text, the count of requests left out.
const pageButtons = (page: Page) =>
  page.locator("main.page button:not(.request-count > *)").evaluateAll((all) =>
    all.map((b) => {
      const { x, y } = b.getBoundingClientRect();
      return `${b.textContent} at ${Math.round(x)}, ${Math.round(y)}`;
    }),
  );
// Pixels between two scroll positions tried: less than the request bar's height, so none of its edges is stepped over,
// and few enough that a seat keeps under its 120 actions a minute.
const SCROLL_STEP = 60;

Then(
  "two spend requests of {string} for {string} come and go at every scroll and move no control of {string}",
  async ({ table }, player: string, character: string, gm: string) => {
    const page = table.page(gm);
    const { cookie } = await table.person(player);
    const seat = await seatAt({ campaignId: table.campaignId!, cookie });
    const mira = actorId(await table.state(), character);
    const count = page.getByRole("button", { name: /^See \d spend request/ });
    const moved: string[] = [];
    try {
      const end = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
      for (let y = 0; y < end + SCROLL_STEP; y += SCROLL_STEP) {
        await page.evaluate((to) => window.scrollTo(0, to), y);
        let before = await pageButtons(page);
        const check = async (when: string) => {
          // two frames: the browser's own scroll anchoring has run
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          const now = await pageButtons(page);
          const first = now.findIndex((b, i) => b !== before[i]);
          if (first >= 0) moved.push(`scroll ${y}, ${when}: ${before[first]} -> ${now[first]}`);
          before = now;
        };
        const ask = () => seat.send({ type: "request.send", actorId: mira, resourceId: "tempHp", amount: 1 });
        const one = (await ask()).id!;
        await expect(count).toHaveText("See 1 spend request");
        await check("the first arrives");
        const two = (await ask()).id!;
        await expect(count).toHaveText("See 2 spend requests");
        await check("the second arrives");
        await seat.send({ type: "request.cancel", id: one });
        await expect(count).toHaveText("See 1 spend request");
        await check("one goes");
        await seat.send({ type: "request.cancel", id: two });
        await expect(count).toHaveCount(0);
        await check("the last goes");
      }
    } finally {
      seat.close();
    }
    expect(moved).toEqual([]);
  },
);

When("{string} taps {string} and nothing moves under her finger", async ({ table }, gm: string, button: string) => {
  const page = table.page(gm);
  const before = await fightButtons(page);
  const tapped = page.getByRole("button", { name: button, exact: true });
  // By place: `tap` scrolls a sticky button's page first, which a finger does not.
  const { x, y, width, height } = (await tapped.boundingBox())!;
  await page.touchscreen.tap(x + width / 2, y + height / 2);
  await expect(tapped).toHaveCount(0);
  expect(await fightButtons(page)).toEqual(before);
});

Then("the spend requests of {string} are closed", async ({ table }, gm: string) => {
  await expect(table.page(gm).locator(".request-bar")).toHaveCount(0);
});

Then(
  "the spend requests of {string} are closed and {string} has the focus",
  async ({ table }, gm: string, button: string) => {
    await expect(table.page(gm).locator(".request-bar")).toHaveCount(0);
    await expect(table.page(gm).getByRole("button", { name: button, exact: true })).toBeFocused();
  },
);

When("{string} asks from afar to spend a Spare Vigour of {string}", async ({ table }, player: string, name: string) => {
  await asPlayer(table, player, (send, id) =>
    send({ type: "request.send", actorId: id(name), resourceId: "tempHp", amount: 1 }),
  );
});

When("{string} withdraws the spend request of {string}", async ({ table }, player: string, name: string) => {
  const state = await table.state();
  const request = state.requests.find((q) => q.actorId === actorId(state, name))!;
  await asPlayer(table, player, (send) => send({ type: "request.cancel", id: request.id }));
});

type Send = Awaited<ReturnType<typeof seatAt>>["send"];
// One action from a player's own seat, without a phone open.
async function asPlayer(table: Table, player: string, act: (send: Send, id: (name: string) => string) => unknown) {
  const { cookie } = await table.person(player);
  const seat = await seatAt({ campaignId: table.campaignId!, cookie });
  const state = await table.state();
  try {
    await act(seat.send, (name) => actorId(state, name));
  } finally {
    seat.close();
  }
}

// The middle of a button as it stood when the GM aimed at it.
const aimed = new WeakMap<Page, { x: number; y: number }>();
When("{string} aims at {string}", async ({ table }, gm: string, button: string) => {
  const page = table.page(gm);
  const { x, y, width, height } = (await page.getByRole("button", { name: button, exact: true }).boundingBox())!;
  aimed.set(page, { x: x + width / 2, y: y + height / 2 });
});
When("{string} taps where they aimed", async ({ table }, gm: string) => {
  const page = table.page(gm);
  const { x, y } = aimed.get(page)!;
  await page.touchscreen.tap(x, y);
});
When("{string} taps {string} by place", async ({ table }, gm: string, button: string) => {
  const page = table.page(gm);
  const { x, y, width, height } = (await page.getByRole("button", { name: button, exact: true }).boundingBox())!;
  await page.touchscreen.tap(x + width / 2, y + height / 2);
});

Then("{string} sees {string} spend request(s) waiting", async ({ table }, gm: string, count: string) => {
  await expect(table.page(gm).locator(".request-item:not([inert])")).toHaveCount(Number(count));
});

Then("the server still has the spend request of {string}", async ({ table }, name: string) => {
  // a tap that did answer it would have reached the server by the time this second round trip is back
  await table.state();
  const state = await table.state();
  expect(state.requests.map((q) => q.actorId)).toEqual([actorId(state, name)]);
});

When("{string} opens the sheet of {string} at the top of the page", async ({ table }, gm: string, name: string) => {
  const page = table.page(gm);
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.locator(".combatant-panel").getByRole("button", { name: "Sheet", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  // it has risen: a trial click waits until its button stands still
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Close/ })
    .click({ trial: true });
});

When(
  "{string} sends and withdraws {int} spend requests for {string}",
  async ({ table }, player: string, times: number, name: string) => {
    await asPlayer(table, player, async (send, id) => {
      for (let i = 0; i < times; i++) {
        const q = await send({ type: "request.send", actorId: id(name), resourceId: "tempHp", amount: 1 });
        await send({ type: "request.cancel", id: q.id! });
      }
    });
  },
);

When("{string} opens the {string} tab at the top of the page", async ({ table }, gm: string, tab: string) => {
  const page = table.page(gm);
  await page.getByRole("tab", { name: tab, exact: true }).click();
  await expect(page.locator(".fightbar")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
});

Then("{string} has every spend request and the page's start on the screen", async ({ table }, gm: string) => {
  const page = table.page(gm);
  for (const item of await page.locator(".request-item:not([inert])").all())
    await expect(item).toBeInViewport({ ratio: 1 });
  const { top, height } = await page
    .locator("main.page")
    .evaluate((m) => ({ top: m.getBoundingClientRect().top, height: window.innerHeight }));
  expect(top).toBeLessThan(height * 0.6);
});

// The finger lands right after the request it was meant for has gone.
When(
  "{string} withdraws the spend request of {string} just before {string} taps",
  async ({ table }, player: string, name: string, gm: string) => {
    const page = table.page(gm);
    const { x, y } = aimed.get(page)!;
    const state = await table.state();
    const request = state.requests.find((q) => q.actorId === actorId(state, name))!;
    const waiting = page.locator(".request-item:not([inert])");
    const left = (await waiting.count()) - 1;
    await asPlayer(table, player, async (send) => {
      await send({ type: "request.cancel", id: request.id });
      await expect(waiting).toHaveCount(left);
      await page.touchscreen.tap(x, y);
    });
  },
);

Then("{string} has another request's Approve where they aimed", async ({ table }, gm: string) => {
  const page = table.page(gm);
  const under = await page.evaluate(({ x, y }) => {
    const at = [...document.querySelectorAll(".request-item:not([inert]) .btn.primary")];
    return at.some((b) => {
      const r = b.getBoundingClientRect();
      return x > r.left && x < r.right && y > r.top && y < r.bottom;
    });
  }, aimed.get(page)!);
  expect(under).toBe(true);
});

When(
  "{string} taps twice where they aimed, and both taps land on the spend requests",
  async ({ table }, gm: string) => {
    const page = table.page(gm);
    const { x, y } = aimed.get(page)!;
    await page.touchscreen.tap(x, y);
    await expect(page.locator(".request-item:not([inert])")).toHaveCount(0);
    const under = await page.evaluate(
      (at) => document.elementFromPoint(at.x, at.y)?.closest(".request-panel") !== null,
      { x, y },
    );
    expect(under).toBe(true);
    await page.touchscreen.tap(x, y);
  },
);

// The list fills its panel and the panel clips what overflows, so a ring drawn outside the list is cut off.
Then("the focus ring of the spend requests of {string} is drawn inside them", async ({ table }, gm: string) => {
  const bar = table.page(gm).locator(".request-bar");
  await expect(bar).toBeFocused();
  // polled: a focus ring settles into place
  await expect
    .poll(() =>
      bar.evaluate((b) => {
        const s = getComputedStyle(b);
        return parseFloat(s.outlineOffset) + parseFloat(s.outlineWidth);
      }),
    )
    .toBeLessThanOrEqual(0);
});

When("{string} opens the {string} table from the fight", async ({ table }, gm: string, title: string) => {
  const page = table.page(gm);
  await page.getByLabel("Settings", { exact: true }).click();
  await page.getByRole("button", { name: "Tables", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(`^${title}`) }).click();
  await page
    .getByRole("dialog", { name: title })
    .getByRole("button", { name: /^Close/ })
    .click({ trial: true });
});

Then("the head of the {string} drawer of {string} is not covered", async ({ table }, title: string, gm: string) => {
  const drawer = table.page(gm).getByRole("dialog", { name: title });
  await drawer.getByRole("heading", { name: title }).click({ trial: true });
});

When("{string} opens the spend requests with the keyboard", async ({ table }, gm: string) => {
  await table.page(gm).keyboard.press("Enter");
});

Given("{string} is a co-GM who runs the fights and the session", async ({ table }, name: string) => {
  await table.coGm(name, ["combat", "session"]);
});

Given("the {string} pool gains {int}", async ({ table }, label: string, delta: number) => {
  const pool = (await table.state()).pools.find((p) => p.label === label)!;
  await table.send({
    type: "rule.op",
    primitive: "resource.capped",
    op: "adjustPool",
    input: { resource: pool.id, delta },
  });
});

// A spend-ask from the player's own seat (house decision #84).
When(
  "{string} asks for the {string} spend for {string}",
  async ({ table }, player: string, label: string, name: string) => {
    await asPlayer(table, player, (send, id) =>
      send({ type: "request.send", actorId: id(name), spendId: label.toLowerCase() }),
    );
  },
);

Then("{string} reads {string} with nothing to answer it", async ({ table }, name: string, asks: string) => {
  const bar = table.page(name).locator(".request-bar");
  await expect(bar.getByText(asks)).toBeVisible();
  await expect(bar.getByRole("button")).toHaveCount(0);
});

Then("{string} can approve or deny {string}", async ({ table }, name: string, what: string) => {
  const bar = table.page(name).locator(".request-bar");
  await expect(bar.getByRole("button", { name: `Approve ${what}` })).toBeEnabled();
  await expect(bar.getByRole("button", { name: `Deny ${what}` })).toBeEnabled();
});

When("{string} approves {string}", async ({ table }, name: string, what: string) => {
  await table
    .page(name)
    .locator(".request-bar")
    .getByRole("button", { name: `Approve ${what}` })
    .tap();
});

const fightSpend = (table: Table, gm: string, label: string, name: string) =>
  table.page(gm).getByRole("button", { name: `${label} for ${name}`, exact: true });

Then("{string} is offered the {string} spend for {string} in the fight", async ({ table }, gm, label, name) => {
  await expect(fightSpend(table, gm as string, label as string, name as string)).toBeEnabled();
});

// The panel's "Sheet" button shows the panel is up, so a count of none is not a count taken too early.
Then("{string} is offered no {string} spend for {string} in the fight", async ({ table }, gm, label, name) => {
  await expect(table.page(gm as string).getByRole("button", { name: "Sheet" })).toBeVisible();
  await expect(fightSpend(table, gm as string, label as string, name as string)).toHaveCount(0);
});

When("{string} taps the {string} spend for {string} in the fight", async ({ table }, gm, label, name) => {
  await fightSpend(table, gm as string, label as string, name as string).click();
});

Then("the server has {int} in the {string} pool", async ({ table }, value: number, label: string) => {
  await expect.poll(async () => (await table.state()).pools.find((p) => p.label === label)?.value).toBe(value);
});

When("{string} taps the name and the cost of {string}", async ({ table }, player: string, spend: string) => {
  const offer = table.page(player).locator(".spend-offer", { hasText: spend });
  await offer.getByText(spend, { exact: true }).click();
  await offer.locator(".small").first().click();
});

// Asked for at once by a tap, a request would hold the button back until it is answered.
Then("no spend was asked for", async ({ table }) => {
  expect((await table.state()).requests).toEqual([]);
});
