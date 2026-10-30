import { mkdir } from 'node:fs/promises';
import sharp from 'sharp';

const GRADIENT = `
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#7c5cff"/>
      <stop offset="1" stop-color="#38e8c8"/>
    </linearGradient>
  </defs>`;

const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  ${GRADIENT}
  <rect width="1024" height="1024" fill="url(#g)"/>
  <path d="M512 192l73.6 198.4L784 464l-198.4 73.6L512 736l-73.6-198.4L240 464l198.4-73.6L512 192Z" fill="#fff" opacity="0.96"/>
  <path d="M752 672l27.2 68.8L848 768l-68.8 27.2L752 864l-27.2-68.8L656 768l68.8-27.2L752 672Z" fill="#fff" opacity="0.75"/>
</svg>`;

const SPLASH = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2732 2732" width="2732" height="2732">
  <rect width="2732" height="2732" fill="#07070c"/>
  <rect x="1116" y="1116" width="500" height="500" rx="120" fill="url(#g)"/>
  ${GRADIENT}
  <path d="M1366 1194l36 96.8L1498 1327l-96.8 36L1366 1460l-36-96.8L1234 1327l96.8-36L1366 1194Z" fill="#fff" opacity="0.96"/>
</svg>`;

await mkdir('resources', { recursive: true });
await sharp(Buffer.from(ICON)).png().toFile('resources/icon.png');
await sharp(Buffer.from(SPLASH)).png().toFile('resources/splash.png');
await sharp(Buffer.from(ICON)).resize(512, 512).png().toFile('resources/icon-only.png');
console.log('Wrote resources/icon.png, resources/splash.png, resources/icon-only.png');
