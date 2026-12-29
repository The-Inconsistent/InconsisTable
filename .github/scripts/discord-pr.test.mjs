// Runs the script as the workflow does, against a local stand-in for GitHub and Discord. `bun run test` or
// `node --test .github/scripts/discord-pr.test.mjs`.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./discord-pr.mjs", import.meta.url));
const BOT = "999";
const URL_480 = "https://github.com/acme/app/pull/480";

let server, base, pulls, reviews, permissions, messages, writes, rateLimits, fail, noHistory, lastId;

const pull = (over = {}) => ({
  number: 480,
  title: "Fix lost injury taps",
  state: "open",
  draft: false,
  merged_at: null,
  html_url: URL_480,
  user: { login: "farin" },
  head: { sha: "abc", ref: "fix/taps" },
  updated_at: "2026-01-01T00:00:00Z",
  ...over,
});
const review = (login, state) => ({ user: { login }, state });

before(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const url = new URL(req.url, "http://x");
      const p = url.pathname;
      const send = (status, json) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(json));
      };
      let m;
      if (p === "/gh/repos/acme/app/pulls") {
        assert.equal(url.searchParams.get("head"), "acme:fix/taps");
        return send(200, pulls);
      }
      if (/^\/gh\/repos\/acme\/app\/pulls\/\d+\/reviews$/.test(p)) return send(200, reviews);
      if ((m = p.match(/^\/gh\/repos\/acme\/app\/collaborators\/([^/]+)\/permission$/)))
        return send(200, { permission: permissions[m[1]] ?? "read" });
      if (p.startsWith("/discord/")) {
        if (req.headers.authorization !== "Bot s3cret") return send(401, { message: "401: Unauthorized" });
        if (fail) return send(403, { message: "Missing Permissions", code: 50013 });
        if (rateLimits-- > 0) return send(429, { retry_after: 0.01 });
      }
      if (p === "/discord/users/@me") return send(200, { id: BOT });
      if (p === "/discord/channels/42") return send(200, { last_message_id: messages.at(-1)?.id ?? lastId });
      if (p === "/discord/channels/42/messages" && req.method === "GET") {
        if (noHistory) return send(200, []);
        const before = url.searchParams.get("before");
        const newest = [...messages].reverse();
        const from = before ? newest.findIndex((x) => x.id === before) + 1 : 0;
        return send(200, newest.slice(from, from + Number(url.searchParams.get("limit"))));
      }
      if (p === "/discord/channels/42/messages" && req.method === "POST") {
        const msg = { id: String(messages.length + 1), author: { id: BOT }, ...JSON.parse(body) };
        messages.push(msg);
        writes.push(["post", msg]);
        return send(200, msg);
      }
      if ((m = p.match(/^\/discord\/channels\/42\/messages\/(\d+)$/)) && req.method === "PATCH") {
        const msg = messages.find((x) => x.id === m[1]);
        Object.assign(msg, JSON.parse(body));
        writes.push(["edit", msg]);
        return send(200, msg);
      }
      send(404, { message: "Not Found" });
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => {
  pulls = [pull()];
  reviews = [];
  permissions = { win: "write", jun: "admin" };
  messages = [];
  writes = [];
  rateLimits = 0;
  fail = false;
  noHistory = false;
  lastId = null;
});

function run(env = {}) {
  return new Promise((resolve) => {
    const full = {
      PATH: process.env.PATH,
      GITHUB_API_URL: `${base}/gh`,
      DISCORD_API_URL: `${base}/discord`,
      GITHUB_REPOSITORY: "acme/app",
      GITHUB_TOKEN: "gh-token",
      DISCORD_BOT_TOKEN: "s3cret",
      DISCORD_CHANNEL_ID: "42",
      DISCORD_TAG: "user:111 role:222",
      TRIGGER_EVENT: "pull_request",
      HEAD_OWNER: "acme",
      HEAD_BRANCH: "fix/taps",
      HEAD_SHA: "abc",
      ...env,
    };
    execFile("node", [script], { env: full }, (error, stdout, stderr) =>
      resolve({ code: error ? error.code : 0, out: stdout + stderr }),
    );
  });
}
const ok = async (env) => {
  const r = await run(env);
  assert.equal(r.code, 0, r.out);
  return r;
};
const kinds = () => writes.map((w) => w[0]);

