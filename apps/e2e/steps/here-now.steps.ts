import { expect } from "@playwright/test";
import { call } from "../../smoke/scripts/client.ts";
import { asGm, idOf } from "./areas.steps.ts";
import { Given, Then, When, type Table } from "./table.ts";

const drawer = (table: Table, gm: string) => table.page(gm).getByRole("dialog", { name: "Here now" });
const opener = (table: Table, gm: string) => table.page(gm).getByRole("button", { name: /^Here now/ });
// HERE NOW, opened when it is not.
const panel = async (table: Table, gm: string) => {
  if ((await opener(table, gm).getAttribute("aria-expanded")) === "false") await opener(table, gm).click();
  await expect(drawer(table, gm)).toBeVisible();
  return drawer(table, gm);
};
const field = async (table: Table, gm: string) =>
  (await panel(table, gm)).getByRole("region", { name: "Add to this area" });

const isAt = (table: Table, title: string, place: string) => () =>
  asGm(table, async (gm) => {
    const { entries } = await gm.codex();
    const id = entries.find((e) => e.title === title)?.id;
    return id !== undefined && entries.find((e) => e.title === place)!.links.includes(id);
  });

Given("the NPC {string} is always at {string}", async ({ table }, title: string, place: string) => {
  const linkFrom = await idOf(table, place);
  await asGm(table, (gm) => gm.send({ type: "codex.save", kind: "npc", title, linkFrom }));
});

Given("a dozen people are always at {string}", async ({ table }, place: string) => {
  const linkFrom = await idOf(table, place);
  await asGm(table, async (gm) => {
    for (let i = 1; i <= 12; i++) await gm.send({ type: "codex.save", kind: "npc", title: `Digger ${i}`, linkFrom });
  });
});

When("{string} adds {string} here by typing {string}", async ({ table }, gm: string, title: string, typed: string) => {
  const add = await field(table, gm);
  await add.getByRole("searchbox").fill(typed);
  await add.getByRole("button", { name: new RegExp(`^${title}`) }).click();
  await expect(add.getByRole("status")).toHaveText(`Added: ${title}`);
});

When("{string} makes the {string} {string} here", async ({ table }, gm: string, kind: string, title: string) => {
  const add = await field(table, gm);
  await add.getByRole("searchbox").fill(title);
  await add.getByRole("button", { name: `+ ${kind}` }).click();
  await expect(add.getByRole("status")).toHaveText(`Added: ${title}`);
});

When(
  "{string} makes the creature {string} here with the stat block {string}",
  async ({ table }, gm: string, title: string, block: string) => {
    const add = await field(table, gm);
    await add.getByRole("searchbox").fill(title);
    await add.getByRole("button", { name: "+ Creature" }).click();
    await expect(add.getByText(`Which stat block does ${title} use?`)).toBeVisible();
    await add.getByRole("searchbox", { name: "Find a stat block" }).fill(block.slice(0, 5));
    await add.getByRole("button", { name: new RegExp(`^${block}`) }).click();
    await expect(add.getByRole("status")).toHaveText(`Added: ${title}`);
  },
);

When("{string} takes {string} out of {string}", async ({ table }, gm: string, title: string, place: string) => {
  await (await panel(table, gm)).getByRole("button", { name: `Open ${title} in Codex` }).click();
  const peek = table.page(gm).getByRole("dialog", { name: title });
  await peek.getByRole("button", { name: `Take out of ${place}` }).click();
  await expect(peek).toBeHidden();
});

When(
  "{string} takes the creature {string} out of {string}",
  async ({ table }, gm: string, name: string, place: string) => {
    await table
      .page(gm)
      .getByRole("button", { name: `Change ${name}` })
      .click();
    const line = table.page(gm).getByRole("dialog", { name });
    await line.getByRole("button", { name: `Take out of ${place}` }).click();
    await expect(line).toBeHidden();
  },
);

When("{string} shows {string}", async ({ table }, gm: string, title: string) => {
  await (await panel(table, gm)).getByRole("button", { name: `Show ${title} to the Crew` }).click();
});

Then("{string} is at {string}", async ({ table }, title: string, place: string) => {
  await expect.poll(isAt(table, title, place)).toBe(true);
});

