import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

async function loadTsModule(entryRelPath) {
  const result = await build({
    entryPoints: [path.join(rootDir, entryRelPath)],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    alias: { '@': path.join(rootDir, 'src') },
    define: {
      'import.meta.env.VITE_API_BASE_URL': JSON.stringify(''),
    },
  });
  const code = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
  return import(dataUrl);
}

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    failed += 1;
  }
}

console.log('--- Running RPSIT CONNECT Vision AI Integration Unit Tests ---');

const visionApiModule = await loadTsModule('src/services/visionApi.ts');
const studentConfig = await loadTsModule('src/features/portal-student/studentConfig.ts');

await test('visionApi.analyzeImage sends FormData with consent and optional voice_transcription_id', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedInit;
  globalThis.fetch = async (url, init) => {
    capturedUrl = String(url);
    capturedInit = init;
    return new Response(
      JSON.stringify({
        data: {
          id: 'va-1',
          analysis_status: 'completed',
          image_quality: 'acceptable',
          detected_objects: ['chair'],
          visible_issue: 'Possible damaged chair',
          issue_description: 'Backrest appears loose.',
          requires_user_review: true,
        },
        meta: { request_id: 'req-vis-1' },
      }),
      { status: 201, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    const file = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' });
    const res = await visionApiModule.visionApi.analyzeImage({
      file,
      filename: 'chair.png',
      consentAccepted: true,
      voiceTranscriptionId: 'tx-99',
    });
    assert.equal(capturedUrl, '/api/v1/vision/analyze');
    assert.equal(capturedInit.credentials, 'include');
    assert.equal(capturedInit.body.get('consent_accepted'), 'true');
    assert.equal(capturedInit.body.get('voice_transcription_id'), 'tx-99');
    assert.equal(res.data.id, 'va-1');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('visionApi.analyzeImage surfaces unconfigured provider error with preserved analysis_id', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          code: 'AI_PROVIDER_UNCONFIGURED',
          message: 'Vision AI provider is not enabled yet.',
          details: [{ analysis_id: 'va-err-1', attachment_id: 'att-err-1' }],
          request_id: 'req-vis-err',
        },
      }),
      { status: 503, headers: { 'content-type': 'application/json' } },
    );

  try {
    const file = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' });
    await assert.rejects(
      () =>
        visionApiModule.visionApi.analyzeImage({
          file,
          filename: 'pipe.jpg',
          consentAccepted: true,
        }),
      (err) => err.code === 'AI_PROVIDER_UNCONFIGURED' && err.details?.[0]?.analysis_id === 'va-err-1',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('visionApi.confirmAnalysis and deleteAnalysis hit canonical endpoints', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method, body: init.body });
    return new Response(
      JSON.stringify({
        data: { id: 'va-1', analysis_status: 'confirmed', requires_user_review: true },
        meta: { request_id: 'req-c' },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    await visionApiModule.visionApi.confirmAnalysis('va-1', {
      edited_description: 'Broken desk hinge in corner.',
      suggested_department_id: 'dept-cm',
      suggested_category_id: 'cat-furn',
    });
    await visionApiModule.visionApi.deleteAnalysis('va-1');
    assert.equal(calls[0].url, '/api/v1/vision/analysis/va-1/confirm');
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[1].url, '/api/v1/vision/analysis/va-1');
    assert.equal(calls[1].method, 'DELETE');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('validateImageFile rejects SVG and empty files while allowing JPEG/PNG/WebP', () => {
  assert.equal(studentConfig.validateImageFile({ type: 'image/jpeg', size: 1200 }).valid, true);
  assert.equal(studentConfig.validateImageFile({ type: 'image/png', size: 1200 }).valid, true);
  assert.equal(studentConfig.validateImageFile({ type: 'image/webp', size: 1200 }).valid, true);
  assert.equal(studentConfig.validateImageFile({ type: 'image/svg+xml', size: 100 }).valid, false);
  assert.equal(studentConfig.validateImageFile({ type: 'image/png', size: 0 }).valid, false);
});

console.log(`\nVision AI unit tests summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
