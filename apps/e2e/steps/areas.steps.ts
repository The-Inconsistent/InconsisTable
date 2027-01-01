import { expect } from "@playwright/test";
import type { ActionInput } from "@inconsistable/core-schema";
import { SAMPLE_PACK } from "../../../packages/rules-engine/src/fixtures/sample-pack.ts";
import { table as connect } from "../../smoke/scripts/client.ts";
import { Given, Then, When, type Table } from "./table.ts";

// Runs with the owner's socket, closed after: the codex is read and written through it.
export async function asGm<T>(table: Table, run: (gm: Awaited<ReturnType<typeof connect>>) => Promise<T>): Promise<T> {
  const gm = await connect({ campaignId: table.campaignId!, cookie: table.owner!.cookie });
  try {
    return await run(gm);
  } finally {
    gm.close();
  }
}

export const idOf = (table: Table, title: string) =>
  asGm(table, async (gm) => (await gm.codex()).entries.find((e) => e.title === title)!.id);

Given(
  "the codex holds the places {string}, {string} in {string} and {string} in {string}",
  async ({ table }, root: string, a: string, aIn: string, b: string, bIn: string) => {
    await asGm(table, async (gm) => {
      const made = new Map<string, string>();
      for (const [title, parent] of [[root], [a, aIn], [b, bIn]]) {
        const { id } = await gm.send({ type: "codex.save", kind: "location", title: title! });
        made.set(title!, id!);
        if (parent) await gm.send({ type: "codex.move", id: id!, parentId: made.get(parent)!, position: 9 });
      }
    });
  },
);

Given(
  "the place {string} shows the NPC {string} to whoever arrives",
  async ({ table }, place: string, title: string) => {
    const id = await idOf(table, place);
    await asGm(table, async (gm) => {
      const npc = await gm.send({ type: "codex.save", kind: "npc", title });
      const prep: Extract<ActionInput, { type: "codex.save" }>["prep"] = { reveals: [{ id: "v", entryId: npc.id! }] };
      await gm.send({ type: "codex.save", id, kind: "location", prep });
    });
  },
);

Given("the place {string} shows itself to whoever arrives", async ({ table }, place: string) => {
  const id = await idOf(table, place);
  await asGm(table, (gm) =>
    gm.send({ type: "codex.save", id, kind: "location", prep: { reveals: [{ id: "self", entryId: id }] } }),
  );
});

Then("{string} no longer sees {string}", async ({ table }, name: string, text: string) => {
  await expect(table.page(name).getByText(text, { exact: true })).toHaveCount(0);
});

Given("the place {string} is written {string}", async ({ table }, place: string, body: string) => {
  const id = await idOf(table, place);
  await asGm(table, (gm) => gm.send({ type: "codex.save", id, kind: "location", body }));
});

When("{string} looks at where the party is", async ({ table }, player: string) => {
  await table.page(player).getByRole("group", { name: "Notebook views" }).getByRole("button", { name: "Here" }).click();
});

When("{string} marks everything read", async ({ table }, player: string) => {
  await table.page(player).getByRole("button", { name: "Mark all read" }).click();
});

Given("the party is taken to {string}", async ({ table }, place: string) => {
  const locationId = await idOf(table, place);
  await asGm(table, (gm) => gm.send({ type: "area.enter", locationId }));
});

When("{string} goes to the place {string}", async ({ table }, gm: string, place: string) => {
  const page = table.page(gm);
  await page.getByRole("button", { name: "Go to…" }).click();
  const sheet = page.getByRole("dialog", { name: /^Go to/ });
  await sheet.getByRole("searchbox").fill(place.slice(0, 3));
  // One the party has been to says so after its name.
  await sheet.getByRole("button", { name: new RegExp(`^${place}( ✓ Been)?$`) }).click();
  await sheet.getByRole("button", { name: `Go to ${place}` }).click();
  await expect(sheet).toBeHidden();
});

Given("the scene {string} happens at {string}", async ({ table }, title: string, place: string) => {
  const targetId = await idOf(table, place);
  await asGm(table, async (gm) => {
    const { id } = await gm.send({ type: "codex.save", kind: "scene", title });
    await gm.send({ type: "codex.link", id: id!, targetId });
  });
});

Given("the scene {string} happens anywhere", async ({ table }, title: string) => {
  await asGm(table, (gm) => gm.send({ type: "codex.save", kind: "scene", title }));
});

