// Opens a room: a small machine on Vercel with a real Meko server in it, for the visitors of the public
// copy. It starts from a prepared picture, talks to nobody outside, and is thrown away when nobody uses
// it any more. Only our own server may ask for one. It runs as a Vercel function at /api/room.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { Sandbox } from "@vercel/sandbox";

const MINUTE = 60_000;
const OPEN = 12 * MINUTE; // how long a room stays open when nobody asks for more
const LONGEST = 44 * MINUTE; // Vercel's free plan ends every machine after 45
const MOST = 30; // rooms in 24 hours, so a busy day cannot use up the month
const NAME = "meko-room-";

const right = (given) => {
  const [a, b] = [given || "", `Bearer ${process.env.ROOM_KEY}`].map((text) => Buffer.from(text));
  return Boolean(process.env.ROOM_KEY) && a.length === b.length && timingSafeEqual(a, b);
};
const told = (room, more = {}) => Response.json({ name: room.name, seconds: Math.round((room.expiresAt - Date.now()) / 1000), longest: Math.round((room.createdAt.getTime() + LONGEST - Date.now()) / 1000), ...more });

export async function POST(request) {
  if (!right(request.headers.get("authorization"))) {
    return Response.json({ detail: "Only the server of Second Case can open a room" }, { status: 401 });
  }
  const { keep } = await request.json().catch(() => ({}));
  if (keep) {
    const room = await Sandbox.get({ name: String(keep) });
    const wanted = Math.min(Date.now() + OPEN, room.createdAt.getTime() + LONGEST);
    if (room.status === "running" && wanted > room.expiresAt.getTime() + 5000) {
      await room.extendTimeout(wanted - room.expiresAt.getTime());
    }
    return told(await Sandbox.get({ name: room.name }));
  }
  const { sandboxes } = await Sandbox.list({ namePrefix: NAME, sortBy: "name", limit: 50 });
  if (sandboxes.filter((s) => s.createdAt > Date.now() - 24 * 60 * MINUTE).length >= MOST) {
    return Response.json({ detail: "No more rooms today" }, { status: 429 });
  }
  const key = randomBytes(24).toString("base64url");
  const room = await Sandbox.create({
    name: NAME + randomBytes(5).toString("hex"), source: { type: "snapshot", snapshotId: process.env.ROOM_PICTURE }, region: "sin1",
    resources: { vcpus: 1 }, ports: [8080], timeout: OPEN, persistent: false, networkPolicy: "deny-all",
  });
  await room.runCommand({ cmd: "node", args: ["/vercel/door.mjs"], env: { ROOM_DOOR_KEY: key }, detached: true });
  for (const start = Date.now(); Date.now() - start < 25_000;) {
    const ready = await fetch(`${room.domain(8080)}/ready`, { signal: AbortSignal.timeout(3000) }).catch(() => null);
    if (ready?.status === 204) {
      return told(room, { url: `${room.domain(8080)}/mcp`, key });
    }
    await new Promise((done) => setTimeout(done, 150));
  }
  await room.stop();
  return Response.json({ detail: "The room did not open" }, { status: 504 });
}
