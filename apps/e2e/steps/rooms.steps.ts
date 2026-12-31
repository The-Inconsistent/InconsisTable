import { expect, type Page } from "@playwright/test";
import { call } from "../../smoke/scripts/client.ts";
import { sentBy, Then, When } from "./table.ts";

// Steps for the workspace's rooms page and the new-campaign wizard (`/`, `/new`).

type Room = { id: string; name: string };
type Lobby = { mine: Room[]; archived: Room[] };

const lobbyOf = async (cookie: string) => (await call({ method: "GET", path: "/lobby", cookie })) as unknown as Lobby;

When("{string} opens the workspace rooms on her/his/their tablet", async ({ table }, name: string) => {
  const page = await table.open(name, "tablet");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Rooms", level: 1 })).toBeVisible();
});

When("{string} goes back to the workspace rooms", async ({ table }, name: string) => {
  await table.page(name).goto("/");
});

When(
  "{string} starts a quick game {string} with the sample d20 game",
  async ({ table }, name: string, room: string) => {
    const page = table.page(name);
    await page.getByRole("button", { name: "Quick game" }).click();
    const form = page.locator("form#quick-game");
    await form.getByRole("button", { name: /Sample d20/ }).click();
    await form.getByLabel("Name").fill(room);
    await form.getByRole("button", { name: "Start" }).click();
  },
);

When("{string} opens the workspace rooms on her/his/their phone", async ({ table }, name: string) => {
  const page = await table.open(name, "phone");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Rooms", level: 1 })).toBeVisible();
});

When(
  "{string} starts a quick game {string} with the sample words game and no GM",
  async ({ table }, name: string, room: string) => {
    const page = table.page(name);
    await page.getByRole("button", { name: "Quick game" }).click();
    const form = page.locator("form#quick-game");
    await form.getByRole("button", { name: /Words/ }).click();
    await form.getByLabel("Name").fill(room);
    await form.getByRole("combobox", { name: /How the table sits/ }).selectOption("gmless");
    await form.getByRole("button", { name: "Start" }).click();
  },
);

const INVITE_QR = /^Campaign invite/;

Then("{string} is shown the invite QR", async ({ table }, name: string) => {
  await expect(table.page(name).getByRole("dialog", { name: INVITE_QR })).toBeVisible();
});

When("{string} closes the invite QR", async ({ table }, name: string) => {
  const dialog = table.page(name).getByRole("dialog", { name: INVITE_QR });
  await dialog.getByRole("button", { name: /^Close/ }).click();
  await expect(dialog).toBeHidden();
});

// Leaves a tab and comes back, so the Party screen is made anew.
async function leaveAndReturn(page: Page, tablist: string, away: string, back: string) {
  const tab = (name: string) => page.getByRole("tablist", { name: tablist }).getByRole("tab", { name, exact: true });
  await tab(away).click();
  await expect(tab(away)).toHaveAttribute("aria-selected", "true");
  await tab(back).click();
  await expect(page.getByRole("button", { name: "Room QR" })).toBeVisible();
}

When("{string} leaves the party tab for Rules and comes back", async ({ table }, name: string) => {
  await leaveAndReturn(table.page(name), "GM tabs", "Rules", "Crew");
});

When("{string} leaves the room tab for the fight and comes back", async ({ table }, name: string) => {
  await leaveAndReturn(table.page(name), "Run the table", "Fight", "Room");
});

When("{string} leaves the run tab for her/his/their sheet and comes back", async ({ table }, name: string) => {
  await leaveAndReturn(table.page(name), "Player tabs", "Sheet", "Run the table");
});

Then("{string} sees no invite QR and was asked for {int} invite(s)", async ({ table }, name: string, count: number) => {
  const page = table.page(name);
  // the QR is drawn after the api answers: give a second ask the time to show
  await page.waitForTimeout(1000);
  await expect(page.getByRole("dialog", { name: INVITE_QR })).toBeHidden();
  expect(sentBy.get(page)!.filter((a) => a === "invite.create")).toHaveLength(count);
});

