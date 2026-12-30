import { expect } from "@playwright/test";
import { LEDGER_BUILD } from "../../api-go/vectors/room-documents.ts";
import { Given, Then, When, type Table } from "./table.ts";

// Steps for the GM's override of a derived value: the sample ledger's Guard, which the field `guardSet` replaces.

const heroOf = async (table: Table, name: string) => (await table.state()).actors.find((a) => a.name === name)!;
const guardBox = (table: Table, gm: string) => table.page(gm).getByRole("textbox", { name: "Guard set to" });

Given(
  "the hero {string} is built, with the Guard set to {int} by the GM",
  async ({ table }, name: string, guard: number) => {
    const { id } = await heroOf(table, name);
    await table.send(
      { type: "build.save", actorId: id, build: LEDGER_BUILD },
      { type: "field.set", actorId: id, field: "guardSet", value: guard },
    );
  },
);

When("{string} opens the build page of {string} on her tablet", async ({ table }, gm: string, name: string) => {
  const { id } = await heroOf(table, name);
  const page = await table.open(gm, "tablet");
  await page.goto(`/c/${table.campaignId}/build/${id}`);
  // The builder loads after the overrides box and pushes it down the page: type only once it stands.
  await expect(page.getByRole("button", { name: "Save character" })).toBeVisible();
});

When(
  "{string} opens the Guard of {string} from the Party tab on her tablet",
  async ({ table }, gm: string, name: string) => {
    const page = await table.open(gm, "tablet");
    await page.goto(`/c/${table.campaignId}`);
    await page.getByRole("tab", { name: "Party" }).click();
    await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
    await page.getByRole("tab", { name: "Advance" }).click();
    await page.getByRole("button", { name: /^Guard \d/ }).click();
  },
);

// `\s` in a feature's table is a space: Gherkin trims the ones it is given.
When("{string} types {string} as the Guard and sets it", async ({ table }, gm: string, typed: string) => {
  const box = guardBox(table, gm);
  await box.fill(typed.replaceAll("\\s", " "));
  await box.press("Enter");
});

When("{string} clears the Guard's override", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("button", { name: "Clear", exact: true }).click();
});

Then("{string} is told at the Guard's box that it takes a whole number", async ({ table }, gm: string) => {
  const box = guardBox(table, gm);
  await expect(box).toHaveAttribute("aria-invalid", "true");
  await expect(box).toHaveAccessibleDescription(/Type a whole number/);
  await expect(table.page(gm).getByRole("alert").filter({ hasText: "Type a whole number" })).toBeInViewport();
});

Then("the Guard's box tells {string} nothing is wrong", async ({ table }, gm: string) => {
  await expect(guardBox(table, gm)).not.toHaveAttribute("aria-invalid", "true");
  await expect(table.page(gm).getByText("Type a whole number")).toHaveCount(0);
});

Then("the server holds the Guard of {string} set to {int}", async ({ table }, name: string, guard: number) => {
  await expect.poll(async () => (await heroOf(table, name)).fields["guardSet"]).toBe(guard);
});

Then("the server holds no override of the Guard of {string}", async ({ table }, name: string) => {
  await expect.poll(async () => (await heroOf(table, name)).fields["guardSet"] ?? null).toBeNull();
});
