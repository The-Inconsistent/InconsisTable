import { expect, type Page } from "@playwright/test";
import { call, room } from "../../smoke/scripts/client.ts";
import { LEDGER_BUILD } from "../../api-go/vectors/room-documents.ts";
import { LOCALE_COOKIE } from "../../web/lib/locale/locale.ts";
import { SAMPLE_PACK } from "../../../packages/rules-engine/src/fixtures/sample-pack.ts";
import { SAMPLE_LEDGER_PACK } from "../../../packages/rules-engine/src/fixtures/sample-ledger-pack.ts";
import { SAMPLE_LEDGER_RULESET } from "../../../packages/rules-engine/src/fixtures/sample-ledger-ruleset.ts";
import { Given, SAMPLES, Then, When, type Table } from "./table.ts";

const cardOf = (page: Page, name: string) => page.locator(".party-card", { hasText: name });

async function idOf({ table, name }: { table: Table; name: string }) {
  const actor = (await table.state()).actors.find((a) => a.name === name);
  if (!actor) throw new Error(`no actor ${name}`);
  return actor.id;
}

// The room's owner changes the Condition, so a Condition only the GM side sees is set while the room has a GM.
Given("{string} carries the Condition {string}", async ({ table }, name: string, condition: string) => {
  await table.send({ type: "condition.add", actorId: await idOf({ table, name }), condition });
});

Given("{string} no longer carries the Condition {string}", async ({ table }, name: string, condition: string) => {
  await table.send({ type: "condition.remove", actorId: await idOf({ table, name }), condition });
});

// The bestiary, offered to the words rules: a character is built from its entries.
Given("the sample words pack is attached to the room", async ({ table }) => {
  const body = { ...SAMPLE_PACK, id: "sample-words-pack", ruleset: { ...SAMPLE_PACK.ruleset, id: SAMPLES.words.id } };
  const pack = await call({ method: "POST", path: "/packs", body, cookie: table.owner!.cookie });
  await table.send({ type: "campaign.attachPack", packVersionId: pack.versionId as string });
});

Given("the room goes on without a GM", async ({ table }) => {
  await table.send({ type: "campaign.setTableMode", mode: "gmless" });
});

// A language the device chose before, as the page finds it on its next load.
When("{string} reads the Party tab in {string}", async ({ table, baseURL }, gm: string, locale: string) => {
  const page = table.page(gm);
  await page.context().addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL! }]);
  await page.goto(`/c/${table.campaignId}?tab=party`);
  await expect(page.locator("html")).toHaveAttribute("lang", locale);
});

// The words rules call the party a Crew.
When("{string} opens the Party tab", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("tab", { name: "Crew" }).click();
});

When("{string} opens the Party tab of the running table", async ({ table }, name: string) => {
  const page = table.page(name);
  await page.getByRole("tab", { name: "Run the table" }).click();
  await page.getByRole("tab", { name: "Room", exact: true }).click();
});

When("{string} opens the card of {string}", async ({ table }, name: string, character: string) => {
  await cardOf(table.page(name), character).click();
});

// In any order: the server keeps none among the Conditions of one character.
Then(
  "{string} reads {string} on the card of {string}",
  async ({ table }, name: string, labels: string, who: string) => {
    const chips = cardOf(table.page(name), who).locator("[data-condition]");
    await expect.poll(async () => (await chips.allTextContents()).sort()).toEqual(labels.split(", ").sort());
  },
);

Then("{string} reads no Condition on the card of {string}", async ({ table }, name: string, who: string) => {
  const card = cardOf(table.page(name), who);
  await expect(card).toBeVisible();
  await expect(card.locator("[data-condition]")).toHaveCount(0);
});

Then(
  "{string} reads {string} in the drawer of {string}",
  async ({ table }, name: string, label: string, who: string) => {
    await expect(
      table.page(name).getByRole("dialog", { name: who }).getByText(label, { exact: false }).first(),
    ).toBeVisible();
  },
);

