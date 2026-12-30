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

console.log('--- Running RPSIT CONNECT Admin & Principal Portal Unit Tests ---');

const config = await loadTsModule('src/features/admin/adminConfig.ts');
const adminApiModule = await loadTsModule('src/services/adminApi.ts');

await test('Principal can edit all roles while System Admin cannot edit Principal permissions', () => {
  assert.equal(config.canEditRolePermissions('principal', 'principal'), true);
  assert.equal(config.canEditRolePermissions('principal', 'system_admin'), true);
  assert.equal(config.canEditRolePermissions('system_admin', 'principal'), false);
  assert.equal(config.canEditRolePermissions('system_admin', 'hod'), true);
  assert.equal(config.canEditRolePermissions('hod', 'technician'), false);
  assert.equal(config.canEditRolePermissions('student', 'student'), false);
});

await test('hasAdminPermission grants Principal full authority and enforces exact keys otherwise', () => {
  assert.equal(config.hasAdminPermission('principal', [], 'audit_logs:read:all'), true);
  assert.equal(config.hasAdminPermission('system_admin', ['analytics:read:all'], 'analytics:export'), false);
  assert.equal(config.hasAdminPermission('system_admin', ['analytics:export'], 'analytics:export'), true);
});

await test('escapeCsvCell neutralizes spreadsheet formula injection characters', () => {
  assert.equal(config.escapeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(config.escapeCsvCell('+1+1'), '"\'+1+1"');
  assert.equal(config.escapeCsvCell('@SUM(A1)'), '"\'@SUM(A1)"');
  assert.equal(config.escapeCsvCell('Normal Dept'), '"Normal Dept"');
});

await test('getHomeDashboardForAdminRole routes each leadership role accurately', () => {
  assert.equal(config.getHomeDashboardForAdminRole('principal'), '/principal/dashboard');
  assert.equal(config.getHomeDashboardForAdminRole('system_admin'), '/admin/dashboard');
  assert.equal(config.getHomeDashboardForAdminRole('hod'), '/department/dashboard');
  assert.equal(config.getHomeDashboardForAdminRole('facility_manager'), '/department/dashboard');
});

await test('adminApi.listTickets sends unassigned_only and filter query parameters', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  globalThis.fetch = async (url) => {
    capturedUrl = String(url);
    return new Response(
      JSON.stringify({
        data: [],
        pagination: {
          page: 1,
          page_size: 15,
          total_items: 0,
          total_pages: 1,
          has_next: false,
          has_prev: false,
        },
        meta: { request_id: 'req-a' },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  try {
    await adminApiModule.adminApi.listTickets({
      page: 1,
      page_size: 15,
      priority: 'critical',
      unassigned_only: true,
    });
    assert.ok(
      capturedUrl.includes('priority=critical') && capturedUrl.includes('unassigned_only=true'),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('adminApi.transitionTicket sends rejection reason and optimistic version', async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = null;
  globalThis.fetch = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return new Response(
      JSON.stringify({ data: { id: 't1' }, meta: { request_id: 'req-rej' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  try {
    await adminApiModule.adminApi.transitionTicket('t1', {
      to_status: 'rejected',
      reason: 'Duplicate request already tracked.',
      expected_version: 5,
    });
    assert.deepEqual(capturedBody, {
      to_status: 'rejected',
      reason: 'Duplicate request already tracked.',
      expected_version: 5,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

console.log(`\nAdmin & Principal Portal unit tests summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
