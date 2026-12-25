/**
 * Fabrique les icônes PNG et ICO à partir de public/favicon.svg.
 * `npm run icons`, à relancer quand le SVG change. Demande Chrome.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const svg = readFileSync('public/favicon.svg', 'utf8');
const square = svg.replace('rx="15"', 'rx="0"'); // iOS et Android arrondissent eux-mêmes
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();

/** inset : marge autour du dessin, pour les icônes que le système rogne. */
async function png(source: string, size: number, inset = 0): Promise<Buffer> {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}body{background:${inset ? '#4a44d4' : 'transparent'}}svg{display:block;width:${size - 2 * inset}px;height:${size - 2 * inset}px;margin:${inset}px}</style>${source}`);
  return page.screenshot({ omitBackground: true });
}
writeFileSync('public/apple-touch-icon.png', await png(square, 180));
writeFileSync('public/icon-192.png', await png(svg, 192));
writeFileSync('public/icon-512.png', await png(svg, 512));
writeFileSync('public/icon-maskable.png', await png(square, 512));
// Un ICO peut contenir un PNG tel quel : en-tête, une entrée, puis l'image.
const ico = await png(svg, 48), head = Buffer.alloc(22);
head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); head[6] = 48; head[7] = 48;
head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(ico.length, 14); head.writeUInt32LE(22, 18);
writeFileSync('public/favicon.ico', Buffer.concat([head, ico]));
await browser.close();
