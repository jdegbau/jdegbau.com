/**
 * Renders a Chart by Chart episode (scripts/video/episodes/<name>.json, written
 * from the episode's Claude Doc) to MP4 with the machine's Playwright + ffmpeg.
 *
 *   node scripts/video/render.mjs radar-chart              # long-form 16:9, every short (9:16), thumbnail, chapters
 *   node scripts/video/render.mjs radar-chart --only main  # just the long-form video
 *   node scripts/video/render.mjs radar-chart --only stop-doing-this
 *   node scripts/video/render.mjs radar-chart --fps 60
 *
 * Writes to video-out/<name>/ (git-ignored): <slug>.mp4, shorts/<short>.mp4,
 * thumbnail.png (1280×720) and chapters.txt (paste into the YouTube description).
 * Preview while editing: serve the repo root and open
 * scripts/video/player.html?episode=<name>&play=1 (add &format=9x16 for vertical).
 */
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, unlink } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { musicWav } from './music.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(fileURLToPath(import.meta.url), '../../../');
const args = process.argv.slice(2);
const name = args[0]?.startsWith('--') ? undefined : args[0];
const opt = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
const fps = Number(opt('--fps', 30));
const only = opt('--only', null);
if (!name) {
  console.error('Usage: node scripts/video/render.mjs <episode> [--only main|<short-slug>] [--fps 30]');
  process.exit(1);
}

const episode = JSON.parse(await readFile(path.join(root, 'scripts/video/episodes', `${name}.json`), 'utf8'));
const outDir = path.join(root, 'video-out', name);
await mkdir(path.join(outDir, 'shorts'), { recursive: true });

// Static server for the player (fetch() needs http, not file://).
const types = { '.html': 'text/html', '.json': 'application/json', '.js': 'text/javascript', '.mjs': 'text/javascript', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  try {
    const file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!file.startsWith(root)) throw new Error('outside root');
    res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}/scripts/video/player.html?episode=${name}`;

const run = (cmd, argv, input) =>
  new Promise((resolve, reject) => {
    const p = spawn(cmd, argv, { stdio: [input ? 'pipe' : 'ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}\n${err.slice(-2000)}`))));
    if (input) input(p.stdin);
  });

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function render({ file, format, scenes, short }) {
  const vertical = format === '9x16';
  const viewport = vertical ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport });
  const query = `&format=${format}${scenes ? `&scenes=${scenes.join(',')}` : ''}${short ? `&short=${encodeURIComponent(short)}` : ''}`;
  await page.goto(base + query);
  const tl = await page.evaluate(() => window.ready);
  const frames = Math.ceil(tl.total * fps);
  const silent = file.replace(/\.mp4$/, '.video.mp4');
  const started = Date.now();
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', silent], async (stdin) => {
    for (let f = 0; f < frames; f++) {
      await page.evaluate((t) => window.renderAt(t), f / fps);
      const jpg = await page.screenshot({ type: 'jpeg', quality: 93 });
      if (!stdin.write(jpg)) await new Promise((r) => stdin.once('drain', r));
      if (f % (fps * 10) === 0) process.stdout.write(`  ${path.basename(file)} ${fmtTime(f / fps)} / ${fmtTime(tl.total)}\r`);
    }
    stdin.end();
  });
  await browser.close();

  // Music + transition sounds, then mux.
  const wav = file.replace(/\.mp4$/, '.wav');
  const music = episode.music ?? {};
  if (music !== 'None' && music.mood !== 'none') {
    await writeFile(wav, musicWav({ duration: tl.total, mood: music.mood, seed: music.seed, cuts: tl.scenes.slice(1).map((s) => s.start), whoosh: episode.transitionSounds !== false }));
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-i', wav, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', file]);
    await unlink(wav);
    await unlink(silent);
  } else {
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-c', 'copy', file]);
    await unlink(silent);
  }
  console.log(`  ${path.relative(root, file)}: ${fmtTime(tl.total)} at ${fps}fps, rendered in ${Math.round((Date.now() - started) / 1000)}s`);
  return tl;
}

try {
  if (!only || only === 'main') {
    const tl = await render({ file: path.join(outDir, `${episode.slug}.mp4`), format: '16x9' });
    // YouTube chapters: the first must be 0:00.
    const chapters = tl.scenes.filter((s) => s.chapter).map((s) => `${fmtTime(s.start)} ${s.chapter}`);
    if (!chapters[0]?.startsWith('0:00')) chapters.unshift('0:00 Intro');
    await writeFile(path.join(outDir, 'chapters.txt'), chapters.join('\n') + '\n');
    // Thumbnail: the title card once it has finished drawing.
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.goto(`${base}&format=16x9&t=4.6`);
    await page.evaluate(() => window.ready);
    await page.waitForTimeout(200);
    const png = path.join(outDir, 'thumbnail-full.png');
    await page.screenshot({ path: png });
    await browser.close();
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-vf', 'scale=1280:720', path.join(outDir, 'thumbnail.png')]);
    await unlink(png);
  }
  for (const short of episode.shorts ?? []) {
    if (only && only !== short.slug) continue;
    await render({ file: path.join(outDir, 'shorts', `${short.slug}.mp4`), format: '9x16', scenes: short.scenes, short: short.title });
  }
} finally {
  server.close();
}
