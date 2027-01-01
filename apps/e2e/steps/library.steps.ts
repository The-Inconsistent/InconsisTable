import { expect, type Page } from "@playwright/test";
import { call } from "../../smoke/scripts/client.ts";
import { SAMPLE_D20 } from "../../../packages/rules-engine/src/fixtures/sample-d20.ts";
import { SAMPLE_MODULE } from "../../../packages/rules-engine/src/fixtures/sample-module.ts";
import { SAMPLE_PACK } from "../../../packages/rules-engine/src/fixtures/sample-pack.ts";
import { SAMPLE_WORLD } from "../../../packages/rules-engine/src/fixtures/sample-world.ts";
import { Given, SAMPLES, Then, When } from "./table.ts";

// Steps for the library page (`/library`): importing rulesets, packs and game modules as files.

type Ruleset = { slug: string; versions: { version: string }[] };

// The file picked as the browser's own file chooser gives it, then the Import button.
async function importFile(page: Page, name: string, doc: unknown) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose file" }).click();
  await (await chooser).setFiles({ name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(doc)) });
  await page.getByRole("button", { name: "Import", exact: true }).click();
}

// OPEN A JSON FILE in the guided form, with the file the browser's own chooser gives it.
async function openInForm(page: Page, name: string, buffer: Buffer) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open a JSON file" }).click();
  await (await chooser).setFiles({ name, mimeType: "application/json", buffer });
}

const rulesetsOf = async (cookie: string) =>
  (await call({ method: "GET", path: "/rulesets", cookie })) as unknown as Ruleset[];

Given("{string} has an empty library", async ({ table }, name: string) => {
  await table.person(name);
});

Given("{string} keeps the sample d20 ruleset in her/his/their library", async ({ table }, name: string) => {
  await call({ method: "POST", path: "/rulesets", body: SAMPLE_D20, cookie: (await table.person(name)).cookie });
});

Given("{string} keeps the sample words ruleset in her/his/their library", async ({ table }, name: string) => {
  await call({ method: "POST", path: "/rulesets", body: SAMPLES.words, cookie: (await table.person(name)).cookie });
});

Given("{string} keeps the sample bestiary pack in her/his/their library", async ({ table }, name: string) => {
  await call({ method: "POST", path: "/packs", body: SAMPLE_PACK, cookie: (await table.person(name)).cookie });
});

Given("{string} keeps the sample World in her/his/their library", async ({ table }, name: string) => {
  await call({ method: "POST", path: "/worlds", body: SAMPLE_WORLD, cookie: (await table.person(name)).cookie });
});

When("{string} opens her/his/their library on a tablet", async ({ table }, name: string) => {
  const page = await table.open(name, "tablet");
  await page.goto("/library");
  await expect(page.getByRole("heading", { name: "Rulesets & packs", level: 1 })).toBeVisible();
  // an empty library opens the importer by itself; a filled one is opened as a creator does
  const importer = page.getByRole("button", { name: "Import a ruleset, pack or World" });
  if ((await importer.getAttribute("aria-expanded")) !== "true") await importer.click();
  await expect(page.getByRole("textbox", { name: "Ruleset, pack or World (JSON)" })).toBeVisible();
});

When("{string} imports the sample d20 ruleset file", async ({ table }, name: string) => {
  await importFile(table.page(name), "sample-d20.json", SAMPLE_D20);
});

When("{string} imports the sample bestiary pack file", async ({ table }, name: string) => {
  await importFile(table.page(name), "sample-bestiary.json", SAMPLE_PACK);
});

When("{string} imports the sample game module file", async ({ table }, name: string) => {
  await importFile(table.page(name), "sample-d20-game.json", SAMPLE_MODULE);
});

When("{string} imports a ruleset file whose first resource has no cite", async ({ table }, name: string) => {
  const uncited = structuredClone(SAMPLE_D20);
  delete uncited.resources?.[0]?.cite;
  await importFile(table.page(name), "uncited.json", uncited);
});

Then("{string} is told the sample d20 ruleset was saved", async ({ table }, name: string) => {
  const saved = `Saved ${SAMPLE_D20.id} ${SAMPLE_D20.version}. Pick it when you create a campaign.`;
  await expect(table.page(name).getByText(saved)).toBeVisible();
});

Then("{string} is told the sample d20 ruleset was already imported", async ({ table }, name: string) => {
  const same = `${SAMPLE_D20.id} ${SAMPLE_D20.version} was already imported. Nothing changed.`;
  await expect(table.page(name).getByText(same)).toBeVisible();
});

Then("{string} is told the sample bestiary pack was saved", async ({ table }, name: string) => {
  await expect(table.page(name).getByText(`Saved version ${SAMPLE_PACK.version}.`)).toBeVisible();
});

Then("{string} is told the sample game module was saved", async ({ table }, name: string) => {
  const saved = `Saved the game module ${SAMPLE_MODULE.id} ${SAMPLE_MODULE.version}.`;
  await expect(table.page(name).getByText(saved)).toBeVisible();
});

Then("{string} is told to fix {string}", async ({ table }, name: string, path: string) => {
  const page = table.page(name);
  await expect(page.getByText("Fix these, then import again")).toBeVisible();
  await expect(page.getByText(path, { exact: false }).first()).toBeVisible();
});

Then("{string} lists the sample d20 ruleset with its version", async ({ table }, name: string) => {
  const card = table.page(name).getByRole("listitem").filter({ hasText: SAMPLE_D20.id });
  await expect(card).toContainText(SAMPLE_D20.version);
});

