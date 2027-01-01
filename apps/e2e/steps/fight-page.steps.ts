import { expect } from "@playwright/test";
import { Given, Then, When } from "./table.ts";

Given("{string} is {string}", async ({ table }, name: string, condition: string) => {
  const actor = (await table.state()).actors.find((a) => a.name.startsWith(name))!;
  await table.send({ type: "condition.add", actorId: actor.id, condition });
});

Given("everyone is in a fight on the side {string}", async ({ table }, side: string) => {
  const actorIds = (await table.state()).actors.filter((a) => a.kind === "pc").map((a) => a.id);
  await table.send({ type: "encounter.start" });
  await table.send({ type: "encounter.add", actorIds, side, visibility: "full" });
});

Given("the game has the seats {string} and {string}", async ({ table }, a: string, b: string) => {
  for (const name of [a, b]) await table.send({ type: "actor.create", kind: "pc", name, entityType: "player" });
});

Given("the game has ended", async ({ table }) => {
  await table.send({ type: "game.end" });
});

When("{string} taps what {string} means in the fight", async ({ table }, gm: string, condition: string) => {
  await table.page(gm).locator(".fight-row").getByRole("button", { name: condition }).click();
});

When("{string} opens the log of the fight", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("button", { name: "LOG", exact: true }).click();
});

Then("the log {string} reads tells of {string}", async ({ table }, gm: string, what: string) => {
  await expect(table.page(gm).getByRole("dialog", { name: "Log" }).getByRole("listitem")).toContainText([what]);
});

When("{string} closes the log of the fight", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("button", { name: "Close Log" }).click();
  await expect(table.page(gm).getByRole("dialog", { name: "Log" })).toHaveCount(0);
});

Then("{string} can move the fight on", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("button", { name: "Next turn" }).click();
});

When("{string} turns to the fight layer", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("button", { name: "Fight", exact: true }).click();
});

Then("the turn button of {string} says {string} to {string}", async ({ table }, name: string, word: string, gm) => {
  const button = table.page(gm).locator(".fight-row", { hasText: name }).locator("button.turn-mark");
  // Drawn, not only read out: the word has a size on the glass.
  const box = await button.getByText(word, { exact: true }).boundingBox();
  expect(box!.width, "the word is drawn").toBeGreaterThan(20);
});

Then("{string} can correct the score of {string}", async ({ table }, gm: string, name: string) => {
  await expect(table.page(gm).getByRole("spinbutton", { name: new RegExp(name) })).toBeVisible();
});

Then("{string} can search the creatures", async ({ table }, gm: string) => {
  await expect(table.page(gm).getByRole("textbox", { name: "Search creatures by name" })).toBeVisible();
});

When("{string} closes the menu of {string} with Escape", async ({ table }, gm: string, title: string) => {
  const page = table.page(gm);
  const menu = page.getByRole("dialog", { name: title }).locator("details.menu");
  await menu.locator("summary").click();
  await menu.getByRole("button", { name: "Delete", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(menu.locator(".menu-pop")).toBeHidden();
});

Then("the menu of {string} no longer asks {string} to delete it", async ({ table }, title: string, gm: string) => {
  const menu = table.page(gm).getByRole("dialog", { name: title }).locator("details.menu");
  await menu.locator("summary").click();
  await expect(menu.getByRole("button", { name: "Delete", exact: true })).toBeVisible();
});

When("{string} puts one more {string} on {string}", async ({ table }, gm: string, condition: string, name: string) => {
  const page = table.page(gm);
  await page.getByRole("button", { name: "+ Condition" }).click();
  await page
    .getByRole("group", { name: new RegExp(name) })
    .getByRole("button", { name: `+ ${condition}`, exact: true })
    .click();
});

Then("{string} has {int} stacks of {string}", async ({ table }, name: string, stacks: number, condition: string) => {
  const held = async () => {
    const holder = (await table.state()).encounter?.combatants.find((c) => c.name.startsWith(name));
    return holder?.conditions.find((c) => c.id === condition)?.stacks;
  };
  await expect.poll(held).toBe(stacks);
});
