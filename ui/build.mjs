// Builds the replay (ui/), the desk (ui/desk/) and the family's page (ui/check/) into web/. The built files stay in the repository, so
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
  "public-sans.woff2": "@fontsource-variable/public-sans/files/public-sans-latin-wght-normal.woff2",
  "source-code-pro.woff2": "@fontsource-variable/source-code-pro/files/source-code-pro-latin-wght-normal.woff2",
  "noto-sans-devanagari.woff2": "@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-400-normal.woff2",
  "noto-sans-devanagari-bold.woff2": "@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-600-normal.woff2",
};
const LICENCES = { "public-sans.txt": "@fontsource-variable/public-sans", "source-code-pro.txt": "@fontsource-variable/source-code-pro", "noto-sans-devanagari.txt": "@fontsource/noto-sans-devanagari" };

await rm(OUT, { recursive: true, force: true });
await Promise.all(["fonts", "desk", "check"].map((folder) => mkdir(path.join(OUT, folder), { recursive: true })));
await Promise.all([
  ...["index.html", "favicon.svg", "preview.jpg", "vercel.json", "desk/index.html", "check/index.html"].map((file) => cp(path.join(HERE, file), path.join(OUT, file))),
  ...Object.entries(FONTS).map(([name, from]) => cp(path.join(PACKAGES, from), path.join(OUT, "fonts", name))),
  ...Object.entries(LICENCES).map(([name, from]) => cp(path.join(PACKAGES, from, "LICENSE"), path.join(OUT, "fonts", name))),
]);
const work = await context({
  entryPoints: ["app.js", "styles.css", "desk/desk.js", "desk/desk.css", "check/check.js", "check/check.css"].map((file) => path.join(HERE, file)), outbase: HERE, outdir: OUT, bundle: true, splitting: true, format: "esm", target: "es2022",
  minify: true, legalComments: "eof", chunkNames: "chunks/[name]-[hash]", external: ["*.woff2", "*.svg"], logLevel: "info",
});
if (process.argv.includes("--watch")) {
  await work.watch();
} else {
  await work.rebuild();
  await work.dispose();
}
