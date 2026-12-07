import fs from "node:fs";
import path from "node:path";
import { createServer } from "vite";
import { chromium } from "playwright";
import sharp from "sharp";

const outDir = path.resolve("public/media");

async function encodePair(png, stem, maxBytes) {
  const qualities = [62, 52, 44, 36, 28, 22];
  for (const quality of qualities) {
    const webp = await sharp(png).webp({ quality }).toBuffer();
    const avif = await sharp(png).avif({ quality: Math.max(24, quality - 12) }).toBuffer();
    if (webp.length <= maxBytes && avif.length <= maxBytes) {
      fs.writeFileSync(path.join(outDir, `${stem}.webp`), webp);
      fs.writeFileSync(path.join(outDir, `${stem}.avif`), avif);
      console.log(stem, "webp", webp.length, "avif", avif.length);
      return;
    }
  }
  throw new Error(`${stem} could not fit under ${maxBytes} bytes`);
}

async function shoot(page, kind, width, height) {
  const logs = [];
  page.on("console", (msg) => logs.push(`${msg.type()}: ${msg.text()}`));
  page.on("pageerror", (error) => logs.push(error.message));
  await page.setViewportSize({ width: Math.min(width, 1600), height: Math.min(height, 900) });
  await page.goto(`http://127.0.0.1:5199/still.html?kind=${kind}&w=${width}&h=${height}`, {
    waitUntil: "networkidle",
  });
  await page.waitForSelector("body[data-ready='1']", { timeout: 20000 });
  const calls = await page.locator("body").getAttribute("data-calls");
  const dataUrl = await page.evaluate(() => document.querySelector("#c").toDataURL("image/png"));
  const png = Buffer.from(dataUrl.split(",")[1], "base64");
  if (logs.length) console.log(logs.join("\n"));
  console.log(kind, "draw calls", calls);
  return png;
}

async function main() {
  const only = process.argv[2];
  const server = await createServer({
    server: { host: "127.0.0.1", port: 5199, strictPort: true },
  });
  await server.listen();
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader"] });
  const page = await browser.newPage();
  try {
    if (only && only !== "hero" && only !== "stars" && only !== "mind") {
      throw new Error(`Unknown still ${only}`);
    }
    if (!only || only === "hero") {
    const hero = await shoot(page, "hero", 2560, 1440);
    const heroSmall = await sharp(hero).resize(1280, 720).png().toBuffer();
    await encodePair(hero, "hero-sky-2560", 220 * 1024);
    await encodePair(heroSmall, "hero-sky-1280", 220 * 1024);
    }
    if (!only || only === "stars") {
    const stars = await shoot(page, "stars", 1600, 900);
    await encodePair(stars, "stars-still-1600", 120 * 1024);
    const starsSmall = await sharp(stars).resize(960, 540).png().toBuffer();
    await encodePair(starsSmall, "stars-still-960", 120 * 1024);
    }
    if (!only || only === "mind") {
    const mind = await shoot(page, "mind", 800, 800);
    await encodePair(mind, "mind-still", 60 * 1024);
    }
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
