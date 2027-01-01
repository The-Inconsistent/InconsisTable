import { expect, type Page } from "@playwright/test";
import { LOCALE_COOKIE } from "../../web/lib/locale/locale.ts";
import { table as socket } from "../../smoke/scripts/client.ts";
import { Given, Then, When, type Table } from "./table.ts";

// The seats and their offer buttons sit under the Party tab's More, in the line that says how many there are.
const seats = async (page: Page) => {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.locator("summary", { hasText: /^Seats/ }).click();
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

// An offer and its accept, each over the socket as that person.
const handOn = async ({ table, from, to }: { table: Table; from: string; to: string }) => {
  const [a, b] = await Promise.all([table.person(from), table.person(to)]);
  const giver = await socket({ campaignId: table.campaignId!, cookie: a.cookie });
  const taker = await socket({ campaignId: table.campaignId!, cookie: b.cookie });
  try {
    const { access } = await table.state();
    await giver.send({ type: "campaign.transfer", toUserId: access.members.find((m) => m.name === to)!.userId });
    await taker.send({ type: "campaign.transferAccept" });
    // The room is read as its owner, and a former owner may since have left.
    table.owner = b;
    // The api disconnects the whole room 200 ms after the accept; a page opened before that would reload mid-tap.
    await new Promise((resolve) => setTimeout(resolve, 600));
  } finally {
    giver.close();
    taker.close();
  }
};

Given("{string} has handed the room to {string}", async ({ table }, from: string, to: string) => {
  await handOn({ table, from, to });
});

Given("{string} is made a player", async ({ table }, name: string) => {
  const { access } = await table.state();
  const { userId } = access.members.find((m) => m.name === name)!;
  await table.send({ type: "member.appoint", userId, role: "player" });
});

// A member with no character gets no tab list, which the common "opens the table" step waits for.
When(/^"([^"]+)" opens the waiting screen on (?:her|his|their) phone$/, async ({ table }, name: string) => {
  const page = await table.open(name, "phone");
  await page.goto(`/c/${table.campaignId}`);
  await expect(page.getByRole("status").first()).toContainText("No character yet.");
});

When("{string} offers the room back to {string} from elsewhere", async ({ table }, from: string, to: string) => {
  const giver = await socket({ campaignId: table.campaignId!, cookie: (await table.person(from)).cookie });
  try {
    const { access } = await table.state();
    await giver.send({ type: "campaign.transfer", toUserId: access.members.find((m) => m.name === to)!.userId });
  } finally {
    giver.close();
  }
});

Then("{string} no longer has {string} at the table", async ({ table }, _owner: string, name: string) => {
  await expect.poll(async () => (await table.state()).access.members.map((m) => m.name)).not.toContain(name);
});

Then("{string} has no way to leave from there", async ({ table }, name: string) => {
  await expect(table.page(name).getByRole("button")).toHaveCount(0);
});

// A language the device chose before, as the page finds it on its next load.
When("{string} reads that screen in {string}", async ({ table, baseURL }, name: string, locale: string) => {
  const page = table.page(name);
  await page.context().addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL! }]);
  await page.reload();
});

// A finger already on its way when the offer lands: the page presses Accept the moment it is drawn.
When("{string} taps where Accept appears, as it appears", async ({ table }, name: string) => {
  await table.page(name).evaluate(() => {
    new MutationObserver((_, observer) => {
      const accept = document.querySelector<HTMLButtonElement>("section.offer button");
      if (!accept) return;
      observer.disconnect();
      accept.click();
    }).observe(document.body, { childList: true, subtree: true });
  });
});

Then("{string} is still asked {string}", async ({ table }, name: string, button: string) => {
  const page = table.page(name);
  await expect(page.getByRole("button", { name: button, exact: true })).toBeVisible();
  // Long enough for a second tap that went through to reach the server and come back.
  await page.waitForTimeout(1000);
  await expect(page.getByRole("button", { name: button, exact: true })).toBeVisible();
});

Then("{string} still has {string} at the table", async ({ table }, _owner: string, name: string) => {
  expect((await table.state()).access.members.map((m) => m.name)).toContain(name);
});

// A reading pause: the screen takes no taps for a moment after an offer arrives or a question is asked.
When("{string} waits a moment", async ({ table }, name: string) => {
  await table.page(name).waitForTimeout(700);
});
