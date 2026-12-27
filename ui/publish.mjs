// Puts the pages on Vercel, and with them the function that opens rooms (room/open.mjs).
// Usage: node ui/publish.mjs <a folder that is linked to the Vercel project>
// The project needs ROOM_KEY, which our own server also has, and ROOM_PICTURE from room/make.mjs.
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const [, , folder] = process.argv;
if (!folder || !existsSync(path.join(folder, ".vercel"))) {
  throw new Error("Name a folder that is linked to the Vercel project");
}
const kept = [".vercel", ".env.local", ".gitignore"];
await Promise.all((await readdir(folder)).filter((name) => !kept.includes(name)).map((name) => rm(path.join(folder, name), { recursive: true })));
await cp(path.join(ROOT, "web"), folder, { recursive: true });
await build({
  entryPoints: [path.join(ROOT, "room/open.mjs")], outfile: path.join(folder, "api/room.mjs"), bundle: true, platform: "node", format: "esm", target: "node22",
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' }, legalComments: "eof", logLevel: "warning",
});
execSync("npx vercel deploy --prod --yes", { cwd: folder, stdio: "inherit" });
