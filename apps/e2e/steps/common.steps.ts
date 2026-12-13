import { expect } from "@playwright/test";
import { Given, Then, When, type Device, type Sample } from "./table.ts";

// Steps any feature uses. An area's own steps go in steps/<area>.steps.ts; a step text belongs to one file only.

Given("{string} runs a room {string}", async ({ table }, owner: string, name: string) => {
  await table.room(owner, name);
});

Given(
  "{string} runs a room {string} with the sample {word} rules",
  async ({ table }, owner: string, name: string, sample: Sample) => {
    await table.room(owner, name, sample);
  },
);

Given("{string} plays {string}", async ({ table }, player: string, character: string) => {
  await table.seat(player, character);
});

Given("a session {string} is running", async ({ table }, title: string) => {
  await table.send({ type: "session.start", title });
});

When(
  /^"([^"]+)" opens the table on (?:her|his|their|a) (tablet|phone|tv)$/,
  async ({ table }, name: string, device: Device) => {
    const page = await table.open(name, device);
    await page.goto(`/c/${table.campaignId}`);
  },
);

When("{string} reloads the page", async ({ table }, name: string) => {
  await table.page(name).reload();
});

When("the TV joins the table", async ({ table }) => {
  await table.screen();
});

Then("{string} sees {string}", async ({ table }, name: string, text: string) => {
  await expect(table.page(name).getByText(text, { exact: false }).first()).toBeVisible();
});

// A leak check: the page has settled on what it should show (the step before proved that), and this text is not in it.
Then("{string} never sees {string}", async ({ table }, name: string, text: string) => {
  await expect(table.page(name).locator("body")).not.toContainText(text);
});
