import { expect, type Page } from "@playwright/test";
import { call } from "../../smoke/scripts/client.ts";
import { SAMPLE_HARM_ARMS } from "../../../packages/rules-engine/src/fixtures/sample-harm.ts";
import { Given, SAMPLES, Then, When, type Table } from "./table.ts";

const RATS = {
  id: "sample-harm-rats",
  version: "0.1.0",
  ruleset: { id: SAMPLES.allied.id, range: "^0.1.0" },
  license: "private",
  sources: [{ id: "sample", title: "Sample Harm Rules", license: "private" }],
  entries: [
    ...SAMPLE_HARM_ARMS,
    {
      key: "rats",
      type: "swarm",
      name: "Rats",
      cite: "Sample p.6",
      visibility: "gm",
      body: { size: 6, arms: ["claw", "sling"] },
    },
  ],
};
type Visibility = "full" | "bar" | "hidden";

const packOf = new WeakMap<Table, string>();
const guideText = new Map<string, string>();
const fighter = async (table: Table, name: string) =>
  (await table.state()).encounter!.combatants.find((c) => c.name.startsWith(name))!;
const guideOf = (page: Page) => page.getByRole("region", { name: /^Strike guide for/ });
const figureOf = (page: Page, label: string) => guideOf(page).locator(".strike-figure", { hasText: label });

// Joins the fight at this initiative, so who acts first is known.
async function join({
  table,
  name,
  score,
  ...as
}: {
  table: Table;
  name: string;
  score: number;
  visibility: Visibility;
  side: string;
  controllerId?: string;
}) {
  const packVersionId = packOf.get(table)!;
  await table.send({ type: "actor.spawn", packVersionId, key: "rats", count: 1, mob: 6, name, ...as });
  await table.send({ type: "encounter.setInitiative", combatantId: (await fighter(table, name)).id, score });
}

Given("the ally {string} that {string} runs is acting in a fight", async ({ table }, name: string, runner: string) => {
  const pack = await call({ method: "POST", path: "/packs", body: RATS, cookie: table.owner!.cookie });
  packOf.set(table, pack.versionId as string);
  await table.send({ type: "campaign.attachPack", packVersionId: pack.versionId as string });
  await table.send({ type: "encounter.start" });
  const controllerId = (await table.state()).actors.find((a) => a.name === runner)!.id;
  await join({ table, name, score: 20, visibility: "full", side: "party", controllerId });
  await table.send({ type: "turn.next" });
});

When("a {string} foe {string} joins the fight", async ({ table }, visibility: string, name: string) => {
  await join({ table, name, score: 5, visibility: visibility as Visibility, side: "foe" });
});

When("the foe {string} is shown as {string}", async ({ table }, name: string, visibility: string) => {
  const { id } = await fighter(table, name);
  await table.send({ type: "encounter.setVisibility", combatantId: id, visibility: visibility as Visibility });
});

// Loads the table anew, so the phone holds what the server sends it now.
When("{string} opens the ally's guide on her phone", async ({ table }, name: string) => {
  const page = (await table.person(name)).page ?? (await table.open(name, "phone"));
  await page.goto(`/c/${table.campaignId}`);
  await page.getByRole("tab", { name: /^Fight/ }).click();
  await page.getByRole("button", { name: "STRIKE", exact: true }).click();
  await expect(guideOf(page).getByRole("button", { name: "Sling" })).toBeVisible();
});

When("{string} strikes with the {string}", async ({ table }, name: string, arm: string) => {
  await guideOf(table.page(name)).getByRole("button", { name: arm }).click();
});

When("{string} picks the {string} strike", async ({ table }, name: string, kind: string) => {
  await guideOf(table.page(name)).getByRole("button", { name: kind }).click();
});

