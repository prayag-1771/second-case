// Builds the board (ui/) and the desk (ui/desk/) into web/. The built files stay in the repository, so
// running Second Case needs only Python. vercel.json is for the public copy: the pages there, and the
// server on Render. Usage: node ui/build.mjs [--watch]
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { context } from "esbuild";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, "../web");
const PACKAGES = path.join(HERE, "../node_modules");
const FONTS = {
  "archivo.woff2": "@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2",
  "kalam-latin.woff2": "@fontsource/kalam/files/kalam-latin-400-normal.woff2",
  "kalam-latin-bold.woff2": "@fontsource/kalam/files/kalam-latin-700-normal.woff2",
  "kalam-devanagari.woff2": "@fontsource/kalam/files/kalam-devanagari-400-normal.woff2",
  "courier-prime.woff2": "@fontsource/courier-prime/files/courier-prime-latin-400-normal.woff2",
  "courier-prime-bold.woff2": "@fontsource/courier-prime/files/courier-prime-latin-700-normal.woff2",
};
const LICENCES = { "archivo.txt": "@fontsource-variable/archivo", "kalam.txt": "@fontsource/kalam", "courier-prime.txt": "@fontsource/courier-prime" };

await rm(OUT, { recursive: true, force: true });
await Promise.all(["fonts", "desk"].map((folder) => mkdir(path.join(OUT, folder), { recursive: true })));
await Promise.all([
  ...["index.html", "favicon.svg", "preview.jpg", "vercel.json", "desk/index.html"].map((file) => cp(path.join(HERE, file), path.join(OUT, file))),
  ...Object.entries(FONTS).map(([name, from]) => cp(path.join(PACKAGES, from), path.join(OUT, "fonts", name))),
  ...Object.entries(LICENCES).map(([name, from]) => cp(path.join(PACKAGES, from, "LICENSE"), path.join(OUT, "fonts", name))),
]);
const work = await context({
  entryPoints: ["app.js", "styles.css", "desk/desk.js", "desk/desk.css"].map((file) => path.join(HERE, file)), outbase: HERE, outdir: OUT, bundle: true, splitting: true, format: "esm", target: "es2022",
  minify: true, legalComments: "eof", chunkNames: "chunks/[name]-[hash]", external: ["*.woff2"], logLevel: "info",
});
if (process.argv.includes("--watch")) {
  await work.watch();
} else {
  await work.rebuild();
  await work.dispose();
}
