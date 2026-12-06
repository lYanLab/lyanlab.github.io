import fs from "node:fs";
import path from "node:path";
import { site } from "../site.config.js";

const dist = path.resolve("dist");
const textExt = new Set([".html", ".css", ".js", ".txt", ".xml", ".svg", ".json", ".webmanifest"]);

function walk(dir, files = []) {
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

function scan(text, file, { html }) {
  const errors = [];
  const rel = file;
  const fail = (message) => errors.push(`${rel}: ${message}`);
  const rules = [
    [/TO CONFIRM/, "TO CONFIRM"],
    [/PLACEHOLDER/, "PLACEHOLDER"],
    [/STAND-IN/, "STAND-IN"],
    [/ph-label/, "ph-label"],
    [/class="[^"]*tag todo/, "amber todo tag"],
    [/calendly/i, "calendly"],
    [/Awakening progress/, "Awakening progress"],
    [/23%/, "23%"],
    [/EtherealDev/, "EtherealDev"],
    [/Grok for Builders/, "Grok for Builders"],
    [/\bKuro\b/, "Kuro"],
    [/\$\d/, "price"],
    [/€\d/, "price"],
    [/per hour/i, "price"],
    [/\/hr\b/i, "price"],
    [/fonts\.googleapis|fonts\.gstatic|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare/i, "CDN font or script"],
    [/pbs\.twimg\.com|video\.twimg\.com/, "twimg hotlink"],
    [/coming later/i, "coming later"],
    [/Contact form/i, "Contact form"],
    [/form-slot/, "form slot"],
    [/once live/i, "once live"],
    [/<form\b/i, "form"],
  ];
  for (const [re, label] of rules) {
    if (re.test(text)) fail(label);
  }
  const withoutNs = text
    .replaceAll("http://www.sitemaps.org/schemas/sitemap/0.9", "")
    .replaceAll("http://www.w3.org/1999/xhtml", "")
    .replaceAll("http://www.w3.org/2000/svg", "");
  if (/http:\/\//.test(withoutNs)) fail("http://");
  if (html && /from \d/.test(text)) fail("from <number>");
  const nameScan = text.replaceAll("LyanLab", "").replaceAll("@LyanLab", "");
  if (/\bLyan\b/.test(nameScan) || /\bLYAN\b/.test(nameScan) || /IYan/.test(text)) {
    fail("name spelling");
  }
  if (!site.emailLive && /mailto:/i.test(text)) fail("mailto");
  if (!site.supportLive) {
    if (/\/support\//.test(text)) fail("/support/");
    if (/Support my work/.test(text)) fail("Support my work");
    if (/ko-fi\.com/i.test(text)) fail("ko-fi");
    if (/>Support</.test(text)) fail("Support link");
  }
  if (/0x[a-fA-F0-9]{40}\b/.test(text)) fail("wallet address");
  if (html) {
    if (/noindex/i.test(text)) fail("noindex");
    const urls = [...text.matchAll(/(?:rel="canonical"[^>]*href|property="og:url"[^>]*content)="([^"]+)"/g)].map((m) => m[1]);
    const urls2 = [...text.matchAll(/(?:href|content)="([^"]+)"[^>]*(?:rel="canonical"|property="og:url")/g)].map((m) => m[1]);
    for (const url of [...urls, ...urls2]) {
      let host = "";
      try {
        host = new URL(url).host;
      } catch {
        fail(`bad canonical ${url}`);
        continue;
      }
      if (host !== "lyanlab.github.io") fail(`canonical host ${host}`);
    }
    for (const tag of text.matchAll(/<img\b[^>]*>/gi)) {
      const img = tag[0];
      if (!/\balt=/.test(img)) fail("img missing alt");
      if (!/\bwidth=/.test(img)) fail("img missing width");
      if (!/\bheight=/.test(img)) fail("img missing height");
    }
  }
  return errors;
}

function selfTest() {
  const bad = scan("<p>TO CONFIRM STAND-IN</p>", "sample.html", { html: true });
  if (!bad.some((line) => line.includes("TO CONFIRM")) || !bad.some((line) => line.includes("STAND-IN"))) {
    console.error("content check self-test did not flag TO CONFIRM / STAND-IN");
    process.exit(1);
  }
  const clean = scan("<p>lYan lYanLab @LyanLab</p>", "clean.html", { html: true });
  if (clean.some((line) => line.includes("name spelling"))) {
    console.error("content check self-test flagged a valid name");
    console.error(clean);
    process.exit(1);
  }
}

function main() {
  selfTest();
  if (!fs.existsSync(dist)) {
    console.error("dist/ is missing. Run npm run build first.");
    process.exit(1);
  }
  if (fs.existsSync(path.join(dist, "CNAME"))) {
    console.error("dist/CNAME must not exist");
    process.exit(1);
  }
  if (!site.supportLive && fs.existsSync(path.join(dist, "support"))) {
    console.error("dist/support must not ship while supportLive is false");
    process.exit(1);
  }
  const errors = [];
  for (const file of walk(dist)) {
    const ext = path.extname(file).toLowerCase();
    if (!textExt.has(ext)) continue;
    const text = fs.readFileSync(file, "utf8");
    errors.push(...scan(text, path.relative(dist, file), { html: ext === ".html" }));
  }
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
  console.log("check-content: pass");
}

main();
