// One Discord message per pull request, kept true to the pull request (.github/workflows/discord-pr.yml, docs/discord-bot.md).
// The triggering event says only which branch to look at: everything shown is read back from GitHub, so a late, repeated
// or forged event can do no more than refresh the message. Nothing is stored; the message is found again in the channel
// by the pull request's URL on a line of its own. No dependencies, so a copy of these files works in any repository.

const env = process.env;
const DISCORD = env.DISCORD_API_URL || "https://discord.com/api/v10";
const SUPPRESS_EMBEDS = 4;
// ponytail: looks back 500 messages, so in a busier channel an old pull request's message is not found (and a second
// one is posted if it becomes ready again); keep the message id on the pull request if that happens.
const PAGES = 5;

async function call(url, headers, method = "GET", body) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, {
      method,
      headers: { ...headers, ...(body && { "content-type": "application/json" }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) return json;
    if (res.status === 429 && attempt < 4) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(json.retry_after ?? 1, 30) * 1000));
      continue;
    }
    // The URL carries no secret: both tokens travel in headers.
    throw new Error(`${method} ${new URL(url).pathname}: ${res.status} ${json.message ?? ""}`);
  }
}

const github = (path) =>
  call(`${env.GITHUB_API_URL || "https://api.github.com"}/repos/${env.GITHUB_REPOSITORY}${path}`, {
    authorization: `Bearer ${env.GITHUB_TOKEN}`,
    accept: "application/vnd.github+json",
  });
const discord = (path, method, body) =>
  call(
    DISCORD + path,
    { authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, "user-agent": "DiscordBot (https://github.com, 1.0)" },
    method,
    body,
  );

// Text written by whoever opened the pull request, made inert: one line, no markdown, mention, link or invite.
function plain(text) {
  return Array.from(String(text).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " "))
    .slice(0, 200)
    .join("")
    .replace(/[\\*_~`|>[\]()<#:-]/g, "\\$&")
    .replace(/@/g, "@\u200b")
    .replace(/\/\//g, "/\u200b/")
    .replace(/discord(?=\.)/gi, "discord\u200b");
}

// DISCORD_TAG: user:<id> or role:<id>. user:<id>:<GitHub login> is not tagged on that person's own pull request.
function tags(author) {
  const users = [];
  const roles = [];
  for (const entry of (env.DISCORD_TAG ?? "").split(/[\s,]+/).filter(Boolean)) {
    const match = entry.match(/^(?:user:(\d+)(?::([\w-]+))?|role:(\d+))$/);
    if (!match) console.log("::warning::DISCORD_TAG has an entry that is not user:<id> or role:<id>; it was left out");
    else if (match[3]) roles.push(match[3]);
    else if (match[2]?.toLowerCase() !== author.toLowerCase()) users.push(match[1]);
  }
  return { users, roles };
}

// The latest verdict of each reviewer who may merge. Anyone can approve on a public repository.
async function verdicts(number) {
  const latest = new Map();
  for (let page = 1; ; page++) {
    const batch = await github(`/pulls/${number}/reviews?per_page=100&page=${page}`);
    for (const { user, state } of batch)
      if (user && ["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(state)) latest.set(user.login, state);
    if (batch.length < 100) break;
  }
  const approved = [];
  const changes = [];
  for (const [login, state] of latest) {
    if (state === "DISMISSED") continue;
    const { permission } = await github(`/collaborators/${encodeURIComponent(login)}/permission`);
    if (permission === "admin" || permission === "write") (state === "APPROVED" ? approved : changes).push(login);
  }
  return { approved, changes };
}

async function status(pr) {
  if (pr.merged_at) return "🟣 Merged";
  if (pr.state === "closed") return "⚫ Closed without merging";
  if (pr.draft) return "📝 Back to draft, no review needed yet";
  const { approved, changes } = await verdicts(pr.number);
  if (changes.length) return `🟠 Changes requested by ${changes.map(plain).join(", ")}`;
  if (approved.length) return `✅ Approved by ${approved.map(plain).join(", ")}`;
  return "👀 Ready for review";
}

async function find(url) {
  const me = await discord("/users/@me");
  let before = "";
  for (let page = 0; page < PAGES; page++) {
    const batch = await discord(`/channels/${env.DISCORD_CHANNEL_ID}/messages?limit=100${before}`);
    // Without Read Message History Discord lists nothing and says nothing, and posting would repeat on every event.
    // The channel still names its last message. That message may be deleted, so an emptied channel stops here too.
    if (!page && !batch.length && (await discord(`/channels/${env.DISCORD_CHANNEL_ID}`)).last_message_id)
      throw new Error(
        "The channel lists no messages: give the bot Read Message History, or send a message in it if it was emptied",
      );
    const found = batch.find((m) => m.author.id === me.id && m.content.split("\n").includes(url));
    if (found || batch.length < 100) return found;
    before = `&before=${batch.at(-1).id}`;
  }
}

async function sync(pr) {
  const message = await find(pr.html_url);
  // Only a pull request event starts a message: a review of an old pull request announces nothing.
  if (!message && (env.TRIGGER_EVENT !== "pull_request" || pr.state !== "open" || pr.draft)) return;

  const { users, roles } = tags(pr.user.login);
  const content = [
    await status(pr),
    `**${plain(pr.title)}** (${plain(env.GITHUB_REPOSITORY.split("/")[1])} \\#${pr.number}) by ${plain(pr.user.login)}`,
    pr.html_url,
    [...users.map((id) => `<@${id}>`), ...roles.map((id) => `<@&${id}>`)].join(" "),
  ]
    .filter(Boolean)
    .join("\n");
  if (message?.content === content) return;

  // Sent with every write: left out, Discord would act on any mention in the text.
  const body = { content, allowed_mentions: { parse: [], users, roles }, flags: SUPPRESS_EMBEDS };
  const channel = `/channels/${env.DISCORD_CHANNEL_ID}/messages`;
  if (message) await discord(`${channel}/${message.id}`, "PATCH", body);
  else await discord(channel, "POST", body);
  console.log(`${message ? "Updated" : "Posted"} the message for #${pr.number}`);
}

async function main() {
  // A pasted secret often carries a line break or a space at its end.
  for (const key of ["DISCORD_BOT_TOKEN", "DISCORD_CHANNEL_ID"]) env[key] = (env[key] ?? "").trim();
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_CHANNEL_ID) {
    console.log("::notice::Discord is not set up (DISCORD_BOT_TOKEN, DISCORD_CHANNEL_ID); nothing was posted");
    return;
  }
  // Checked here, not by fetch: its error for a bad header prints the value, and these logs can be public.
  if (!/^[\w.-]+$/.test(env.DISCORD_BOT_TOKEN)) throw new Error("DISCORD_BOT_TOKEN is not a valid bot token");
  if (!/^\d+$/.test(env.DISCORD_CHANNEL_ID)) throw new Error("DISCORD_CHANNEL_ID is not a valid channel ID");
  const head = encodeURIComponent(`${env.HEAD_OWNER}:${env.HEAD_BRANCH}`);
  const all = await github(`/pulls?state=all&head=${head}&sort=updated&direction=desc&per_page=100`);
  // The pull requests at this commit; after a newer push, the open ones of the branch.
  const exact = all.filter((pr) => pr.head.sha === env.HEAD_SHA);
  for (const pr of exact.length ? exact : all.filter((pr) => pr.state === "open")) await sync(pr);
}

main().catch((error) => {
  console.error(`::error::${error.message}`);
  process.exitCode = 1;
});
