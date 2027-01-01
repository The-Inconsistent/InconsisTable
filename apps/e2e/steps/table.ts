import { mkdirSync, writeFileSync } from "node:fs";
import type { Browser, BrowserContextOptions, Page } from "@playwright/test";
import { test as base, createBdd } from "playwright-bdd";
import { DEVICE_COOKIE, deviceSecret } from "@inconsistable/auth/api";
import type { LiveState } from "@inconsistable/core-schema";
import { call, deviceIp, person, room, table } from "../../smoke/scripts/client.ts";
import { SAMPLE_D20 } from "../../../packages/rules-engine/src/fixtures/sample-d20.ts";
import { SAMPLE_HARM } from "../../../packages/rules-engine/src/fixtures/sample-harm.ts";
import { SAMPLE_POOL } from "../../../packages/rules-engine/src/fixtures/sample-pool.ts";
import { SAMPLE_HARVEST } from "../../../packages/rules-engine/src/fixtures/sample-harvest.ts";
import { SAMPLE_NO_ORDER } from "../../../packages/rules-engine/src/fixtures/sample-no-order.ts";
import { SAMPLE_SKIRMISH } from "../../../packages/rules-engine/src/fixtures/sample-skirmish.ts";
import { SAMPLE_WORDS } from "../../../packages/rules-engine/src/fixtures/sample-words.ts";

// The harm sample sits its players around a board; a fight with creatures needs an order that is rolled.
const HARM_FIGHT = {
  ...SAMPLE_HARM,
  id: "sample-harm-fight",
  // A hero's row in the tracker reads its harm and its limit, beside the stepper of its own pool.
  layout: {
    hero: {
      ...SAMPLE_HARM.layout!.hero!,
      trackerRow: ["res.wounds", "res.strain", "derived.limit", "res.resolve"],
    },
  },
  game: { title: "Harm", players: { min: 1, max: 6 }, modes: ["gm", "gmless"], cite: "Sample p.1" },
  initiative: {
    strategy: "ranked",
    score: "0",
    dice: "1d20",
    tiebreak: [],
    rerollEachRound: false,
    cite: "Sample p.7",
  },
};
// The same with a creature's row too, its limit the GM's alone and its strain limit 0. A sample of its own: a layout
// takes the whole sheet over, and other scenarios read a creature's.
const ROWED = {
  ...HARM_FIGHT,
  layout: { ...HARM_FIGHT.layout, brute: { sections: [], trackerRow: ["res.wounds", "res.strain", "hide"] } },
};
// The same with a swarm that strikes for the players: its gnaw rolls dice of its own, its mobbing counts the target's
// members too.
const GNAW = {
  id: "gnaw",
  label: "Gnaw",
  cite: "Sample p.18",
  entities: ["swarm"],
  targets: ["swarm"],
  means: [{ from: "list" as const, field: "arms", entry: "arm" }],
  values: { damage: { key: "damage", type: "int" as const }, edge: { key: "edge", type: "int" as const } },
  pool: {
    label: "Bite dice",
    expr: "derived.might + ctx.means.edge",
    cite: "Sample p.18",
    adds: [{ label: "Swarm", by: "(ctx.attackerMob + 1) / 2", cite: "Sample p.18" }],
  },
  beat: { label: "Guard", expr: "ctx.target.derived.guard", cite: "Sample p.18" },
  outcomes: [{ id: "bitten", label: "Bitten", when: "ctx.total > ctx.beat", wounds: "1", cite: "Sample p.18" }],
};
const ALLIED = {
  ...HARM_FIGHT,
  strikes: [
    ...HARM_FIGHT.strikes!.map((s) => ({ ...s, entities: ["hero"] })),
    GNAW,
    {
      ...GNAW,
      id: "mobbing",
      label: "Mobbing",
      pool: { label: "Mob dice", expr: "derived.might + ctx.targetMob", cite: "Sample p.18" },
    },
  ],
};
// The same with a swarm's members kept from the players who do not hold it, so an ally's runner is not sent them.
const KEPT = {
  ...ALLIED,
  resources: ALLIED.resources!.map((r) => (r.id === "members" ? { ...r, visibility: "owner" as const } : r)),
};
// The d20 sample in two languages, playable without a GM as well.
const WORDS = {
  ...SAMPLE_WORDS,
  game: { title: "Words", players: { min: 1, max: 6 }, modes: ["gm", "gmless"], cite: "Sample p.1" },
};
// The d20 sample with a spend a shared pool pays for: asking for it reaches every seat that sees the pool.
const SHARED = {
  ...SAMPLE_D20,
  spends: [{ id: "rally", label: "Rally", cite: "Sample p.7", cost: [{ pool: "luck", amount: "1" }] }],
};
export const SAMPLES = {
  d20: SAMPLE_D20,
  pool: SAMPLE_POOL,
  harm: HARM_FIGHT,
  rowed: ROWED,
  allied: ALLIED,
  kept: KEPT,
  skirmish: SAMPLE_SKIRMISH,
  words: WORDS,
  harvest: SAMPLE_HARVEST,
  orderless: SAMPLE_NO_ORDER,
  shared: SHARED,
};
export type Sample = keyof typeof SAMPLES;

