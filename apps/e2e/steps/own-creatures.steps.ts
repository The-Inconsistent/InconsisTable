import { expect, type Page } from "@playwright/test";
import { call, table as seat } from "../../smoke/scripts/client.ts";
import { SAMPLE_HARM_ARMS } from "../../../packages/rules-engine/src/fixtures/sample-harm.ts";
import { Given, SAMPLES, Then, When, type Table } from "./table.ts";

// The creature editor (house decision #241). Creatures and their weapons are read back through the rules route, as the
// server holds them.

const FOES = {
  id: "sample-harm-foes",
  version: "0.1.0",
  name: "Foes of the Fen",
  ruleset: { id: SAMPLES.harm.id, range: "^0.1.0" },
  license: "private",
  sources: [{ id: "sample", title: "Sample Harm Rules", license: "private" }],
  entries: [
    {
      key: "ogre",
      type: "brute",
      name: "Ogre",
      tags: ["fen", "big"],
      level: 3,
      cite: "Sample p.20",
      visibility: "gm",
      body: { hide: 3, arms: ["claw", "maul"], feats: ["Action: Frenzy", "Roar\nAll who hear it step back."] },
    },
    ...SAMPLE_HARM_ARMS,
  ],
};

type Entry = { pack: string; key: string; type: string; name: string; body: Record<string, unknown> };
const read = async (table: Table, query: string) =>
  (await call({
    method: "GET",
    path: `/campaigns/${table.campaignId}/rules?limit=200&${query}`,
    cookie: table.owner!.cookie,
  })) as { packs: { id: string; slug: string; own: boolean }[]; entries: Entry[] };

/** The room's own creature of that name with its weapons in order, or undefined. */
async function own(table: Table, name: string) {
  const { packs, entries } = await read(table, "type=brute");
  const mine = packs.find((p) => p.own);
  const creature = entries.find((e) => e.pack === mine?.slug && e.name === name);
  if (!mine || !creature) return undefined;
  const all = (await read(table, "type=arm")).entries.filter((e) => e.pack === mine.slug);
  const keys = (creature.body.arms ?? []) as string[];
  return { creature, versionId: mine.id, arms: keys.map((k) => all.find((e) => e.key === k)) };
}

/** The scenes made here, by room and title: an address and a save name a scene by its id. */
const scenes = new Map<string, string>();

