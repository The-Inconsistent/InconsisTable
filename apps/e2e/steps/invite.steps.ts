import { expect } from "@playwright/test";
import { Given, Then, When } from "./table.ts";

Given("the room has a character {string}", async ({ table }, name: string) => {
  await table.send({ type: "actor.create", kind: "pc", name });
});

When("{string} shows the player invite on her/his/their tablet", async ({ table }, gm: string) => {
  const page = await table.open(gm, "tablet");
  await page.goto(`/c/${table.campaignId}`);
  await page.getByRole("tab", { name: "Party" }).click();
  await page.getByRole("button", { name: "Room QR" }).click();
  table.link = (await page
    .getByText(/\/invite\//)
    .first()
    .textContent())!.trim();
});

When("{string} opens the invite on a phone", async ({ table }, player: string) => {
  const page = await table.open(player, "phone");
  await page.goto(new URL(table.link!).pathname);
});

Then("{string} is invited to a player seat in {string}", async ({ table }, player: string, room: string) => {
  const page = table.page(player);
  await expect(page.getByRole("heading", { name: `Join ${room}` })).toBeVisible();
  await expect(page.getByText("You're invited to a player seat.")).toBeVisible();
});

When("{string} chooses {string}", async ({ table }, name: string, button: string) => {
  await table.page(name).getByRole("button", { name: button }).click();
});

Then("{string} is at the table on the player app", async ({ table }, name: string) => {
  const page = table.page(name);
  await expect(page).toHaveURL(new RegExp(`/c/${table.campaignId}$`));
  await expect(page.getByRole("tablist", { name: "Player tabs" })).toBeVisible();
});

Then("{string} sees {string} played by {string}", async ({ table }, gm: string, character: string, player: string) => {
  await expect(table.page(gm).getByRole("button", { name: `${character} Played by ${player}` })).toBeVisible();
});

Then("the server seats {string} holding {string}", async ({ table }, player: string, character: string) => {
  const state = await table.state();
  const actor = state.actors.find((a) => a.name === character);
  const member = state.access.members.find((m) => m.name === player);
  expect(member?.role).toBe("player");
  expect(member?.characterIds).toEqual([actor!.id]);
});

// The guest QR for one character, as the GM's party tab shows it.
Given("{string} joins as a guest for {string}", async ({ table }, player: string, character: string) => {
  const { id } = (await table.state()).actors.find((a) => a.name === character)!;
  const token = await table.issueToken(id);
  const page = await table.open(player, "phone");
  await page.goto(`/join/${token}`);
  await expect(page.getByRole("tablist", { name: "Player tabs" })).toBeVisible();
});

// /leave sends the phone home.
Then("{string} is away from the table", async ({ table }, player: string) => {
  await expect(table.page(player)).toHaveURL(/\/$/);
});

Then("the server has {string} active", async ({ table }, character: string) => {
  const state = await table.state();
  expect(state.actors.find((a) => a.name === character)?.status).toBe("active");
});

Then("{string} finds {string} retired", async ({ table }, _gm: string, character: string) => {
  await expect.poll(async () => (await table.state()).actors.find((a) => a.name === character)?.status).toBe("retired");
});