// The device a person holds at the table: the GM's tablet, a player's phone, the TV that shows the table.
export type Device = "tablet" | "phone" | "tv";
const DEVICES: Record<Device, BrowserContextOptions> = {
  tablet: { viewport: { width: 1180, height: 820 }, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  tv: { viewport: { width: 1920, height: 1080 } },
};

// What the pages did, for scripts/coverage.ts: the paths they loaded and the action types they sent over the socket.
const COVERAGE = new URL("../test-results/coverage/", import.meta.url);
const seen = { routes: new Set<string>(), actions: new Set<string>() };
// The action types each page sent, in order, for a step that counts them.
export const sentBy = new WeakMap<Page, string[]>();
function record(page: Page) {
  const sent: string[] = [];
  sentBy.set(page, sent);
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) seen.routes.add(new URL(f.url()).pathname);
  });
  // Socket.IO starts on HTTP long-polling and upgrades to a WebSocket: an action goes by either.
  const read = (packet: string) => {
    const m = /^42\d*(\[.*)$/s.exec(packet);
    if (!m) return;
    const [event, body] = JSON.parse(m[1]!) as [unknown, { type?: unknown }?];
    if (event !== "action" || typeof body?.type !== "string") return;
    seen.actions.add(body.type);
    sent.push(body.type);
  };
  page.on("websocket", (ws) => ws.on("framesent", ({ payload }) => read(String(payload))));
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/socket.io/")) r.postData()?.split("\x1e").forEach(read);
  });
}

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

  // A room the owner makes; with a sample ruleset, the owner imports it first, as a creator does.
  async room(ownerName: string, name: string, sample?: Sample) {
    this.owner = await this.person(ownerName);
    const rulesetVersionId = sample
      ? ((await call({ method: "POST", path: "/rulesets", body: SAMPLES[sample], cookie: this.owner.cookie }))
          .versionId as string)
      : undefined;
    this.campaignId = await room({ owner: this.owner.cookie, name, rulesetVersionId });
    return this.campaignId;
  }

  // A player seated through a room invite with a new character, as the phone does it.
  async seat(name: string, character: string) {
    const p = await this.person(name);
    const gm = await table({ campaignId: this.campaignId!, cookie: this.owner!.cookie });
    try {
      const { token } = await gm.send({ type: "invite.create", mode: "room", role: "player" });
      await call({
        method: "POST",
        path: `/invites/${token}/accept`,
        body: { newCharacterName: character },
        cookie: p.cookie,
      });
    } finally {
      gm.close();
    }
  }

  // A co-GM the owner appoints with these scopes, seated through a co-GM invite.
  async coGm(name: string, scopes: ("combat" | "party" | "session" | "codex")[]) {
    const p = await this.person(name);
    const gm = await table({ campaignId: this.campaignId!, cookie: this.owner!.cookie });
    try {
      const { token } = await gm.send({ type: "invite.create", mode: "room", role: "cogm", allowGuests: false });
      await call({ method: "POST", path: `/invites/${token}/accept`, body: {}, cookie: p.cookie });
    } finally {
      gm.close();
    }
    const { userId } = (await this.state()).access.members.find((m) => m.name === name)!;
    await this.send({ type: "member.appoint", userId, role: "cogm", scopes });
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

  async issueToken(actorId: string) {
    const gm = await table({ campaignId: this.campaignId!, cookie: this.owner!.cookie });
    try {
      return (await gm.send({ type: "token.issue", actorId })).token as string;
    } finally {
      gm.close();
    }
  }

  // The TV: no person, a screen token traded for its cookie at /join, like the QR the GM shows it.
  async screen() {
    const gm = await table({ campaignId: this.campaignId!, cookie: this.owner!.cookie });
    const { token } = await gm.send({ type: "screen.issue" }).finally(() => gm.close());
    const context = await this.browser.newContext({
      ...DEVICES.tv,
      baseURL: this.baseURL,
      extraHTTPHeaders: { "cf-connecting-ip": deviceIp(token!) },
    });
    const page = await context.newPage();
    record(page);
    this.people.set("the TV", { name: "the TV", secret: "", cookie: "", page });
    await page.goto(`/join/${token}`);
    return page;
  }

  async open(name: string, device: Device) {
    const p = await this.person(name);
    const context = await this.browser.newContext({
      ...DEVICES[device],
      baseURL: this.baseURL,
      extraHTTPHeaders: { "cf-connecting-ip": deviceIp(p.cookie) },
    });
    await context.addCookies([
      { name: DEVICE_COOKIE, value: p.secret, url: this.baseURL, httpOnly: true, sameSite: "Lax" },
    ]);
    p.page = await context.newPage();
    record(p.page);
    return p.page;
  }

  page(name: string) {
    const page = this.people.get(name)?.page;
    if (!page) throw new Error(`${name} has no device open`);
    return page;
  }

  async close() {
    for (const p of this.people.values()) await p.page?.context().close();
    mkdirSync(COVERAGE, { recursive: true });
    writeFileSync(
      new URL(`${crypto.randomUUID()}.json`, COVERAGE),
      JSON.stringify({ routes: [...seen.routes], actions: [...seen.actions] }),
    );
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