test("a ready pull request is posted once, tagging only the configured reviewers", async () => {
  await ok();
  await ok();
  assert.deepEqual(kinds(), ["post"]);
  const [msg] = messages;
  assert.match(msg.content, /Ready for review/);
  assert.match(msg.content, /Fix lost injury taps/);
  assert.ok(msg.content.split("\n").includes(URL_480));
  assert.ok(msg.content.includes("<@111> <@&222>"));
  assert.deepEqual(msg.allowed_mentions, { parse: [], users: ["111"], roles: ["222"] });
  assert.equal(msg.flags, 4);
});

test("a draft is never posted", async () => {
  pulls = [pull({ draft: true })];
  await ok();
  assert.deepEqual(writes, []);
});

test("a review, a close or a merge never starts a post", async () => {
  await ok({ TRIGGER_EVENT: "pull_request_review" });
  pulls = [pull({ state: "closed", merged_at: "2026-01-02T00:00:00Z" })];
  await ok();
  assert.deepEqual(writes, []);
});

test("approval and merge update the same message", async () => {
  await ok();
  reviews = [review("win", "APPROVED"), review("jun", "COMMENTED")];
  await ok({ TRIGGER_EVENT: "pull_request_review" });
  assert.match(messages[0].content, /Approved by win\n/);
  assert.deepEqual(messages[0].allowed_mentions.parse, []);
  pulls = [pull({ state: "closed", merged_at: "2026-01-02T00:00:00Z" })];
  await ok();
  assert.match(messages[0].content, /Merged/);
  assert.deepEqual(kinds(), ["post", "edit", "edit"]);
});

test("the message follows changes requested, a dismissal, back to draft, ready again and closed", async () => {
  await ok();
  reviews = [review("win", "APPROVED"), review("jun", "CHANGES_REQUESTED")];
  await ok({ TRIGGER_EVENT: "pull_request_review" });
  assert.match(messages[0].content, /Changes requested by jun/);
  reviews = [review("win", "APPROVED"), review("win", "DISMISSED")];
  await ok({ TRIGGER_EVENT: "pull_request_review" });
  assert.match(messages[0].content, /Ready for review/);
  reviews = [];
  pulls = [pull({ draft: true })];
  await ok();
  assert.match(messages[0].content, /Back to draft/);
  pulls = [pull()];
  await ok();
  assert.match(messages[0].content, /Ready for review/);
  pulls = [pull({ state: "closed" })];
  await ok();
  assert.match(messages[0].content, /Closed without merging/);
  assert.equal(messages.length, 1);
});

test("an approval from someone without write access does not count", async () => {
  await ok();
  reviews = [review("stranger", "APPROVED")];
  await ok({ TRIGGER_EVENT: "pull_request_review" });
  assert.deepEqual(kinds(), ["post"]);
});

test("a title cannot ping, format, link or add lines", async () => {
  const title =
    "@everyone <@123> [click](https://evil.example) **x** discord.gg/abc $(rm -rf /) `id`\n" + URL_480 + "0";
  pulls = [pull({ title })];
  await ok();
  const { content, allowed_mentions } = messages[0];
  assert.deepEqual(allowed_mentions, { parse: [], users: ["111"], roles: ["222"] });
  assert.equal(content.split("\n").length, 4);
  for (const bad of ["@everyone", "<@123>", "](", "://evil", "**x**", "discord.gg", "`id`"])
    assert.ok(!content.includes(bad), bad);
});

