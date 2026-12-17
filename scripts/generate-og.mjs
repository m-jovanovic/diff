#!/usr/bin/env node
// Renders the brand images in public/ with headless Chrome:
//   public/og.png               1200x630 social share card
//   public/apple-touch-icon.png 180x180 home screen icon
//
// Usage: node scripts/generate-og.mjs
// Set CHROME_PATH if Chrome is not in the default location for your OS.

import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = join(root, 'public');

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ];
  const found = candidates.find((path) => path && existsSync(path));
  if (!found) {
    throw new Error(
      'Chrome not found. Set CHROME_PATH to a Chrome or Chromium binary.'
    );
  }
  return found;
}

function fontUrl(pkg, file) {
  return pathToFileURL(join(root, 'node_modules', pkg, 'files', file)).href;
}

const fontFaces = `
  @font-face {
    font-family: 'Inter';
    font-weight: 100 900;
    src: url('${fontUrl('@fontsource-variable/inter', 'inter-latin-wght-normal.woff2')}') format('woff2');
  }
  @font-face {
    font-family: 'JetBrains Mono';
    font-weight: 100 800;
    src: url('${fontUrl('@fontsource-variable/jetbrains-mono', 'jetbrains-mono-latin-wght-normal.woff2')}') format('woff2');
  }
`;

// The same glyph as public/favicon.svg, without the rounded background.
const glyph = `
  <rect x="15.25" y="6" width="1.5" height="20" rx="0.75" fill="#fff" fill-opacity="0.35"/>
  <rect x="6" y="8" width="7" height="3.5" rx="1.75" fill="#fff" fill-opacity="0.9"/>
  <rect x="6" y="14.25" width="7" height="3.5" rx="1.75" fill="#fb7185"/>
  <rect x="6" y="20.5" width="5" height="3.5" rx="1.75" fill="#fff" fill-opacity="0.9"/>
  <rect x="19" y="8" width="7" height="3.5" rx="1.75" fill="#fff" fill-opacity="0.9"/>
  <rect x="19" y="14.25" width="7" height="3.5" rx="1.75" fill="#4ade80"/>
  <rect x="19" y="20.5" width="5" height="3.5" rx="1.75" fill="#fff" fill-opacity="0.9"/>
`;

const markGradient = 'linear-gradient(135deg, #4f46e5 0%, #6d28d9 100%)';

// One row of the diff illustration: a line number and a few word-sized bars.
// kind is 'same', 'del' or 'add'; words are bar widths in px, and a negative
// width marks the changed word that gets the stronger highlight.
function row(n, kind, words) {
  const bars = words
    .map(
      (w) =>
        `<span class="w${w < 0 ? ' hot' : ''}" style="width:${Math.abs(w)}px"></span>`
    )
    .join('');
  return `<div class="row ${kind}"><span class="ln">${n}</span><span class="sign">${
    kind === 'del' ? '-' : kind === 'add' ? '+' : ''
  }</span>${bars}</div>`;
}

const leftRows = [
  row(1, 'same', [38, 60, 28]),
  row(2, 'same', [22, 84]),
  row(3, 'del', [32, -48, 36]),
  row(4, 'same', [66, 30, 24]),
  row(5, 'del', [44, -36]),
  row(6, 'same', [26, 56]),
  row(7, 'same', [48, 22, 36])
].join('');

const rightRows = [
  row(1, 'same', [38, 60, 28]),
  row(2, 'same', [22, 84]),
  row(3, 'add', [32, -66, 30]),
  row(4, 'same', [66, 30, 24]),
  row(5, 'add', [44, -44, 28]),
  row(6, 'same', [26, 56]),
  row(7, 'same', [48, 22, 36])
].join('');