/** The editor's drawer: the one dialog with a creature's form (a sheet under it is another). */
const editor = (page: Page) => page.locator("aside.side-drawer");
const field = (page: Page, label: string) => editor(page).getByRole("textbox", { name: label, exact: true });
/** The creature's own name, above its abilities' and weapons'. */
const nameField = (page: Page) => field(page, "Name").first();
const saved = async (page: Page) => {
  await editor(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(editor(page).getByRole("status")).toHaveText("Saved.");
};
const pickOwn = async (page: Page, name: string) => {
  await page
    .getByRole("group", { name: "Own creatures" })
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .click();
};

Given("the sample foes are attached to the room", async ({ table }) => {
  const pack = await call({ method: "POST", path: "/packs", body: FOES, cookie: table.owner!.cookie });
  await table.send({ type: "campaign.attachPack", packVersionId: pack.versionId as string });
});

Given("a fight is running with nobody in it", async ({ table }) => {
  await table.send({ type: "encounter.start" });
});

Given("{string} has a creature {string} of her own", async ({ table }, gm: string, name: string) => {
  const arms = [
    { name: "Claw", body: { damage: 3, edge: 1, close: true } },
    { name: "Maul", body: { damage: 4, edge: 1, close: true } },
  ];
  await table.send({ type: "creature.save", entity: "brute", name, body: { hide: 3 }, parts: { arms } });
  await table.page(gm).reload();
});

Given("{string} stands in the fight", async ({ table }, name: string) => {
  const mine = await own(table, name);
  await table.send({ type: "actor.spawn", packVersionId: mine!.versionId, key: mine!.creature.key, count: 1 });
});

Given("the rules read of its {string} fails on {string}'s tablet", async ({ table }, arm: string, gm: string) => {
  const mine = await own(table, "Marsh ogre");
  const key = mine!.arms.find((a) => a?.name === arm)!.key;
  await table.page(gm).route(
    (url) => url.pathname.endsWith("/rules") && url.searchParams.getAll("key").includes(key),
    (route) => route.abort(),
  );
});

When("the rules read works again on {string}'s tablet", async ({ table }, gm: string) => {
  await table.page(gm).unrouteAll();
});

Given("the room has a scene {string}", async ({ table }, title: string) => {
  const gm = await seat({ campaignId: table.campaignId!, cookie: table.owner!.cookie });
  const { id } = await gm.send({ type: "codex.save", kind: "scene", title }).finally(() => gm.close());
  scenes.set(`${table.campaignId}/${title}`, id!);
});

Given(
  "{string} owns a room {string} with the sample harm rules and no GM",
  async ({ table }, name: string, room: string) => {
    const o = await table.person(name);
    const rulesetVersionId = (
      await call({
        method: "POST",
        path: "/rulesets",
        body: SAMPLES.harm,
        cookie: o.cookie,
      })
    ).versionId as string;
    table.owner = o;
    table.campaignId = (
      (await call({
        method: "POST",
        path: "/campaigns",
        body: { name: room, rulesetVersionId, tableMode: "gmless" },
        cookie: o.cookie,
      })) as { campaignId: string }
    ).campaignId;
  },
);

When("{string} opens the Fight layer", async ({ table }, gm: string) => {
  const page = table.page(gm);
  await page.goto(`/c/${table.campaignId}?tab=scene&layer=fight`);
  // Open by itself only while nobody is in the fight.
  const add = page.getByRole("button", { name: "Add to the fight" });
  await expect(add).toBeVisible();
  if ((await add.getAttribute("aria-expanded")) === "false") await add.click();
  await expect(page.getByRole("heading", { name: "Add creatures" })).toBeVisible();
});

When("{string} starts a fight on her phone", async ({ table }, name: string) => {
  const page = table.page(name);
  await page.getByRole("tab", { name: "Fight", exact: true }).first().click();
  await page.getByRole("button", { name: "Start fight" }).click();
});

When("{string} copies {string}", async ({ table }, gm: string, name: string) => {
  const page = table.page(gm);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.getByRole("button", { name: `Copy ${name}` }).click();
  await expect(nameField(page)).toHaveValue(name);
});

Then(
  "{string} reads that it is a copy of {string} from {string}",
  async ({ table }, gm: string, name: string, cite: string) => {
    const head = editor(table.page(gm));
    await expect(head.getByText(`Copied from ${name}`)).toBeVisible();
    await expect(head.getByText(cite)).toBeVisible();
  },
);

When("{string} starts a new creature, a {word}", async ({ table }, gm: string, type: string) => {
  const page = table.page(gm);
  await page.getByRole("button", { name: "New creature" }).click();
  await editor(page).getByRole("combobox", { name: "Type" }).selectOption({ label: type });
});

When("{string} edits her {string}", async ({ table }, gm: string, name: string) => {
  const page = table.page(gm);
  await pickOwn(page, name);
  await page.getByRole("button", { name: `Edit ${name}` }).click();
});

When("{string} names the creature {string}", async ({ table }, gm: string, name: string) => {
  await nameField(table.page(gm)).fill(name);
});

When("{string} adds the ability {string} with {string}", async ({ table }, gm: string, name: string, text: string) => {
  const page = table.page(gm);
  await editor(page).getByRole("button", { name: "Add to Feats" }).click();
  // The new line's name has the focus.
  await page.keyboard.type(name);
  await editor(page).getByRole("group", { name }).getByRole("textbox", { name: "Text" }).fill(text);
});

When(
  "{string} sets the {string} of {string} to {string}",
  async ({ table }, gm: string, label: string, arm: string, value: string) => {
    const part = editor(table.page(gm)).locator("details", { hasText: arm });
    if (!(await part.evaluate((e) => (e as HTMLDetailsElement).open))) await part.locator("summary").click();
    await part.getByRole("textbox", { name: label, exact: true }).fill(value);
  },
);

When("{string} sets its {string} to {string}", async ({ table }, gm: string, label: string, value: string) => {
  await field(table.page(gm), label).fill(value);
});

When("{string} presses Escape", async ({ table }, gm: string) => {
  await table.page(gm).keyboard.press("Escape");
});

Then("{string} still has {string} in the open creature", async ({ table }, gm: string, name: string) => {
  await expect(nameField(table.page(gm))).toHaveValue(name);
});

When("{string} looks at running the table", async ({ table }, name: string) => {
  await table.page(name).getByRole("tab", { name: "Run the table" }).click();
});

Then("{string} is offered no new creature", async ({ table }, name: string) => {
  await expect(table.page(name).getByRole("button", { name: "New creature" })).toHaveCount(0);
});

When("{string} taps Save", async ({ table }, gm: string) => {
  await editor(table.page(gm)).getByRole("button", { name: "Save", exact: true }).click();
});

When("{string} saves the creature", async ({ table }, gm: string) => {
  await saved(table.page(gm));
});

When("{string} taps Close once", async ({ table }, gm: string) => {
  await editor(table.page(gm))
    .getByRole("button", { name: /^Close/ })
    .click();
  await expect(editor(table.page(gm)).getByRole("alert")).toContainText("Not saved yet");
});

When("{string} closes the creature", async ({ table }, gm: string) => {
  await editor(table.page(gm))
    .getByRole("button", { name: /^Close/ })
    .click();
  await expect(editor(table.page(gm))).toHaveCount(0);
});

When("{string} deletes the creature", async ({ table }, gm: string) => {
  const drawer = editor(table.page(gm));
  await drawer.getByRole("button", { name: /^Delete/ }).click();
  await drawer.getByRole("button", { name: /^Delete/ }).click();
});

When("{string} tries to read the creature again", async ({ table }, gm: string) => {
  await editor(table.page(gm)).getByRole("button", { name: "Try again" }).click();
});

When("{string} spawns the picked {string}", async ({ table }, gm: string, name: string) => {
  const page = table.page(gm);
  await page.getByRole("button", { name: "Fewer creatures" }).click({ clickCount: 2 });
  await page.getByRole("button", { name: `Spawn 1 × ${name}` }).click();
  await expect(page.getByText(`Added 1 × ${name}`)).toBeVisible();
});

When("{string} opens the sheet of {string}", async ({ table }, gm: string, name: string) => {
  const page = table.page(gm);
  await page
    .getByRole("list", { name: "Turn order" })
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .click();
  await page.getByRole("button", { name: "Sheet" }).click();
});

When("{string} looks at the scene {string} in Prep", async ({ table }, gm: string, title: string) => {
  const scene = scenes.get(`${table.campaignId}/${title}`)!;
  await table.page(gm).goto(`/c/${table.campaignId}?tab=prep&scene=${scene}`);
});

When("{string} adds creatures to the scene", async ({ table }, gm: string) => {
  const page = table.page(gm);
  await page.getByRole("button", { name: "Edit Prepared lines" }).click();
  await page.getByRole("button", { name: "Add creatures" }).click();
});

When("{string} saves the line", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("button", { name: "Save line" }).click();
});

