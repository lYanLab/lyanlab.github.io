import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const dist = path.resolve("dist");
const KB = 1024;

const imageExt = new Set([".avif", ".webp", ".jpg", ".jpeg", ".png", ".gif", ".ico"]);

function walk(dir, files = []) {
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

function gzipSize(buf) {
  return zlib.gzipSync(buf).length;
}

export function budgetFor(rel, size) {
  const name = rel.replaceAll("\\", "/");
  if (/hero-sky-/.test(name) && /\.(avif|webp)$/.test(name)) return { max: 220 * KB, label: "hero still" };
  if (/mind-still/.test(name) && /\.(avif|webp)$/.test(name)) return { max: 60 * KB, label: "mind still" };
  if (/stars-still/.test(name) && /\.(avif|webp)$/.test(name)) return { max: 120 * KB, label: "star still" };
  if (/badge-/.test(name)) return { max: 30 * KB, label: "badge" };
  if (imageExt.has(path.extname(name).toLowerCase())) return { max: 250 * KB, label: "image" };
  return null;
}

function selfTest() {
  const over = budgetFor("media/notes.png", 300 * KB);
  if (!over || 300 * KB <= over.max) {
    console.error("budget self-test did not flag an oversize image");
    process.exit(1);
  }
  const hero = budgetFor("media/hero-sky-2560.webp", 221 * KB);
  if (!hero || 221 * KB <= hero.max) {
    console.error("budget self-test did not flag an oversize hero still");
    process.exit(1);
  }
}

function main() {
  selfTest();
  if (!fs.existsSync(dist)) {
    console.error("dist/ is missing. Run npm run build first.");
    process.exit(1);
  }
  const errors = [];
  let effectsGzip = 0;
  for (const file of walk(dist)) {
    const rel = path.relative(dist, file);
    const buf = fs.readFileSync(file);
    const rule = budgetFor(rel, buf.length);
    if (rule && buf.length > rule.max) {
      errors.push(`${rel} ${rule.label} ${(buf.length / KB).toFixed(1)} KB > ${(rule.max / KB).toFixed(0)} KB`);
    }
    if (/effects-vendor|[/\\]effects-/.test(rel) && rel.endsWith(".js")) {
      effectsGzip += gzipSize(buf);
    }
  }
  if (effectsGzip > 160 * KB) {
    errors.push(`effects JS gzip ${(effectsGzip / KB).toFixed(1)} KB > 160 KB`);
  }
  const largest = {};
  for (const file of walk(dist)) {
    const rel = path.relative(dist, file);
    const group = rel.match(/hero-sky-|portrait-400|calm-lake-960/)?.[0];
    if (!group) continue;
    const size = fs.statSync(file).size;
    largest[group] = Math.max(largest[group] || 0, size);
  }
  const heroTotal = Object.values(largest).reduce((sum, n) => sum + n, 0);
  if (heroTotal > 300 * KB) {
    errors.push(`hero visuals (largest of each) ${(heroTotal / KB).toFixed(1)} KB > 300 KB`);
  }
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
  console.log(`check-budget: pass (effects gzip ${(effectsGzip / KB).toFixed(1)} KB)`);
}

main();
