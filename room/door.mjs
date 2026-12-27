// Runs inside a room: starts Meko, waits until its search answers, then opens the only door to it.
// The door passes on MCP calls that carry this room's key. Nothing else of Meko can be reached.
import { spawnSync } from "node:child_process";
import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";

const DATA = "/vercel/meko-data";
const MCP = { host: "127.0.0.1", port: 7777, path: "/mcp" };
const roomKey = Buffer.from(`Bearer ${process.env.ROOM_DOOR_KEY}`);
if (!process.env.ROOM_DOOR_KEY) {
  throw new Error("A room needs a key of its own");
}

spawnSync("/vercel/.local/bin/meko", ["start", "--data-dir", DATA], { stdio: "inherit" });
const mekoKey = `Bearer ${readFileSync(`${DATA}/client.token`, "utf8").trim()}`;

/** One question to Meko, to see whether it is ready. */
let session;
async function ask(method, params) {
  const reply = await fetch("http://127.0.0.1:7777/mcp", {
    method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    headers: { authorization: mekoKey, "content-type": "application/json", accept: "application/json, text/event-stream", ...(session && { "mcp-session-id": session }) },
  });
  session = reply.headers.get("mcp-session-id") || session;
  const text = await reply.text();
  const { result } = JSON.parse(text.split("\n").find((line) => line.startsWith("data:"))?.slice(5) || text);
  if (!result || result.isError) {
    throw new Error(text.slice(0, 200));
  }
  return result;
}
const { pack, conversation } = JSON.parse(readFileSync("/vercel/room.json", "utf8"));
for (let tries = 0; ; tries += 1) {
  try {
    await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "room", version: "1" } });
    await ask("tools/call", { name: "context_search", arguments: { query: "almost no urine after a syrup", datapack_id: pack, agent_id: "watcher", conversation_id: conversation, limit: 1 } });
    break;
  } catch (error) {
    if (tries === 200) {
      throw error;
    }
    await new Promise((done) => setTimeout(done, 100));
  }
}

const right = (given = "") => { const g = Buffer.from(given); return g.length === roomKey.length && timingSafeEqual(g, roomKey); };
http.createServer((question, reply) => {
  if (question.url === "/ready") {
    reply.writeHead(204).end();
  } else if (question.url !== "/mcp") {
    reply.writeHead(404).end();
  } else if (!right(question.headers.authorization)) {
    reply.writeHead(401).end();
  } else {
    const on = http.request({ ...MCP, method: question.method, headers: { ...question.headers, host: "127.0.0.1:7777", authorization: mekoKey } }, (from) => {
      reply.writeHead(from.statusCode, from.headers);
      from.pipe(reply);
    });
    on.on("error", () => (reply.headersSent ? reply.destroy() : reply.writeHead(502).end()));
    question.pipe(on);
  }
}).listen(8080);
