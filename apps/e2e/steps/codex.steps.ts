import { expect } from "@playwright/test";
import type { ActionInput } from "@inconsistable/core-schema";
import { table as connect } from "../../smoke/scripts/client.ts";
import { Given, Then, When, type Table } from "./table.ts";

// One action as the owner, answered with its new id: table.send does not return it.
async function asGm(table: Table, action: ActionInput) {
  const gm = await connect({ campaignId: table.campaignId!, cookie: table.owner!.cookie });
  try {
    return await gm.send(action);
  } finally {
    gm.close();
  }
}

const characterOf = async (table: Table, name: string) => (await table.state()).actors.find((a) => a.name === name)!.id;

Given(
  "the codex holds the NPC {string}, written up as {string}, with the GM note {string}",
  async ({ table }, title: string, body: string, gmNotes: string) => {
    await asGm(table, { type: "codex.save", kind: "npc", title, body, gmNotes });
  },
);

Given(
  "the codex holds a handout {string} reading {string}, for {string} alone",
  async ({ table }, title: string, body: string, reader: string) => {
    const { id } = await asGm(table, { type: "codex.save", kind: "handout", title, body });
    await table.send({
      type: "codex.reveal",
      id: id!,
      visibility: "party",
      audienceMode: "listed",
      audience: [await characterOf(table, reader)],
    });
  },
);

When("{string} shows {string} to the table", async ({ table }, gm: string, title: string) => {
  const page = table.page(gm);
  await page.getByRole("tab", { name: "Codex" }).click();
  await page.getByRole("button", { name: new RegExp(`^${title}`) }).click();
  await page.getByRole("button", { name: `Show ${title} to the table` }).click();
  await page.getByRole("button", { name: "Everyone", exact: true }).click();
});

When(
  "{string} makes the NPC {string} in the codex, written up as {string}",
  async ({ table }, gm: string, title: string, body: string) => {
    const page = table.page(gm);
    await page.getByRole("tab", { name: "Codex" }).click();
    await page.getByRole("button", { name: "New NPC" }).click();
    await page.getByRole("textbox", { name: "Title" }).fill(title);
    await page.getByRole("button", { name: "Create" }).click();
    await page.getByRole("textbox", { name: "Text the table sees once revealed" }).fill(body);
    await page.getByRole("button", { name: "Save" }).click();
  },
);

When("{string} reveals {string} from its page", async ({ table }, gm: string, title: string) => {
  await table
    .page(gm)
    .getByRole("button", { name: new RegExp(`^Reveal\\. Show ${title} `) })
    .click();
});

When("{string} opens her/his/their notebook", async ({ table }, player: string) => {
  await table.page(player).getByRole("tab", { name: "Notebook" }).click();
});

When("{string} whispers {string} to {string}", async ({ table }, gm: string, text: string, character: string) => {
  const page = table.page(gm);
  await page.getByRole("button", { name: /^Whisper to characters/ }).click();
  const sheet = page.getByRole("dialog", { name: "Whisper" });
  await sheet.getByRole("button", { name: character, exact: true }).click();
  await sheet.getByRole("textbox", { name: "One line to them" }).fill(text);
  await sheet.getByRole("button", { name: "Send" }).click();
});

Then("the server is showing an entry to everyone", async ({ table }) => {
  const spotlight = (await table.state()).spotlight;
  expect(spotlight?.entryId).toBeTruthy();
  expect(spotlight?.audience).toEqual([]);
});

Then("the server holds the whisper {string} for {string} alone", async ({ table }, text: string, character: string) => {
  const state = await table.state();
  const whisper = state.whispers.find((w) => w.text === text);
  expect(whisper?.readers.map((r) => r.actorId)).toEqual([await characterOf(table, character)]);
});
