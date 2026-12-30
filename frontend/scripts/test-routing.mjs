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

console.log('--- Running RPSIT CONNECT Smart Routing Unit Tests ---');

const { routingApi } = await loadTsModule('src/services/routingApi.ts');

await test('routingApi.recommend posts ticket and optional classification ID', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedMethod = '';
  let capturedBody;
  globalThis.fetch = async (url, init) => {
    capturedUrl = String(url);
    capturedMethod = init.method;
    capturedBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        data: {
          id: 'rec-1',
          routing_status: 'pending_department',
          requires_human_approval: true,
          candidates: [
            {
              technician_id: 'tech-1',
              is_eligible: true,
              availability_status: 'unknown',
              sla_urgency_flag: 'not_configured',
            },
          ],
        },
        meta: { request_id: 'req-rt-1' },
      }),
      { status: 201, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    const res = await routingApi.recommend({ ticket_id: 't-1', classification_id: 'cls-1' });
    assert.equal(capturedUrl, '/api/v1/routing/recommend');
    assert.equal(capturedMethod, 'POST');
    assert.deepEqual(capturedBody, { ticket_id: 't-1', classification_id: 'cls-1' });
    assert.equal(res.data.candidates[0].availability_status, 'unknown');
    assert.equal(res.data.candidates[0].sla_urgency_flag, 'not_configured');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('routingApi confirmDepartment, assign, override, reject hit canonical endpoints', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(init.body) : null });
    return new Response(
      JSON.stringify({ data: { id: 'rec-1' }, meta: { request_id: 'req-rt-2' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    await routingApi.confirmDepartment('rec-1', { department_id: 'dept-1', reason: 'Confirmed' });
    await routingApi.assign('rec-1', { technician_id: 'tech-1', expected_version: 2 });
    await routingApi.override('rec-1', { technician_id: 'tech-2', expected_version: 2, reason: 'Closer shift' });
    await routingApi.reject('rec-1', { reason: 'Insufficient complaint detail' });

    assert.equal(calls[0].url, '/api/v1/routing/recommendations/rec-1/confirm-department');
    assert.equal(calls[1].url, '/api/v1/routing/recommendations/rec-1/assign');
    assert.equal(calls[1].body.expected_version, 2);
    assert.equal(calls[2].url, '/api/v1/routing/recommendations/rec-1/override');
    assert.equal(calls[2].body.reason, 'Closer shift');
    assert.equal(calls[3].url, '/api/v1/routing/recommendations/rec-1/reject');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('routingApi skills, availability, config, and listRecommendations preserve query params', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method });
    return new Response(
      JSON.stringify({ data: [], meta: { request_id: 'req-rt-3' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    await routingApi.listRecommendations({ page: 2, page_size: 10, routing_status: 'manual_review_required' });
    await routingApi.addTechnicianSkill('tech-1', {
      department_id: 'dept-1',
      skill_code: 'WIFI',
      skill_name: 'Wi-Fi',
      proficiency_level: 'advanced',
      is_verified: true,
    });
    await routingApi.updateTechnicianAvailability('tech-1', {
      availability_status: 'available',
      is_routing_eligible: true,
      max_active_tickets: 5,
    });
    await routingApi.updateConfig({ weights: { skill_match: 50 }, auto_assign_enabled: false });

    assert.equal(
      calls[0].url,
      '/api/v1/routing/recommendations?page=2&page_size=10&routing_status=manual_review_required',
    );
    assert.equal(calls[1].url, '/api/v1/routing/technicians/tech-1/skills');
    assert.equal(calls[1].method, 'POST');
    assert.equal(calls[2].url, '/api/v1/routing/technicians/tech-1/availability');
    assert.equal(calls[2].method, 'PUT');
    assert.equal(calls[3].url, '/api/v1/routing/config');
    assert.equal(calls[3].method, 'PATCH');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('routingApi surfaces 409 VERSION_CONFLICT errors cleanly', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          code: 'VERSION_CONFLICT',
          message: 'This ticket was modified concurrently.',
          request_id: 'req-conf',
        },
      }),
      { status: 409, headers: { 'content-type': 'application/json' } },
    );

  try {
    await assert.rejects(
      () => routingApi.assign('rec-1', { technician_id: 'tech-1', expected_version: 1 }),
      (err) => err.code === 'VERSION_CONFLICT',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

console.log(`\nSmart Routing unit tests summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