// The ledger sample with a layout that draws these cards, beside the saved build's lines.
const carded = (...variants: string[]) => ({
  ...SAMPLE_LEDGER_RULESET,
  id: "sample-ledger-carded",
  layout: {
    hero: {
      sections: [
        {
          id: "arms",
          label: "Arms and kit",
          show: variants.map((variant) => ({ widget: "cards", variant, bind: {} })),
        },
      ],
    },
  },
});

async function cardedRoom({
  table,
  gm,
  name,
  variants,
}: {
  table: Table;
  gm: string;
  name: string;
  variants: string[];
}) {
  table.owner = await table.person(gm);
  const cookie = table.owner.cookie;
  const ruleset = carded(...variants);
  const rs = await call({ method: "POST", path: "/rulesets", body: ruleset, cookie });
  const body = { ...SAMPLE_LEDGER_PACK, ruleset: { ...SAMPLE_LEDGER_PACK.ruleset, id: ruleset.id } };
  const pack = await call({ method: "POST", path: "/packs", body, cookie });
  table.campaignId = await room({ owner: cookie, name, rulesetVersionId: rs.versionId as string });
  await table.send(
    { type: "campaign.attachPack", packVersionId: pack.versionId as string },
    { type: "campaign.setField", fieldId: "tier", value: 1 },
  );
}

Given(
  "{string} runs a room {string} with ledger rules that draw weapons and Kit as cards",
  async ({ table }, gm: string, name: string) => cardedRoom({ table, gm, name, variants: ["weapons", "gear"] }),
);

Given(
  "{string} runs a room {string} with ledger rules that draw only Kit as cards",
  async ({ table }, gm: string, name: string) => cardedRoom({ table, gm, name, variants: ["gear"] }),
);

Given("{string} is built with the ledger builder", async ({ table }, name: string) => {
  await table.send({ type: "build.save", actorId: await idOf({ table, name }), build: LEDGER_BUILD });
});

Given(
  "{string} holds one item of each kind, and a charm fitted to the build's {string}",
  async ({ table }, name: string, weapon: string) => {
    const actorId = await idOf({ table, name });
    await table.send(
      { type: "item.add", actorId, kind: "arms", entry: "wargear.hunting-bow" },
      { type: "item.add", actorId, kind: "kit", entry: "wargear.rope" },
      { type: "item.add", actorId, kind: "stores", entry: "supply.pellets", quantity: 2 },
      { type: "item.add", actorId, kind: "fittings", name: "Bone Charm" },
    );
    const items = (await table.state()).actors.find((a) => a.id === actorId)!.items!;
    const charm = items.find((x) => x.name === "Bone Charm")!;
    await table.send({ type: "item.fit", itemId: charm.id, to: null, line: `weapons/${weapon}` });
  },
);

const drawerOf = (page: Page, name: string) => page.getByRole("dialog", { name });

When("{string} opens the Party tab of the ledger table", async ({ table }, gm: string) => {
  await table.page(gm).goto(`/c/${table.campaignId}?tab=party`);
});

When("{string} reads the {string} tab of {string}", async ({ table }, gm: string, tab: string, who: string) => {
  await drawerOf(table.page(gm), who)
    .getByRole("tab", { name: new RegExp(`^${tab}`) })
    .click();
});

// An item's own line, or its name among those fitted to a host.
Then(
  "{string} finds {string} once in the drawer of {string}",
  async ({ table }, gm: string, item: string, who: string) => {
    const panel = drawerOf(table.page(gm), who).getByRole("tabpanel");
    await expect(panel.locator("b, .item-fitted > span", { hasText: item })).toHaveCount(1);
  },
);

When("{string} takes {string} off {string}", async ({ table }, gm: string, item: string, host: string) => {
  await table
    .page(gm)
    .getByRole("button", { name: `Take ${item} off ${host}` })
    .click();
});

Then("{string} may fit {string} again", async ({ table }, gm: string, item: string) => {
  await expect(table.page(gm).getByLabel(`Fit ${item} to`)).toBeVisible();
});
