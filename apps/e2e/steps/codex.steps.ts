import { expect, type Page, type WebSocketRoute } from "@playwright/test";
import { WHISPER_MAX, type ActionInput } from "@inconsistable/core-schema";
import { table as connect } from "../../smoke/scripts/client.ts";
import { Given, Then, When, type Table } from "./table.ts";

// One action as the owner, answered with its new id: table.send does not return it.
async function asGm(table: Table, action: ActionInput) {
  const gm = await connect({ campaignId: table.campaignId!, cookie: table.owner!.cookie });
  try {
    return await gm.send(action);
  } finally {
    gm.close();
  }
}

const characterOf = async (table: Table, name: string) => (await table.state()).actors.find((a) => a.name === name)!.id;

Given(
  "the codex holds the NPC {string}, written up as {string}, with the GM note {string}",
  async ({ table }, title: string, body: string, gmNotes: string) => {
    await asGm(table, { type: "codex.save", kind: "npc", title, body, gmNotes });
  },
);

Given(
  "the codex holds a handout {string} reading {string}, for {string} alone",
  async ({ table }, title: string, body: string, reader: string) => {
    const { id } = await asGm(table, { type: "codex.save", kind: "handout", title, body });
    await table.send({
      type: "codex.reveal",
      id: id!,
      visibility: "party",
      audienceMode: "listed",
      audience: [await characterOf(table, reader)],
    });
  },
);

When("{string} shows {string} to the table", async ({ table }, gm: string, title: string) => {
  const page = table.page(gm);
  await page.getByRole("tab", { name: "Codex" }).click();
  await page.getByRole("button", { name: new RegExp(`^${title}`) }).click();
  await page.getByRole("button", { name: `Show ${title} to the table` }).click();
  await page.getByRole("button", { name: "Everyone", exact: true }).click();
});

When(
  "{string} makes the NPC {string} in the codex, written up as {string}",
  async ({ table }, gm: string, title: string, body: string) => {
    const page = table.page(gm);
    await page.getByRole("tab", { name: "Codex" }).click();
    await page.getByRole("button", { name: "New NPC" }).click();
    await page.getByRole("textbox", { name: "Title" }).fill(title);
    await page.getByRole("button", { name: "Create" }).click();
    await page.getByRole("textbox", { name: "Text the table sees once revealed" }).fill(body);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: "Save" })).toBeHidden();
    await page.waitForTimeout(600); // just after SAVE a tap does nothing (lib/stray-taps)
  },
);

When("{string} reveals {string} from its page", async ({ table }, gm: string, title: string) => {
  await table
    .page(gm)
    .getByRole("button", { name: new RegExp(`^Reveal\\. Show ${title} `) })
    .click();
});

When("{string} opens her/his/their notebook", async ({ table }, player: string) => {
  await table.page(player).getByRole("tab", { name: "Notebook" }).click();
});

async function whisper(page: Page, text: string, character: string) {
  await page.getByRole("button", { name: /^Whisper to characters/ }).click();
  const sheet = page.getByRole("dialog", { name: "Whisper" });
  await sheet.getByRole("button", { name: character, exact: true }).click();
  await sheet.getByRole("textbox", { name: "One line to them" }).fill(text);
  await sheet.getByRole("button", { name: "Send" }).click();
}

When("{string} whispers {string} to {string}", async ({ table }, gm: string, text: string, character: string) => {
  await whisper(table.page(gm), text, character);
});

// Long enough to scroll inside the phone's sheet.
When("{string} whispers the longest line allowed to {string}", async ({ table }, gm: string, character: string) => {
  await whisper(table.page(gm), "The cellar door is unlocked. ".repeat(WHISPER_MAX).slice(0, WHISPER_MAX), character);
});

Then("the server is showing an entry to everyone", async ({ table }) => {
  const spotlight = (await table.state()).spotlight;
  expect(spotlight?.entryId).toBeTruthy();
  expect(spotlight?.audience).toEqual([]);
});

Then("the server holds the whisper {string} for {string} alone", async ({ table }, text: string, character: string) => {
  const state = await table.state();
  const whisper = state.whispers.find((w) => w.text === text);
  expect(whisper?.readers.map((r) => r.actorId)).toEqual([await characterOf(table, character)]);
});

const whisperSheet = (page: Page) => page.getByRole("dialog", { name: "A whisper from the GM" });
const closeButton = (page: Page) => whisperSheet(page).getByRole("button", { name: /^Close A whisper/ });

