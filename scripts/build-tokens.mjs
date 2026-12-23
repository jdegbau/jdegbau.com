#!/usr/bin/env node
/**
 * Writes design/tokens.json out to every place that needs brand values:
 *   public/assets/css/main.css       the generated block in section 1
 *   src/lib/brand-tokens.mjs         hex values for SVG covers and social cards
 *   scripts/video, scripts/cheat-sheets   the :root block in each template
 *   design/brand-book.tokens.json    the same values in the shape the
 *                                    "jdegbau" design system artifact reads
 *
 *   npm run tokens            write them
 *   node scripts/build-tokens.mjs --check   exit 1 if any is out of date or a
 *                                    contrast pair misses its minimum
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { contrast } from '../src/lib/contrast.mjs';

const check = process.argv.includes('--check');
const tokens = JSON.parse(readFileSync('design/tokens.json', 'utf8'));
const START = '/* tokens:start — generated from design/tokens.json by `npm run tokens`; edit there, not here */';
const END = '/* tokens:end */';
const problems = [];

function output(file, next) {
  let current = '';
  try { current = readFileSync(file, 'utf8'); } catch { /* new file */ }
  if (current === next) return;
  if (check) problems.push(`${file} is out of date. Run \`npm run tokens\`.`);
  else {
    writeFileSync(file, next);
    console.log(`wrote ${file}`);
  }
}

/** Replaces what's between the markers in a hand-written file. */
function inject(file, body) {
  const source = readFileSync(file, 'utf8');
  const from = source.indexOf(START);
  const to = source.indexOf(END);
  if (from < 0 || to < from) {
    problems.push(`${file}: token markers are missing.`);
    return;
  }
  output(file, `${source.slice(0, from + START.length)}\n${body}\n${source.slice(to)}`);
}

// --- contrast -------------------------------------------------------------
const dark = Object.fromEntries(tokens.color.map((t) => [t.name, t.dark]));
const measured = {};
for (const { text, on, min } of tokens.contrast) {
  for (const ground of on) {
    const value = contrast(dark[text], dark[ground]);
    (measured[text] ??= []).push(`${value.toFixed(2)}:1 on ${ground}`);
    if (value < min) problems.push(`Contrast: ${text} on ${ground} is ${value.toFixed(2)}:1, below ${min}:1.`);
  }
}

// --- main.css ---------------------------------------------------------------
const row = (name, value, note) => `  --jdb-${name}: ${value};${note ? `  /* ${note} */` : ''}`;
inject('public/assets/css/main.css', [
  '  /* Color */',
  ...tokens.color.map((t) => row(t.name, t.dark, [t.usage, measured[t.name]?.join(', ')].filter(Boolean).join(' '))),
  '',
  '  /* Type sizes (the largest each one reaches) */',
  ...tokens.type.map((t) => row(t.name, t.css, `${t.max}. ${t.usage}`)),
  '',
  '  /* Space (4px base) */',
  ...tokens.space.map((t) => row(t.name, t.css, `${t.px}. ${t.usage}`)),
  '',
  '  /* Radius */',
  ...tokens.radius.map((t) => row(t.name, t.css, t.usage)),
].join('\n'));

// --- JS module ---------------------------------------------------------------
const camel = (name) => name.replace(/-(\w)/g, (_, c) => c.toUpperCase());
output('src/lib/brand-tokens.mjs', [
  '// Generated from design/tokens.json by `npm run tokens`. Edit there, not here.',
  '// Plain values (not CSS variables) for art that renders outside the page.',
  'export const brand = {',
  ...tokens.color.map((t) => `  ${camel(t.name)}: '${t.dark}',`),
  '};',
  '',
].join('\n'));

// --- standalone templates -----------------------------------------------------
const root = `  :root {\n${tokens.color.map((t) => `    --${t.name}: ${t.dark};`).join('\n')}\n  }`;
inject('scripts/video/player.html', root);
for (const name of readdirSync('scripts/cheat-sheets').filter((f) => f.endsWith('.html'))) {
  inject(path.join('scripts/cheat-sheets', name), root);
}

// --- brand book ----------------------------------------------------------------
const style = (t) => ({
  name: t.style, fontSize: t.max, lineHeight: t.lh, fontWeight: t.weight,
  ...(t.track ? { letterSpacing: t.track } : {}), usage: `${t.usage} (--jdb-${t.name})`,
});
output('design/brand-book.tokens.json', `${JSON.stringify({
  color: tokens.color.map(({ name, dark: d, light, usage }) => ({ name, value: { dark: d, light }, usage })),
  type: tokens.type.map(style),
  spacing: tokens.space.map(({ name, px, usage }) => ({ name, value: px, usage })),
  radius: tokens.radius.map(({ name, css, usage }) => ({ name, value: css, usage })),
}, null, 1)}\n`);

if (problems.length) {
  console.error(problems.map((p) => `  - ${p}`).join('\n'));
  process.exit(1);
}
if (check) console.log('Tokens are in sync and every contrast pair passes.');
