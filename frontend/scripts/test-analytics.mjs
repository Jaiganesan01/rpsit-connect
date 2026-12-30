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

console.log('--- Running RPSIT CONNECT Advanced Analytics & Reports Unit Tests ---');

const { analyticsApi } = await loadTsModule('src/services/analyticsApi.ts');

await test('analyticsApi builds executive-overview and trend queries cleanly', async () => {
  const originalFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return new Response(JSON.stringify({ data: {}, meta: { request_id: 'a1' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    await analyticsApi.getExecutiveOverview({ department_id: 'd-1', priority: 'high' });
    await analyticsApi.getTrends({ granularity: 'weekly', date_from: '2026-01-01' });
    assert.equal(urls[0], '/api/v1/analytics/executive-overview?department_id=d-1&priority=high');
    assert.equal(urls[1], '/api/v1/analytics/complaints/trends?date_from=2026-01-01&granularity=weekly');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('analyticsApi previewReport, generateReport, and createSchedule hit canonical routes', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ data: { id: 'rep-1' }, meta: { request_id: 'a2' } }), {
      status: 201,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    await analyticsApi.previewReport({ report_type: 'overall_complaints' });
    await analyticsApi.generateReport({ report_type: 'sla_compliance', format: 'xlsx' });
    await analyticsApi.createSchedule({
      name: 'Weekly SLA',
      report_type: 'sla_compliance',
      format: 'pdf',
      frequency: 'weekly',
    });
    assert.equal(calls[0].url, '/api/v1/reports/generate');
    assert.equal(calls[0].body.preview_only, true);
    assert.equal(calls[1].body.format, 'xlsx');
    assert.equal(calls[1].body.preview_only, false);
    assert.equal(calls[2].url, '/api/v1/reports/schedules');
    assert.equal(calls[2].body.frequency, 'weekly');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('analyticsApi getReportDownloadUrl formats canonical download path', () => {
  const url = analyticsApi.getReportDownloadUrl('rep-123');
  assert.equal(url, '/api/v1/reports/rep-123/download');
});

console.log(`\nAnalytics & Reports unit tests summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
