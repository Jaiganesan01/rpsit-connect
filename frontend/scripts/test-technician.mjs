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

console.log('--- Running RPSIT CONNECT Technician Portal Unit Tests ---');

const config = await loadTsModule('src/features/portal-technician/technicianConfig.ts');
const techApiModule = await loadTsModule('src/services/technicianApi.ts');

await test('getSlaBadgeMeta reports SLA not configured honestly when unset', () => {
  assert.deepEqual(config.getSlaBadgeMeta(null), {
    variant: 'neutral',
    label: 'SLA not configured',
  });
  assert.deepEqual(config.getSlaBadgeMeta('not_applicable'), {
    variant: 'neutral',
    label: 'SLA not configured',
  });
  assert.deepEqual(config.getSlaBadgeMeta('on_track', true), {
    variant: 'danger',
    label: 'Overdue',
  });
  assert.deepEqual(config.getSlaBadgeMeta('at_risk'), {
    variant: 'warning',
    label: 'At Risk',
  });
});

await test('validateResolutionInput enforces mandatory notes and optional required evidence', () => {
  const missingBoth = config.validateResolutionInput({
    notes: 'short',
    requiresEvidence: true,
    hasEvidence: false,
  });
  assert.ok(missingBoth.notes);
  assert.ok(missingBoth.evidence);

  const valid = config.validateResolutionInput({
    notes: 'Replaced faulty power switch and verified circuit load.',
    requiresEvidence: true,
    hasEvidence: true,
  });
  assert.deepEqual(valid, {});
});

await test('validateDelayReportInput enforces delay reason and next action', () => {
  const errs = config.validateDelayReportInput({
    delayReason: 'too short',
    expectedNextAction: '',
  });
  assert.ok(errs.delayReason);
  assert.ok(errs.expectedNextAction);
});

await test('technicianApi.listAssignedTickets forces scope=assigned and maps filter tabs accurately', async () => {
  const originalFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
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
        meta: { request_id: 'req-tech' },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    await techApiModule.technicianApi.listAssignedTickets({ filter: 'overdue' });
    await techApiModule.technicianApi.listAssignedTickets({ filter: 'critical_priority', sort: '-priority' });
    assert.ok(urls[0].includes('scope=assigned') && urls[0].includes('sla_status=breached'));
    assert.ok(
      urls[1].includes('scope=assigned') &&
        urls[1].includes('priority=critical') &&
        urls[1].includes('sort=-priority'),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('startWork and submitResolution send optimistic version and never close tickets directly', async () => {
  const originalFetch = globalThis.fetch;
  const bodies = [];
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(
      JSON.stringify({ data: { id: 't1' }, meta: { request_id: 'req-tr' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    await techApiModule.technicianApi.startWork('t1', 2);
    await techApiModule.technicianApi.submitResolution(
      't1',
      'Repaired leaking valve and tested water flow.',
      3,
    );
    assert.deepEqual(bodies[0], { to_status: 'in_progress', expected_version: 2 });
    assert.deepEqual(bodies[1], {
      to_status: 'resolved',
      resolution_notes: 'Repaired leaking valve and tested water flow.',
      expected_version: 3,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('addWorkNote preserves internal vs public flag and note_category', async () => {
  const originalFetch = globalThis.fetch;
  let sentBody = null;
  globalThis.fetch = async (_url, init) => {
    sentBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({ data: { id: 'n1' }, meta: { request_id: 'req-n' } }),
      { status: 201, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    await techApiModule.technicianApi.addWorkNote('t1', {
      body: 'Need replacement capacitor from stores.',
      is_internal: true,
      note_category: 'spare_parts',
    });
    assert.deepEqual(sentBody, {
      body: 'Need replacement capacitor from stores.',
      is_internal: true,
      note_category: 'spare_parts',
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

console.log(`\nTechnician Portal unit tests summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