When("{string} asks for the room QR", async ({ table }, name: string) => {
  await table.page(name).getByRole("button", { name: "Room QR" }).click();
});

Then("{string} is at the GM table of {string}", async ({ table }, name: string, room: string) => {
  const page = table.page(name);
  await expect(page).toHaveURL(/\/c\/[0-9a-f-]+\?tab=party/);
  await expect(page.getByRole("tablist", { name: "GM tabs" })).toBeVisible();
  await expect(page.getByText(room).first()).toBeVisible();
});

Then("the server lists {string} among the rooms {string} runs", async ({ table }, room: string, name: string) => {
  const { mine } = await lobbyOf((await table.person(name)).cookie);
  expect(mine.map((r) => r.name)).toContain(room);
});

Then("{string} sees {string} among her/his/their campaigns", async ({ table }, name: string, room: string) => {
  const page = table.page(name);
  await expect(page.getByRole("heading", { name: /^Your campaigns/ })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(room) })).toBeVisible();
});

When("{string} opens the campaign wizard on her/his/their tablet", async ({ table }, name: string) => {
  const page = await table.open(name, "tablet");
  await page.goto("/new");
  await expect(page.getByRole("heading", { name: "New campaign", level: 1 })).toBeVisible();
});

When("{string} picks the sample d20 game in the wizard", async ({ table }, name: string) => {
  await table
    .page(name)
    .getByRole("button", { name: /Sample d20/ })
    .click();
});

When("{string} walks the wizard to its name step", async ({ table }, name: string) => {
  const page = table.page(name);
  const next = page.getByRole("button", { name: "Next", exact: true });
  const here = page.getByRole("tab", { selected: true });
  // Next on each step the game asks, until the last (where it becomes Create)
  while (await next.isVisible()) {
    const was = await here.textContent();
    await next.press("Enter"); // the dev-mode Next.js overlay sits over the pointer there
    await expect(here).not.toHaveText(was!);
  }
  await expect(here).toHaveText(/Name$/);
});

When("{string} names the new campaign {string} and creates it", async ({ table }, name: string, room: string) => {
  const page = table.page(name);
  await page.getByRole("tabpanel").getByLabel("Name").fill(room);
  await page.getByRole("button", { name: "Create", exact: true }).press("Enter");
});

Then("{string} is at the start of {string}", async ({ table }, name: string, room: string) => {
  const page = table.page(name);
  await expect(page).toHaveURL(/\/c\/[0-9a-f-]+\/start/);
  await expect(page.getByText(room).first()).toBeVisible();
});

Then(
  "the server serves the room {string} of {string} the sample d20 ruleset",
  async ({ table }, room: string, name: string) => {
    const { cookie } = await table.person(name);
    const { mine } = await lobbyOf(cookie);
    const id = mine.find((r) => r.name === room)!.id;
    const rules = (await call({ method: "GET", path: `/campaigns/${id}/rules`, cookie })) as {
      ruleset: { slug: string } | null;
    };
    expect(rules.ruleset?.slug).toBe("sample-d20");
  },
);

When("{string} archives the room from the party tab", async ({ table }, name: string) => {
  const page = table.page(name);
  await page.getByRole("tab", { name: "Party" }).click();
  await page.getByRole("button", { name: "More" }).click();
  await page.locator("summary", { hasText: /^Campaign$/ }).click();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.getByRole("button", { name: "Unarchive" })).toBeVisible();
});

Then(
  "the server lists {string} among the archived rooms of {string}",
  async ({ table }, room: string, name: string) => {
    const { mine, archived } = await lobbyOf((await table.person(name)).cookie);
    expect(archived.map((r) => r.name)).toContain(room);
    expect(mine.map((r) => r.name)).not.toContain(room);
  },
);

Then("{string} sees {string} among her/his/their archived campaigns", async ({ table }, name: string, room: string) => {
  const page = table.page(name);
  await page.getByText(/^Archived/).click();
  await expect(page.getByRole("link", { name: new RegExp(room) })).toBeVisible();
});
