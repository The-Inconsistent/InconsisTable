import { expect } from "@playwright/test";
import { Then, When } from "./table.ts";

const dragons = (n: number) => "🐉".repeat(n);

// One paste over the limit, then the field is left, which saves.
When("{string} types {int} dragons as her/his/their name", async ({ table }, name: string, count: number) => {
  const box = table.page(name).getByLabel("Your name");
  await box.fill(dragons(count));
  await box.blur();
});

Then("the name box of {string} holds {int} dragons", async ({ table }, name: string, count: number) => {
  await expect(table.page(name).getByLabel("Your name")).toHaveValue(dragons(count));
});

Then("{string} is told the name is saved", async ({ table }, name: string) => {
  await expect(table.page(name).getByText("Name saved.", { exact: true })).toBeVisible();
});
