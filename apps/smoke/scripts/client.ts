// The api as a client sees it: REST as a device, a seat over the socket, a room with its players. The seed and the
// browser suite's Given steps both use it, so their setup goes through the one mutation path like any client.
import { io } from "socket.io-client";
import { DEVICE_COOKIE, deviceSecret } from "@inconsistable/auth/api";
import type { ActionInput, ActionResult, Codex } from "@inconsistable/core-schema";

export const API = process.env.API_URL ?? `http://localhost:${process.env.PORT ?? 4000}`;

// A made-up IP per device, sent as CF-Connecting-IP: an api started with TRUST_CF=1 (smoke and e2e) then rate limits each
// device apart, as phones at a table on mobile data. Without TRUST_CF the api ignores it.
export function deviceIp(cookie: string) {
  let h = 0;
  for (const c of cookie) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `10.${(h >>> 16) & 255}.${(h >>> 8) & 255}.${h & 255}`;
}

// One REST call as a device; a refusal throws with what the api said.
export async function call({
  method,
  path,
  body,
  cookie,
}: {
  method: string;
  path: string;
  body?: unknown;
  cookie: string;
}) {
  const res = await fetch(`${API}/api${path}`, {
    method,
    // the api refuses a write without Fetch Metadata (core/csrf.ts); this script is the same-origin client it trusts
    headers: {
      "content-type": "application/json",
      "sec-fetch-site": "same-origin",
      "cf-connecting-ip": deviceIp(cookie),
      cookie,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(json)}`);
  return json as Record<string, unknown>;
}

// A person: a device cookie, its user made by its first write, which names it.
export async function person({ secret = deviceSecret(), name }: { secret?: string; name: string }) {
  const cookie = `${DEVICE_COOKIE}=${secret}`;
  await call({ method: "PATCH", path: "/me", body: { name }, cookie });
  return cookie;
}

// A seat at one table over the socket, for the actions only the table takes.
export async function table({ campaignId, cookie }: { campaignId: string; cookie: string }) {
  const socket = io(API, {
    auth: { campaignId },
    extraHeaders: { cookie, "cf-connecting-ip": deviceIp(cookie) },
    transports: ["websocket"],
    reconnection: false,
  });
  // The codex comes in an event of its own, after the first state.
  let codex: Codex | null = null;
  const firstCodex = new Promise<Codex>((resolve) => socket.once("codex", resolve));
  socket.on("codex", (c: Codex) => (codex = c));
  // A room that just changed hands disconnects everyone a moment later: dropped before the first state, connect again.
  const again = () => socket.connect();
  socket.on("disconnect", again);
  const first = await new Promise<unknown>((resolve, reject) => {
    socket.once("state", resolve);
    socket.once("connect_error", reject);
  });
  socket.off("disconnect", again);
  let state = first;
  socket.on("state", (s: unknown) => (state = s));
  const send = async (action: ActionInput) => {
    const result = (await socket.emitWithAck("action", action)) as ActionResult;
    if (!result.ok) throw new Error(`${action.type}: ${JSON.stringify(result)}`);
    return result;
  };
  return { send, state: () => state, codex: async () => codex ?? firstCodex, close: () => socket.close() };
}

// A room owned by `owner`, with players who each accept one room invite with a new character.
export async function room({
  owner,
  name,
  rulesetVersionId,
  players = [],
  setup,
}: {
  owner: string;
  name: string;
  rulesetVersionId?: string;
  players?: { cookie: string; character: string }[];
  setup?: (send: (a: ActionInput) => Promise<ActionResult>) => Promise<void>;
}) {
  const { campaignId } = (await call({
    method: "POST",
    path: "/campaigns",
    body: { name, rulesetVersionId },
    cookie: owner,
  })) as { campaignId: string };
  const gm = await table({ campaignId, cookie: owner });
  if (players.length) {
    const { token } = await gm.send({ type: "invite.create", mode: "room", role: "player" });
    for (const p of players)
      await call({
        method: "POST",
        path: `/invites/${token}/accept`,
        body: { newCharacterName: p.character },
        cookie: p.cookie,
      });
  }
  await setup?.(gm.send);
  gm.close();
  return campaignId;
}
