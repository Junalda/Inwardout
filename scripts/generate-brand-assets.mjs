/**
 * Regenerates public/apple-touch-icon.png and public/favicon.ico from
 * public/favicon.svg (monogram 08 on forest green).
 *
 * public/og.png is the committed social image (Fraunces Soft Bold + the
 * ripples monogram). Regenerating it needs the source TTFs and Pillow;
 * this script leaves it in place.
 *
 * Run: node scripts/generate-brand-assets.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const svg = readFileSync(new URL('../public/favicon.svg', import.meta.url));
await sharp(svg, { density: 400 }).resize(180, 180).png().toFile(new URL('../public/apple-touch-icon.png', import.meta.url).pathname);

const png32 = await sharp(svg, { density: 400 }).resize(32, 32).png().toBuffer();
const header = Buffer.alloc(22);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(1, 4);
header.writeUInt8(32, 6);
header.writeUInt8(32, 7);
header.writeUInt8(0, 8);
header.writeUInt8(0, 9);
header.writeUInt16LE(1, 10);
header.writeUInt16LE(32, 12);
header.writeUInt32LE(png32.length, 14);
header.writeUInt32LE(22, 18);
writeFileSync(new URL('../public/favicon.ico', import.meta.url), Buffer.concat([header, png32]));
console.log('Generated apple-touch-icon.png and favicon.ico');
