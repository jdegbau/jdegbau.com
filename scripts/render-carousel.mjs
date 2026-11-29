/**
 * Renders a Chart by Chart LinkedIn carousel (scripts/carousels/<name>.html,
 * one 1080 × 1350 <section class="slide"> per slide) to a PDF, the format
 * LinkedIn takes for document carousels:
 *
 *   node scripts/render-carousel.mjs radar-chart [out-dir]
 *
 * Writes <out-dir>/<name>-carousel.pdf (default: cover-previews/, git-ignored),
 * plus a PNG of each slide for checking. Uses the machine's Playwright + Chromium.
 */
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const [name, outArg] = process.argv.slice(2);
if (!name) {
  console.error('Usage: node scripts/render-carousel.mjs <name> [out-dir]');
  process.exit(1);
}
const root = path.resolve(fileURLToPath(import.meta.url), '../../');
const outDir = path.resolve(outArg ?? path.join(root, 'cover-previews'));
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
await page.goto(pathToFileURL(path.join(root, 'scripts/carousels', `${name}.html`)).href);
await page.evaluate(() => document.fonts.ready);
await page.pdf({ path: path.join(outDir, `${name}-carousel.pdf`), width: '1080px', height: '1350px', printBackground: true });
const slides = page.locator('.slide');
for (let i = 0; i < (await slides.count()); i++) {
  await slides.nth(i).screenshot({ path: path.join(outDir, `${name}-carousel-${String(i + 1).padStart(2, '0')}.png`) });
}
await browser.close();
console.log(`Wrote ${path.join(outDir, `${name}-carousel.pdf`)}`);