const ogHtml = `<!doctype html>
<html><head><meta charset="utf-8"><style>
${fontFaces}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: 1200px; height: 630px; overflow: hidden; }
body {
  font-family: 'Inter', sans-serif;
  color: #f9fafb;
  background:
    radial-gradient(900px 520px at -8% -20%, rgba(79, 70, 229, 0.32), transparent 62%),
    radial-gradient(760px 520px at 112% 118%, rgba(109, 40, 217, 0.30), transparent 60%),
    #030712;
  position: relative;
}
.grid {
  position: absolute; inset: 0;
  background-image:
    linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px);
  background-size: 48px 48px;
  mask-image: radial-gradient(ellipse 70% 80% at 30% 40%, #000 30%, transparent 80%);
}
.copy { position: absolute; left: 80px; top: 92px; width: 520px; }
.brand { display: flex; align-items: center; gap: 22px; }
.mark {
  width: 88px; height: 88px; border-radius: 22px; background: ${markGradient};
  box-shadow: 0 0 0 1px rgba(255,255,255,0.12) inset, 0 18px 50px -12px rgba(99, 102, 241, 0.65);
  display: grid; place-items: center;
}
.mark svg { width: 88px; height: 88px; }
h1 { font-size: 132px; font-weight: 750; letter-spacing: -0.055em; line-height: 1; }
.tagline {
  margin-top: 40px; font-size: 44px; line-height: 1.18; font-weight: 550;
  letter-spacing: -0.025em; color: #e5e7eb;
}
.tagline em { font-style: normal; color: #a5b4fc; }
.sub { margin-top: 22px; font-size: 22px; color: #9ca3af; letter-spacing: -0.005em; }
.url {
  position: absolute; left: 80px; bottom: 64px;
  font-family: 'JetBrains Mono', monospace; font-size: 24px; color: #9ca3af;
  display: flex; align-items: center; gap: 14px;
}
.url .dot { width: 9px; height: 9px; border-radius: 50%; background: #818cf8; box-shadow: 0 0 14px #818cf8; }
.panel {
  position: absolute; right: 64px; top: 100px; width: 500px; height: 430px;
  border-radius: 22px; background: rgba(17, 24, 39, 0.78);
  border: 1px solid rgba(255,255,255,0.09);
  box-shadow: 0 40px 90px -30px rgba(0,0,0,0.9), 0 0 0 1px rgba(129, 140, 248, 0.08);
  overflow: hidden; transform: perspective(1600px) rotateY(-9deg) rotateX(3deg);
  transform-origin: right center;
}
.bar {
  height: 46px; display: flex; align-items: center; gap: 8px; padding: 0 18px;
  border-bottom: 1px solid rgba(255,255,255,0.07); background: rgba(255,255,255,0.02);
}
.bar i { width: 11px; height: 11px; border-radius: 50%; background: rgba(255,255,255,0.14); }
.bar .stats { margin-left: auto; font-family: 'JetBrains Mono', monospace; font-size: 15px; }
.bar .stats b { font-weight: 600; }
.bar .stats .a { color: #4ade80; }
.bar .stats .d { color: #fb7185; margin-left: 10px; }
.cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); height: calc(100% - 46px); }
.col { padding: 18px 0; }
.col + .col { border-left: 1px solid rgba(255,255,255,0.07); }
.row { height: 46px; display: flex; align-items: center; gap: 7px; padding: 0 14px 0 0; }
.ln {
  width: 36px; text-align: right; font-family: 'JetBrains Mono', monospace;
  font-size: 13px; color: #4b5563;
}
.sign { width: 12px; font-family: 'JetBrains Mono', monospace; font-size: 15px; font-weight: 700; }
.w { height: 11px; border-radius: 6px; background: rgba(209, 213, 219, 0.22); flex: none; }
.row.del { background: rgba(244, 63, 94, 0.12); box-shadow: inset 3px 0 0 #fb7185; }
.row.add { background: rgba(34, 197, 94, 0.12); box-shadow: inset 3px 0 0 #4ade80; }
.row.del .sign { color: #fb7185; }
.row.add .sign { color: #4ade80; }
.row.del .w { background: rgba(251, 113, 133, 0.35); }
.row.add .w { background: rgba(74, 222, 128, 0.32); }
.row.del .w.hot { background: #fb7185; }
.row.add .w.hot { background: #4ade80; }
</style></head>
<body>
  <div class="grid"></div>
  <div class="copy">
    <div class="brand">
      <div class="mark"><svg viewBox="0 0 32 32">${glyph}</svg></div>
      <h1>Diff</h1>
    </div>
    <p class="tagline">Compare two texts and <em>see every change.</em></p>
    <p class="sub">Side by side, word level, right in your browser.</p>
  </div>
  <div class="url"><span class="dot"></span>diff.milanjovanovic.tech</div>
  <div class="panel">
    <div class="bar"><i></i><i></i><i></i>
      <span class="stats"><b class="a">+2</b><b class="d">-2</b></span>
    </div>
    <div class="cols">
      <div class="col">${leftRows}</div>
      <div class="col">${rightRows}</div>
    </div>
  </div>
</body></html>`;

const iconHtml = `<!doctype html>
<html><head><meta charset="utf-8"><style>
* { margin: 0; padding: 0; }
html, body { width: 180px; height: 180px; overflow: hidden; background: ${markGradient}; }
svg { display: block; width: 180px; height: 180px; }
</style></head>
<body><svg viewBox="0 0 32 32">${glyph}</svg></body></html>`;

function render(chrome, html, width, height, outFile) {
  const dir = mkdtempSync(join(tmpdir(), 'diff-og-'));
  try {
    const page = join(dir, 'page.html');
    writeFileSync(page, html);
    execFileSync(
      chrome,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        '--allow-file-access-from-files',
        `--user-data-dir=${join(dir, 'profile')}`,
        '--virtual-time-budget=3000',
        `--window-size=${width},${height}`,
        `--screenshot=${outFile}`,
        pathToFileURL(page).href
      ],
      { stdio: 'pipe' }
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const png = readFileSync(outFile);
  const w = png.readUInt32BE(16);
  const h = png.readUInt32BE(20);
  if (w !== width || h !== height) {
    throw new Error(`${outFile} is ${w}x${h}, expected ${width}x${height}`);
  }
  console.log(
    `wrote ${outFile} (${w}x${h}, ${(png.length / 1024).toFixed(1)} KiB)`
  );
}

const chrome = findChrome();
render(chrome, ogHtml, 1200, 630, join(publicDir, 'og.png'));
render(chrome, iconHtml, 180, 180, join(publicDir, 'apple-touch-icon.png'));
