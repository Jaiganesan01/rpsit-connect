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

console.log('--- Running RPSIT CONNECT Faculty & Staff Portal Unit Tests ---');

const facultyConfig = await loadTsModule('src/features/portal-faculty/facultyConfig.ts');
const facultyApiModule = await loadTsModule('src/services/facultyApi.ts');

await test('Department permissions fail closed when absent or empty', () => {
  assert.equal(facultyConfig.canReadDepartmentRequests(undefined), false);
  assert.equal(facultyConfig.canReadDepartmentRequests([]), false);
  assert.equal(facultyConfig.canSubmitDepartmentRequest(['tickets:create']), false);
  assert.equal(facultyConfig.canPostTicketComment(['tickets:read:own']), false);
});

await test('Department permissions enable only when backend grants exact key', () => {
  assert.equal(
    facultyConfig.canReadDepartmentRequests(['tickets:read:department']),
    true,
  );
  assert.equal(
    facultyConfig.canSubmitDepartmentRequest(['tickets:create:department']),
    true,
  );
  assert.equal(
    facultyConfig.canPostTicketComment(['comments:create']),
    true,
  );
});

await test('facultyApi.listDepartmentRequests reuses /tickets with scope=department and category filter', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';

  globalThis.fetch = async (url) => {
    capturedUrl = String(url);
    return new Response(
      JSON.stringify({
        data: [],
        pagination: {
          page: 1,
          page_size: 10,
          total_items: 0,
          total_pages: 1,
          has_next: false,
          has_prev: false,
        },
        meta: { request_id: 'req-dept' },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    await facultyApiModule.facultyApi.listDepartmentRequests({
      page: 1,
      page_size: 10,
      category_id: 'cat-it',
      status: 'assigned',
    });
    assert.equal(
      capturedUrl,
      '/api/v1/tickets?page=1&page_size=10&status=assigned&category_id=cat-it&scope=department',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('facultyApi.addTicketComment posts non-internal comment cleanly', async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = null;
  let capturedUrl = '';

  globalThis.fetch = async (url, init) => {
    capturedUrl = String(url);
    capturedBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({ data: { id: 'c1' }, meta: { request_id: 'req-c' } }),
      { status: 201, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    await facultyApiModule.facultyApi.addTicketComment('t-99', 'Projector cable checked.');
    assert.equal(capturedUrl, '/api/v1/tickets/t-99/comments');
    assert.deepEqual(capturedBody, {
      body: 'Projector cable checked.',
      is_internal: false,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('facultyApi.getProfile reports BACKEND_UNAVAILABLE honestly on 404', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain' } });

  try {
    await assert.rejects(
      () => facultyApiModule.facultyApi.getProfile(),
      (err) => err.code === 'BACKEND_UNAVAILABLE',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

console.log(`\nFaculty Portal unit tests summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
