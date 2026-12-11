import type { Browser, BrowserContextOptions, Page } from "@playwright/test";
import { test as base, createBdd } from "playwright-bdd";
import { DEVICE_COOKIE, deviceSecret } from "@inconsistable/auth/api";
import type { LiveState } from "@inconsistable/core-schema";
import { person, room, table } from "../../smoke/scripts/client.ts";

// The device a person holds at the table: the GM's tablet, a player's phone, the TV that shows the table.
export type Device = "tablet" | "phone" | "tv";
const DEVICES: Record<Device, BrowserContextOptions> = {
  tablet: { viewport: { width: 1180, height: 820 }, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  tv: { viewport: { width: 1920, height: 1080 } },
};

type Person = { name: string; secret: string; cookie: string; page?: Page };

// One scenario's table: the people in it, each a device of their own (its own it_device cookie, so its own user), and
// the room they share. Every scenario makes fresh people and a fresh room, so scenarios run in parallel.
export class Table {
  readonly people = new Map<string, Person>();
  owner?: Person;
  campaignId?: string;
  link?: string;

  constructor(browser: Browser, baseURL: string) {
    this.browser = browser;
    this.baseURL = baseURL;
  }
  private readonly browser: Browser;
  private readonly baseURL: string;

  async person(name: string) {
    let p = this.people.get(name);
    if (!p) {
      const secret = deviceSecret();
      p = { name, secret, cookie: await person({ secret, name }) };
      this.people.set(name, p);
    }
    return p;
  }

  async room(ownerName: string, name: string) {
    this.owner = await this.person(ownerName);
    this.campaignId = await room({ owner: this.owner.cookie, name });
    return this.campaignId;
  }

  // As the owner over the socket: the GM's own snapshot, the server's answer to what a screen shows.
  async state() {
    const gm = await table({ campaignId: this.campaignId!, cookie: this.owner!.cookie });
    try {
      return gm.state() as LiveState;
    } finally {
      gm.close();
    }
  }

  async send(...actions: Parameters<Awaited<ReturnType<typeof table>>["send"]>[0][]) {
    const gm = await table({ campaignId: this.campaignId!, cookie: this.owner!.cookie });
    try {
      for (const a of actions) await gm.send(a);
    } finally {
      gm.close();
    }
  }

  async open(name: string, device: Device) {
    const p = await this.person(name);
    const context = await this.browser.newContext({ ...DEVICES[device], baseURL: this.baseURL });
    await context.addCookies([
      { name: DEVICE_COOKIE, value: p.secret, url: this.baseURL, httpOnly: true, sameSite: "Lax" },
    ]);
    p.page = await context.newPage();
    return p.page;
  }

  page(name: string) {
    const page = this.people.get(name)?.page;
    if (!page) throw new Error(`${name} has no device open`);
    return page;
  }

  async close() {
    for (const p of this.people.values()) await p.page?.context().close();
  }
}

export const test = base.extend<{ table: Table }>({
  table: async ({ browser, baseURL }, use) => {
    const t = new Table(browser, baseURL!);
    await use(t);
    await t.close();
  },
});

export const { Given, When, Then } = createBdd(test);