Then("{string} lists the sample bestiary pack with its version", async ({ table }, name: string) => {
  const card = table.page(name).getByRole("listitem").filter({ hasText: SAMPLE_PACK.id });
  await expect(card).toContainText(`Version ${SAMPLE_PACK.version}`);
});

Then("the server keeps the sample d20 ruleset once for {string}", async ({ table }, name: string) => {
  const mine = await rulesetsOf((await table.person(name)).cookie);
  expect(mine.map((r) => [r.slug, r.versions.map((v) => v.version)])).toEqual([[SAMPLE_D20.id, [SAMPLE_D20.version]]]);
});

Then("the server keeps no ruleset for {string}", async ({ table }, name: string) => {
  expect(await rulesetsOf((await table.person(name)).cookie)).toEqual([]);
});

When(
  "{string} starts a quick game {string} with the sample game module",
  async ({ table }, name: string, room: string) => {
    const page = table.page(name);
    await page.getByRole("button", { name: "Quick game" }).click();
    const form = page.locator("form#quick-game");
    await form.getByRole("button", { name: new RegExp(SAMPLE_MODULE.name) }).click();
    await form.getByLabel("Name").fill(room);
    await form.getByRole("button", { name: "Start" }).click();
  },
);

Then(
  "the server serves {string} of {string} the sample d20 ruleset, its bestiary pack and the Tidewater World",
  async ({ table }, room: string, name: string) => {
    const cookie = (await table.person(name)).cookie;
    const { mine } = (await call({ method: "GET", path: "/lobby", cookie })) as unknown as {
      mine: { id: string; name: string }[];
    };
    const id = mine.find((r) => r.name === room)!.id;
    const rules = (await call({ method: "GET", path: `/campaigns/${id}/rules`, cookie })) as unknown as {
      ruleset: { slug: string } | null;
      packs: { slug: string }[];
      world: { name: string } | null;
    };
    expect([rules.ruleset?.slug, rules.packs.map((p) => p.slug), rules.world?.name]).toEqual([
      SAMPLE_D20.id,
      [SAMPLE_PACK.id],
      "Tidewater",
    ]);
  },
);

When("{string} opens the JSON of a new ruleset", async ({ table }, name: string) => {
  const page = table.page(name);
  await page.getByRole("button", { name: "New ruleset" }).click();
  await page.getByRole("tab", { name: "JSON" }).click();
});

When("{string} opens a file over 5 MB in the form", async ({ table }, name: string) => {
  await openInForm(table.page(name), "too-big.json", Buffer.alloc(5 * 1024 * 1024 + 1, " "));
});

// A file the device can no longer read (moved, or its permission gone) is one whose text() rejects.
When("{string} opens a file that cannot be read in the form", async ({ table }, name: string) => {
  const page = table.page(name);
  await page.evaluate(() => {
    const read = File.prototype.text;
    File.prototype.text = function () {
      File.prototype.text = read;
      return Promise.reject(new DOMException("gone", "NotReadableError"));
    };
  });
  await openInForm(page, "gone.json", Buffer.from("{}"));
});

When("{string} opens the sample d20 ruleset file in the form", async ({ table }, name: string) => {
  await openInForm(table.page(name), "sample-d20.json", Buffer.from(JSON.stringify(SAMPLE_D20)));
});

const fileAlert = (page: Page) => page.locator("#manifest-form").getByRole("alert");

Then("{string} is told the file is over 5 MB", async ({ table }, name: string) => {
  await expect(fileAlert(table.page(name))).toHaveText("That file is over 5 MB. Split the pack into two.");
});

Then("{string} is told the file could not be read", async ({ table }, name: string) => {
  await expect(fileAlert(table.page(name))).toHaveText("Couldn't read that file.");
});

Then("{string} can still save the sample d20 ruleset", async ({ table }, name: string) => {
  const page = table.page(name);
  await expect(page.getByLabel("The whole document (JSON)")).toHaveValue(new RegExp(SAMPLE_D20.id));
  await expect(page.locator("#manifest-form").getByRole("button", { name: "Save" })).toBeEnabled();
});

Then("{string} is told nothing about the file", async ({ table }, name: string) => {
  await expect(fileAlert(table.page(name))).toHaveCount(0);
});

// The page still lists what was deleted elsewhere, so its own delete is refused.
async function hideFirst(cookie: string, kind: "packs" | "worlds") {
  const listed = (await call({ method: "GET", path: `/${kind}`, cookie })) as unknown;
  const [first] = (kind === "packs" ? (listed as { packs: unknown }).packs : listed) as { id: string }[];
  await call({ method: "POST", path: `/${kind}/${first!.id}/hide`, cookie });
}

When("the sample bestiary pack of {string} is deleted from another device", async ({ table }, name: string) => {
  await hideFirst((await table.person(name)).cookie, "packs");
});

When("the sample World of {string} is deleted from another device", async ({ table }, name: string) => {
  await hideFirst((await table.person(name)).cookie, "worlds");
});

async function deleteListed(page: Page, name: string) {
  await page.getByLabel(`More for ${name}`).click();
  await page.getByRole("button", { name: `Delete ${name}`, exact: true }).click();
  await page.getByRole("button", { name: `Confirm delete ${name}`, exact: true }).click();
}

When("{string} deletes the sample bestiary pack", async ({ table }, name: string) => {
  await deleteListed(table.page(name), SAMPLE_PACK.name ?? SAMPLE_PACK.id);
});

When("{string} deletes the sample World", async ({ table }, name: string) => {
  await deleteListed(table.page(name), SAMPLE_WORLD.name);
});

Then("{string} is told why: {string}", async ({ table }, name: string, reason: string) => {
  await expect(table.page(name).getByRole("alert").filter({ hasText: reason })).toBeVisible();
});
