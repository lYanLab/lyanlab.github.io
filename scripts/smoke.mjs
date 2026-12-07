import { spawn } from "node:child_process";
import fs from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const port = 4173;
const origin = `http://127.0.0.1:${port}`;
const pages = ["/", "/mentoring/", "/ndmind/", "/ethereal-realm/", "/work/", "/404.html"];
const viewports = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
];

if (!fs.existsSync("dist/index.html")) {
  console.error("dist/index.html is missing. Run npm run build first.");
  process.exit(1);
}

function startPreview() {
  const child = spawn(
    process.execPath,
    ["./node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  let log = "";
  child.stdout.on("data", (chunk) => {
    log += chunk;
  });
  child.stderr.on("data", (chunk) => {
    log += chunk;
  });
  child.log = () => log;
  return child;
}

async function waitForServer(child) {
  for (let i = 0; i < 80; i++) {
    try {
      const response = await fetch(origin);
      if (response.status < 500) return;
    } catch {
      /* retry */
    }
    if (child.exitCode != null) {
      console.error(child.log());
      throw new Error("preview exited early");
    }
    await delay(200);
  }
  console.error(child.log());
  throw new Error("preview did not start");
}

async function openPage(page, url, { allowDocument404 = false } = {}) {
  const problems = [];
  const requests = [];
  page.on("console", (msg) => {
    const type = msg.type();
    const text = msg.text();
    if (type !== "error" && type !== "warning") return;
    if (/GroupMarkerNotSet|software WebGL|enable-unsafe-swiftshader|GL_CONTEXT_LOST|Context Lost|GL Driver Message|GPU stall/i.test(text)) return;
    problems.push(`console ${type}: ${text}`);
  });
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText || "failed";
    if (failure.includes("ERR_ABORTED")) return;
    problems.push(`request failed ${request.url()} ${failure}`);
  });
  page.on("request", (request) => requests.push(request.url()));
  page.on("response", (response) => {
    if (response.status() < 400) return;
    const responseUrl = response.url();
    if (responseUrl.endsWith("/favicon.ico")) return;
    if (allowDocument404 && responseUrl.split("?")[0] === url.split("?")[0] && response.status() === 404) return;
    problems.push(`HTTP ${response.status()} ${responseUrl}`);
  });
  const response = await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 1) problems.push(`horizontal overflow ${overflow}px`);
  return { problems, requests, status: response?.status() ?? 0 };
}

async function run() {
  const preview = startPreview();
  const browser = await chromium.launch();
  const failures = [];
  try {
    await waitForServer(preview);
    for (const viewport of viewports) {
      const context = await browser.newContext({ viewport, reducedMotion: "no-preference" });
      for (const route of pages) {
        const page = await context.newPage();
        const result = await openPage(page, origin + route);
        if (result.problems.length) failures.push(`${viewport.width} ${route}\n  ${result.problems.join("\n  ")}`);
        const wantsEffect = await page.locator("[data-effect]").count();
        const vendor = result.requests.filter((url) => url.includes("effects-vendor") || url.includes("/effects-"));
        if (wantsEffect && viewport.width < 900 && vendor.length) {
          failures.push(`${viewport.width} ${route} downloaded effects on a narrow viewport`);
        }
        if (wantsEffect && viewport.width >= 900 && route === "/" && vendor.length === 0) {
          failures.push(`${viewport.width} ${route} did not download the hero effect`);
        }
        const videos = result.requests.filter((url) => /\.mp4(\?|$)/.test(url));
        if (videos.length) failures.push(`${viewport.width} ${route} requested video ${videos[0]}`);
        await page.close();
      }
      await context.close();
    }

    const reduced = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    for (const route of pages) {
      const page = await reduced.newPage();
      const result = await openPage(page, origin + route);
      if (result.problems.length) failures.push(`reduced ${route}\n  ${result.problems.join("\n  ")}`);
      const vendor = result.requests.filter((url) => url.includes("effects-vendor") || url.includes("/effects-"));
      if (vendor.length) failures.push(`reduced ${route} downloaded effects`);
      const hidden = await page.evaluate(() => {
        const nodes = [...document.querySelectorAll("h1, .reveal")];
        return nodes.some((node) => getComputedStyle(node).opacity === "0" || getComputedStyle(node).visibility === "hidden");
      });
      if (hidden) failures.push(`reduced ${route} has hidden content`);
      await page.close();
    }
    await reduced.close();

    const narrowReduced = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    for (const route of pages) {
      const page = await narrowReduced.newPage();
      const result = await openPage(page, origin + route);
      if (result.problems.length) failures.push(`reduced-390 ${route}\n  ${result.problems.join("\n  ")}`);
      await page.close();
    }
    await narrowReduced.close();

    const missing = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await missing.newPage();
    const lost = await openPage(page, `${origin}/does-not-exist`, { allowDocument404: true });
    const heading = await page.locator("h1").textContent();
    if (!heading || !heading.includes("Lost in the night sky")) {
      failures.push(`404 page heading was ${heading}`);
    }
    if (lost.problems.length) failures.push(`404\n  ${lost.problems.join("\n  ")}`);
    await missing.close();

    const gateContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const gatePage = await gateContext.newPage();
    const hasHero = async () => (await gatePage.locator("[data-effect='hero']").count()) > 0;
    await gatePage.goto(origin + "/", { waitUntil: "domcontentloaded" });
    if (await hasHero()) {
      await gatePage.close();
      await gateContext.close();
      const gates = [
        ["save-data", () => { Object.defineProperty(navigator, "connection", { configurable: true, get: () => ({ saveData: true }) }); }],
        ["low-power", () => {
          try {
            Object.defineProperty(navigator, "deviceMemory", { configurable: true, get: () => 2 });
            Object.defineProperty(navigator, "hardwareConcurrency", { configurable: true, get: () => 2 });
          } catch (error) {
            /* leave the defaults if the browser locks these */
          }
        }],
        ["no-webgl", () => {
          const original = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (type, ...args) {
            if (String(type).includes("webgl")) return null;
            return original.call(this, type, ...args);
          };
        }],
      ];
      for (const [name, script] of gates) {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        await context.addInitScript(script);
        const page = await context.newPage();
        const urls = [];
        page.on("request", (request) => urls.push(request.url()));
        await page.goto(origin + "/", { waitUntil: "networkidle" });
        await page.waitForTimeout(600);
        if (urls.some((url) => url.includes("effects-vendor") || url.includes("/effects-"))) {
          failures.push(`${name} downloaded effects`);
        }
        await context.close();
      }
      const lossContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const lossPage = await lossContext.newPage();
      await lossPage.goto(`${origin}/?fxdebug=1`, { waitUntil: "networkidle" });
      await lossPage.waitForSelector(".fx-canvas", { timeout: 8000 });
      await lossPage.evaluate(() => {
        const canvas = document.querySelector(".fx-canvas");
        const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
        const ext = gl && gl.getExtension("WEBGL_lose_context");
        if (ext) ext.loseContext();
        else canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
      });
      await lossPage.waitForFunction(() => document.querySelector("[data-effect='hero']")?.getAttribute("data-fallback") === "static");
      const calls = await lossPage.evaluate(() => window.__lyanFx?.calls ?? 0);
      if (calls > 6) failures.push(`hero draw calls ${calls}`);
      await lossContext.close();
    } else {
      await gateContext.close();
    }
  } finally {
    await browser.close();
    preview.kill("SIGTERM");
  }

  if (failures.length) {
    console.error(failures.join("\n\n"));
    process.exit(1);
  }
  console.log("smoke: pass");
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
