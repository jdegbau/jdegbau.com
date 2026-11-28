/**
 * Renders a Chart by Chart cheat sheet (scripts/cheat-sheets/<name>.html) to
 * the files the post offers for download:
 *
 *   node scripts/render-cheat-sheet.mjs radar-chart
 *
 * Writes public/assets/downloads/<name>-cheat-sheet.pdf (US Letter, one page)
 * and <name>-cheat-sheet.png (tall image for Pinterest and social).
 * Uses the Playwright + Chromium already installed on the machine.
 */
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';

// Playwright is installed globally on the machine, not as a project dependency.
const { chromium } = createRequire(import.meta.url)('playwright');

const name = process.argv[2];
if (!name) {
  console.error('Usage: node scripts/render-cheat-sheet.mjs <name>');
  process.exit(1);
}
const root = path.resolve(fileURLToPath(import.meta.url), '../../');
const source = pathToFileURL(path.join(root, 'scripts/cheat-sheets', `${name}.html`)).href;
const out = (ext) => path.join(root, 'public/assets/downloads', `${name}-cheat-sheet.${ext}`);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 816, height: 1056 }, deviceScaleFactor: 2 });
await page.goto(source);
await page.evaluate(() => document.fonts.ready);
await page.pdf({ path: out('pdf'), format: 'Letter', printBackground: true, pageRanges: '1' });
await page.locator('.sheet').screenshot({ path: out('png') });
await browser.close();
console.log(`Wrote ${out('pdf')} and ${out('png')}`);
