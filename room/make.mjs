// Builds the picture (snapshot) that every room starts from: Meko installed, the five datapacks made,
// the guide known. Needs a linked Vercel project and its VERCEL_OIDC_TOKEN (`vercel env pull`).
// Usage: node --env-file=<folder>/.env.local room/make.mjs
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Sandbox } from "@vercel/sandbox";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MEKO = "1.20261215.0";
const read = (file) => readFileSync(path.join(ROOT, file));
const code = ["second_case", "data", "room"].flatMap((folder) => readdirSync(path.join(ROOT, folder)).filter((f) => /\.(py|md)$|^district\.json$/.test(f)).map((f) => `${folder}/${f}`));

const room = await Sandbox.create({ region: "sin1", resources: { vcpus: 2 }, timeout: 10 * 60_000, persistent: false });
const run = async (line) => {
  const done = await room.runCommand("bash", ["-c", `set -e -o pipefail; ${line}`]);
  console.log((await done.output("both")).trim().split("\n").slice(-4).join("\n"));
  if (done.exitCode) {
    await room.stop();
    throw new Error(`Failed: ${line}`);
  }
};
await room.writeFiles([{ path: "/vercel/door.mjs", content: read("room/door.mjs") }, ...code.map((file) => ({ path: `/vercel/setup/${file}`, content: read(file) }))]);
await run(`curl -fsSL https://mekodata.ai/install.sh | sh -s -- --version ${MEKO} --no-service --non-interactive`);
await run("/vercel/.local/bin/meko start --data-dir /vercel/meko-data");
await run("python3 -m venv /tmp/v && /tmp/v/bin/pip install -q httpx && /tmp/v/bin/python /vercel/setup/room/prepare.py");
// The picture holds Meko at rest, and no web page: only its MCP address is used.
await run("/vercel/.local/bin/meko ui stop --data-dir /vercel/meko-data || true; /vercel/.local/bin/meko stop --data-dir /vercel/meko-data; rm -rf /vercel/setup /tmp/v; ls /vercel/meko-data; du -sh /vercel");
const { snapshotId } = await room.snapshot({ expiration: 0 });
console.log(`ROOM_PICTURE=${snapshotId}`);
