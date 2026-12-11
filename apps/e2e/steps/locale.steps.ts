import { expect } from "@playwright/test";
import { Then, When } from "./table.ts";

When("{string} opens the workspace on her/his/their phone", async ({ table }, name: string) => {
  const page = await table.open(name, "phone");
  await page.goto("/");
});

// The language switch sits in the page's header, named for the language it switches to.
When("{string} switches the language to {string}", async ({ table }, name: string, language: string) => {
  await table.page(name).getByRole("button", { name: language, exact: true }).click();
});

When("{string} reloads the page", async ({ table }, name: string) => {
  await table.page(name).reload();
});

Then("{string} reads the page in {string}", async ({ table }, name: string, lang: string) => {
  await expect(table.page(name).locator("html")).toHaveAttribute("lang", lang);
});
