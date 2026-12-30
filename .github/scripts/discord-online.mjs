// Keeps the bot shown as online by holding one Discord gateway connection (docs/discord-bot.md). It asks for no intents,
// reads no messages and answers nothing; the pull request messages stay with discord-pr.mjs. No dependencies: Node 22 or
// newer, or Bun.
import { pathToFileURL } from "node:url";

const GATEWAY = "wss://gateway.discord.gg";
// Close codes no retry can fix: bad token, shard, API version or intents.
const FATAL = [4004, 4010, 4011, 4012, 4013, 4014];
// Close codes that end the session, so the next connection identifies again.
const NEW_SESSION = [4007, 4009];
// Discord resets the token of a bot that identifies more than 1000 times in a day. Two minutes between tries stays
// under that however long a fault lasts, and only a connection that held for a while starts the count over.
const MAX_WAIT = 120_000;
const STABLE = 300_000;
const HANDSHAKE = 30_000;

const real = { setTimeout: (run, ms) => setTimeout(run, ms), clearTimeout: (timer) => clearTimeout(timer) };

/** Connects and reconnects until the returned function is called or Discord refuses the bot (`onFatal`). */
export function stayOnline({
  token,
  url = GATEWAY,
  WebSocket: Socket = globalThis.WebSocket,
  clock = real,
  random = Math.random,
  log = console.log,
  onFatal,
}) {
  let socket, session, seq, retry, beat, handshake, stable;
  let attempts = 0;
  let ready = false;

  function quiet() {
    for (const timer of [retry, beat, handshake, stable]) clock.clearTimeout(timer);
    if (socket) socket.onmessage = socket.onclose = null;
  }

  // Leaves the current connection without waiting for it: a dead one may take minutes to say it closed.
  function again(why, atLeast = 0) {
    quiet();
    // A connection that ends before it is ready may mean a bad resume address or session: start afresh.
    if (!ready) session = seq = undefined;
    // Not 1000 or 1001, which would end the session on Discord's side.
    socket.close(4000);
    const backoff = Math.min(1000 * 2 ** attempts++, MAX_WAIT) * (0.75 + random() / 4);
    const wait = Math.round(Math.max(backoff, atLeast));
    log(`${why}; connecting again in ${Math.ceil(wait / 1000)} s`);
    retry = clock.setTimeout(connect, wait);
  }

  function connect() {
    ready = false;
    let acknowledged = true;
    socket = new Socket(`${session?.url ?? url}/?v=10&encoding=json`);
    const send = (op, d) => socket.send(JSON.stringify({ op, d }));
    const heartbeat = () => send(1, seq ?? null);
    const every = (interval, wait) => {
      beat = clock.setTimeout(() => {
        if (!acknowledged) return again("No heartbeat reply");
        acknowledged = false;
        heartbeat();
        every(interval, interval);
      }, wait);
    };
    handshake = clock.setTimeout(() => again("Discord did not finish connecting"), HANDSHAKE);
    socket.onmessage = (event) => {
      let message;
      try {
        message = { ...JSON.parse(event.data) };
      } catch {
        // Dealt with below. The text is not logged: a parse error would quote it.
      }
      if (message?.op === undefined) return again("Unreadable message from Discord");
      const { op, d, s, t } = message;
      if (s != null) seq = s;
      if (op === 10) {
        every(d.heartbeat_interval, d.heartbeat_interval * random());
        if (session) send(6, { token, session_id: session.id, seq });
        else
          send(2, {
            token,
            intents: 0,
            properties: { os: process.platform, browser: "skar", device: "skar" },
            presence: { status: "online", since: null, activities: [], afk: false },
          });
      } else if (op === 11) acknowledged = true;
      else if (op === 1) heartbeat();
      else if (op === 7) again("Discord asked for a new connection");
      else if (op === 9) {
        if (!d) session = seq = undefined;
        // Discord asks for 1 to 5 seconds here.
        again("Discord ended the session", 1000 + random() * 4000);
      } else if (t === "READY" || t === "RESUMED") {
        if (t === "READY") session = { id: d.session_id, url: d.resume_gateway_url };
        ready = true;
        clock.clearTimeout(handshake);
        stable = clock.setTimeout(() => (attempts = 0), STABLE);
        log("Online");
      }
    };
    // A failed connection also closes, so the close alone is handled.
    socket.onerror = () => {};
    socket.onclose = ({ code }) => {
      if (FATAL.includes(code)) {
        quiet();
        return onFatal(code);
      }
      if (NEW_SESSION.includes(code)) session = seq = undefined;
      again(`Connection closed (${code})`);
    };
  }

  connect();
  return () => {
    quiet();
    socket.close(1000);
  };
}

function main() {
  const fail = (message) => {
    console.error(message);
    process.exitCode = 1;
  };
  // A pasted secret often carries a line break or a space at its end.
  const token = (process.env.DISCORD_BOT_TOKEN ?? "").trim();
  if (!token) return fail("DISCORD_BOT_TOKEN is not set");
  if (!/^[\w.-]+$/.test(token)) return fail("DISCORD_BOT_TOKEN is not a valid bot token");
  if (!globalThis.WebSocket) return fail("This needs Node 22 or newer, or Bun");
  const stop = stayOnline({
    token,
    url: process.env.DISCORD_GATEWAY_URL || GATEWAY,
    onFatal: (code) => fail(`Discord refused the bot (close code ${code}); not trying again`),
  });
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => {
      stop();
      // Time for the close to reach Discord, so the bot shows offline at once.
      setTimeout(() => process.exit(0), 1000);
    });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