Then(
  "{string} reads {int} {string} to roll, and nothing of a target",
  async ({ table }, name: string, dice: number, label: string) => {
    const page = table.page(name);
    await expect(figureOf(page, label).locator(".strike-num")).toHaveText(String(dice));
    await expect(guideOf(page).locator(".strike-figure")).toHaveCount(1);
    await expect(guideOf(page).getByText("No target's numbers are shown to you.")).toBeVisible();
    await expect(guideOf(page).getByRole("combobox")).toHaveCount(0);
    await expect(guideOf(page).getByRole("textbox")).toHaveCount(0);
    await expect(guideOf(page).getByRole("button", { name: /^(SEND|APPLY)$/ })).toHaveCount(0);
  },
);

Then(
  "{string} reads {int} {string} to roll, and that there is no one to strike",
  async ({ table }, name: string, dice: number, label: string) => {
    const page = table.page(name);
    await expect(figureOf(page, label).locator(".strike-num")).toHaveText(String(dice));
    await expect(guideOf(page).getByText(/^No one in the .* this strike can land on\.$/)).toBeVisible();
    await expect(guideOf(page).getByText("No target's numbers")).toHaveCount(0);
  },
);

Then("{string} reads no dice to roll", async ({ table }, name: string) => {
  const guide = guideOf(table.page(name));
  await expect(guide.getByText("No target's numbers are shown to you.")).toBeVisible();
  await expect(guide.locator(".strike-figure")).toHaveCount(0);
  await expect(guide.getByText("Roll these dice")).toHaveCount(0);
});

Then("{string} opens the guide of {string} with no dice to roll", async ({ table }, gm: string, name: string) => {
  const page = table.page(gm);
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.getByRole("button", { name: "STRIKE", exact: true }).click();
  const guide = guideOf(page);
  await expect(guide.getByRole("button", { name: "Sling" })).toBeVisible();
  await expect(guide.getByText(/^No one in the .* this strike can land on\.$/)).toBeVisible();
  await expect(guide.locator(".strike-figure")).toHaveCount(0);
  await expect(guide.getByText("Roll these dice")).toHaveCount(0);
});

Then("{string} keeps what the guide says", async ({ table }, name: string) => {
  guideText.set(table.campaignId!, await guideOf(table.page(name)).innerText());
});

Then("the guide of {string} says the same as before", async ({ table }, name: string) => {
  expect(await guideOf(table.page(name)).innerText()).toBe(guideText.get(table.campaignId!));
});

Then(
  "{string} reads {int} {string} against the {string} of {string}",
  async ({ table }, name: string, dice: number, label: string, beat: string, foe: string) => {
    const page = table.page(name);
    await expect(figureOf(page, label).locator(".strike-num")).toHaveText(String(dice));
    // A number made of one line of its own name may be drawn as that line alone.
    await expect(figureOf(page, beat).locator(".strike-num, .sheet-num").first()).toHaveText("1");
    await expect(guideOf(page).getByRole("combobox")).toContainText(foe);
    await expect(guideOf(page).getByRole("textbox")).toBeVisible();
    await expect(guideOf(page).getByText("No target's numbers")).toHaveCount(0);
  },
);

Then(
  "{string} reads no {string} to roll, and that the phone cannot count {string}'s dice",
  async ({ table }, name: string, label: string, ally: string) => {
    const guide = guideOf(table.page(name));
    await expect(
      guide.getByText(new RegExp(`^This phone is not sent everything ${ally}( ×\\d+)?.s dice come from`)),
    ).toBeVisible();
    await expect(figureOf(table.page(name), label)).toHaveCount(0);
    await expect(guide.getByText("Roll these dice")).toHaveCount(0);
  },
);

Then("{string} still reads the {string} of {string}", async ({ table }, name: string, beat: string, foe: string) => {
  const page = table.page(name);
  await expect(figureOf(page, beat).locator(".strike-num, .sheet-num").first()).toHaveText("1");
  await expect(guideOf(page).getByRole("combobox")).toContainText(foe);
  await expect(guideOf(page).getByRole("textbox")).toBeVisible();
});

Then(
  "{string} opens the guide of {string} with {int} {string}",
  async ({ table }, gm: string, name: string, dice: number, label: string) => {
    const page = table.page(gm);
    await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
    await page.getByRole("button", { name: "STRIKE", exact: true }).click();
    await expect(figureOf(page, label).locator(".strike-num")).toHaveText(String(dice));
  },
);