Then("{string} is not at {string}", async ({ table }, title: string, place: string) => {
  await expect.poll(isAt(table, title, place)).toBe(false);
});

Then("{string} sees {string} here", async ({ table }, gm: string, title: string) => {
  await expect((await panel(table, gm)).getByRole("button", { name: `Open ${title} in Codex` })).toBeVisible();
});

Then("{string} sees the creature {string} here", async ({ table }, gm: string, text: string) => {
  await expect(table.page(gm).getByText(text, { exact: true })).toBeVisible();
});

Given("{string} is a co-GM who only runs the fights", async ({ table }, name: string) => {
  const { cookie } = await table.person(name);
  await asGm(table, async (gm) => {
    const before = new Set((await table.state()).access.members.map((m) => m.userId));
    const { token } = await gm.send({ type: "invite.create", mode: "room", role: "cogm", allowGuests: false });
    await call({ method: "POST", path: `/invites/${token}/accept`, body: {}, cookie });
    const member = (await table.state()).access.members.find((m) => !before.has(m.userId))!;
    await gm.send({ type: "member.appoint", userId: member.userId, role: "cogm", scopes: ["combat"] });
  });
});

Then("{string} is offered nothing to add here", async ({ table }, gm: string) => {
  const here = await panel(table, gm);
  await expect(here.getByRole("region", { name: "Add to this area" })).toHaveCount(0);
  await expect(here.getByRole("searchbox")).toHaveCount(0);
});

When("{string} opens HERE NOW", async ({ table }, gm: string) => {
  await panel(table, gm);
});

Then("{string} finds HERE NOW closed, with {int} here", async ({ table }, gm: string, count: number) => {
  await expect(opener(table, gm)).toHaveText(`Here now · ${count}`);
  await expect(drawer(table, gm)).toHaveCount(0);
});

Then("{string} finds HERE NOW beside the page, over nothing of it", async ({ table }, gm: string) => {
  const next = (await table.page(gm).getByLabel("Where next").boundingBox())!;
  const close = (await drawer(table, gm).getByRole("button", { name: "Close Here now" }).boundingBox())!;
  const go = (await table.page(gm).getByRole("button", { name: "Go to…" }).boundingBox())!;
  expect(close.y + close.height, "CLOSE is clear of WHERE NEXT").toBeLessThanOrEqual(next.y);
  expect(go.y, "GO TO is on the screen").toBeLessThan(table.page(gm).viewportSize()!.height);
  await expect(opener(table, gm)).toBeInViewport();
});

When("{string} closes HERE NOW with Escape", async ({ table }, gm: string) => {
  await table.page(gm).keyboard.press("Escape");
  await expect(drawer(table, gm)).toHaveCount(0);
});

When("{string} writes {string} as what they see", async ({ table }, gm: string, text: string) => {
  const box = table.page(gm).getByRole("region", { name: "What they see" });
  await box.getByRole("textbox").fill(text);
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box).toBeHidden();
});

Then("the place {string} reads {string}", async ({ table }, place: string, body: string) => {
  const read = () => asGm(table, async (gm) => (await gm.codex()).entries.find((e) => e.title === place)?.body);
  await expect.poll(read).toBe(body);
});

When("{string} begins the scene {string} from here", async ({ table }, gm: string, scene: string) => {
  const page = table.page(gm);
  await page
    .getByRole("navigation", { name: "Moments" })
    .getByRole("button", { name: new RegExp(`^${scene}`) })
    .click();
  await page.getByRole("button", { name: `Begin ${scene}` }).click();
});

Then("{int} creatures are in the fight, one of them {string}", async ({ table }, count: number, name: string) => {
  const names = async () => {
    const { actors, encounter } = await table.state();
    const fighting = new Set(encounter?.combatants.map((c) => c.actorId));
    return actors.filter((a) => a.kind !== "pc" && fighting.has(a.id)).map((a) => a.name);
  };
  await expect.poll(async () => (await names()).length).toBe(count);
  expect(await names()).toContain(name);
});

When("{string} starts a fight with nobody from here", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("button", { name: "Start a fight", exact: true }).click();
});

Then("the fight is empty", async ({ table }) => {
  await expect.poll(async () => (await table.state()).encounter?.combatants.length).toBe(0);
});
