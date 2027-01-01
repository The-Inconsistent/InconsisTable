import { expect } from "@playwright/test";
import { Given, Then, When } from "./table.ts";

When("{string} starts a session titled {string} from the Party tab", async ({ table }, gm: string, title: string) => {
  const page = table.page(gm);
  await page.getByRole("tab", { name: "Party" }).click();
  await page.getByRole("textbox", { name: "Title of the session (optional)" }).fill(title);
  await page.getByRole("button", { name: "Start a session" }).click();
});

When("{string} ends the session with the recap {string}", async ({ table }, gm: string, recap: string) => {
  const page = table.page(gm);
  await page.getByRole("tab", { name: "Party" }).click();
  await page.getByRole("button", { name: "End session…" }).click();
  const dialog = page.getByRole("dialog", { name: "End session 1" });
  await dialog.getByRole("textbox", { name: "Recap" }).fill(recap);
  await dialog.getByRole("button", { name: "End session 1", exact: true }).click();
});

Given("the notes of the session read {string}", async ({ table }, notes: string) => {
  const sessionId = (await table.state()).session!.id;
  await table.send({ type: "session.edit", sessionId, notes });
});

Then("{string} reads the recap {string} in her notebook", async ({ table }, player: string, recap: string) => {
  const page = table.page(player);
  await page.getByRole("tab", { name: "Notebook" }).click();
  await expect(page.getByRole("heading", { name: "Recaps" })).toBeVisible();
  await expect(page.getByText(recap)).toBeVisible();
});

Then("the server runs session {int} titled {string}", async ({ table }, number: number, title: string) => {
  await expect
    .poll(async () => {
      const { session } = await table.state();
      return [session?.number, session?.title, session?.endedAt];
    })
    .toEqual([number, title, null]);
});

Then("the server has ended session {int} with the recap {string}", async ({ table }, number: number, recap: string) => {
  await expect.poll(async () => (await table.state()).session).toBeNull();
  const ended = (await table.state()).journal.find((s) => s.number === number);
  expect(ended).toMatchObject({ recap, abandoned: false });
});

Given("the session ends with the recap {string}", async ({ table }, recap: string) => {
  await table.send({ type: "session.end", recap });
});
