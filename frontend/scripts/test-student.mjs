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

console.log('--- Running RPSIT CONNECT Student Portal Unit Tests ---');

const config = await loadTsModule('src/features/portal-student/studentConfig.ts');
const studentApiModule = await loadTsModule('src/services/studentApi.ts');
const aiApiModule = await loadTsModule('src/services/aiIntakeApi.ts');

await test('validateImageFile accepts JPEG/PNG/WebP under 10 MB and rejects SVG/oversized', () => {
  assert.equal(config.validateImageFile({ type: 'image/jpeg', size: 1024 }).valid, true);
  assert.equal(config.validateImageFile({ type: 'image/png', size: 2048 }).valid, true);
  assert.equal(config.validateImageFile({ type: 'image/webp', size: 4096 }).valid, true);
  assert.equal(config.validateImageFile({ type: 'image/svg+xml', size: 100 }).valid, false);
  assert.equal(config.validateImageFile({ type: 'image/jpeg', size: 0 }).valid, false);
  assert.equal(
    config.validateImageFile({ type: 'image/png', size: 11 * 1024 * 1024 }).valid,
    false,
  );
});

await test('validateAudioFile accepts WebM/OGG/WAV/MP4/MP3 with codec suffix and rejects invalid types', () => {
  assert.equal(config.validateAudioFile({ type: 'audio/webm;codecs=opus', size: 2048 }).valid, true);
  assert.equal(config.validateAudioFile({ type: 'audio/ogg', size: 1024 }).valid, true);
  assert.equal(config.validateAudioFile({ type: 'audio/wav', size: 1024 }).valid, true);
  assert.equal(config.validateAudioFile({ type: 'text/plain', size: 100 }).valid, false);
  assert.equal(
    config.validateAudioFile({ type: 'audio/webm', size: 16 * 1024 * 1024 }).valid,
    false,
  );
});

await test('validateComplaintForm blocks empty fields, unconfigured location missing detail, and unconfirmed AI draft', () => {
  const emptyErrors = config.validateComplaintForm({
    title: '',
    description: 'short',
    departmentId: '',
    categoryId: '',
    locationId: '',
    locationDetail: '',
    hasLocationsConfigured: false,
    aiAssisted: true,
    userConfirmedAi: false,
  });

  assert.ok(emptyErrors.title);
  assert.ok(emptyErrors.departmentId);
  assert.ok(emptyErrors.categoryId);
  assert.ok(emptyErrors.locationDetail);
  assert.ok(emptyErrors.description);
  assert.ok(emptyErrors.userConfirmedAi);
});

await test('validateComplaintForm passes valid confirmed complaint payload', () => {
  const errors = config.validateComplaintForm({
    title: 'Projector not turning on',
    description: 'The ceiling projector in the room shows no power indicator during lecture.',
    departmentId: 'dept-uuid',
    categoryId: 'cat-uuid',
    locationId: '',
    locationDetail: 'User-entered room detail',
    hasLocationsConfigured: false,
    aiAssisted: true,
    userConfirmedAi: true,
  });
  assert.deepEqual(errors, {});
});

await test('CANONICAL_TIMELINE_ORDER matches Prompt 01 & 06 7-stage lifecycle', () => {
  assert.deepEqual(config.CANONICAL_TIMELINE_ORDER, [
    'submitted',
    'ai_classified',
    'pending_assignment',
    'assigned',
    'in_progress',
    'resolved',
    'verified_closed',
  ]);
});

await test('studentApi.listMyTickets builds clean filtered query strings', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';

  globalThis.fetch = async (url) => {
    capturedUrl = String(url);
    return new Response(
      JSON.stringify({
        data: [],
        pagination: {
          page: 2,
          page_size: 10,
          total_items: 0,
          total_pages: 1,
          has_next: false,
          has_prev: true,
        },
        meta: { request_id: 'req-list' },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    await studentApiModule.studentApi.listMyTickets({
      page: 2,
      page_size: 10,
      status: 'in_progress',
      search: 'water',
      sort: '-updated_at',
    });
    assert.equal(
      capturedUrl,
      '/api/v1/tickets?page=2&page_size=10&status=in_progress&search=water&sort=-updated_at',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('studentApi.confirmResolution and reopenTicket send optimistic version & transition status', async () => {
  const originalFetch = globalThis.fetch;
  const bodies = [];

  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(
      JSON.stringify({ data: { id: 't1' }, meta: { request_id: 'req-t' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    await studentApiModule.studentApi.confirmResolution('t1', 3);
    await studentApiModule.studentApi.reopenTicket('t1', 'Issue still persists after check.', 4);
    assert.deepEqual(bodies[0], { to_status: 'verified_closed', expected_version: 3 });
    assert.deepEqual(bodies[1], {
      to_status: 'reopened',
      reason: 'Issue still persists after check.',
      expected_version: 4,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('aiIntakeApi calls draft endpoints and surfaces unavailable backend errors honestly', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain' } });

  try {
    await assert.rejects(
      () => aiApiModule.aiIntakeApi.transcribeAudio('att-1', 'tanglish'),
      (err) => err.code === 'BACKEND_UNAVAILABLE',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

console.log(`\nStudent Portal unit tests summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