test("a very long title is cut", async () => {
  pulls = [pull({ title: "*".repeat(5000) })];
  await ok();
  assert.ok(messages[0].content.length < 1000);
});

test("only the bot's own message for exactly this pull request is edited", async () => {
  messages = [
    { id: "1", author: { id: "someone" }, content: `look\n${URL_480}` },
    { id: "2", author: { id: BOT }, content: `other\n${URL_480}0` },
  ];
  await ok();
  assert.deepEqual(kinds(), ["post"]);
});

test("the message is found beyond the first page of the channel", async () => {
  await ok();
  for (let i = 0; i < 150; i++) messages.push({ id: `${1000 + i}`, author: { id: "someone" }, content: "chat" });
  await ok();
  assert.deepEqual(kinds(), ["post"]);
});

test("without the token or the channel it does nothing and passes", async () => {
  for (const env of [{ DISCORD_BOT_TOKEN: "" }, { DISCORD_CHANNEL_ID: "" }]) {
    const r = await ok(env);
    assert.match(r.out, /not set up/);
  }
  assert.deepEqual(writes, []);
});

test("a reviewer is not tagged on their own pull request", async () => {
  await ok({ DISCORD_TAG: "user:111:Farin user:333:win role:222" });
  assert.ok(messages[0].content.endsWith("<@333> <@&222>"));
  assert.deepEqual(messages[0].allowed_mentions.users, ["333"]);
});

test("a tag that is not a user or role id is dropped", async () => {
  const r = await ok({ DISCORD_TAG: "@everyone user:abc role:222" });
  assert.match(r.out, /::warning::/);
  assert.ok(!messages[0].content.includes("@everyone"));
  assert.deepEqual(messages[0].allowed_mentions, { parse: [], users: [], roles: ["222"] });
});

test("a rate limit is waited out", async () => {
  rateLimits = 2;
  await ok();
  assert.deepEqual(kinds(), ["post"]);
});

test("a refusal from Discord fails the run without printing the token", async () => {
  fail = true;
  const r = await run();
  assert.equal(r.code, 1);
  assert.match(r.out, /403.*Missing Permissions/);
  assert.ok(!r.out.includes("s3cret"));
});

test("a malformed token or channel is refused without being printed", async () => {
  for (const env of [
    { DISCORD_BOT_TOKEN: "part1\npart2" },
    { DISCORD_BOT_TOKEN: "part1 part2" },
    { DISCORD_BOT_TOKEN: "part1\u{1F600}part2" },
    { DISCORD_CHANNEL_ID: "part1/part2" },
  ]) {
    const r = await run(env);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /is not a valid/);
    assert.ok(!/part[12]/.test(r.out), r.out);
  }
  assert.deepEqual(writes, []);
});

test("a token pasted with a trailing line break still works", async () => {
  await ok({ DISCORD_BOT_TOKEN: "s3cret\n", DISCORD_CHANNEL_ID: " 42\n" });
  assert.deepEqual(kinds(), ["post"]);
});

test("a bot that cannot read the history fails without posting, however often it runs", async () => {
  messages = [{ id: "1", author: { id: "someone" }, content: "chat" }];
  noHistory = true;
  for (let i = 0; i < 2; i++) {
    const r = await run();
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /Read Message History/);
  }
  assert.deepEqual(writes, []);
});

test("in a never used channel it posts at most once without the history permission", async () => {
  noHistory = true;
  await ok();
  for (let i = 0; i < 2; i++) assert.equal((await run()).code, 1);
  assert.deepEqual(kinds(), ["post"]);
});

test("an emptied channel says how to go on, and one message is enough", async () => {
  lastId = "77";
  const r = await run();
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /send a message/);
  assert.deepEqual(writes, []);
  messages = [{ id: "78", author: { id: "someone" }, content: "hi" }];
  await ok();
  assert.deepEqual(kinds(), ["post"]);
});
