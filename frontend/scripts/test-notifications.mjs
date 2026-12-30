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

console.log('--- Running RPSIT CONNECT Notifications & Communications Unit Tests ---');

const { notificationsApi } = await loadTsModule('src/services/notificationsApi.ts');

await test('notificationsApi.list builds category & unread_only query params', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  globalThis.fetch = async (url) => {
    capturedUrl = String(url);
    return new Response(
      JSON.stringify({ data: [], meta: { request_id: 'n1' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  try {
    await notificationsApi.list({ unread_only: true, category: 'sla', page: 2, page_size: 20 });
    assert.equal(capturedUrl, '/api/v1/notifications?unread_only=true&category=sla&page=2&page_size=20');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('notificationsApi markRead, markAllRead, archive, and preferences use PATCH/DELETE', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method });
    return new Response(
      JSON.stringify({ data: { id: 'n-1', archived: true }, meta: { request_id: 'n2' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  try {
    await notificationsApi.markRead('n-1');
    await notificationsApi.markAllRead();
    await notificationsApi.archive('n-1');
    await notificationsApi.updatePreferences({ email_enabled: false, sla_reminders: true });
    assert.deepEqual(calls, [
      { url: '/api/v1/notifications/n-1/read', method: 'PATCH' },
      { url: '/api/v1/notifications/read-all', method: 'PATCH' },
      { url: '/api/v1/notifications/n-1', method: 'DELETE' },
      { url: '/api/v1/notifications/preferences', method: 'PATCH' },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('notificationsApi admin analytics, retry, and announcements hit canonical endpoints', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method });
    return new Response(
      JSON.stringify({ data: {}, meta: { request_id: 'n3' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  try {
    await notificationsApi.getAdminAnalytics();
    await notificationsApi.retryFailed('n-9');
    await notificationsApi.createAnnouncement({
      title: 'Water Maintenance',
      body: 'Scheduled shutoff.',
      audience: 'students',
      priority: 'high',
    });
    assert.deepEqual(calls, [
      { url: '/api/v1/notifications/admin/analytics', method: 'GET' },
      { url: '/api/v1/notifications/admin/retry/n-9', method: 'POST' },
      { url: '/api/v1/announcements', method: 'POST' },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

console.log(`\nNotifications unit tests summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