// Engine.io's packet that ends its upgrade from polling: from here on the WebSocket alone carries the table.
const UPGRADED = "5";
// Socket.io's packets: an action from the phone (with its reply number), a reply to one, and a new state.
const CLOSE = /^42(\d+)\["action",\{"type":"whisper\.read"/;
const REPLY = /^43\d+/;
const STATE = /^42\["state"/;

// What a test holds of one phone's socket. `refuseWith`: answer the next close with this refusal, unsent. `hold`: from
// the first close on, keep what the server says until it is let go. `closes`: the closes the phone sent.
type Line = { ws?: WebSocketRoute; refuseWith?: string; hold?: boolean; held: (string | Buffer)[]; closes: number };
const lines = new WeakMap<Page, Line>();

// Loads the page again with its socket in the test's hands.
async function holdLine(page: Page, plan: Pick<Line, "refuseWith" | "hold"> = {}) {
  const line: Line = { ...plan, held: [], closes: 0 };
  lines.set(page, line);
  await page.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      const close = CLOSE.exec(String(message));
      if (close) line.closes += 1;
      if (close && line.refuseWith) {
        ws.send(`43${close[1]}[${JSON.stringify({ ok: false, error: "refused", code: line.refuseWith })}]`);
        line.refuseWith = undefined;
        return;
      }
      server.send(message);
      if (message === UPGRADED) line.ws = ws;
    });
    server.onMessage((message) => {
      const text = String(message);
      if (line.hold && line.closes > 0 && (REPLY.test(text) || STATE.test(text))) line.held.push(message);
      else ws.send(message);
    });
  });
  await page.reload();
  await expect.poll(() => line.ws !== undefined).toBe(true);
  await expect(page.getByRole("tablist").first()).toBeVisible();
}

Given("{string}'s phone can drop off the network", async ({ table }, player: string) => {
  await holdLine(table.page(player));
});

Given("the server will refuse {string}'s next close as {string}", async ({ table }, player: string, code: string) => {
  await holdLine(table.page(player), { refuseWith: code });
});

Given("the server's word to {string} about a close is held back", async ({ table }, player: string) => {
  await holdLine(table.page(player), { hold: true });
});

// Going offline leaves an open WebSocket open, so the socket is dropped too.
When("{string}'s phone drops off the network", async ({ table }, player: string) => {
  const page = table.page(player);
  await page.context().setOffline(true);
  await lines.get(page)!.ws!.close();
  await expect(page.locator(".badge-offline")).toBeVisible();
});

When("{string}'s phone is back on the network", async ({ table }, player: string) => {
  const page = table.page(player);
  await page.context().setOffline(false);
  await expect(page.locator(".badge-offline")).toBeHidden({ timeout: 20_000 });
});

When("the server's word reaches {string}", async ({ table }, player: string) => {
  const line = lines.get(table.page(player))!;
  line.hold = false;
  for (const message of line.held.splice(0)) line.ws!.send(message);
});

When("{string} closes the whisper", async ({ table }, player: string) => {
  await closeButton(table.page(player)).click();
});

// Where each phone's Close was just before it was tapped.
const tappedAt = new WeakMap<Page, { x: number; y: number }>();

