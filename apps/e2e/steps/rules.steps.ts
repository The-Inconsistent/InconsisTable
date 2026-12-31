import { expect, type Locator, type Page } from "@playwright/test";
import type { PackInput } from "@inconsistable/rules-engine";
import { call } from "../../smoke/scripts/client.ts";
import { Given, Then, When, type Device } from "./table.ts";

// Steps for the RULES reader: searching the attached packs' entries and paging what was found.

const entries = ({ name, type, count }: { name: string; type: string; count: number }) =>
  Array.from({ length: count }, (_, i) => ({
    key: `${name}-${type}-${i + 1}`,
    type,
    name: `Invented ${name} ${type} ${i + 1}`,
    cite: "Sample p.1",
    visibility: "public" as const,
  }));

const armoury = (swords: number, callings: number, axes: number): PackInput => ({
  id: "sample-armoury",
  name: "Sample Armoury",
  version: "0.1.0",
  ruleset: { id: "sample-d20", range: "^0.1.0" },
  license: "private",
  sources: [{ id: "sample", title: "Sample d20 Rules", license: "private" }],
  entries: [
    ...entries({ name: "sword", type: "gear", count: swords }),
    ...entries({ name: "sword", type: "calling", count: callings }),
    ...entries({ name: "axe", type: "gear", count: axes }),
  ],
});

const RULES = (url: URL) => /^\/api\/campaigns\/[^/]+\/rules$/.test(url.pathname);
const search = (page: Page) => page.getByRole("searchbox", { name: "Search the rules by name" });
const more = (page: Page) => page.getByRole("button", { name: /^Show more/i });
const failure = (page: Page): Locator => page.getByRole("alert").filter({ hasText: "Couldn't read the rules" });
// The reply held back for each page that waits for one, let go by the step that says it arrives.
const held = new WeakMap<Page, () => Promise<void>>();

Given(
  "the room has a pack of {int} sword gear, {int} sword callings and {int} axe gear",
  async ({ table }, swords: number, callings: number, axes: number) => {
    const body = armoury(swords, callings, axes);
    const pack = await call({ method: "POST", path: "/packs", body, cookie: table.owner!.cookie });
    await table.send({ type: "campaign.attachPack", packVersionId: pack.versionId as string });
  },
);

When(
  /^"([^"]+)" opens the rules on (?:her|his|their) (tablet|phone)$/,
  async ({ table }, name: string, device: Device) => {
    const page = await table.open(name, device);
    await page.goto(`/c/${table.campaignId}`);
    await page.getByRole("tab", { name: "Rules" }).click();
    await expect(search(page)).toBeVisible();
  },
);

When("{string} types {string} in the rules search without searching", async ({ table }, name: string, q: string) => {
  await search(table.page(name)).fill(q);
});

When("{string} searches the rules for {string}", async ({ table }, name: string, q: string) => {
  await search(table.page(name)).fill(q);
  await table.page(name).getByRole("search").getByRole("button", { name: "Search" }).click();
});

When("{string} picks the rules type {string}", async ({ table }, name: string, label: string) => {
  await table.page(name).getByRole("combobox", { name: "Filter entries by type" }).selectOption({ label });
});

When("{string} asks for more rules", async ({ table }, name: string) => {
  await more(table.page(name)).click();
});

Given("{string} cannot reach the rules", async ({ table }, name: string) => {
  await table.page(name).route(RULES, (route) => route.abort());
});

// The page is done with the reads that failed first, so none of them slips through.
Given("{string} can reach the rules again", async ({ table }, name: string) => {
  await expect(more(table.page(name))).toBeEnabled();
  await table.page(name).unroute(RULES);
});

Given("the next page of rules is slow to reach {string}", async ({ table }, name: string) => {
  const page = table.page(name);
  await page.route(
    (url) => RULES(url) && url.searchParams.get("offset") !== "0",
    async (route) => {
      const response = await route.fetch();
      held.set(page, () => route.fulfill({ response }));
    },
    { times: 1 },
  );
});

// Done once the page has read the reply and had a frame to draw it, so the next step sees what it made of it.
When("the slow page of rules reaches {string}", async ({ table }, name: string) => {
  const page = table.page(name);
  await expect.poll(() => held.has(page)).toBe(true);
  const reply = page.waitForResponse((r) => RULES(new URL(r.url())));
  await held.get(page)!();
  await (await reply).finished();
  await page.evaluate(() => new Promise((done) => setTimeout(done, 200)));
});

Then(
  "{string} reads {int} rules entries, all named {string}, with {int} left",
  async ({ table }, name: string, count: number, kind: string, left: number) => {
    const page = table.page(name);
    const found = page.getByRole("listitem").filter({ hasText: /Invented (sword|axe)/ });
    await expect(found).toHaveCount(count);
    await expect(found.filter({ hasText: `Invented ${kind}` })).toHaveCount(count);
    if (left > 0) await expect(more(page)).toHaveText(new RegExp(`\\(${left} left\\)`, "i"));
    else await expect(more(page)).toHaveCount(0);
  },
);

Then("{string} is told the rules could not be read", async ({ table }, name: string) => {
  await expect(failure(table.page(name))).toBeVisible();
});

Then("{string} is no longer told the rules could not be read", async ({ table }, name: string) => {
  await expect(failure(table.page(name))).toHaveCount(0);
});
