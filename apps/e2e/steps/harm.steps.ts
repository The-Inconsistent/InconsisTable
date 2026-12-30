import { expect, type Page } from "@playwright/test";
import { call } from "../../smoke/scripts/client.ts";
import { Given, SAMPLES, Then, When } from "./table.ts";

// A hero of the harm sample as a pack entry, so a fight can hold one without a character being built.
const HEROES = {
  id: "sample-harm-heroes",
  version: "0.1.0",
  ruleset: { id: SAMPLES.harm.id, range: "^0.1.0" },
  license: "private",
  sources: [{ id: "sample", title: "Sample Harm Rules", license: "private" }],
  entries: [{ key: "squire", type: "hero", name: "Squire", cite: "Sample p.2", visibility: "gm", body: { grit: 2 } }],
};

const restoreOf = ({ page, label, name }: { page: Page; label: string; name: string }) =>
  page.getByRole("button", { name: new RegExp(`^Restore ${name}.*: no longer ${label}`) });

Given("the hero {string} stands in a fight", async ({ table }, name: string) => {
  const pack = await call({ method: "POST", path: "/packs", body: HEROES, cookie: table.owner!.cookie });
  const packVersionId = pack.versionId as string;
  const { key } = HEROES.entries.find((e) => e.name === name)!;
  await table.send({ type: "campaign.attachPack", packVersionId });
  await table.send({ type: "encounter.start" });
  await table.send({ type: "actor.spawn", packVersionId, key, count: 1 });
});

When("{string} picks {string} in the fight", async ({ table }, gm: string, name: string) => {
  await table
    .page(gm)
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .click();
});

Given("{string} is a co-GM who runs only the fight", async ({ table }, name: string) => {
  await table.coGm(name, ["combat"]);
});

When("a hit destroys {string} outright", async ({ table }, name: string) => {
  const actorId = (await table.state()).actors.find((a) => a.name.startsWith(name))!.id;
  await table.send({ type: "rule.op", primitive: "health.harm", op: "hit", input: { actorId, wounds: 50 } });
});

When("{string} taps +1 {string} on {string}", async ({ table }, gm: string, injury: string, name: string) => {
  await table
    .page(gm)
    .getByRole("button", { name: new RegExp(`^One more ${injury} on ${name}`) })
    .click();
});

When("{string} taps RESTORE for {string} on {string}", async ({ table }, gm: string, label: string, name: string) => {
  await restoreOf({ page: table.page(gm), label, name }).click();
});

// Both taps land in one task of the page, so no answer of the server's can come between them.
When(
  "{string} taps +1 {string} on {string} twice before the table answers",
  async ({ table }, gm: string, injury: string, name: string) => {
    await table
      .page(gm)
      .getByRole("button", { name: new RegExp(`^One more ${injury} on ${name}`) })
      .evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
  },
);

Then("{string} reads {int} {string} on the hit pad", async ({ table }, gm: string, count: number, injury: string) => {
  const row = table.page(gm).locator(".harm-pad .row", { hasText: injury });
  await expect(row.locator("strong")).toHaveText(String(count));
});

Then(
  "{string} is offered no RESTORE for {string} on {string}",
  async ({ table }, gm: string, label: string, name: string) => {
    await expect(restoreOf({ page: table.page(gm), label, name })).toHaveCount(0);
  },
);

Then("the server has {int} scars on {string}", async ({ table }, count: number, name: string) => {
  await expect
    .poll(async () => (await table.state()).actors.find((a) => a.name.startsWith(name))?.fields.scars)
    .toBe(count);
});
