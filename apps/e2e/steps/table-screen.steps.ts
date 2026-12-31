import { expect } from "@playwright/test";
import { Then, When } from "./table.ts";

// The TV is read from across the room: nothing in what it shows takes a press or a keystroke. (The Next dev overlay
// sits outside the page's main.)
Then("the TV has no control to press or type in", async ({ table }) => {
  const main = table.page("the TV").getByRole("main");
  await expect(main).toBeVisible();
  await expect(main.getByRole("button").or(main.getByRole("textbox")).or(main.getByRole("link"))).toHaveCount(0);
});

// The sample d20 ruleset calls the party tab Crew.
When("{string} revokes the table screens on her tablet", async ({ table }, gm: string) => {
  const page = await table.open(gm, "tablet");
  await page.goto(`/c/${table.campaignId}`);
  await page.getByRole("tab", { name: "Crew" }).click();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.locator("summary", { hasText: /^Invite$/ }).click();
  await page.getByRole("button", { name: /^Revoke screens/ }).click();
});

// The page reloads once the api drops the socket, and the revoked cookie then gets either of two plain messages.
Then("the TV is dropped from the table", async ({ table }) => {
  const page = table.page("the TV");
  await expect(page.getByRole("status")).toHaveText(
    /^(No access\. Ask your GM for an invite\.|No signal\. Check the connection and retry\.)$/,
  );
});

Then("the server counts no table screens", async ({ table }) => {
  await expect.poll(async () => (await table.state()).access.screens).toBe(0);
});
