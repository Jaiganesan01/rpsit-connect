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

console.log('--- Running RPSIT CONNECT AI Classification Unit Tests ---');

const clsApi = await loadTsModule('src/services/classificationApi.ts');

await test('classificationApi.classifyComplaint sends multimodal payload with credentials', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedBody;
  globalThis.fetch = async (url, init) => {
    capturedUrl = String(url);
    capturedBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        data: {
          id: 'cls-1',
          classification_status: 'completed',
          confidence_level: 'medium',
          requires_user_review: true,
        },
        meta: { request_id: 'req-cls-1' },
      }),
      { status: 201, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    const res = await clsApi.classificationApi.classifyComplaint({
      text: 'Enga class la fan work aagala.',
      voice_transcription_id: 'tx-1',
      vision_analysis_ids: ['va-1'],
      language_hint: 'tanglish',
    });
    assert.equal(capturedUrl, '/api/v1/ai/classify-complaint');
    assert.deepEqual(capturedBody.vision_analysis_ids, ['va-1']);
    assert.equal(capturedBody.voice_transcription_id, 'tx-1');
    assert.equal(res.data.confidence_level, 'medium');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('classificationApi.confirmClassification and getAdminMetrics hit canonical endpoints', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method });
    return new Response(
      JSON.stringify({ data: { id: 'cls-1' }, meta: { request_id: 'req-c' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    await clsApi.classificationApi.confirmClassification('cls-1', {
      confirmed_title: 'Classroom Fan Not Working',
      confirmed_department_id: 'dept-elec',
    });
    await clsApi.classificationApi.getAdminMetrics();
    assert.equal(calls[0].url, '/api/v1/ai/classifications/cls-1/confirm');
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[1].url, '/api/v1/admin/ai/classification-metrics');
    assert.equal(calls[1].method, 'GET');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('classificationApi surfaces unconfigured provider error without fake predictions', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          code: 'AI_PROVIDER_UNCONFIGURED',
          message: 'Classifier API credentials missing.',
          request_id: 'req-err',
        },
      }),
      { status: 503, headers: { 'content-type': 'application/json' } },
    );

  try {
    await assert.rejects(
      () => clsApi.classificationApi.classifyComplaint({ text: 'Fan not working' }),
      (err) => err.code === 'AI_PROVIDER_UNCONFIGURED',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

console.log(`\nAI Classification unit tests summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