Given("the scene {string} happens at {string} too", async ({ table }, title: string, place: string) => {
  const [id, targetId] = [await idOf(table, title), await idOf(table, place)];
  await asGm(table, (gm) => gm.send({ type: "codex.link", id, targetId }));
});

Given("an Ember Wisp waits in the scene {string}", async ({ table }, title: string) => {
  const id = await idOf(table, title);
  const roster = [{ id: "wisp", pack: SAMPLE_PACK.id, key: "ember-wisp", count: 1 }];
  await asGm(table, (gm) => gm.send({ type: "codex.save", id, kind: "scene", prep: { roster } }));
});

When("{string} starts the fight of the scene", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("button", { name: "Start the fight" }).click();
});

When(
  "{string} goes to the place {string}, starting with {string}",
  async ({ table }, gm: string, place: string, scene: string) => {
    const page = table.page(gm);
    await page.getByRole("button", { name: "Go to…" }).click();
    const sheet = page.getByRole("dialog", { name: /^Go to/ });
    await sheet.getByRole("button", { name: place, exact: true }).click();
    await sheet.getByRole("radio", { name: new RegExp(`^${scene}`) }).check();
    await sheet.getByRole("button", { name: `Go to ${place}` }).click();
    await expect(sheet).toBeHidden();
  },
);

Then("the scene {string} is being played", async ({ table }, title: string) => {
  const status = () => asGm(table, async (gm) => (await gm.codex()).entries.find((e) => e.title === title)?.status);
  await expect.poll(status).toBe("active");
});

Then("the scene {string} is {string}", async ({ table }, title: string, status: string) => {
  const now = () => asGm(table, async (gm) => (await gm.codex()).entries.find((e) => e.title === title)?.status);
  await expect.poll(now).toBe(status);
});

Then("{string} plays {string} on the page", async ({ table }, gm: string, scene: string) => {
  const page = table.page(gm);
  await expect(page.getByRole("article", { name: scene }).getByRole("button", { name: "Finished" })).toBeVisible();
});

When("{string} finishes the scene", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("button", { name: "Finished", exact: true }).click();
});

When("{string} takes back finishing the scene", async ({ table }, gm: string) => {
  await table.page(gm).getByRole("button", { name: "Take back finishing it" }).click();
});

When("{string} takes back beginning {string}", async ({ table }, gm: string, scene: string) => {
  await table
    .page(gm)
    .getByRole("button", { name: `Take back beginning ${scene}` })
    .click();
});

When("{string} goes back to the scene {string}", async ({ table }, gm: string, scene: string) => {
  await table
    .page(gm)
    .getByRole("button", { name: `Go back to ${scene}` })
    .click();
});

When("{string} begins the scene {string}, which follows the party", async ({ table }, gm: string, scene: string) => {
  const page = table.page(gm);
  const moments = page.getByRole("navigation", { name: "Moments" });
  await moments.locator("summary").click();
  await moments.getByRole("button", { name: new RegExp(`^${scene}`) }).click();
  await page.getByRole("button", { name: `Begin ${scene}` }).click();
});

When("{string} begins the scene {string} of the room", async ({ table }, gm: string, scene: string) => {
  await table
    .page(gm)
    .getByRole("button", { name: `Begin ${scene}` })
    .click();
});

When("{string} begins the scene {string} at {string}", async ({ table }, gm: string, scene: string, place: string) => {
  await table
    .page(gm)
    .getByRole("group", { name: `Where to begin ${scene}` })
    .getByRole("button", { name: `Begin at ${place}` })
    .click();
});

Then("{string} sees the layer {string}", async ({ table }, gm: string, layer: string) => {
  const layers = table.page(gm).getByRole("group", { name: "Area or fight" });
  await expect(layers.getByRole("button", { name: layer })).toHaveAttribute("aria-pressed", "true");
});

When("{string} takes the way {string}", async ({ table }, gm: string, place: string) => {
  await table
    .page(gm)
    .getByLabel("Where next")
    .getByRole("button", { name: new RegExp(`${place}$`) })
    .click();
});

When("{string} takes back arriving at {string}", async ({ table }, gm: string, place: string) => {
  await table
    .page(gm)
    .getByRole("button", { name: `Take back arriving at ${place}` })
    .click();
});

