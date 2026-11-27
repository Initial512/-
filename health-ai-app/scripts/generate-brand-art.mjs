import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

// Run with Node and a local Chromium executable. Expo consumes the committed PNGs.
const chrome = process.argv[2] ?? (process.platform === 'darwin'
  ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium');
const asset = name => new URL(`../assets/brand/${name}`, import.meta.url);
const { helmet, rim, visor, eyes } = JSON.parse(readFileSync(asset('mascot.json'), 'utf8'));
const gradient = (id, { top, bottom }) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/>
</linearGradient>`;
const circle = (radius, attributes) => `<circle cx="${helmet.cx}" cy="${helmet.cy}" r="${radius}" ${attributes}/>`;
const face = fill => `<rect x="${visor.x}" y="${visor.y}" width="${visor.width}" height="${visor.height}" rx="${visor.rx}" fill="${fill}"/>`;
const smile = stroke => `<path d="${eyes.smile.join(' ')}" fill="none" stroke="${stroke}" stroke-width="${eyes.strokeWidth}" stroke-linecap="round"/>`;
const artwork = `<defs>${gradient('helmet', helmet)}${gradient('visor', visor)}</defs>
  ${circle(helmet.r, 'fill="url(#helmet)"')}
  ${circle(rim.r, `fill="none" stroke="${visor.bottom}" stroke-opacity="${rim.opacity}" stroke-width="1"`)}
  ${face('url(#visor)')}
  ${smile(eyes.color)}`;
const monochrome = `<defs><mask id="face-cutout">
  ${circle(helmet.r, 'fill="white"')}
  ${face('black')}
  ${smile('white')}
</mask></defs><rect width="100" height="100" fill="white" mask="url(#face-cutout)"/>`;

const svg = (content, diameter, background) => {
  const extent = 100 / diameter;
  const start = (100 - extent) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="${start} ${start} ${extent} ${extent}">
  ${background ? `<rect x="${start}" y="${start}" width="${extent}" height="${extent}" fill="${background}"/>` : ''}
  ${content}
</svg>`;
};

const mascotSvg = svg(artwork, 1);
// Android's adaptive layers are 108dp with the central 66dp guaranteed visible.
const images = [
  { name: 'icon.png', source: svg(artwork, 0.76, '#DDEEFF'), opaque: true },
  { name: 'foreground.png', source: svg(artwork, 60 / 108) },
  { name: 'monochrome.png', source: svg(monochrome, 60 / 108) },
  { name: 'splash-icon.png', source: mascotSvg },
];

const temporary = mkdtempSync(join(tmpdir(), 'qingshi-brand-'));
try {
  const page = join(temporary, 'render.html');
  writeFileSync(page, `<!doctype html><meta charset="utf-8">
${images.map(({ name, source, opaque }) => `<img id="${name}" data-opaque="${!!opaque}" src="data:image/svg+xml;base64,${Buffer.from(source).toString('base64')}">`).join('\n')}
<script>
window.addEventListener('load', () => {
  for (const image of document.images) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1024;
    canvas.getContext('2d', { alpha: image.dataset.opaque !== 'true' }).drawImage(image, 0, 0);
    const result = document.createElement('output');
    result.dataset.name = image.id;
    result.textContent = canvas.toDataURL('image/png').split(',')[1];
    document.body.append(result);
  }
});
</script>`);
  const output = execFileSync(chrome, [
    '--headless', '--disable-gpu', '--no-first-run', `--user-data-dir=${join(temporary, 'chrome')}`,
    '--dump-dom', pathToFileURL(page).href,
  ], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] });
  const rendered = new Map(Array.from(output.matchAll(/<output data-name="([^"]+)">([A-Za-z0-9+/=]+)<\/output>/g),
    ([, name, data]) => [name, Buffer.from(data, 'base64')]));
  if (images.some(({ name }) => !rendered.has(name))) throw new Error('Chromium did not render all brand assets');
  for (const { name } of images) writeFileSync(asset(name), rendered.get(name));
  writeFileSync(asset('mascot.svg'), `${mascotSvg}\n`);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
