import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const outDir = path.resolve("public/fonts");
const outfitOut = path.join(outDir, "outfit-latin.woff2");
const interOut = path.join(outDir, "inter-latin.woff2");

if (process.argv.includes("--if-missing") && fs.existsSync(outfitOut) && fs.existsSync(interOut)) {
  process.exit(0);
}

const roots = [
  path.resolve("src/assets-src/fonts"),
  process.env.SITE_FONTS || "",
  "/tmp/site-v3-spec/design/assets/fonts",
].filter(Boolean);

function findFont(name) {
  for (const root of roots) {
    const file = path.join(root, name);
    if (fs.existsSync(file)) return file;
  }
  console.error(`Missing font source ${name}. Place it under src/assets-src/fonts/.`);
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });

const unicodes = [
  "U+0000-00FF",
  "U+0131",
  "U+0152-0153",
  "U+02BB-02BC",
  "U+02C6",
  "U+02DA",
  "U+02DC",
  "U+2000-206F",
  "U+2074",
  "U+20AC",
  "U+2122",
  "U+2190-2193",
  "U+2212",
  "U+2215",
  "U+FEFF",
  "U+FFFD",
].join(",");

function subset(input, output) {
  const result = spawnSync(
    "python3",
    [
      "-m",
      "fontTools.subset",
      input,
      `--output-file=${output}`,
      "--flavor=woff2",
      `--unicodes=${unicodes}`,
      "--layout-features=*",
      "--name-IDs=*",
    ],
    { stdio: "inherit" },
  );
  if (result.status !== 0) process.exit(result.status || 1);
}

subset(findFont("Outfit-Variable.ttf"), outfitOut);
subset(findFont("Inter-Variable.ttf"), interOut);

for (const file of [outfitOut, interOut]) {
  const kb = (fs.statSync(file).size / 1024).toFixed(1);
  console.log(`${path.basename(file)} ${kb} KB`);
}
