import { expect, type Download } from "@playwright/test";
import { call } from "../../smoke/scripts/client.ts";
import { Given, Then, When, type Table } from "./table.ts";

// Steps for a room as a file: the owner's EXPORT in the Rules tab and IMPORT A ROOM in the workspace rooms.

const downloads = new WeakMap<Table, Download>();

Given("the room has the characters {string} and {string}", async ({ table }, first: string, second: string) => {
  await table.send(
    { type: "actor.create", kind: "pc", name: first },
    { type: "actor.create", kind: "pc", name: second },
  );
});

When("{string} exports the room from the rules tab", async ({ table }, name: string) => {
  const page = table.page(name);
  await page.getByRole("tab", { name: "Rules" }).click();
  await page.locator("summary", { hasText: /^Export$/ }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  downloads.set(table, await download);
  await expect(page.getByText(/^Saved .*\.room\.json/)).toBeVisible();
});

When("{string} imports the exported room as a new room", async ({ table }, name: string) => {
  const page = table.page(name);
  await page.getByRole("button", { name: "Import a room" }).click();
  await page.getByLabel("Room document (.json)").setInputFiles((await downloads.get(table)!.path()) as string);
  await expect(page.getByRole("button", { name: "Import as a new room" })).toBeVisible();
  await page.getByRole("button", { name: "Import as a new room" }).click();
});

Then("{string} is at the GM table of the imported room", async ({ table }, name: string) => {
  const page = table.page(name);
  await expect(page).toHaveURL(new RegExp(`/c/(?!${table.campaignId})[0-9a-f-]+$`));
  await expect(page.getByRole("tablist", { name: "GM tabs" })).toBeVisible();
});

const roomsOf = async (cookie: string) =>
  ((await call({ method: "GET", path: "/lobby", cookie })) as unknown as { mine: { id: string; name: string }[] }).mine;

Then("the server lists two rooms {string} for {string}", async ({ table }, room: string, name: string) => {
  const mine = await roomsOf((await table.person(name)).cookie);
  expect(mine.filter((r) => r.name === room)).toHaveLength(2);
});

Then("the imported room has the characters {string} and {string}", async ({ table }, first: string, second: string) => {
  const original = table.campaignId;
  const mine = await roomsOf(table.owner!.cookie);
  table.campaignId = mine.find((r) => r.id !== original)!.id;
  const copy = await table.state();
  table.campaignId = original;
  const names = (s: { actors: { name: string }[] }) => s.actors.map((a) => a.name).sort();
  expect(names(copy)).toEqual([first, second].sort());
  expect(names(copy)).toEqual(names(await table.state()));
});