When("{string} changes the line of {string}", async ({ table }, gm: string, name: string) => {
  await table
    .page(gm)
    .getByRole("listitem")
    .filter({ hasText: name })
    .getByRole("button", { name: "Edit", exact: true })
    .click();
});

When("{string} edits the creature on the line", async ({ table }, gm: string) => {
  const page = table.page(gm);
  await page
    .locator("form")
    .getByRole("button", { name: /^Edit / })
    .click();
  await expect(nameField(page)).toBeVisible();
});

Given("the scene {string} has no lines", async ({ table }, title: string) => {
  const scene = scenes.get(`${table.campaignId}/${title}`)!;
  await table.send({ type: "codex.save", id: scene, kind: "scene", prep: null });
});

Then("{string} is at the field {string}", async ({ table }, gm: string, label: string) => {
  const box = label === "Name" ? nameField(table.page(gm)) : field(table.page(gm), label);
  await expect(box).toBeFocused();
  await expect(box).toHaveAttribute("aria-invalid", "true");
});

Then("{string} is offered no Save", async ({ table }, gm: string) => {
  const drawer = editor(table.page(gm));
  await expect(drawer.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(drawer.getByRole("alert")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Save" })).toHaveCount(0);
  await expect(drawer.getByRole("textbox")).toHaveCount(0);
});

Then(
  "the room holds {string} with the arms {string} and {string}",
  async ({ table }, name: string, a: string, b: string) => {
    await expect.poll(async () => (await own(table, name))?.arms.map((x) => x?.name)).toEqual([a, b]);
  },
);

Then("the room holds {string} with no arms", async ({ table }, name: string) => {
  await expect.poll(async () => (await own(table, name))?.arms).toEqual([]);
});

Then("the room's {string} of {string} deals {int}", async ({ table }, arm: string, name: string, damage: number) => {
  const mine = await own(table, name);
  expect(mine?.arms.find((a) => a?.name === arm)?.body.damage).toBe(damage);
});

Then("the room holds no creature written at the table", async ({ table }) => {
  await expect
    .poll(async () => {
      const { packs, entries } = await read(table, "type=brute");
      return entries.filter((e) => packs.some((p) => p.own && p.slug === e.pack)).length;
    })
    .toBe(0);
});

Then("{string} reads the ability {string} with {string}", async ({ table }, gm: string, name: string, text: string) => {
  const line = table.page(gm).getByRole("dialog").getByRole("listitem").filter({ hasText: name });
  await expect(line.getByText(name, { exact: true })).toBeVisible();
  await expect(line.getByText(text)).toBeVisible();
});

Then("{string} reads the ability {string} by its name alone", async ({ table }, gm: string, name: string) => {
  const line = table.page(gm).getByRole("dialog").getByRole("listitem").filter({ hasText: name });
  await expect(line).toHaveText(name);
});

Then("{string} reads no {string} on the sheet", async ({ table }, gm: string, label: string) => {
  await expect(table.page(gm).getByRole("dialog").getByText(label, { exact: true })).toHaveCount(0);
});