When(
  "{string} makes the place {string} inside {string} and goes there",
  async ({ table }, gm: string, title: string, here: string) => {
    const page = table.page(gm);
    await page.getByRole("button", { name: "Go to…" }).click();
    const sheet = page.getByRole("dialog", { name: `Go to, from ${here}` });
    await sheet.getByRole("searchbox").fill(title);
    await sheet.getByRole("radio", { name: `Inside ${here}` }).check();
    await sheet.getByRole("button", { name: "Make it and go" }).click();
  },
);

When("{string} makes the place {string} in PREP", async ({ table }, gm: string, title: string) => {
  const page = table.page(gm);
  await page.getByRole("tab", { name: "Prep" }).click();
  await page.getByRole("button", { name: "New area" }).click();
  await page.getByRole("textbox", { name: "Name a new area" }).fill(title);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
});

When(
  "{string} writes the exit {string} to the place {string}",
  async ({ table }, gm: string, label: string, place: string) => {
    const page = table.page(gm);
    await page.getByRole("button", { name: "Edit Prepared lines" }).click();
    await page.getByRole("button", { name: "Add an exit" }).click();
    const form = page.getByRole("form", { name: "Add an exit" });
    await form.getByLabel("Leads to").selectOption({ label: place });
    await form.getByLabel("Label", { exact: true }).fill(label);
    await form.getByRole("button", { name: "Save line" }).click();
    await expect(form).toBeHidden();
  },
);

When("{string} goes to {string} from its page", async ({ table }, gm: string, place: string) => {
  await table
    .page(gm)
    .getByRole("button", { name: `Go to ${place}` })
    .click();
});

Then("the party is at {string}", async ({ table }, place: string) => {
  const at = () =>
    asGm(table, async (gm) => {
      const codex = await gm.codex();
      return codex.entries.find((e) => e.id === codex.trail.at(-1))?.title;
    });
  await expect.poll(at).toBe(place);
});

const readable = (table: Table, title: string) => () =>
  asGm(table, async (gm) => (await gm.codex()).entries.find((e) => e.title === title)?.visibility);

Then("the party can read {string}", async ({ table }, title: string) => {
  await expect.poll(readable(table, title)).toBe("party");
});

Then("the party cannot read {string}", async ({ table }, title: string) => {
  await expect.poll(readable(table, title)).toBe("gm");
});

Then(
  "{string} sees {string} in GO TO, with {string} been to",
  async ({ table }, gm: string, heading: string, place: string) => {
    const page = table.page(gm);
    await page.getByRole("button", { name: "Go to…" }).click();
    const group = page.getByRole("dialog", { name: /^Go to/ }).getByRole("region", { name: heading });
    await expect(group.getByRole("button", { name: new RegExp(`^${place}.*Been`) })).toBeVisible();
  },
);

Given("the codex holds the adventure {string}", async ({ table }, title: string) => {
  await asGm(table, (gm) => gm.send({ type: "codex.save", kind: "adventure", title }));
});

When(
  "{string} writes the scene {string} in {string}, which happens at {string}",
  async ({ table }, gm: string, scene: string, adventure: string, where: string) => {
    const page = table.page(gm);
    await page.goto(`/c/${table.campaignId}?tab=prep`);
    const section = page.getByRole("region", { name: adventure });
    await section.getByRole("button", { name: "New moment" }).click();
    await section.getByLabel("Moment title").fill(scene);
    await section.getByLabel("Where it happens").selectOption(where);
    await section.getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("heading", { name: scene })).toBeVisible();
  },
);

Then(
  "{string} finds {string} at {string} on the board",
  async ({ table }, gm: string, scene: string, where: string) => {
    const page = table.page(gm);
    await page.goto(`/c/${table.campaignId}?tab=prep`);
    const box = page.getByRole("region", { name: where, exact: true });
    await expect(box.getByRole("button", { name: new RegExp(`^${scene}`) })).toBeVisible();
  },
);

Then(
  "{string} still finds the place {string} while she reorders {string}",
  async ({ table }, gm: string, place: string, adventure: string) => {
    const page = table.page(gm);
    const section = page.getByRole("region", { name: adventure });
    await section.getByRole("button", { name: "Reorder", exact: true }).click();
    const places = page.getByRole("region", { name: "Areas", exact: true });
    await expect(places.getByRole("button", { name: new RegExp(place) })).toBeVisible();
  },
);
