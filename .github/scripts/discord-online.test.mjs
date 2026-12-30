// The gateway side of Skar against a stand-in socket and clock. `bun run test` or
// `node --test .github/scripts/discord-online.test.mjs`.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { stayOnline } from "./discord-online.mjs";

const script = fileURLToPath(new URL("./discord-online.mjs", import.meta.url));
const TOKEN = "s3cret.token";

let now, timers, sockets, logs, fatals, stop;

const clock = {
  setTimeout: (run, ms) => {
    const timer = { run, at: now + ms };
    timers.add(timer);
    return timer;
  },
  clearTimeout: (timer) => timers.delete(timer),
};
function tick(ms) {
  const end = now + ms;
  for (;;) {
    const [next] = [...timers].filter((t) => t.at <= end).sort((a, b) => a.at - b.at);
    if (!next) break;
    timers.delete(next);
    now = next.at;
    next.run();
  }
  now = end;
}

class Socket {
  sent = [];
  closedWith;
  constructor(url) {
    this.url = url;
    sockets.push(this);
  }
  send(text) {
    this.sent.push(JSON.parse(text));
  }
  close(code) {
    this.closedWith = code;
  }
  get(op) {
    return this.sent.filter((m) => m.op === op);
  }
  // What Discord does.
  say(op, d, extra) {
    this.onmessage?.({ data: JSON.stringify({ op, d, ...extra }) });
  }
  hello() {
    this.say(10, { heartbeat_interval: 40_000 });
  }
  ready() {
    this.say(0, { session_id: "sess", resume_gateway_url: "wss://resume.example" }, { t: "READY", s: 1 });
  }
  drop(code = 1006) {
    this.onclose?.({ code });
  }
}
const last = () => sockets.at(-1);

beforeEach(() => {
  [now, timers, sockets, logs, fatals] = [0, new Set(), [], [], []];
  stop = stayOnline({
    token: TOKEN,
    WebSocket: Socket,
    clock,
    random: () => 0.5,
    log: (line) => logs.push(line),
    onFatal: (code) => fatals.push(code),
  });
});

function online() {
  last().hello();
  last().ready();
}

test("identifies as online, with no intents", () => {
  assert.equal(last().url, "wss://gateway.discord.gg/?v=10&encoding=json");
  last().hello();
  const [identify] = last().get(2);
  assert.equal(identify.d.token, TOKEN);
  assert.equal(identify.d.intents, 0);
  assert.equal(identify.d.presence.status, "online");
});

test("beats at the given pace with the last sequence number, and when asked", () => {
  online();
  tick(19_999);
  assert.equal(last().get(1).length, 0);
  tick(1);
  assert.deepEqual(last().get(1), [{ op: 1, d: 1 }]);
  last().say(11);
  tick(40_000);
  assert.equal(last().get(1).length, 2);
  last().say(1);
  assert.equal(last().get(1).length, 3);
  assert.equal(sockets.length, 1);
});

test("drops a connection that stops acknowledging, and resumes", () => {
  online();
  const dead = last();
  tick(60_000);
  assert.equal(dead.closedWith, 4000);
  tick(2_000);
  assert.equal(sockets.length, 2);
  assert.equal(last().url, "wss://resume.example/?v=10&encoding=json");
  last().hello();
  assert.deepEqual(last().get(6)[0].d, { token: TOKEN, session_id: "sess", seq: 1 });
  assert.equal(last().get(2).length, 0);
});

for (const [name, cut] of [
  ["the socket closes", (s) => s.drop()],
  ["Discord asks to reconnect", (s) => s.say(7)],
  ["the session is invalid but resumable", (s) => s.say(9, true)],
])
  test(`resumes when ${name}`, () => {
    online();
    cut(last());
    tick(5_000);
    last().hello();
    assert.equal(last().get(6).length, 1);
  });

for (const [name, cut] of [
  ["the session is invalid", (s) => s.say(9, false)],
  ["the sequence is invalid (4007)", (s) => s.drop(4007)],
  ["the session timed out (4009)", (s) => s.drop(4009)],
])
  test(`identifies again when ${name}`, () => {
    online();
    cut(last());
    tick(5_000);
    assert.equal(last().url, "wss://gateway.discord.gg/?v=10&encoding=json");
    last().hello();
    assert.equal(last().get(2).length, 1);
  });

test("goes back to the main address when the resume address cannot be reached", () => {
  online();
  last().drop();
  tick(5_000);
  last().drop();
  tick(5_000);
  assert.equal(last().url, "wss://gateway.discord.gg/?v=10&encoding=json");
});

