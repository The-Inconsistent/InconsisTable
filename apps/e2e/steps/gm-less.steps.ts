import { expect } from "@playwright/test";
import { call } from "../../smoke/scripts/client.ts";
import { FREEFORM } from "../../web/lib/freeform/freeform.ts";
import { Given, Then, When } from "./table.ts";

// A room played without a GM runs the Freeform ruleset, which allows it; the owner sits as a player.
Given("{string} runs a room {string} without a GM", async ({ table }, owner: string, name: string) => {
  const o = await table.person(owner);
  const rulesetVersionId = (await call({ method: "POST", path: "/rulesets", body: FREEFORM, cookie: o.cookie }))
    .versionId as string;
  table.owner = o;
  table.campaignId = (
    (await call({
      method: "POST",
      path: "/campaigns",
      body: { name, rulesetVersionId, tableMode: "gmless" },
      cookie: o.cookie,
    })) as { campaignId: string }
  ).campaignId;
});

Given("the table has the clocks {string} and {string}", async ({ table }, a: string, b: string) => {
  await table.send(
    { type: "clock.create", name: a, segments: 4, visibility: "party" },
    { type: "clock.create", name: b, segments: 4, visibility: "party" },
  );
});

// The players' app keeps the table's running in its Run the table tab.
When("{string} starts a session", async ({ table }, name: string) => {
  const page = table.page(name);
  await page.getByRole("tab", { name: "Run the table" }).click();
  await page.getByRole("button", { name: "Start a session" }).click();
});

When("{string} fills one segment of {string}", async ({ table }, name: string, clock: string) => {
  const page = table.page(name);
  await page.getByRole("tab", { name: "Run the table" }).click();
  await page.getByRole("button", { name: `Fill one segment of ${clock}` }).click();
  await expect(page.getByRole("img", { name: `${clock}: 1 of 4 filled` }).first()).toBeVisible();
});

When("{string} presses Undo", async ({ table }, name: string) => {
  await table.page(name).getByRole("button", { name: "Undo", exact: true }).click();
});

Then(
  "the server has {string} at {int} and {string} at {int}",
  async ({ table }, a: string, x: number, b: string, y: number) => {
    await expect
      .poll(async () => Object.fromEntries((await table.state()).clocks.map((c) => [c.name, c.filled])))
      .toEqual({ [a]: x, [b]: y });
  },
);
