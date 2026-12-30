import { expect, type Page, type WebSocketRoute } from "@playwright/test";
import { LOCALE_COOKIE } from "../../web/lib/locale/locale.ts";
import { Given, Then, When } from "./table.ts";

// The overlay is a dialog that is always in the page and open only when touched, so what a seat is shown is whether the
// dialog is open, not whether its words are in the page.
const card = (page: Page) => page.getByRole("dialog", { name: "X-Card" });

// The phone's button, in either language. A card held up to the table brings its own, later in the page, and makes the
// header's inert.
const touchButton = (page: Page) => page.getByRole("button", { name: /^(Touch the|Chạm) X-Card/ }).last();

Given("{string} reads her/his/their phone in {string}", async ({ table, baseURL }, player: string, locale: string) => {
  const page = table.page(player);
  await page.context().addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL! }]);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", locale);
  await expect(touchButton(page)).toBeVisible();
});

// The packet that ends engine.io's upgrade from polling: from here on the WebSocket alone carries the table.
const UPGRADED = "5";

// Going offline leaves an open WebSocket open, and socket.io ignores the browser's offline event on localhost. So the page
// loads again with its socket in the test's hands, and losing the signal drops it.
Given("{string} loses the signal", async ({ table }, player: string) => {
  const page = table.page(player);
  let opened: (ws: WebSocketRoute) => void;
  const socket = new Promise<WebSocketRoute>((resolve) => (opened = resolve));
  await page.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      server.send(message);
      if (message === UPGRADED) opened(ws);
    });
  });
  await page.reload();
  const ws = await socket;
  await expect(touchButton(page)).toBeVisible();
  await page.context().setOffline(true);
  await ws.close();
  await expect(page.locator(".badge-offline")).toBeVisible();
});

When("{string} touches the X-Card", async ({ table }, player: string) => {
  await touchButton(table.page(player)).click();
});

// Playwright counts a screen-reader-only line as visible, so these two measure the line itself.
// The pattern is case-sensitive, which keeps "No signal" apart from the header's NO SIGNAL badge.
const note = (page: Page, text: string) => page.getByRole("status").filter({ hasText: new RegExp(`^${text}$`) });

Then("{string} is told {string} without it showing on the screen", async ({ table }, player: string, text: string) => {
  const line = note(table.page(player), text);
  await expect(line).toHaveCount(1);
  const box = (await line.boundingBox())!;
  expect(Math.max(box.width, box.height)).toBeLessThanOrEqual(1);
});

// A touch that went through starts a timer of its own; it must not take the next touch's refusal away.
Then("{string} can still read {string} five seconds later", async ({ table }, player: string, text: string) => {
  const page = table.page(player);
  await page.waitForTimeout(5000);
  await expect(note(page, text)).toBeInViewport({ ratio: 1, timeout: 1 });
});

Then("{string} can read {string} beside the X-Card", async ({ table }, player: string, text: string) => {
  const page = table.page(player);
  const line = note(page, text);
  await expect(line).toHaveCount(1);
  await expect(line, "the reason shows on the screen, not only to a screen reader").toBeInViewport({ ratio: 1 });
  const box = (await line.boundingBox())!;
  const button = (await touchButton(page).boundingBox())!;
  const gap = box.y - (button.y + button.height);
  expect(box.height).toBeGreaterThan(12);
  expect(gap, "the reason sits right under the button and does not cover it").toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(24);
  // Nothing lies over it: what is painted at its middle is the line itself.
  const onTop = await line.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
  });
  expect(onTop, "nothing covers the reason").toBe(true);
});

Then("{string} is told that the table has been told", async ({ table }, player: string) => {
  await expect(table.page(player).getByRole("status").filter({ hasText: "The table has been told." })).toHaveCount(1);
});

Then("{string} is shown the X-Card", async ({ table }, name: string) => {
  await expect(card(table.page(name))).toBeVisible();
});

Then("{string} is not shown the X-Card", async ({ table }, name: string) => {
  await expect(card(table.page(name))).toBeHidden();
});

Then("{string} is not told who touched it", async ({ table }, name: string) => {
  await expect(card(table.page(name))).not.toContainText(/Ana|Ben/);
});

When("{string} puts the X-Card away", async ({ table }, name: string) => {
  await card(table.page(name)).getByRole("button", { name: "Back to the game" }).click();
});
