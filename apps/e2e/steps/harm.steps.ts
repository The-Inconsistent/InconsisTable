import { expect, type Page } from "@playwright/test";
import { call } from "../../smoke/scripts/client.ts";
import { Given, SAMPLES, Then, When, type Table } from "./table.ts";

// A hero of the harm sample as a pack entry, so a fight can hold one without a character being built.
const HEROES = {
  id: "sample-harm-heroes",
  version: "0.1.0",
  ruleset: { id: SAMPLES.harm.id, range: "^0.1.0" },
  license: "private",
  sources: [{ id: "sample", title: "Sample Harm Rules", license: "private" }],
  entries: [
    { key: "squire", type: "hero", name: "Squire", cite: "Sample p.2", visibility: "gm", body: { grit: 2 } },
    { key: "warden", type: "hero", name: "Marshwarden", cite: "Sample p.2", visibility: "gm", body: { grit: 2 } },
    { key: "ogre", type: "brute", name: "Ogre", cite: "Sample p.5", visibility: "gm", body: { hide: 4 } },
  ],
};

// A number of a fight's row, as a screen reader hears it: "Wounds 3 / 5" is "Wounds of Ogre: 3 of 5".
const numberOf = ({ page, chip, name }: { page: Page; chip: string; name: string }) => {
  const [, label, value, max] = /^(.+) (\d+) \/ (\d+)$/.exec(chip)!;
  return page.getByRole("button", { name: new RegExp(`^${label} of ${name}[^:]*: ${value} of ${max}\\.`) });
};

const restoreOf = ({ page, label, name }: { page: Page; label: string; name: string }) =>
  page.getByRole("button", { name: new RegExp(`^Restore ${name}.*: no longer ${label}`) });

const stand = async (table: Table, name: string) => {
  const pack = await call({ method: "POST", path: "/packs", body: HEROES, cookie: table.owner!.cookie });
  const packVersionId = pack.versionId as string;
  const { key } = HEROES.entries.find((e) => e.name === name)!;
  await table.send({ type: "campaign.attachPack", packVersionId });
  await table.send({ type: "encounter.start" });
  await table.send({ type: "actor.spawn", packVersionId, key, count: 1 });
};

Given("the hero {string} stands in a fight", async ({ table }, name: string) => stand(table, name));

Given("the brute {string} stands in a fight", async ({ table }, name: string) => stand(table, name));

When("{string} picks {string} in the fight", async ({ table }, gm: string, name: string) => {
  await table.page(gm).locator(".fight-row .name-act", { hasText: name }).click();
});

When("{string} taps the {string} of {string}", async ({ table }, gm: string, track: string, name: string) => {
  await table
    .page(gm)
    .getByRole("button", { name: new RegExp(`^${track} of ${name}`) })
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

When("a hit does {int} {string} to {string}", async ({ table }, amount: number, track: string, name: string) => {
  const actorId = (await table.state()).actors.find((a) => a.name.startsWith(name))!.id;
  const tracks = track === "Strain" ? { shock: amount } : { wounds: amount };
  await table.send({ type: "rule.op", primitive: "health.harm", op: "hit", input: { actorId, ...tracks } });
});

Then(
  "{string} reads {string} once in the fight, on the row of {string}",
  async ({ table }, gm: string, chip: string, name: string) => {
    await expect(numberOf({ page: table.page(gm), chip, name })).toBeVisible();
  },
);

// One line box for the word: a name broken inside it has two.
Then(
  "the name {string} stays whole on {string}'s tablet held 1024 wide",
  async ({ table }, name: string, gm: string) => {
    const page = table.page(gm);
    await page.setViewportSize({ width: 1024, height: 768 });
    const lines = await page.locator(".fight-row .name-act", { hasText: name }).evaluate((el, word) => {
      const text = [...el.childNodes].find((n) => n.textContent!.startsWith(word))!;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, word.length);
      return range.getClientRects().length;
    }, name);
    expect(lines).toBe(1);
  },
);

When("the GM ends the running session", async ({ table }) => {
  await table.send({ type: "session.end" });
});

// The players' app opens its Run the table tab on the fight.
When("{string} opens the fight she runs", async ({ table }, name: string) => {
  await table.page(name).getByRole("tab", { name: "Run the table" }).click();
});

Then("{string} reads {string} on the row of {string}", async ({ table }, gm: string, chip: string, name: string) => {
  await expect(numberOf({ page: table.page(gm), chip, name })).toBeVisible();
});

Then("{string} reads no {string} on the row of {string}", async ({ table }, gm: string, id: string, name: string) => {
  const page = table.page(gm);
  await expect(page.locator(".fight-row", { hasText: name })).toBeVisible();
  // Its place may stay, to tap for the pad, but with no number that would read as what is left.
  await expect(page.getByRole("button", { name: new RegExp(`^${id} of ${name}[^:]*: \\d`, "i") })).toHaveCount(0);
  await expect(page.locator(`[data-stat="${id}"]`)).toHaveCount(0);
});
