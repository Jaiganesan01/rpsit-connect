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

console.log('--- Running RPSIT CONNECT Voice AI Integration Unit Tests ---');

const voiceApiModule = await loadTsModule('src/services/voiceApi.ts');
const studentConfig = await loadTsModule('src/features/portal-student/studentConfig.ts');

await test('voiceApi.createSession sends consent and credentials', async () => {
  const originalFetch = globalThis.fetch;
  let capturedInit;
  let capturedUrl = '';
  globalThis.fetch = async (url, init) => {
    capturedUrl = String(url);
    capturedInit = init;
    return new Response(
      JSON.stringify({
        data: {
          session_id: 'vs-1',
          status: 'active',
          language_preference: 'auto',
          expires_at: '2026-12-30T00:00:00Z',
          max_audio_upload_mb: 15,
          max_duration_seconds: 180,
          provider_configured: true,
        },
        meta: { request_id: 'req-v1' },
      }),
      { status: 201, headers: { 'content-type': 'application/json' } },
    );
  };
  try {
    const res = await voiceApiModule.voiceApi.createSession('auto', true);
    assert.equal(capturedUrl, '/api/v1/voice/sessions');
    assert.equal(capturedInit.credentials, 'include');
    assert.deepEqual(JSON.parse(capturedInit.body), {
      language_preference: 'auto',
      consent_accepted: true,
    });
    assert.equal(res.data.session_id, 'vs-1');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('voiceApi.transcribeRecording surfaces provider error envelopes cleanly without fake transcripts', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          code: 'AI_PROVIDER_UNCONFIGURED',
          message: 'Speech credentials missing.',
          details: [{ transcription_id: 'tx-1', session_id: 'vs-1', attachment_id: 'att-1' }],
          request_id: 'req-err',
        },
      }),
      { status: 503, headers: { 'content-type': 'application/json' } },
    );

  try {
    const blob = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], { type: 'audio/webm' });
    await assert.rejects(
      () =>
        voiceApiModule.voiceApi.transcribeRecording({
          file: blob,
          filename: 'voice.webm',
          languageHint: 'ta',
          consentAccepted: true,
          durationSeconds: 4,
        }),
      (err) => err.code === 'AI_PROVIDER_UNCONFIGURED' && err.details?.[0]?.transcription_id === 'tx-1',
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('voiceApi.confirmTranscription and deleteSession call canonical endpoints', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method, body: init.body });
    return new Response(
      JSON.stringify({
        data: { id: 'tx-1', processing_status: 'confirmed', requires_user_confirmation: true },
        meta: { request_id: 'req-c' },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  try {
    await voiceApiModule.voiceApi.confirmTranscription(
      'tx-1',
      'Enga classroom la fan work aagala. Please repair pannunga.',
      'tanglish',
    );
    await voiceApiModule.voiceApi.deleteSession('vs-1');
    assert.equal(calls[0].url, '/api/v1/voice/transcriptions/tx-1/confirm');
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[1].url, '/api/v1/voice/sessions/vs-1');
    assert.equal(calls[1].method, 'DELETE');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

await test('validateComplaintForm keeps manual fallback valid even without AI usage', () => {
  const errors = studentConfig.validateComplaintForm({
    title: 'Ceiling fan issue in room',
    description: 'Manual fallback description after speech provider failure.',
    departmentId: 'dept-elec',
    categoryId: 'cat-fan',
    locationId: 'loc-1',
    locationDetail: 'Second floor room',
    hasLocationsConfigured: true,
    aiAssisted: false,
    userConfirmedAi: false,
  });
  assert.deepEqual(errors, {});
});

console.log(`\nVoice AI unit tests summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
