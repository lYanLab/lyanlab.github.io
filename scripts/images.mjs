import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const outDir = path.resolve("public/media");
const publicDir = path.resolve("public");
const roots = [
  path.resolve("src/assets-src"),
  process.env.SITE_ASSETS || "",
  "/tmp/site-v3-spec",
].filter(Boolean);

function findSource(...parts) {
  for (const root of roots) {
    const file = path.join(root, ...parts);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

function mustFind(...parts) {
  const file = findSource(...parts);
  if (!file) {
    console.error(`Missing source ${parts.join("/")}`);
    process.exit(1);
  }
  return file;
}

async function writeEncoded(input, file, maxBytes) {
  const ext = path.extname(file).slice(1);
  const qualities = ext === "jpg" || ext === "jpeg" ? [78, 68, 58, 48, 40] : ext === "webp" ? [74, 64, 54, 46, 38] : [52, 44, 36, 30, 24];
  let last = null;
  for (const quality of qualities) {
    let pipeline = sharp(input).rotate();
    if (ext === "avif") pipeline = pipeline.avif({ quality, effort: 4 });
    else if (ext === "webp") pipeline = pipeline.webp({ quality, effort: 4 });
    else pipeline = pipeline.jpeg({ quality, mozjpeg: true });
    const buf = await pipeline.toBuffer();
    last = buf;
    if (buf.length <= maxBytes) {
      fs.writeFileSync(file, buf);
      return buf.length;
    }
  }
  if (last && last.length <= maxBytes) {
    fs.writeFileSync(file, last);
    return last.length;
  }
  console.error(`Could not fit ${file} under ${maxBytes} bytes (got ${last?.length})`);
  process.exit(1);
}

async function emitRaster(input, stem, width, maxBytes) {
  const meta = await sharp(input).metadata();
  if (width > meta.width) return null;
  const resized = await sharp(input)
    .rotate()
    .resize({ width, withoutEnlargement: true })
    .toBuffer();
  const sizes = {};
  for (const ext of ["avif", "webp", "jpg"]) {
    const file = path.join(outDir, `${stem}-${width}.${ext}`);
    sizes[ext] = await writeEncoded(resized, file, maxBytes);
  }
  const info = await sharp(resized).metadata();
  console.log(`${stem}-${width} ${info.width}x${info.height}`, sizes);
  return { width: info.width, height: info.height };
}

async function paintBadge(pngPath) {
  const base = sharp(pngPath).resize({ width: 480, withoutEnlargement: true }).ensureAlpha();
  const { data, info } = await base.raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const sample = (x, y) => {
    const i = (y * width + x) * channels;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  };
  const bg = sample(12, 12);
  const x0 = Math.floor(width * 0.38);
  const x1 = Math.floor(width * 0.62);
  const y1 = Math.floor(height * 0.09);
  for (let y = 0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * channels;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const blue = b > r + 12 && b > g + 8 && b > 50;
      if (blue) {
        data[i] = bg[0];
        data[i + 1] = bg[1];
        data[i + 2] = bg[2];
        data[i + 3] = 255;
      }
    }
  }
  return sharp(data, { raw: { width, height, channels } }).png().toBuffer();
}

function writeIco(pngBuffer, file) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  const entry = Buffer.alloc(16);
  entry.writeUInt8(32, 0);
  entry.writeUInt8(32, 1);
  entry.writeUInt8(0, 2);
  entry.writeUInt8(0, 3);
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(pngBuffer.length, 8);
  entry.writeUInt32LE(22, 12);
  fs.writeFileSync(file, Buffer.concat([header, entry, pngBuffer]));
}

async function favicons(logoPath) {
  const sizes = [
    [32, "favicon-32.png"],
    [180, "apple-touch-icon.png"],
    [512, "favicon-512.png"],
  ];
  for (const [size, name] of sizes) {
    const margin = Math.round(size * 0.12);
    const inner = size - margin * 2;
    const mark = await sharp(logoPath)
      .resize({ height: inner, width: inner, fit: "inside", withoutEnlargement: false })
      .png()
      .toBuffer();
    await sharp({
      create: { width: size, height: size, channels: 4, background: "#05060D" },
    })
      .composite([{ input: mark, gravity: "centre" }])
      .png()
      .toFile(path.join(publicDir, name));
    console.log(name, size);
  }
  const png32 = fs.readFileSync(path.join(publicDir, "favicon-32.png"));
  writeIco(png32, path.join(publicDir, "favicon.ico"));
}

async function ogImage(logoPath) {
  const mark = await sharp(logoPath).resize({ height: 200, fit: "inside" }).png().toBuffer();
  const base = sharp({
    create: { width: 1200, height: 630, channels: 4, background: "#05060D" },
  }).composite([{ input: mark, gravity: "centre" }]);
  const png = await base.png().toBuffer();
  await writeEncoded(png, path.join(outDir, "og.jpg"), 180 * 1024);
  await writeEncoded(png, path.join(outDir, "og.webp"), 180 * 1024);
  console.log("og", fs.statSync(path.join(outDir, "og.jpg")).size);
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const logo = mustFind("design/assets/logo-y-mark-trim.png");
  await sharp(logo).png({ compressionLevel: 9 }).toFile(path.join(outDir, "logo.png"));
  await favicons(logo);
  await ogImage(logo);

  await emitRaster(mustFind("design/assets/portrait-lyan.jpg"), "portrait", 400, 80 * 1024);

  const badgeClean = findSource("design/assets/elevenlabs-ambassador-badge.webp");
  const badgePng = mustFind("source-images/elevenlabs-ambassador-badge.png");
  const painted = await paintBadge(badgePng);
  const badgeInput = badgeClean || painted;
  await emitRaster(badgeInput, "badge", 480, 30 * 1024);

  const serenity = [
    ["design/assets/serenity-fx-800.webp", 800],
    ["design/assets/serenity-fx-1140.webp", 1140],
    ["design/assets/serenity-fx-1600.webp", 1600],
  ];
  for (const [rel, width] of serenity) {
    await emitRaster(mustFind(rel), "serenity", width, 250 * 1024);
  }
  await emitRaster(mustFind("design/assets/serenity-card-4x5.webp"), "serenity-card", 800, 160 * 1024);

  for (const name of ["calm-lake", "dark-sea", "vault-deck", "vault-quarters"]) {
    const file = mustFind("design/assets/standins", `${name}.jpg`);
    const meta = await sharp(file).metadata();
    const widths = [640, 960, 1280, 1600, 1920].filter((w) => w <= meta.width);
    if (!widths.length) widths.push(meta.width);
    for (const width of widths) {
      await emitRaster(file, name, width, 250 * 1024);
    }
  }
}

const sentinel = path.join(outDir, "logo.png");
if (process.argv.includes("--if-missing") && fs.existsSync(sentinel)) {
  process.exit(0);
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
