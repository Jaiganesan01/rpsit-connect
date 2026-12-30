import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  } else {
    console.log(`PASS: ${message}`);
  }
}

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  // PNG signature check (8 bytes) + IHDR width/height (big-endian uint32 at offset 16 and 20)
  const isPng =
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47;
  if (!isPng) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

console.log('--- Verifying RPSIT CONNECT PWA Build Artifacts ---');

assert(fs.existsSync(distDir), 'dist/ directory exists');

const manifestPath = path.join(distDir, 'manifest.webmanifest');
assert(fs.existsSync(manifestPath), 'dist/manifest.webmanifest exists');

if (fs.existsSync(manifestPath)) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert(manifest.name === 'RPSIT CONNECT', 'manifest.name is "RPSIT CONNECT"');
  assert(manifest.short_name === 'RPSIT Connect', 'manifest.short_name is "RPSIT Connect"');
  assert(manifest.display === 'standalone', 'manifest.display is "standalone"');
  assert(manifest.start_url === '/', 'manifest.start_url is "/"');
  assert(manifest.theme_color === '#172B78', 'manifest.theme_color is "#172B78"');
  assert(manifest.background_color === '#F5F7FC', 'manifest.background_color is "#F5F7FC"');
  assert(Array.isArray(manifest.icons) && manifest.icons.length >= 3, 'manifest defines >= 3 icons');

  for (const icon of manifest.icons ?? []) {
    const iconRel = icon.src.replace(/^\//, '');
    const iconAbs = path.join(distDir, iconRel);
    assert(fs.existsSync(iconAbs), `Icon exists: ${icon.src}`);
    if (icon.type === 'image/png' && fs.existsSync(iconAbs)) {
      const dims = readPngDimensions(iconAbs);
      assert(
        dims && `${dims.width}x${dims.height}` === icon.sizes,
        `Icon ${icon.src} dimensions match ${icon.sizes}`,
      );
    }
  }
}

const appleTouch = path.join(distDir, 'icons', 'apple-touch-icon.png');
assert(fs.existsSync(appleTouch), 'dist/icons/apple-touch-icon.png exists');

const favicon = path.join(distDir, 'icons', 'favicon.svg');
assert(fs.existsSync(favicon), 'dist/icons/favicon.svg exists');

const offlinePath = path.join(distDir, 'offline.html');
assert(fs.existsSync(offlinePath), 'dist/offline.html exists');
if (fs.existsSync(offlinePath)) {
  const offlineHtml = fs.readFileSync(offlinePath, 'utf8');
  assert(
    offlineHtml.includes('offline') && offlineHtml.includes('internet connection'),
    'offline.html honestly communicates internet requirement',
  );
}

const swPath = path.join(distDir, 'sw.js');
assert(fs.existsSync(swPath), 'dist/sw.js exists');
if (fs.existsSync(swPath)) {
  const sw = fs.readFileSync(swPath, 'utf8');
  assert(sw.includes("'/api/'") && sw.includes("'/auth/'"), 'sw.js explicitly excludes /api/ and /auth/');
  assert(sw.includes("request.mode === 'navigate'"), 'sw.js handles navigate requests network-first');
  assert(sw.includes('/offline.html'), 'sw.js references /offline.html fallback');
  assert(sw.includes("addEventListener('push'"), 'sw.js includes push listener readiness');
  assert(sw.includes('SKIP_WAITING'), 'sw.js supports controlled update activation');
}

const indexPath = path.join(distDir, 'index.html');
assert(fs.existsSync(indexPath), 'dist/index.html exists');
if (fs.existsSync(indexPath)) {
  const indexHtml = fs.readFileSync(indexPath, 'utf8');
  assert(indexHtml.includes('rel="manifest"'), 'index.html links manifest');
  assert(indexHtml.includes('viewport-fit=cover'), 'index.html supports safe-area viewport-fit=cover');
  assert(indexHtml.includes('apple-touch-icon'), 'index.html links apple-touch-icon');
}

if (process.exitCode && process.exitCode !== 0) {
  console.error('\nPWA verification FAILED.');
} else {
  console.log('\nAll PWA verification checks PASSED.');
}
