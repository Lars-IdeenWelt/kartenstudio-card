import { build } from "esbuild";
import * as mdi from "@mdi/js";
import { readFileSync, writeFileSync } from "node:fs";
const names = Object.keys(mdi).map((k) => k.slice(3).replace(/([a-z])([A-Z0-9])/g, "$1-$2").replace(/([A-Z])([A-Z][a-z])/g, "$1-$2").replace(/([0-9])([A-Z])/g, "$1-$2").toLowerCase());
writeFileSync("src/icons.txt", names.join(","));
const { version } = JSON.parse(readFileSync("package.json"));
await build({ entryPoints: ["src/index.js"], outfile: "dist/kartenstudio-card.js", bundle: true, minify: true, format: "iife", target: "es2022", charset: "utf8",
  loader: { ".txt": "text", ".css": "text" }, define: { __VERSION__: JSON.stringify(version) } });
