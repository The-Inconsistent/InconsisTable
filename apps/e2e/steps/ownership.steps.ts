import { expect, type Page } from "@playwright/test";
import { Then, When } from "./table.ts";

// The seats and their offer buttons sit under the Party tab's More.
const seats = async (page: Page) => {
  await page.getByRole("button", { name: "More", exact: true }).click();
};
const offer = (page: Page, member: string) => page.getByRole("button", { name: `Offer the campaign to ${member}` });

// The GM app names its Party tab outright; the player app keeps the same screen under Run the table.
When("{string} shows the Party tab", async ({ table }, name: string) => {
  await table.page(name).getByRole("tab", { name: "Party" }).click();
});

When("{string} offers the room to {string}", async ({ table }, owner: string, member: string) => {
  const page = table.page(owner);
  await seats(page);
  await offer(page, member).click();
});

Then("the server has {string} owning the room from a player seat", async ({ table }, name: string) => {
  await expect
    .poll(async () => {
      const { campaign, access } = await table.state();
      const owner = access.members.find((m) => m.userId === campaign.ownerUserId);
      return [owner?.name, owner?.role];
    })
    .toEqual([name, "player"]);
});

Then(
  "{string} can offer the room to {string} and not to {string}",
  async ({ table }, owner: string, cogm: string, player: string) => {
    const page = table.page(owner);
    await seats(page);
    await expect(offer(page, cogm)).toBeVisible();
    // The player's row is there, with no offer in it.
    await expect(page.getByRole("button", { name: `Remove ${player}` })).toBeVisible();
    await expect(offer(page, player)).toHaveCount(0);
  },
);
