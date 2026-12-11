import { expect } from "@playwright/test";
import { Given, Then, When } from "./table.ts";

Given("{string} runs a room {string}", async ({ table }, owner: string, name: string) => {
  await table.room(owner, name);
});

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
