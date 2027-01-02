// Draws every app icon from the one mark below: `node scripts/icons.mjs` (needs Playwright, like the e2e tests).
// Web: public/. Windows, macOS and Android: src-tauri/icons, made by `tauri icon`.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChromium, loadPlaywright } from '../e2e/support.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MARKER = '#ffcf24';
const INK = '#17181c';
const PAPER = '#ffffff';

/** An open book on a 512 square: a dark page, and a light one being turned. */
const mark = (left = INK, right = PAPER) => `<g transform="translate(9 13)" stroke-width="20" stroke-linejoin="round">
    <path fill="${left}" stroke="${left}" d="M92 152c58-12 112-2 146 30v206c-34-32-88-42-146-30z"/>
    <path fill="${right}" stroke="${right}" d="M274 182c20-44 62-76 128-84v206c-66 8-108 40-128 84z"/>
  </g>`;
const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">\n  ${body}\n</svg>\n`;
const scaled = (k, body) => `<g transform="translate(256 256) scale(${k}) translate(-256 -256)">${body}</g>`;
const ground = (radius) => `<rect width="512" height="512" rx="${radius}" fill="${MARKER}"/>\n  `;

const rounded = svg(ground(114) + mark());
const square = svg(ground(0) + mark()); // iOS cuts the corners itself: a rounded icon would show them twice
const maskable = svg(ground(0) + scaled(0.86, mark())); // inside the circle every launcher keeps (radius 40%)
// Android shows the middle 72 of 108 dp and may cut it to a circle of 66 dp.
const foreground = (left, right) => svg(scaled(0.66, mark(left, right)));

const tmp = mkdtempSync(join(tmpdir(), 'sr-icons-'));
const pw = await loadPlaywright();
if (!pw) throw new Error('Playwright not found');
const browser = await launchChromium(pw);
const page = await browser.newPage();
async function png(path, source, size) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${source}`);
  await page.screenshot({ path, omitBackground: true });
}

for (const path of ['public/icon.svg', 'docs/logo.svg', 'src-tauri/icons/source/icon.svg']) writeFileSync(join(ROOT, path), rounded);
writeFileSync(join(ROOT, 'src-tauri/icons/source/foreground.svg'), foreground());
await png(join(ROOT, 'public/icons/icon-192.png'), rounded, 192);
await png(join(ROOT, 'public/icons/icon-512.png'), rounded, 512);
await png(join(ROOT, 'public/icons/apple-touch-icon.png'), square, 180);
await png(join(ROOT, 'public/icons/maskable-512.png'), maskable, 512);

await png(join(tmp, 'icon.png'), rounded, 1024);
await png(join(tmp, 'foreground.png'), foreground(), 1024);
await png(join(tmp, 'mono.png'), foreground('#fff', '#fff'), 1024);
await browser.close();
writeFileSync(join(tmp, 'icons.json'), JSON.stringify({ default: 'icon.png', bg_color: MARKER, android_fg: 'foreground.png', android_monochrome: 'mono.png', android_fg_scale: 100 }));
const out = join(ROOT, 'src-tauri/icons');
execFileSync(process.execPath, [join(ROOT, 'node_modules/@tauri-apps/cli/tauri.js'), 'icon', join(tmp, 'icons.json'), '-o', out], { stdio: 'inherit', cwd: ROOT });
if (readdirSync(out).includes('ios')) rmSync(join(out, 'ios'), { recursive: true }); // no iOS app: iPhone and iPad install the web app
rmSync(tmp, { recursive: true, force: true });
