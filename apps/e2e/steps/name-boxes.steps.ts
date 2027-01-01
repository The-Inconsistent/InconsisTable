import { expect, type Page } from "@playwright/test";
import { Then, When } from "./table.ts";

const dragons = (n: number) => "🐉".repeat(n);

// One paste over the limit, then the field is left, which saves.
When("{string} types {int} dragons as her/his/their name", async ({ table }, name: string, count: number) => {
  const box = table.page(name).getByLabel("Your name");
  await box.fill(dragons(count));
  await box.blur();
});

Then("the name box of {string} holds {int} dragons", async ({ table }, name: string, count: number) => {
  await expect(table.page(name).getByLabel("Your name")).toHaveValue(dragons(count));
});

Then("{string} is told the name is saved", async ({ table }, name: string) => {
  await expect(table.page(name).getByText("Name saved.", { exact: true })).toBeVisible();
});

const nameBox = (page: Page) => page.getByLabel("Your name");
const FULL = "abcdefghij".repeat(4);

When("{string} fills her/his/their name box to its {int} characters", async ({ table }, name: string, n: number) => {
  await nameBox(table.page(name)).fill(FULL.slice(0, n));
});

// A drop from outside the box, as the browser's own drag sends it: what went in is left selected.
When(
  "{string} drops {string} after the {int}th letter of her/his/their name",
  async ({ table }, name: string, text: string, at: number) => {
    const page = table.page(name);
    const point = await nameBox(page).evaluate((el: HTMLInputElement, letters) => {
      const ruler = document.createElement("canvas").getContext("2d")!;
      const style = getComputedStyle(el);
      ruler.font = style.font;
      const box = el.getBoundingClientRect();
      const left = box.x + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
      return { x: left + ruler.measureText(el.value.slice(0, letters)).width, y: box.y + box.height / 2 };
    }, at);
    const cdp = await page.context().newCDPSession(page);
    const data = { items: [{ mimeType: "text/plain", data: text }], dragOperationsMask: 1 };
    for (const type of ["dragEnter", "dragOver", "drop"] as const)
      await cdp.send("Input.dispatchDragEvent", { type, ...point, data });
  },
);

Then("{string} still has the name she/he/they filled in", async ({ table }, name: string) => {
  await expect(nameBox(table.page(name))).toHaveValue(FULL);
});

When(
  "{string} types {string} as her/his/their name and selects {string}",
  async ({ table }, name: string, text: string, part: string) => {
    const box = nameBox(table.page(name));
    await box.fill(text);
    await box.evaluate((el: HTMLInputElement, part) => {
      const at = el.value.indexOf(part);
      el.setSelectionRange(at, at + part.length);
    }, part);
  },
);

When("{string} pastes {int} dragons", async ({ table }, name: string, n: number) => {
  const page = table.page(name);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate((text) => navigator.clipboard.writeText(text), dragons(n));
  await page.keyboard.press("Control+v");
});

When("{string} presses undo", async ({ table }, name: string) => {
  await table.page(name).keyboard.press("Control+z");
});

Then(
  "the name box of {string} reads {string} and {int} dragons",
  async ({ table }, name: string, text: string, n: number) => {
    await expect(nameBox(table.page(name))).toHaveValue(text + dragons(n));
  },
);

const renameBox = (page: Page) => page.locator("#rename-room");

When("{string} types {int} dragons as the new name of the room", async ({ table }, name: string, n: number) => {
  const page = table.page(name);
  await page.getByRole("tab", { name: "Party" }).click();
  await page.getByRole("button", { name: "More" }).click();
  await renameBox(page).fill(dragons(n));
});

Then("the rename box of {string} holds {int} dragons", async ({ table }, name: string, n: number) => {
  await expect(renameBox(table.page(name))).toHaveValue(dragons(n));
});
