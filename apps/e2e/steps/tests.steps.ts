import { expect } from "@playwright/test";
import type { LiveState } from "@inconsistable/core-schema";
import { call, table as connect } from "../../smoke/scripts/client.ts";
import { asGm } from "./areas.steps.ts";
import { Given, Then, When, type Table } from "./table.ts";

const callOf = (state: LiveState, testId: string) => state.tests.find((t) => t.testId === testId);

// A player holding a character the ruleset knows (an entity of it), as a Test call needs one. The room invite makes a
// character with no sheet, so the GM makes this one and the player takes it through a character invite.
async function seatBuilt(table: Table, player: string, character: string) {
  const p = await table.person(player);
  await table.send({ type: "actor.create", kind: "pc", name: character, entityType: "character" });
  const actor = (await table.state()).actors.find((a) => a.name === character)!;
  // The rules read these, so a Test is refused for a sheet without them.
  for (const field of ["level", "attr.str", "attr.dex", "attr.con", "guard"]) {
    await table.send({ type: "field.set", actorId: actor.id, field, value: field === "level" ? 1 : 12 });
  }
  const gm = await connect({ campaignId: table.campaignId!, cookie: table.owner!.cookie });
  try {
    const { token } = await gm.send({ type: "invite.create", mode: "character", actorId: actor.id });
    await call({ method: "POST", path: `/invites/${token}/accept`, body: {}, cookie: p.cookie });
  } finally {
    gm.close();
  }
}

Given("{string} holds the built character {string}", async ({ table }, player: string, character: string) => {
  await seatBuilt(table, player, character);
});

When(
  "{string} calls an Ability check on {string} for {string} against a DC of {int}",
  async ({ table }, gm: string, character: string, ability: string, dc: number) => {
    const page = table.page(gm);
    await page.getByRole("button", { name: "Call a Test" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Call a Test" });
    await dialog.getByRole("combobox", { name: "Test" }).selectOption({ label: "Ability check (1d20)" });
    await dialog.getByRole("combobox", { name: "Ability" }).selectOption({ label: ability });
    await dialog.getByRole("textbox", { name: "DC" }).fill(String(dc));
    await dialog.getByRole("group", { name: "Who rolls" }).getByRole("button", { name: character }).click();
    await dialog.getByRole("button", { name: "Call Test" }).click();
  },
);

When("{string} calls the gambit for {string}", async ({ table }, gm: string, character: string) => {
  const page = table.page(gm);
  await page.getByRole("button", { name: "Call a Test" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Call a Test" });
  await dialog.getByRole("combobox", { name: "Test" }).selectOption({ label: "gambit (reported)" });
  await dialog.getByRole("group", { name: "Who rolls" }).getByRole("button", { name: character }).click();
  await dialog.getByRole("button", { name: "Call Test" }).click();
});

Given("the scene {string} plans a gambit", async ({ table }, title: string) => {
  await asGm(table, (gm) => gm.send({ type: "codex.save", kind: "scene", title, plannedTests: ["gambit"] }));
});

When("{string} calls the planned gambit of {string} from PREP", async ({ table }, gm: string, scene: string) => {
  const page = table.page(gm);
  await page.getByRole("tab", { name: "Prep" }).click();
  await page.getByRole("button", { name: new RegExp(`^${scene}`) }).click();
  await page.getByRole("button", { name: "Edit Planned Tests" }).click();
  await page.getByRole("button", { name: "Call", exact: true }).click();
});

Then("{string} is asked who rolls the gambit", async ({ table }, gm: string) => {
  const dialog = table.page(gm).getByRole("dialog", { name: "Call a Test" });
  await expect(dialog.getByRole("combobox", { name: "Test" }).locator("option:checked")).toHaveText(/^gambit/);
});

When("{string} puts the call away", async ({ table }, gm: string) => {
  const dialog = table.page(gm).getByRole("dialog", { name: "Call a Test" });
  await dialog.getByRole("button", { name: "Close Call a Test" }).click();
  await expect(dialog).toHaveCount(0);
});

Then("{string} still reads {string} in PREP", async ({ table }, gm: string, scene: string) => {
  await expect(table.page(gm).getByRole("heading", { name: scene, exact: true })).toBeVisible();
});

When("{string} opens the Tests page", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("tab", { name: "Tests" }).click();
});

When("{string} reports a roll of {int}", async ({ table }, player: string, roll: number) => {
  const page = table.page(player);
  const pad = page.getByRole("group", { name: "Number pad" });
  for (const digit of String(roll)) await pad.getByRole("button", { name: digit, exact: true }).click();
  await pad.getByRole("button", { name: "Report", exact: true }).click();
});

When("{string} picks the result {string}", async ({ table }, player: string, label: string) => {
  const page = table.page(player);
  await page.getByRole("button", { name: label, exact: true }).click();
  await page.getByRole("button", { name: `Report ${label}` }).click();
});

When("{string} closes the Test and shows the results", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("button", { name: "Close and show results" }).click();
});

Then("the server has a roll of {int} reported for {string}", async ({ table }, roll: number, name: string) => {
  const state = await table.state();
  const actor = state.actors.find((a) => a.name === name)!;
  const report = state.tests[0]?.targets.find((t) => t.actorId === actor.id)?.report;
  expect(report?.natural).toBe(roll);
});

Then("the server has the outcome {string} reported for {string}", async ({ table }, outcome: string, name: string) => {
  const state = await table.state();
  const actor = state.actors.find((a) => a.name === name)!;
  expect(state.tests[0]?.targets.find((t) => t.actorId === actor.id)?.report?.outcome).toBe(outcome);
});

Then("the server holds no open Test", async ({ table }) => {
  const state = await table.state();
  expect(state.tests.filter((t) => t.status === "open")).toEqual([]);
  expect(state.tests[0]).toMatchObject({ status: "closed", revealed: true });
});

Then(
  "the server holds an open {word} Test with the target {int}",
  async ({ table }, testId: string, target: number) => {
    await expect.poll(async () => callOf(await table.state(), testId)?.status).toBe("open");
    expect(callOf(await table.state(), testId)?.targets[0]?.target).toBe(target);
  },
);
