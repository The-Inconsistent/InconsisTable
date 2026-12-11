import { expect } from "@playwright/test";
import { Given, Then, When, type Table } from "./table.ts";

// The admin is a browser holding the shared key, not a person at the table. The stack's key comes from the ADMIN_KEY
// environment variable, the one its api was started with.
const adminKey = () => {
  const key = process.env.ADMIN_KEY;
  if (!key) throw new Error("The admin scenarios need ADMIN_KEY: the key the api under test was started with");
  return key;
};

// The stack keeps every room any run made, so the room and owner the admin looks for carry a tag of this run's own.
const tagged = new WeakMap<Table, { room: string; owner: string }>();
const mine = (table: Table) => tagged.get(table)!;

Given("{string} runs a room {string} that the admin can tell apart", async ({ table }, owner: string, name: string) => {
  const tag = Math.random().toString(36).slice(2, 8);
  tagged.set(table, { room: `${name} ${tag}`, owner: `${owner} ${tag}` });
  await table.room(mine(table).owner, mine(table).room);
});

When("somebody opens the admin console", async ({ table }) => {
  const page = await table.open("the admin", "tablet");
  await page.goto("/admin");
});

When("the admin unlocks it with the key", async ({ table }) => {
  const page = table.page("the admin");
  await page.getByLabel("Admin key").fill(adminKey());
  await page.getByRole("button", { name: "Unlock" }).click();
});

When("the admin unlocks it with a wrong key", async ({ table }) => {
  const page = table.page("the admin");
  await page.getByLabel("Admin key").fill("not-the-key-".repeat(4));
  await page.getByRole("button", { name: "Unlock" }).click();
});

When("the admin filters the rooms for that room", async ({ table }) => {
  await table.page("the admin").getByLabel("Filter by name or owner").fill(mine(table).room);
});

When("the admin opens the Users section", async ({ table }) => {
  await table.page("the admin").getByRole("tab", { name: "Users" }).click();
});

When("the admin manages that room", async ({ table }) => {
  await table
    .page("the admin")
    .getByRole("button", { name: `Manage ${mine(table).room}` })
    .click();
});

When("the admin archives it", async ({ table }) => {
  await table.page("the admin").getByRole("dialog").getByRole("button", { name: "Archive", exact: true }).click();
});

Then("the admin sees the prompt for the key", async ({ table }) => {
  const page = table.page("the admin");
  await expect(page.getByLabel("Admin key")).toBeVisible();
  await expect(page.getByRole("button", { name: "Unlock" })).toBeVisible();
});

Then("the admin sees the rooms and not the prompt", async ({ table }) => {
  const page = table.page("the admin");
  await expect(page.getByRole("columnheader", { name: "Owner" })).toBeVisible();
  await expect(page.getByLabel("Admin key")).toHaveCount(0);
});

Then("the admin sees that room and its owner", async ({ table }) => {
  const row = table
    .page("the admin")
    .getByRole("row")
    .filter({ hasText: mine(table).room });
  await expect(row).toContainText(mine(table).owner);
});

Then("the admin sees that owner among the users", async ({ table }) => {
  await expect(
    table
      .page("the admin")
      .getByRole("cell", { name: mine(table).owner })
      .first(),
  ).toBeVisible();
});

Then("the server has the room archived", async ({ table }) => {
  await expect.poll(async () => (await table.state()).campaign.archived).toBe(true);
});