// Two taps on the same spot of the glass, as a finger does it: the second lands wherever the sheet has moved to.
When("{string} taps twice to close the whisper", async ({ table }, player: string) => {
  const page = table.page(player);
  await closeButton(page).click({ trial: true }); // the sheet has stopped moving
  const box = (await closeButton(page).boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  tappedAt.set(page, at);
  await page.mouse.dblclick(at.x, at.y, { delay: 30 });
});

When("{string} closes the whisper anyway", async ({ table }, player: string) => {
  await whisperSheet(table.page(player)).getByRole("button", { name: "Close anyway" }).click();
});

Then("the whisper is gone from {string}'s screen", async ({ table }, player: string) => {
  await expect(whisperSheet(table.page(player))).toHaveCount(0);
});

Then("{string} reads {string} on the whisper", async ({ table }, player: string, text: string) => {
  const alert = whisperSheet(table.page(player)).getByRole("alert").filter({ hasText: text });
  await expect(alert).toBeInViewport({ ratio: 1 });
});

Then("{string} has the whisper as {string}", async ({ table }, gm: string, mark: string) => {
  const sheet = table.page(gm).getByRole("dialog", { name: "Whisper" });
  await expect(sheet.getByRole("listitem").getByText(mark, { exact: true })).toBeVisible();
});

Then("{string}'s phone asked to close the whisper once", async ({ table }, player: string) => {
  expect(lines.get(table.page(player))!.closes).toBe(1);
});

Given("{string} holds a {int} by {int} phone", async ({ table }, player: string, width: number, height: number) => {
  await table.page(player).setViewportSize({ width, height });
});

Then(
  "{string} can press {string} without scrolling, clear of where Close was",
  async ({ table }, player: string, name: string) => {
    const page = table.page(player);
    const button = whisperSheet(page).getByRole("button", { name, exact: true });
    await expect(button).toBeInViewport({ ratio: 1 });
    const box = (await button.boundingBox())!;
    const { x, y } = tappedAt.get(page)!;
    // A finger's width to spare on either side.
    const near = x > box.x - 22 && x < box.x + box.width + 22 && y > box.y - 22 && y < box.y + box.height + 22;
    expect(near, "a second tap on Close can't land on it").toBe(false);
  },
);

// Both taps on the same spot of the glass, and a count of those that reach what the sheet uncovered.
type Reached = { reached: number };
When("{string} taps {string} twice, {int} ms apart", async ({ table }, player: string, name: string, gap: number) => {
  const page = table.page(player);
  const button = whisperSheet(page).getByRole("button", { name, exact: true });
  await button.click({ trial: true }); // the sheet has stopped moving
  await page.evaluate(() => {
    const w = window as unknown as Reached;
    w.reached = 0;
    const count = (e: Event) => {
      if (!(e.target as Element).closest('[role="dialog"]')) w.reached++;
    };
    document.addEventListener("click", count, true);
  });
  const { x, y, width, height } = (await button.boundingBox())!;
  const at = { x: x + width / 2, y: y + height / 2 };
  await page.touchscreen.tap(at.x, at.y);
  await page.waitForTimeout(gap);
  await page.touchscreen.tap(at.x, at.y);
});

Then("no tap of {string} reached the page under the whisper", async ({ table }, player: string) => {
  const page = table.page(player);
  await page.waitForTimeout(200); // a tap's click follows it
  expect(await page.evaluate(() => (window as unknown as Reached).reached)).toBe(0);
});

Then("{string} is still at the table", async ({ table }, player: string) => {
  const page = table.page(player);
  await page.waitForTimeout(1500); // long enough for a Leave to have gone through
  await expect(page.getByRole("tablist").first()).toBeVisible();
  await expect(page.getByText("No access")).toHaveCount(0);
});

When(
  "{string} closes the whisper and at once taps the {string} tab",
  async ({ table }, player: string, tab: string) => {
    const page = table.page(player);
    await closeButton(page).click();
    await expect(whisperSheet(page)).toHaveCount(0);
    await page.getByRole("tab", { name: tab }).click();
  },
);

When("{string} closes the whisper and at once touches the X-Card", async ({ table }, player: string) => {
  const page = table.page(player);
  await closeButton(page).click();
  await expect(whisperSheet(page)).toHaveCount(0);
  await page.getByRole("button", { name: /^Touch the X-Card/ }).click();
});

Then(
  /^"([^"]+)"'s "([^"]+)" tab is (not selected|selected)$/,
  async ({ table }, player: string, tab: string, state: string) => {
    const locator = table.page(player).getByRole("tab", { name: tab });
    await expect(locator).toHaveAttribute("aria-selected", state === "selected" ? "true" : "false");
  },
);

When("{string} opens her/his/their notebook a moment later", async ({ table }, player: string) => {
  const page = table.page(player);
  await page.waitForTimeout(600);
  await page.getByRole("tab", { name: "Notebook" }).click();
});

// The second tap lands on the glass where SAVE was, as soon as the page to read has taken the form's place.
When(
  "{string} makes the NPC {string} in the codex on an upright tablet and taps SAVE twice",
  async ({ table }, gm, title) => {
    const page = table.page(gm);
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.getByRole("tab", { name: "Codex" }).click();
    await page.getByRole("button", { name: "New NPC" }).click();
    await page.getByRole("textbox", { name: "Title" }).fill(title);
    await page.getByRole("button", { name: "Create" }).click();
    await page.getByRole("textbox", { name: "Text the table sees once revealed" }).fill("Asks no names");
    const save = page.getByRole("button", { name: "Save" });
    await save.click({ trial: true }); // the drawer has stopped moving
    const box = (await save.boundingBox())!;
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // In the page, in the moment REVEAL is drawn: a tap sent from here could come after the guard.
    await page.evaluate(({ x, y }) => {
      const second = new MutationObserver(() => {
        if (!document.querySelector(".side-drawer .codex-reach")) return;
        second.disconnect();
        (document.elementFromPoint(x, y) as HTMLElement).click();
        document.body.dataset.tapped = document.elementFromPoint(x, y)!.className;
      });
      second.observe(document.body, { childList: true, subtree: true });
    }, at);
    await page.mouse.click(at.x, at.y);
    await expect(page.locator("body"), "REVEAL stood where SAVE was").toHaveAttribute("data-tapped", /codex-reach/);
  },
);

Then("nobody but the GM can read {string}", async ({ table }, title: string) => {
  const gm = await connect({ campaignId: table.campaignId!, cookie: table.owner!.cookie });
  try {
    expect((await gm.codex()).entries.find((e) => e.title === title)?.visibility).toBe("gm");
  } finally {
    gm.close();
  }
});
