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

console.log('--- Running RPSIT CONNECT Auth Unit Tests ---');

const authConfig = await loadTsModule('src/features/auth/authConfig.ts');
const apiClient = await loadTsModule('src/services/apiClient.ts');

await test('LOGIN_PORTAL_TYPES exposes exactly the 6 required login portals', () => {
  const ids = authConfig.LOGIN_PORTAL_TYPES.map((p) => p.id);
  assert.deepEqual(ids, [
    'student',
    'faculty_staff',
    'technician',
    'hod',
    'system_admin',
    'principal',
  ]);
});

await test('Only student portal allows public registration request entry', () => {
  const allowed = authConfig.LOGIN_PORTAL_TYPES.filter((p) => p.allowsPublicRegistration).map(
    (p) => p.id,
  );
  assert.deepEqual(allowed, ['student']);
});

await test('isValidLoginPortalType accepts valid portals and rejects arbitrary roles', () => {
  assert.equal(authConfig.isValidLoginPortalType('student'), true);
  assert.equal(authConfig.isValidLoginPortalType('principal'), true);
  assert.equal(authConfig.isValidLoginPortalType('superadmin'), false);
  assert.equal(authConfig.isValidLoginPortalType(null), false);
});

await test('getDashboardRouteForRole maps verified backend roles strictly', () => {
  assert.equal(authConfig.getDashboardRouteForRole('student'), '/student/dashboard');
  assert.equal(authConfig.getDashboardRouteForRole('faculty_staff'), '/faculty/dashboard');
  assert.equal(authConfig.getDashboardRouteForRole('technician'), '/technician/dashboard');
  assert.equal(authConfig.getDashboardRouteForRole('hod'), '/department/dashboard');
  assert.equal(authConfig.getDashboardRouteForRole('facility_manager'), '/department/dashboard');
  assert.equal(authConfig.getDashboardRouteForRole('system_admin'), '/admin/dashboard');
  assert.equal(authConfig.getDashboardRouteForRole('principal'), '/principal/dashboard');
});

await test('getDashboardRouteForRole fails closed for missing or unknown roles', () => {
  assert.equal(authConfig.getDashboardRouteForRole(undefined), null);
  assert.equal(authConfig.getDashboardRouteForRole(null), null);
  assert.equal(authConfig.getDashboardRouteForRole(''), null);
  assert.equal(authConfig.getDashboardRouteForRole('unknown_role'), null);
});

await test('evaluatePasswordPolicy enforces 12+ chars, mixed case, digit, and symbol', () => {
  assert.equal(authConfig.evaluatePasswordPolicy('short1A!').isValid, false);
  assert.equal(authConfig.evaluatePasswordPolicy('alllowercase123!').isValid, false);
  assert.equal(authConfig.evaluatePasswordPolicy('ALLUPPERCASE123!').isValid, false);
  assert.equal(authConfig.evaluatePasswordPolicy('NoDigitsHere!!').isValid, false);
  assert.equal(authConfig.evaluatePasswordPolicy('NoSymbolsHere123').isValid, false);
  assert.equal(authConfig.evaluatePasswordPolicy('CampusTest#2026').isValid, true);
});

await test('mapApiErrorCodeToBanner handles all canonical authentication states', () => {
  assert.equal(authConfig.mapApiErrorCodeToBanner('INVALID_CREDENTIALS'), 'invalid_credentials');
  assert.equal(authConfig.mapApiErrorCodeToBanner('ACCOUNT_NOT_VERIFIED'), 'account_not_verified');
  assert.equal(authConfig.mapApiErrorCodeToBanner('ACCOUNT_DISABLED'), 'account_disabled');
  assert.equal(authConfig.mapApiErrorCodeToBanner('ACCOUNT_LOCKED'), 'account_locked');
  assert.equal(authConfig.mapApiErrorCodeToBanner('AUTHENTICATION_REQUIRED'), 'session_expired');
  assert.equal(authConfig.mapApiErrorCodeToBanner('PASSWORD_CHANGE_REQUIRED'), 'password_change_required');
  assert.equal(authConfig.mapApiErrorCodeToBanner('INVITATION_EXPIRED'), 'invitation_expired');
  assert.equal(authConfig.mapApiErrorCodeToBanner('INVITATION_INVALID'), 'invitation_invalid');
  assert.equal(authConfig.mapApiErrorCodeToBanner('MFA_INVALID'), 'mfa_invalid');
  assert.equal(authConfig.mapApiErrorCodeToBanner('RATE_LIMITED'), 'rate_limited');
  assert.equal(authConfig.mapApiErrorCodeToBanner('CSRF_INVALID'), 'csrf_invalid');
  assert.equal(authConfig.mapApiErrorCodeToBanner('NETWORK_ERROR'), 'network_error');
  assert.equal(authConfig.mapApiErrorCodeToBanner(undefined, 503), 'backend_unavailable');
  assert.equal(authConfig.mapApiErrorCodeToBanner(undefined, 404), 'backend_unavailable');
  assert.equal(authConfig.mapApiErrorCodeToBanner('UNEXPECTED'), 'generic_error');
});

await test('apiRequest uses credentials: include and attaches X-CSRF-Token on POST', async () => {
  const originalFetch = globalThis.fetch;
  const originalDocument = globalThis.document;
  let capturedInit;
  let capturedUrl;

  globalThis.document = { cookie: 'rpsit_csrf_token=csrf-unit-test-token' };
  globalThis.fetch = async (url, init) => {
    capturedUrl = url;
    capturedInit = init;
    return new Response(
      JSON.stringify({ data: { ok: true }, meta: { request_id: 'req-test' } }),
      {
        status: 200,
        headers: { 'content-type': 'application/json' },
      },
    );
  };

  try {
    const res = await apiClient.apiRequest('/auth/login', {
      method: 'POST',
      body: { identifier: 'test' },
    });
    assert.equal(capturedUrl, '/api/v1/auth/login');
    assert.equal(capturedInit.credentials, 'include');
    assert.equal(capturedInit.headers['X-CSRF-Token'], 'csrf-unit-test-token');
    assert.equal(res.data.ok, true);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.document = originalDocument;
  }
});

await test('apiRequest maps non-JSON 404/503 responses to BACKEND_UNAVAILABLE', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain' } });

  try {
    await assert.rejects(
      () => apiClient.apiRequest('/auth/me'),
      (err) => err instanceof apiClient.ApiError && err.code === 'BACKEND_UNAVAILABLE',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('apiRequest maps structured backend error envelopes accurately', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          code: 'ACCOUNT_LOCKED',
          message: 'Account locked temporarily.',
          request_id: 'req-123',
        },
      }),
      { status: 403, headers: { 'content-type': 'application/json' } },
    );

  try {
    await assert.rejects(
      () => apiClient.apiRequest('/auth/login', { method: 'POST', body: {} }),
      (err) =>
        err instanceof apiClient.ApiError &&
        err.code === 'ACCOUNT_LOCKED' &&
        err.status === 403 &&
        err.requestId === 'req-123',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

console.log(`\nAuth unit tests summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
