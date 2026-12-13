import { expect } from "@playwright/test";
import { call } from "../../smoke/scripts/client.ts";
import { SAMPLE_PACK } from "../../../packages/rules-engine/src/fixtures/sample-pack.ts";
import { Given, Then, When, type Table } from "./table.ts";

// The sample pack's lineages and callings are what the builder's choose steps offer.
Given("the room has the sample pack", async ({ table }) => {
  const { versionId } = await call({ method: "POST", path: "/packs", body: SAMPLE_PACK, cookie: table.owner!.cookie });
  await table.send({ type: "campaign.attachPack", packVersionId: versionId as string });
});

// The character a player holds, as the server's own snapshot has it.
const held = async (table: Table, player: string) => {
  const state = await table.state();
  const id = state.access.members.find((m) => m.name === player)!.characterIds[0]!;
  return state.actors.find((a) => a.id === id)!;
};

When("{string} opens the builder for her/his/their character", async ({ table }, player: string) => {
  const page = await table.open(player, "phone");
  await page.goto(`/c/${table.campaignId}/build/${(await held(table, player)).id}`);
});

When("{string} opens the builder for the character of {string}", async ({ table }, who: string, owner: string) => {
  const page = await table.open(who, "phone");
  await page.goto(`/c/${table.campaignId}/build/${(await held(table, owner)).id}`);
});

When(
  "{string} builds a {string} {string} with Might {int}, Grace {int}, Grit {int}, named {string} at level {int}",
  async (
    { table },
    name: string,
    lineage: string,
    calling: string,
    might: number,
    grace: number,
    grit: number,
    character: string,
    level: number,
  ) => {
    const page = table.page(name);
    await page.getByRole("radio", { name: new RegExp(`^${lineage}`) }).check();
    await page.getByRole("radio", { name: new RegExp(`^${calling}`) }).check();
    await page.getByRole("combobox", { name: "Might" }).selectOption(String(might));
    await page.getByRole("combobox", { name: "Grace" }).selectOption(String(grace));
    await page.getByRole("combobox", { name: "Grit" }).selectOption(String(grit));
    await page.getByRole("textbox", { name: "Name", exact: true }).fill(character);
    await page.getByRole("textbox", { name: /^Level/ }).fill(String(level));
    await page.getByRole("button", { name: "Build character" }).click();
  },
);

// A built character takes the player back to the table, on their sheet.
Then("{string} is back at the table on the sheet of {string}", async ({ table }, name: string, character: string) => {
  const page = table.page(name);
  await expect(page).toHaveURL(new RegExp(`/c/${table.campaignId}$`));
  await expect(page.getByRole("heading", { name: character, level: 1 })).toBeVisible();
});

Then("{string} is refused with {string}", async ({ table }, name: string, reason: string) => {
  await expect(table.page(name).getByRole("alert").filter({ hasText: reason })).toBeVisible();
});

Then(
  "the server holds {string} as {string} with {int} Health at most",
  async ({ table }, player: string, character: string, maxHp: number) => {
    await expect
      .poll(async () => {
        const a = await held(table, player);
        return [a.name, a.derived.maxHp];
      })
      .toEqual([character, maxHp]);
  },
);

Then("the server still holds {string} as {string}", async ({ table }, player: string, character: string) => {
  expect((await held(table, player)).name).toBe(character);
});
