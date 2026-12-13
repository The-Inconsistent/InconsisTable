import { expect, type Page } from "@playwright/test";
import { Then, When } from "./table.ts";

// The overlay is a dialog that is always in the page and open only when touched, so what a seat is shown is whether the
// dialog is open, not whether its words are in the page.
const card = (page: Page) => page.getByRole("dialog", { name: "X-Card" });

When("{string} touches the X-Card", async ({ table }, player: string) => {
  await table
    .page(player)
    .getByRole("button", { name: /^Touch the X-Card/ })
    .click();
});

Then("{string} is told that the table has been told", async ({ table }, player: string) => {
  await expect(table.page(player).getByRole("status").filter({ hasText: "The table has been told." })).toHaveCount(1);
});

Then("{string} is shown the X-Card", async ({ table }, name: string) => {
  await expect(card(table.page(name))).toBeVisible();
});

Then("{string} is not shown the X-Card", async ({ table }, name: string) => {
  await expect(card(table.page(name))).toBeHidden();
});

Then("{string} is not told who touched it", async ({ table }, name: string) => {
  await expect(card(table.page(name))).not.toContainText(/Ana|Ben/);
});

When("{string} puts the X-Card away", async ({ table }, name: string) => {
  await card(table.page(name)).getByRole("button", { name: "Back to the game" }).click();
});
