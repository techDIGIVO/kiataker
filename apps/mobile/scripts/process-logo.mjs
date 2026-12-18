// Processes the Kiataker brand logo (assets/brand/source.jpg): removes the white
// background and recolours the monochrome mark to green (light UI) and white (dark
// UI), plus extracts the house mark for the app icon. Run: node scripts/process-logo.mjs
import sharp from "sharp";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../assets/brand");
const SRC = path.join(dir, "source.jpg");
const GREEN = [26, 102, 70]; // #1A6646

/** Full transparent recolour: alpha = non-whiteness, rgb = target colour. */
async function recolorFull(target, file) {
  const { data, info } = await sharp(SRC).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(data.length);
  const K = 255 / (255 - 26);
  for (let i = 0; i < data.length; i += 4) {
    const minC = Math.min(data[i], data[i + 1], data[i + 2]);
    // Near-white (JPEG background, incl. compression noise) -> fully transparent; no halo.
    let a = minC > 232 ? 0 : Math.round((255 - minC) * K);
    a = a > 255 ? 255 : a < 0 ? 0 : a;
    out[i] = target[0];
    out[i + 1] = target[1];
    out[i + 2] = target[2];
    out[i + 3] = a;
  }
  await sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toFile(path.join(dir, file));
  return path.join(dir, file);
}

async function crop(fromFile, region, file) {
  await sharp(fromFile).extract(region).png().toFile(path.join(dir, file));
  console.log("wrote", file);
}

const fullGreen = await recolorFull(GREEN, "logo-full-green.png");
const fullWhite = await recolorFull([255, 255, 255], "logo-full-white.png");

// Full lockup: wordmark + mark + tagline — keeps the tagline as part of the logo.
const wordmark = { left: 110, top: 182, width: 1380, height: 452 };
// House mark only — top-right cluster (clear of the "r").
const mark = { left: 1246, top: 200, width: 142, height: 176 };

await crop(fullGreen, wordmark, "logo-green.png");
await crop(fullWhite, wordmark, "logo-white.png");
await crop(fullGreen, mark, "mark-green.png");
await crop(fullWhite, mark, "mark-white.png");
console.log("done");
