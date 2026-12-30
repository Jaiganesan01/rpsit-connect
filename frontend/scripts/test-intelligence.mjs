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

console.log('--- Running RPSIT CONNECT Intelligence & Automation Unit Tests ---');

const { intelligenceApi } = await loadTsModule('src/services/intelligenceApi.ts');

await test('intelligenceApi fetches overview, location insights, and SLA insights cleanly', async () => {
  const originalFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return new Response(
      JSON.stringify({ data: { data_status: 'insufficient_data' }, meta: { request_id: 'r1' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  try {
    await intelligenceApi.getOverview();
    await intelligenceApi.getLocationInsights();
    await intelligenceApi.getSlaInsights();
    assert.deepEqual(urls, [
      '/api/v1/intelligence/overview',
      '/api/v1/intelligence/location-insights',
      '/api/v1/intelligence/sla-insights',
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('intelligenceApi approves/converts and rejects recommendations via canonical routes', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method, body: JSON.parse(init.body) });
    return new Response(
      JSON.stringify({ data: { id: 'rec-1', status: 'ok' }, meta: { request_id: 'r2' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  try {
    await intelligenceApi.approveRecommendation('rec-1', { convert_to_ticket: true });
    await intelligenceApi.rejectRecommendation('rec-2', { reason: 'Already scheduled.' });
    assert.equal(calls[0].url, '/api/v1/intelligence/recommendations/rec-1/approve');
    assert.equal(calls[0].body.convert_to_ticket, true);
    assert.equal(calls[1].url, '/api/v1/intelligence/recommendations/rec-2/reject');
    assert.equal(calls[1].body.reason, 'Already scheduled.');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('intelligenceApi executes automation rule with idempotency key and handles 403 errors', async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody;
  globalThis.fetch = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({ error: { code: 'PERMISSION_DENIED', message: 'Forbidden', request_id: 'r3' } }),
      { status: 403, headers: { 'content-type': 'application/json' } },
    );
  };
  try {
    await assert.rejects(
      () => intelligenceApi.executeAutomationRule('rule-1', 'idem-123'),
      (err) => err.code === 'PERMISSION_DENIED',
    );
    assert.equal(capturedBody.idempotency_key, 'idem-123');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

console.log(`\nIntelligence & Automation unit tests summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
