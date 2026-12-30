import { expect, type Page } from "@playwright/test";
import { call } from "../../smoke/scripts/client.ts";
import { LOCALE_COOKIE } from "../../web/lib/locale/locale.ts";
import { SAMPLE_PACK } from "../../../packages/rules-engine/src/fixtures/sample-pack.ts";
import { Given, SAMPLES, Then, When, type Table } from "./table.ts";

const cardOf = (page: Page, name: string) => page.locator(".party-card", { hasText: name });

async function idOf({ table, name }: { table: Table; name: string }) {
  const actor = (await table.state()).actors.find((a) => a.name === name);
  if (!actor) throw new Error(`no actor ${name}`);
  return actor.id;
}

// The room's owner changes the Condition, so a Condition only the GM side sees is set while the room has a GM.
Given("{string} carries the Condition {string}", async ({ table }, name: string, condition: string) => {
  await table.send({ type: "condition.add", actorId: await idOf({ table, name }), condition });
});

Given("{string} no longer carries the Condition {string}", async ({ table }, name: string, condition: string) => {
  await table.send({ type: "condition.remove", actorId: await idOf({ table, name }), condition });
});

// The bestiary, offered to the words rules: a character is built from its entries.
Given("the sample words pack is attached to the room", async ({ table }) => {
  const body = { ...SAMPLE_PACK, id: "sample-words-pack", ruleset: { ...SAMPLE_PACK.ruleset, id: SAMPLES.words.id } };
  const pack = await call({ method: "POST", path: "/packs", body, cookie: table.owner!.cookie });
  await table.send({ type: "campaign.attachPack", packVersionId: pack.versionId as string });
});

Given("the room goes on without a GM", async ({ table }) => {
  await table.send({ type: "campaign.setTableMode", mode: "gmless" });
});

// A language the device chose before, as the page finds it on its next load.
When("{string} reads the Party tab in {string}", async ({ table, baseURL }, gm: string, locale: string) => {
  const page = table.page(gm);
  await page.context().addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL! }]);
  await page.goto(`/c/${table.campaignId}?tab=party`);
  await expect(page.locator("html")).toHaveAttribute("lang", locale);
});

// The words rules call the party a Crew.
When("{string} opens the Party tab", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("tab", { name: "Crew" }).click();
});

When("{string} opens the Party tab of the running table", async ({ table }, name: string) => {
  const page = table.page(name);
  await page.getByRole("tab", { name: "Run the table" }).click();
  await page.getByRole("tab", { name: "Room", exact: true }).click();
});

When("{string} opens the card of {string}", async ({ table }, name: string, character: string) => {
  await cardOf(table.page(name), character).click();
});

// In any order: the server keeps none among the Conditions of one character.
Then(
  "{string} reads {string} on the card of {string}",
  async ({ table }, name: string, labels: string, who: string) => {
    const chips = cardOf(table.page(name), who).locator("[data-condition]");
    await expect.poll(async () => (await chips.allTextContents()).sort()).toEqual(labels.split(", ").sort());
  },
);

Then("{string} reads no Condition on the card of {string}", async ({ table }, name: string, who: string) => {
  const card = cardOf(table.page(name), who);
  await expect(card).toBeVisible();
  await expect(card.locator("[data-condition]")).toHaveCount(0);
});

Then(
  "{string} reads {string} in the drawer of {string}",
  async ({ table }, name: string, label: string, who: string) => {
    await expect(
      table.page(name).getByRole("dialog", { name: who }).getByText(label, { exact: false }).first(),
    ).toBeVisible();
  },
);
