import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { formatConciseAdvisorReply, onRequestPost } from './gemini';

function makeRequest(body: unknown): Request {
  return new Request('https://example.pages.dev/api/gemini', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('returns 400 on malformed JSON body with security headers', async () => {
  const res = await onRequestPost({
    request: makeRequest('{invalid-json'),
    env: {},
  });
  assert.equal(res.status, 400);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
});

test('returns 400 on unsupported action', async () => {
  const res = await onRequestPost({
    request: makeRequest({ action: 'drop_table' }),
    env: {},
  });
  assert.equal(res.status, 400);
});

test('returns 400 when question is empty for analyze action', async () => {
  const res = await onRequestPost({
    request: makeRequest({ action: 'analyze', question: '   ' }),
    env: { GEMINI_API_KEY: 'dummy-key' },
  });
  assert.equal(res.status, 400);
});

test('returns 503 when context.env.GEMINI_API_KEY is missing without leaking secrets', async () => {
  const res = await onRequestPost({
    request: makeRequest({ action: 'analyze', question: 'كيف أوزع محفظتي؟' }),
    env: {},
  });
  assert.equal(res.status, 503);
  const data = (await res.json()) as { error?: string };
  assert.ok(data.error && data.error.includes('GEMINI_API_KEY'));
});

test('rejects disallowed file MIME types in statement action', async () => {
  const res = await onRequestPost({
    request: makeRequest({
      action: 'statement',
      mode: 'file',
      fileName: 'script.html',
      mimeType: 'text/html',
      base64Data: 'PGh0bWw+PC9odG1sPg==',
    }),
    env: { GEMINI_API_KEY: 'dummy-key' },
  });
  assert.equal(res.status, 400);
});

test('frontend src calls /api/gemini and never references GEMINI_API_KEY or @google/genai', () => {
  const srcDir = path.resolve(process.cwd(), 'src');
  const apiFile = fs.readFileSync(path.join(srcDir, 'services', 'api.ts'), 'utf8');
  assert.equal(apiFile.includes("fetch('/api/gemini'"), true);

  const walk = (dir: string): string[] => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    return entries.flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });
  };

  for (const file of walk(srcDir)) {
    if (!/\.(ts|tsx|js|jsx)$/.test(file)) continue;
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      content.includes('GEMINI_API_KEY'),
      false,
      `Found GEMINI_API_KEY reference in client file: ${file}`
    );
    assert.equal(
      content.includes('@google/genai'),
      false,
      `Found @google/genai import in client file: ${file}`
    );
    assert.equal(
      content.includes('generativelanguage.googleapis.com'),
      false,
      `Found direct Google API call in client file: ${file}`
    );
  }
});

test('Smart Advisor handlers use gemini-2.5-flash as primary model without incompatible thinkingLevel', () => {
  const geminiFnPath = path.resolve(process.cwd(), 'functions', 'api', 'gemini.ts');
  const geminiSource = fs.readFileSync(geminiFnPath, 'utf8');

  assert.equal(geminiSource.includes("const ADVISOR_PRIMARY_MODEL = 'gemini-2.5-flash'"), true);

  const helperStart = geminiSource.indexOf('async function generateAdvisorContent(');
  const pricesStart = geminiSource.indexOf('async function handlePrices(');
  assert.ok(helperStart !== -1 && pricesStart !== -1);

  const advisorSection = geminiSource.slice(helperStart, pricesStart);
  assert.equal(advisorSection.includes('generateAdvisorContent('), true);
  assert.equal(advisorSection.includes('thinkingLevel'), false);

  const serverPath = path.resolve(process.cwd(), 'server.ts');
  const serverSource = fs.readFileSync(serverPath, 'utf8');
  const legacyHelperStart = serverSource.indexOf("const advisorFlashModels = ['gemini-2.5-flash'");
  const legacyStatementsStart = serverSource.indexOf("app.post('/api/statements/parse'");
  assert.ok(legacyHelperStart !== -1 && legacyStatementsStart !== -1);
  const legacyAdvisorBody = serverSource.slice(legacyHelperStart, legacyStatementsStart);
  assert.equal(legacyAdvisorBody.includes('runAdvisorWithFlashFallback('), true);
  assert.equal(legacyAdvisorBody.includes('thinkingLevel'), false);
});

test('formatConciseAdvisorReply enforces max 5 short lines and strips markdown headers/bold', () => {
  const verbose = [
    '### عنوان طويل',
    '**السطر الأول:** محفظتك جيدة.',
    '',
    'السطر الثاني: تركزك في الطاقة مرتفع.',
    'السطر الثالث: استثمر الأرباح في المصارف.',
    'السطر الرابع: أرباحك تنمو بثبات.',
    'السطر الخامس: اشترِ 10 أسهم جديدة والقرار لك.',
    'السطر السادس: سطر زائد يجب حذفه.',
    'السطر السابع: سطر إضافي آخر.',
  ].join('\n');

  const formatted = formatConciseAdvisorReply(verbose, 'fallback');
  const lines = formatted.split('\n');
  assert.equal(lines.length, 5);
  assert.equal(formatted.includes('###'), false);
  assert.equal(formatted.includes('**'), false);
  assert.equal(formatted.includes('السطر السادس'), false);
});

test('Gemini function prioritizes Saudi Stock Exchange (Tadawul) quotes and concise human 5-line advisor prompt', () => {
  const geminiFnPath = path.resolve(process.cwd(), 'functions', 'api', 'gemini.ts');
  const geminiSource = fs.readFileSync(geminiFnPath, 'utf8');

  assert.equal(geminiSource.includes('fetchTadawulBatchQuotes'), true);
  assert.equal(geminiSource.includes('سوق الأسهم السعودي (تداول)'), true);
  assert.equal(geminiSource.includes('بحد أقصى 5 أسطر قصيرة'), true);
  assert.equal(geminiSource.includes('الزبدة'), true);
});