for (const [name, attempt] of [
  ["never answers", () => {}],
  [
    "greets but never resumes",
    (s) => {
      s.hello();
      s.say(11);
    },
  ],
  [
    "closes before it resumes",
    (s) => {
      s.hello();
      s.drop();
    },
  ],
])
  test(`identifies on the main address when the resume address ${name}`, () => {
    online();
    last().drop();
    tick(1_000);
    assert.equal(last().url, "wss://resume.example/?v=10&encoding=json");
    attempt(last());
    while (sockets.length === 2) tick(100);
    assert.equal(last().url, "wss://gateway.discord.gg/?v=10&encoding=json");
    last().hello();
    assert.equal(last().get(2).length, 1);
    assert.equal(last().get(6).length, 0);
  });

test("waits 1 to 5 seconds after an invalid session", () => {
  online();
  last().say(9, false);
  tick(2_999);
  assert.equal(sockets.length, 1);
  tick(1);
  assert.equal(sockets.length, 2);
});

for (const data of ["<html>", "null"])
  test(`reconnects on a message it cannot read: ${data}`, () => {
    online();
    last().onmessage({ data });
    tick(1_000);
    assert.equal(sockets.length, 2);
    assert.ok(!logs.join("\n").includes(data));
  });

test("retries a connection that never becomes ready", () => {
  last().hello();
  last().say(11);
  const stuck = last();
  tick(30_000);
  assert.equal(stuck.closedWith, 4000);
  tick(2_000);
  assert.equal(sockets.length, 2);
});

test("waits longer after each failure, up to two minutes, and starts over once stable", () => {
  const waitForNext = () => {
    const from = [now, sockets.length];
    while (sockets.length === from[1]) tick(1);
    return now - from[0];
  };
  const waits = [];
  for (let i = 0; i < 9; i++) {
    last().drop();
    waits.push(waitForNext());
  }
  assert.deepEqual(waits.slice(0, 4), [875, 1_750, 3_500, 7_000]);
  assert.equal(waits.at(-1), 105_000);
  online();
  for (let i = 0; i < 8; i++) {
    tick(40_000);
    last().say(11);
  }
  last().drop();
  assert.equal(waitForNext(), 875);
});

for (const code of [4004, 4010, 4011, 4012, 4013, 4014])
  test(`gives up on close code ${code}`, () => {
    online();
    last().drop(code);
    tick(600_000);
    assert.deepEqual(fatals, [code]);
    assert.equal(sockets.length, 1);
  });

test("stopping closes normally and stays stopped", () => {
  online();
  stop();
  assert.equal(last().closedWith, 1000);
  tick(600_000);
  assert.equal(sockets.length, 1);
  assert.equal(timers.size, 0);
});

test("never logs the token", () => {
  online();
  last().drop();
  tick(5_000);
  last().hello();
  last().drop(4004);
  assert.ok(logs.length > 0);
  assert.ok(!logs.join("\n").includes(TOKEN));
});

const run = (token) =>
  new Promise((resolve) => {
    // Never the real gateway, and never a hang: a script that wrongly keeps running is killed and fails the test.
    const env = { ...process.env, DISCORD_BOT_TOKEN: token, DISCORD_GATEWAY_URL: "ws://127.0.0.1:1" };
    execFile(process.execPath, [script], { env, timeout: 3_000 }, (error, out, err) =>
      resolve({ code: error ? error.code : 0, output: out + err }),
    );
  });

test("exits at once without a usable token, and does not print it", async () => {
  const none = await run("");
  assert.equal(none.code, 1);
  assert.match(none.output, /DISCORD_BOT_TOKEN is not set/);
  const bad = await run("two words");
  assert.equal(bad.code, 1);
  assert.ok(!bad.output.includes("two words"));
});

test("keeps retrying as a process, and exits cleanly on SIGTERM", { skip: process.platform === "win32" }, async () => {
  const child = spawn(process.execPath, [script], {
    // With the line break a pasted secret often carries.
    env: { ...process.env, DISCORD_BOT_TOKEN: `${TOKEN}\n`, DISCORD_GATEWAY_URL: "ws://127.0.0.1:1" },
  });
  let output = "";
  child.stdout.on("data", (c) => (output += c));
  child.stderr.on("data", (c) => (output += c));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(child.exitCode, null);
  const exit = new Promise((resolve) => child.on("exit", resolve));
  child.kill("SIGTERM");
  assert.equal(await exit, 0);
  assert.ok(!output.includes(TOKEN));
});
