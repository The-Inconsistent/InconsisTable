import { expect, type Page } from "@playwright/test";
import { call, room } from "../../smoke/scripts/client.ts";
import { LEDGER_BUILD } from "../../api-go/vectors/room-documents.ts";
import { SAMPLE_LEDGER_PACK } from "../../../packages/rules-engine/src/fixtures/sample-ledger-pack.ts";
import { SAMPLE_LEDGER_RULESET } from "../../../packages/rules-engine/src/fixtures/sample-ledger-ruleset.ts";
import { Given, Then, When, type Table } from "./table.ts";

// Steps for the character library (`/characters/:id`, the lobby's YOUR CHARACTERS) and its import into a room's builder.

type Card = { id: string; name: string; rev: number; done: boolean };

// The ledger ruleset a person imported, by the version the api answered; and the library character ids by owner.
const rulesets = new WeakMap<Table, Map<string, string>>();
const characters = new WeakMap<Table, Map<string, string>>();
const mapOf = (store: WeakMap<Table, Map<string, string>>, table: Table) => {
  if (!store.has(table)) store.set(table, new Map());
  return store.get(table)!;
};

const libraryOf = async (cookie: string) =>
  (await call({ method: "GET", path: "/library", cookie })) as unknown as Card[];

Given("{string} keeps the sample ledger ruleset in her/his/their library", async ({ table }, name: string) => {
  const { cookie } = await table.person(name);
  const rs = await call({ method: "POST", path: "/rulesets", body: SAMPLE_LEDGER_RULESET, cookie });
  await call({ method: "POST", path: "/packs", body: SAMPLE_LEDGER_PACK, cookie });
  mapOf(rulesets, table).set(name, rs.versionId as string);
});

Given("{string} has a finished library character {string}", async ({ table }, name: string, character: string) => {
  const { cookie } = await table.person(name);
  const made = (await call({
    method: "POST",
    path: "/library",
    body: { rulesetVersionId: mapOf(rulesets, table).get(name), name: character },
    cookie,
  })) as unknown as Card;
  await call({
    method: "PATCH",
    path: `/library/${made.id}`,
    body: { rev: made.rev, build: LEDGER_BUILD, done: true },
    cookie,
  });
  mapOf(characters, table).set(name, made.id);
});

Given("{string} has no library characters", async ({ table }, name: string) => {
  await table.person(name);
});

Given(
  "{string} runs a room {string} with the sample ledger rules at tier 1",
  async ({ table }, owner: string, name: string) => {
    table.owner = await table.person(owner);
    const rs = await call({
      method: "POST",
      path: "/rulesets",
      body: SAMPLE_LEDGER_RULESET,
      cookie: table.owner.cookie,
    });
    const pack = await call({ method: "POST", path: "/packs", body: SAMPLE_LEDGER_PACK, cookie: table.owner.cookie });
    table.campaignId = await room({
      owner: table.owner.cookie,
      name,
      rulesetVersionId: rs.versionId as string,
    });
    await table.send(
      { type: "campaign.attachPack", packVersionId: pack.versionId as string },
      { type: "campaign.setField", fieldId: "tier", value: 1 },
    );
  },
);

When("{string} starts a library character named {string}", async ({ table }, name: string, character: string) => {
  const page = table.page(name);
  await page.getByRole("button", { name: "New character" }).click();
  await expect(page).toHaveURL(/\/characters\/[0-9a-f-]+$/);
  await page.getByLabel("Character name").fill(character);
});

Then(
  "the server keeps a library character {string} for {string}",
  async ({ table }, character: string, name: string) => {
    const { cookie } = await table.person(name);
    await expect.poll(async () => (await libraryOf(cookie)).map((c) => c.name)).toEqual([character]);
  },
);

Then(
  "{string} finds the name {string} kept on the library character",
  async ({ table }, name: string, character: string) => {
    await expect(table.page(name).getByLabel("Character name")).toHaveValue(character);
  },
);

Then(
  "{string} sees {string} among her/his/their library characters",
  async ({ table }, name: string, character: string) => {
    const page = table.page(name);
    await expect(page.getByRole("heading", { name: /^Your characters/ })).toBeVisible();
    await expect(page.getByRole("button", { name: `Delete ${character}` })).toBeVisible();
  },
);

