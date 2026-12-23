#!/usr/bin/env node
/**
 * Keeps styles on the design system. Checks every stylesheet and every
 * <style> block in src/ for values that should be tokens:
 *   color       a hex or rgb() color (mask images may use #000)
 *   font-size   anything but a --jdb-fs-* token, inherit, or an em size
 *   radius      a length that isn't a --jdb-r-* token, 50%, 0 or 1px
 *   shadow      a box-shadow with blur (only --jdb-sh-float may)
 *   breakpoint  a width outside the agreed set
 * It also runs build-tokens --check (files in sync, contrast pairs pass).
 *
 * Old exceptions are counted per file in design/lint-baseline.json. A count
 * may go down, never up. After removing some, or for a deliberate exception:
 *   npm run check:design -- --update
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const BASELINE = 'design/lint-baseline.json';
const BREAKPOINTS = new Set(['30rem', '36rem', '40rem', '47.99rem', '48rem', '62rem', '64rem', '72rem', '80rem']);

const files = [
  'public/assets/css/main.css',
  'public/assets/css/copy-code-block.css',
  ...readdirSync('src', { recursive: true }).filter((f) => f.endsWith('.astro')).map((f) => path.join('src', f)),
].map((f) => f.split(path.sep).join('/'));

/** Same length as the source, with everything that isn't CSS blanked, so line numbers hold. */
function cssOf(file, source) {
  const blank = (text) => text.replace(/[^\n]/g, ' ');
  let css = source;
  if (file.endsWith('.astro')) {
    css = '';
    let at = 0;
    for (const match of source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
      const from = match.index + match[0].indexOf('>') + 1;
      css += blank(source.slice(at, from)) + match[1];
      at = from + match[1].length;
    }
    css += blank(source.slice(at));
  }
  return css
    .replace(/\/\* tokens:start[\s\S]*?\/\* tokens:end \*\//, blank)
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/url\("data:[^"]*"\)/g, blank);
}

const rules = {
  color(prop, value) {
    if (/mask/.test(prop)) return false;
    return /#[0-9a-f]{3,8}\b|\brgba?\(/i.test(value);
  },
  'font-size': (prop, value) => prop === 'font-size' && !/^(var\(--jdb-fs-[\w-]+\)|inherit|[\d.]+em)$/.test(value),
  radius: (prop, value) =>
    /^border(-\w+)*-radius$/.test(prop) && value.split(/[\s/]+/).some((v) => !/^(var\(--jdb-r-[\w-]+\)|50%|0|1px|inherit|[\d.]+em)$/.test(v)),
  shadow: (prop, value) =>
    prop === 'box-shadow' && !/var\(--jdb-(sh-float|glow)\)/.test(value) && /(^|,)\s*(inset\s+)?-?[\d.]+\w*\s+-?[\d.]+\w*\s+(?!0\b)[\d.]+/.test(value),
};

const found = [];
for (const file of files) {
  const css = cssOf(file, readFileSync(file, 'utf8'));
  const line = (index) => css.slice(0, index).split('\n').length;
  for (const match of css.matchAll(/(?<=[;{\s])([\w-]+)\s*:\s*([^;{}]+)(?=[;}])/g)) {
    const [, prop, raw] = match;
    const value = raw.trim().replace(/\s*!important$/, '');
    for (const [rule, hit] of Object.entries(rules)) {
      if (hit(prop, value)) found.push({ file, rule, line: line(match.index), text: `${prop}: ${value.replace(/\s+/g, ' ').slice(0, 80)}` });
    }
  }
  for (const match of css.matchAll(/@media[^{]*?(?:min|max)-width:\s*([\d.]+\w+)/g)) {
    if (!BREAKPOINTS.has(match[1])) found.push({ file, rule: 'breakpoint', line: line(match.index), text: match[1] });
  }
}

const counts = {};
for (const { file, rule } of found) {
  counts[file] ??= {};
  counts[file][rule] = (counts[file][rule] ?? 0) + 1;
}

if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, `${JSON.stringify(counts, null, 2)}\n`);
  console.log(`Wrote ${BASELINE}: ${found.length} known exceptions in ${Object.keys(counts).length} files.`);
  process.exit(0);
}
if (process.argv.includes('--list')) {
  for (const f of found) console.log(`${f.file}:${f.line}  ${f.rule}  ${f.text}`);
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
let failed = false;
for (const [file, byRule] of Object.entries(counts)) {
  for (const [rule, count] of Object.entries(byRule)) {
    const allowed = baseline[file]?.[rule] ?? 0;
    if (count <= allowed) continue;
    failed = true;
    console.error(`${file}: ${count} ${rule} value(s) off the system, ${allowed} allowed. Use a token from design/tokens.json.`);
    for (const f of found) if (f.file === file && f.rule === rule) console.error(`    line ${f.line}: ${f.text}`);
  }
}
try {
  execFileSync(process.execPath, ['scripts/build-tokens.mjs', '--check'], { stdio: 'inherit' });
} catch {
  failed = true;
}
if (failed) process.exit(1);
console.log(`Checked ${files.length} files: no new off-system styles (${found.length} known exceptions).`);
