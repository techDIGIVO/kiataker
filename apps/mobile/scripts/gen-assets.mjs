// Generates the app icon / splash / adaptive icon / favicon from the real
// Kiataker house mark (assets/brand/mark-white.png) on brand green.
// Run `node scripts/process-logo.mjs` first, then this. Run: node scripts/gen-assets.mjs
import sharp from "sharp";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../assets");
const MARK_WHITE = path.join(dir, "brand", "mark-white.png");
const GREEN = "#1A6646";

async function onGreen(size, markHeight, out) {
  const mark = await sharp(MARK_WHITE).resize({ height: markHeight }).toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: GREEN } })
    .composite([{ input: mark, gravity: "center" }])
    .png()
    .toFile(path.join(dir, out));
  console.log("wrote", out);
}

async function onTransparent(size, markHeight, out) {
  const mark = await sharp(MARK_WHITE).resize({ height: markHeight }).toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: mark, gravity: "center" }])
    .png()
    .toFile(path.join(dir, out));
  console.log("wrote", out);
}

await onGreen(1024, 540, "icon.png");
await onTransparent(1024, 430, "adaptive-icon.png"); // Android: green background set in app.json
await onGreen(1200, 420, "splash.png");
await onGreen(64, 36, "favicon.png");
console.log("done");