When("{string} opens the builder of {string} on her/his/their phone", async ({ table }, name: string, held: string) => {
  const state = await table.state();
  const actor = state.actors.find((a) => a.name === held)!;
  const page = await table.open(name, "phone");
  await page.goto(`/c/${table.campaignId}/build/${actor.id}`);
});

When("{string} brings {string} in from her/his/their library", async ({ table }, name: string, character: string) => {
  const page = table.page(name);
  await page.getByRole("button", { name: "Import from library" }).click();
  const row = page.getByRole("listitem").filter({ hasText: character });
  await row.getByRole("button", { name: "Use this one" }).click();
});

Then(
  "the server holds the build of {string} as the draft of {string}",
  async ({ table }, _character: string, held: string) => {
    await expect
      .poll(async () => {
        const state = await table.state();
        return state.actors.find((a) => a.name === held)?.ledger?.draft?.["archetypeId"];
      })
      .toBe("lamplighter");
  },
);

Then("the library still holds {string} for {string}", async ({ table }, character: string, name: string) => {
  const mine = await libraryOf((await table.person(name)).cookie);
  expect(mine.map((c) => [c.name, c.done])).toEqual([[character, true]]);
});

When("{string} opens the library character of {string} on a phone", async ({ table }, name: string, owner: string) => {
  const page = await table.open(name, "phone");
  await page.goto(`/characters/${mapOf(characters, table).get(owner)}`);
});

const READS = /\/api\/library\/[0-9a-f-]+$/;

When(
  "the library character {string} cannot be read by {string}",
  async ({ table }, character: string, name: string) => {
    const mine = await libraryOf((await table.person(name)).cookie);
    const { id } = mine.find((c) => c.name === character)!;
    await table
      .page(name)
      .route(READS, (route) => (route.request().url().endsWith(id) ? route.abort() : route.fallback()));
  },
);

When("the library can be read again by {string}", async ({ table }, name: string) => {
  await table.page(name).unroute(READS);
});

When("{string} opens the library import", async ({ table }, name: string) => {
  await table.page(name).getByRole("button", { name: "Import from library" }).click();
});

When("{string} closes and opens the library import", async ({ table }, name: string) => {
  const page = table.page(name);
  await page.locator("#import-from-library").getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Import from library" }).click();
});

Then("{string} is told {string}", async ({ table }, name: string, message: string) => {
  await expect(table.page(name).locator("#import-from-library").getByRole("alert")).toHaveText(message);
});

Then("the import lists {string} for {string}", async ({ table }, character: string, name: string) => {
  const rows = table.page(name).locator("#import-from-library").getByRole("listitem");
  await expect(rows.filter({ hasText: character })).toBeVisible();
});

Then("{string} is told of no unread character", async ({ table }, name: string) => {
  await expect(table.page(name).locator("#import-from-library").getByRole("alert")).toHaveCount(0);
});

Then("{string} is not told the library is empty", async ({ table }, name: string) => {
  await expect(table.page(name).locator("#import-from-library")).not.toContainText("Nothing in your library yet");
});

// Lets the held read of a page go, as a failure.
const held = new WeakMap<Page, () => Promise<void>>();

When("the library list cannot be read by {string}", async ({ table }, name: string) => {
  await table.page(name).route(/\/api\/library$/, (route) => route.abort());
});

When("the first read of a library character by {string} is held", async ({ table }, name: string) => {
  const page = table.page(name);
  let first = true;
  await page.route(READS, (route) => {
    if (!first) return route.fallback();
    first = false;
    held.set(page, () => route.abort());
  });
});

Then("the first read of {string} is being held", async ({ table }, name: string) => {
  await expect.poll(() => held.has(table.page(name))).toBe(true);
});

When("the held read of {string} fails", async ({ table }, name: string) => {
  const page = table.page(name);
  const failed = page.waitForEvent("requestfailed");
  await held.get(page)!();
  await failed;
  // The page is given a moment to act on it: the next step expects that nothing changed.
  await page.waitForTimeout(500);
});
