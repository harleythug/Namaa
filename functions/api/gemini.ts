import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  extractGoogleFinanceArabicName,
  findTadawulCompanyByArabicQuery,
  findTadawulCompanyByCode,
  parseTadawulServletCompanies,
  translateTadawulSector,
} from '../../src/data/tadawulCompanies';

export interface CloudflareEnv {
  GEMINI_API_KEY?: string;
}

export interface CloudflarePagesContext {
  request: Request;
  env: CloudflareEnv;
}

const PORTFOLIO_DIVIDEND_SYMBOL = 'PORTFOLIO_DIV';

const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: JSON_HEADERS,
  });
}

function getGeminiClient(env: CloudflareEnv): GoogleGenAI {
  const apiKey = env?.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface GroundedChunk {
  web?: {
    uri?: string;
    title?: string;
  };
}

function isSafeHttpUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function extractGroundedSources(response: unknown): Array<{ title: string; uri: string }> {
  const candidates = (
    response as { candidates?: Array<{ groundingMetadata?: { groundingChunks?: GroundedChunk[] } }> }
  )?.candidates;
  const chunks = candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const sources: Array<{ title: string; uri: string }> = [];

  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title || uri;
    if (isSafeHttpUrl(uri) && !seen.has(uri)) {
      seen.add(uri);
      sources.push({ title: title || 'مصدر مالي موثوق', uri });
    }
  }
  return sources.slice(0, 8);
}

function extractJsonFromText<T>(rawText: string | undefined): T | null {
  if (!rawText) return null;
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function formatApiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg === 'GEMINI_API_KEY_MISSING') {
    return {
      status: 503,
      message: 'مفتاح خدمة الذكاء الاصطناعي غير مضبوط حالياً في إعدادات البيئة (GEMINI_API_KEY).',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'تم الوصول للحد المؤقت لطلبات الذكاء الاصطناعي. يرجى المحاولة مجدداً بعد قليل.',
    };
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'يرجى التحقق من صلاحية مفتاح الذكاء الاصطناعي في إعدادات البيئة.',
    };
  }
  return {
    status: 500,
    message: 'تعذر إتمام الطلب عبر الخادم الوسيط حالياً. يرجى المحاولة مرة أخرى.',
  };
}

interface LiveQuoteResult {
  symbol: string;
  price: number;
  changePercent: number;
  currency: 'SAR' | 'USD';
  sourceName: string;
  asOf: string;
  sourceUrl: string;
  longName?: string;
  peRatio?: number;
  sector?: string;
  dividendYieldPercent?: number;
}

const SAUDI_EXCHANGE_SOURCE_NAME = 'سوق الأسهم السعودي (تداول)';
const SAUDI_EXCHANGE_SOURCE_URL = 'https://www.saudiexchange.sa/';
const SAUDI_EXCHANGE_DIRECTORY_URL =
  'https://www.saudiexchange.sa/tadawul.eportal.theme.helper/ThemeSearchUtilityServlet?lang=ar';

let cachedLiveTadawulDirectory: {
  expiresAt: number;
  companies: Map<string, { name: string; sector?: string }>;
} | null = null;

const cachedWebArabicNames = new Map<string, string | null>();

function stripTadawulSuffix(symbol: string): string {
  return symbol.trim().toUpperCase().replace(/\.SR$/i, '');
}

function extractTadawulCode(symbol: string): string | null {
  const cleaned = stripTadawulSuffix(symbol);
  return /^\d{4}$/.test(cleaned) ? cleaned : null;
}

/**
 * Attempts to fetch the official live Arabic company directory directly from saudiexchange.sa.
 * Caches successful fetches for 6 hours and blocked/failed attempts for 10 minutes to keep lookups fast.
 */
async function fetchLiveTadawulDirectory(): Promise<Map<string, { name: string; sector?: string }>> {
  const now = Date.now();
  if (cachedLiveTadawulDirectory && now < cachedLiveTadawulDirectory.expiresAt) {
    return cachedLiveTadawulDirectory.companies;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2200);
    const res = await fetch(SAUDI_EXCHANGE_DIRECTORY_URL, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
        'Accept-Language': 'ar-SA,ar;q=0.9',
        Accept: 'application/json, text/plain, */*',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const companies = parseTadawulServletCompanies(data);
      if (companies.size > 0) {
        cachedLiveTadawulDirectory = {
          expiresAt: now + 6 * 60 * 60 * 1000,
          companies,
        };
        return companies;
      }
    }
  } catch {
    // Gracefully fall back to official Tadawul directory + live Arabic lookup
  }

  const empty = new Map<string, { name: string; sector?: string }>();
  cachedLiveTadawulDirectory = {
    expiresAt: now + 10 * 60 * 1000,
    companies: empty,
  };
  return empty;
}

/**
 * Fetches live Arabic Tadawul company name for any listed Main Market or Nomu stock
 * not yet covered in the static directory (e.g., new IPOs or Nomu companies).
 */
async function fetchTadawulArabicNameFromWeb(code: string): Promise<string | null> {
  if (cachedWebArabicNames.has(code)) {
    return cachedWebArabicNames.get(code) ?? null;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`https://www.google.com/finance/quote/${encodeURIComponent(code)}:TADAWUL?hl=ar`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; NamaaPortfolio/1.0)',
        'Accept-Language': 'ar-SA,ar;q=0.9',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      cachedWebArabicNames.set(code, null);
      return null;
    }
    const html = await res.text();
    const arabicName = extractGoogleFinanceArabicName(html);
    cachedWebArabicNames.set(code, arabicName);
    return arabicName;
  } catch {
    return null;
  }
}

async function resolveOfficialTadawulCompany(
  code: string,
  fallbackEnglishName?: string,
  fallbackSector?: string
): Promise<{ name: string; sector: string; yieldPercent?: number; peRatio?: number }> {
  const staticEntry = findTadawulCompanyByCode(code);
  const liveDir = await fetchLiveTadawulDirectory();
  const liveTadawulEntry = liveDir.get(code);

  if (liveTadawulEntry) {
    return {
      name: liveTadawulEntry.name,
      sector:
        liveTadawulEntry.sector ||
        staticEntry?.sector ||
        translateTadawulSector(fallbackSector),
      yieldPercent: staticEntry?.yieldPercent,
      peRatio: staticEntry?.peRatio,
    };
  }

  if (staticEntry) {
    return {
      name: staticEntry.name,
      sector: staticEntry.sector,
      yieldPercent: staticEntry.yieldPercent,
      peRatio: staticEntry.peRatio,
    };
  }

  const liveArabicWebName = await fetchTadawulArabicNameFromWeb(code);
  return {
    name: liveArabicWebName || fallbackEnglishName || code,
    sector: translateTadawulSector(fallbackSector),
  };
}

const US_TICKER_HINTS: Array<{
  keywords: string[];
  symbol: string;
  name: string;
  sector: string;
  yieldPercent: number;
  peRatio?: number;
}> = [
  { keywords: ['أبل', 'ابل', 'apple', 'aapl'], symbol: 'AAPL', name: 'أبل (Apple)', sector: 'التقنية', yieldPercent: 0.45, peRatio: 32.5 },
  { keywords: ['مايكروسوفت', 'microsoft', 'msft'], symbol: 'MSFT', name: 'مايكروسوفت (Microsoft)', sector: 'التقنية', yieldPercent: 0.72, peRatio: 33.8 },
];

/**
 * Fetches live Saudi Stock Exchange (Tadawul) quotes in a single fast batch.
 */
async function fetchTadawulBatchQuotes(codes: string[]): Promise<Map<string, LiveQuoteResult>> {
  const result = new Map<string, LiveQuoteResult>();
  const uniqueCodes = Array.from(new Set(codes.filter((c) => /^\d{4}$/.test(c))));
  if (uniqueCodes.length === 0) return result;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch('https://scanner.tradingview.com/ksa/scan', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; NamaaPortfolio/1.0)',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        symbols: {
          tickers: uniqueCodes.map((code) => `TADAWUL:${code}`),
        },
        columns: [
          'name',
          'description',
          'close',
          'change',
          'currency',
          'price_earnings_ttm',
          'sector',
          'dividends_yield_current',
        ],
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return result;

    const payload = (await res.json()) as {
      data?: Array<{
        s?: string;
        d?: [unknown, unknown, unknown, unknown, unknown, unknown, unknown, unknown];
      }>;
    };

    const nowIso = new Date().toISOString();
    for (const row of payload?.data ?? []) {
      const ticker = typeof row.s === 'string' ? row.s : '';
      const rawCode = ticker.includes(':') ? ticker.split(':')[1] : String(row.d?.[0] ?? '');
      const code = extractTadawulCode(rawCode);
      if (!code) continue;

      const close = Number(row.d?.[2]);
      if (!Number.isFinite(close) || close <= 0) continue;

      const changeRaw = Number(row.d?.[3]);
      const changePercent = Number.isFinite(changeRaw) ? Math.round(changeRaw * 100) / 100 : 0;
      const peRaw = Number(row.d?.[5]);
      const peRatio = Number.isFinite(peRaw) && peRaw > 0 ? Math.round(peRaw * 100) / 100 : undefined;
      const description = typeof row.d?.[1] === 'string' ? row.d[1].trim() : undefined;
      const sector = typeof row.d?.[6] === 'string' ? row.d[6].trim() : undefined;
      const yieldRaw = Number(row.d?.[7]);
      const dividendYieldPercent =
        Number.isFinite(yieldRaw) && yieldRaw >= 0 && yieldRaw <= 100
          ? Math.round(yieldRaw * 100) / 100
          : undefined;

      result.set(code, {
        symbol: code,
        price: Math.round(close * 100) / 100,
        changePercent,
        currency: 'SAR',
        sourceName: SAUDI_EXCHANGE_SOURCE_NAME,
        asOf: nowIso,
        sourceUrl: SAUDI_EXCHANGE_SOURCE_URL,
        longName: description || undefined,
        peRatio,
        sector,
        dividendYieldPercent,
      });
    }
  } catch {
    return result;
  }

  return result;
}

export function formatConciseAdvisorReply(rawText: string | undefined, fallback: string): string {
  const cleaned = (rawText ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (cleaned.length === 0) return fallback;
  return cleaned.slice(0, 5).join('\n');
}

async function fetchYahooQuote(
  symbol: string,
  fallbackCurrency: 'SAR' | 'USD'
): Promise<LiveQuoteResult | null> {
  try {
    const tadawulCode = extractTadawulCode(symbol);
    const yahooSymbol = tadawulCode ? `${tadawulCode}.SR` : symbol.trim().toUpperCase();
    const encoded = encodeURIComponent(yahooSymbol);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encoded}?interval=1d&range=5d`,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; NamaaPortfolio/1.0)',
          Accept: 'application/json',
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;

    const data = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: {
            symbol?: string;
            regularMarketPrice?: number;
            chartPreviousClose?: number;
            previousClose?: number;
            currency?: string;
            longName?: string;
            shortName?: string;
            regularMarketTime?: number;
          };
        }>;
      };
    };

    const meta = data?.chart?.result?.[0]?.meta;
    const price = meta?.regularMarketPrice;
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
      return null;
    }

    const prevClose = meta?.previousClose ?? meta?.chartPreviousClose ?? price;
    const changePercent =
      prevClose > 0 ? Math.round(((price - prevClose) / prevClose) * 10000) / 100 : 0;
    const currency: 'SAR' | 'USD' =
      meta?.currency === 'USD' ? 'USD' : meta?.currency === 'SAR' ? 'SAR' : fallbackCurrency;

    const isTadawul = Boolean(tadawulCode) || yahooSymbol.endsWith('.SR');
    return {
      symbol: isTadawul ? stripTadawulSuffix(yahooSymbol) : yahooSymbol,
      price: Math.round(price * 100) / 100,
      changePercent,
      currency,
      sourceName: isTadawul ? SAUDI_EXCHANGE_SOURCE_NAME : 'Yahoo Finance',
      asOf: meta?.regularMarketTime
        ? new Date(meta.regularMarketTime * 1000).toISOString()
        : new Date().toISOString(),
      sourceUrl: isTadawul ? SAUDI_EXCHANGE_SOURCE_URL : `https://finance.yahoo.com/quote/${encoded}`,
      longName: meta?.longName || meta?.shortName,
    };
  } catch {
    return null;
  }
}

const ADVISOR_PRIMARY_MODEL = 'gemini-2.5-flash';
const ADVISOR_FALLBACK_FLASH_MODELS = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'] as const;

function isModelUnavailableOrQuotaError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (msg.includes('api_key_invalid') || msg.includes('permission_denied') || msg.includes('403')) {
    return false;
  }
  return (
    msg.includes('404') ||
    msg.includes('not_found') ||
    msg.includes('not found') ||
    msg.includes('not supported') ||
    msg.includes('deprecated') ||
    msg.includes('retired') ||
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('503') ||
    msg.includes('unavailable')
  );
}

async function generateAdvisorContent(
  ai: GoogleGenAI,
  params: {
    contents: string;
    systemInstruction: string;
    useGoogleSearch?: boolean;
  }
) {
  const attempts: Array<{ model: string; useGoogleSearch: boolean }> = [
    { model: ADVISOR_PRIMARY_MODEL, useGoogleSearch: Boolean(params.useGoogleSearch) },
    ...(params.useGoogleSearch
      ? [{ model: ADVISOR_PRIMARY_MODEL, useGoogleSearch: false }]
      : []),
    ...ADVISOR_FALLBACK_FLASH_MODELS.map((model) => ({
      model,
      useGoogleSearch: false,
    })),
  ];

  let lastError: unknown;

  for (let i = 0; i < attempts.length; i += 1) {
    const attempt = attempts[i];
    try {
      return await ai.models.generateContent({
        model: attempt.model,
        contents: params.contents,
        config: {
          ...(attempt.useGoogleSearch ? { tools: [{ googleSearch: {} }] } : {}),
          systemInstruction: params.systemInstruction,
        },
      });
    } catch (err) {
      lastError = err;
      if (i < attempts.length - 1 && isModelUnavailableOrQuotaError(err)) {
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}

async function handleAnalyze(body: Record<string, unknown>, env: CloudflareEnv): Promise<Response> {
  const question = String(body.question ?? body.prompt ?? body.message ?? '').trim();
  const portfolioContext = body.portfolioContext;

  if (!question || question.length > 2000) {
    return jsonResponse({ error: 'يرجى كتابة سؤالك الاستثماري بشكل واضح.' }, 400);
  }

  const ai = getGeminiClient(env);
  const contents = portfolioContext
    ? `بيانات محفظة المستثمر الحالية (بالريال السعودي):
${JSON.stringify(portfolioContext, null, 2)}

سؤال المستثمر:
${question}`
    : question;

  const response = await generateAdvisorContent(ai, {
    contents,
    useGoogleSearch: true,
    systemInstruction: `أنت مستثمر سعودي خبير تتكلم بأسلوب إنساني طبيعي ومباشر كأنك تنصح صديقاً وتعطيه «الزبدة» من الآخر، ومتخصص حصراً في الاستثمار طويل المدى والتوزيعات النقدية.
القواعد الصارمة:
1. ردك بالكامل بحد أقصى 5 أسطر قصيرة فقط (لا تزد عن 5 أسطر أبداً).
2. ادخل في الزبدة مباشرة بدون مقدمات رسمية أو عبارات آلية (لا تقل «بصفتي مستشارك» ولا تستخدم عناوين طويلة أو رموز نجمية).
3. اعتمد على أرقام محفظة المستثمر الحقيقية المرفقة (القيمة، التكلفة، نسبة الأسهم المجانية، التركز، رصيد الأرباح).
4. ركّز فقط على التوزيعات، الجودة، التنويع، وإعادة استثمار الأرباح لزيادة الأسهم المجانية؛ ممنوع أي مضاربة أو توصيات لحظية.
5. اختم السطر الأخير بخطوة عملية واحدة واضحة، مع إشارة خفيفة في كلمتين أن القرار النهائي لك.`,
  });

  const sources = extractGroundedSources(response);

  return jsonResponse({
    answer: formatConciseAdvisorReply(
      response.text,
      'لم يتمكن المستشار من توليد إجابة حالياً.'
    ),
    sources,
    generatedAt: new Date().toISOString(),
  });
}

async function handleRebalance(body: Record<string, unknown>, env: CloudflareEnv): Promise<Response> {
  const { budgetSar, strategy, totalMarketValueSar, freePortfolioPercent, recommendations } = body;
  if (!Array.isArray(recommendations) || recommendations.length === 0) {
    return jsonResponse({ error: 'لا توجد توزيعات مقترحة لتحليلها حالياً.' }, 400);
  }

  const ai = getGeminiClient(env);
  const response = await generateAdvisorContent(ai, {
    contents: `خطة إعادة التوازن المقترحة باستخدام الأرباح النقدية فقط (بدون بيع أي سهم):
- ميزانية الأرباح المتاحة: ${budgetSar} ر.س
- الاستراتيجية المختارة: ${strategy}
- القيمة السوقية للمحفظة: ${totalMarketValueSar} ر.س (نسبة الأسهم المجانية ${freePortfolioPercent}%)
- الأسهم المقترح شراؤها مجاناً من الأرباح:
${JSON.stringify(recommendations.slice(0, 20), null, 2)}`,
    systemInstruction: `أنت مستثمر سعودي خبير تتحدث بأسلوب بشري طبيعي ومختصر يعطي الزبدة مباشرة. اشرح في بحد أقصى 5 أسطر قصيرة لماذا خطة إعادة التوازن بالأرباح (بدون بيع) تخدم المستثمر في تقليل التركز وزيادة الأسهم المجانية والتوزيعات، بدون مقدمات آلية أو مضاربة.`,
  });

  return jsonResponse({
    answer: formatConciseAdvisorReply(
      response.text,
      'خطة إعادة التوازن بالأرباح تعزز التنويع وتزيد أسهمك المجانية دون بيع.'
    ),
    sources: [],
    generatedAt: new Date().toISOString(),
  });
}

async function handlePrices(body: Record<string, unknown>, env: CloudflareEnv): Promise<Response> {
  const symbolsInput = Array.isArray(body.symbols) ? body.symbols : [];
  if (symbolsInput.length === 0) {
    return jsonResponse({ error: 'يرجى تمرير قائمة بالأسهم المراد تحديث أسعارها.' }, 400);
  }

  const sanitized: Array<{
    symbol: string;
    name: string;
    market: 'TADAWUL' | 'US';
    currency: 'SAR' | 'USD';
  }> = symbolsInput
    .slice(0, 100)
    .map((item: Record<string, unknown>) => ({
      symbol: String(item.symbol ?? '').trim().toUpperCase(),
      name: String(item.name ?? '').trim(),
      market: item.market === 'US' ? ('US' as const) : ('TADAWUL' as const),
      currency: item.currency === 'USD' ? ('USD' as const) : ('SAR' as const),
    }))
    .filter(
      (s: { symbol: string }) => s.symbol.length > 0 && s.symbol !== PORTFOLIO_DIVIDEND_SYMBOL
    );

  if (sanitized.length === 0) {
    return jsonResponse({ error: 'رموز الأسهم غير صالحة.' }, 400);
  }

  const validPrices: Record<
    string,
    {
      symbol: string;
      price: number;
      changePercent: number;
      currency: 'SAR' | 'USD';
      sourceName: string;
      asOf: string;
      officialName?: string;
      officialSector?: string;
      dividendYieldPercent?: number;
    }
  > = {};
  const sources: Array<{ title: string; uri: string }> = [];
  const seenUris = new Set<string>();

  const addSource = (title: string, uri: string) => {
    if (isSafeHttpUrl(uri) && !seenUris.has(uri)) {
      seenUris.add(uri);
      sources.push({ title, uri });
    }
  };

  // 1) Prioritize Saudi Stock Exchange (Tadawul) batch feed for all Saudi tickers
  const tadawulCodes: string[] = [];
  sanitized.forEach((item) => {
    const code = extractTadawulCode(item.symbol);
    if (code) {
      tadawulCodes.push(code);
    }
  });

  const tadawulQuotes = await fetchTadawulBatchQuotes(tadawulCodes);
  const resolvedTadawulMeta = new Map<string, { name: string; sector: string }>();
  await Promise.all(
    Array.from(new Set(tadawulCodes)).map(async (code) => {
      const q = tadawulQuotes.get(code);
      const info = await resolveOfficialTadawulCompany(code, q?.longName, q?.sector);
      resolvedTadawulMeta.set(code, { name: info.name, sector: info.sector });
    })
  );

  const remainingForYahoo: typeof sanitized = [];
  let hasTadawul = false;

  sanitized.forEach((item) => {
    const code = extractTadawulCode(item.symbol);
    const tQuote = code ? tadawulQuotes.get(code) : undefined;
    if (tQuote) {
      const official = code ? resolvedTadawulMeta.get(code) : undefined;
      const priceEntry = {
        symbol: code ?? tQuote.symbol,
        price: tQuote.price,
        changePercent: tQuote.changePercent,
        currency: tQuote.currency,
        sourceName: tQuote.sourceName,
        asOf: tQuote.asOf,
        ...(official ? { officialName: official.name, officialSector: official.sector } : {}),
        ...(typeof tQuote.dividendYieldPercent === 'number' && tQuote.dividendYieldPercent > 0
          ? { dividendYieldPercent: tQuote.dividendYieldPercent }
          : {}),
      };
      validPrices[item.symbol] = priceEntry;
      if (code && code !== item.symbol) {
        validPrices[code] = priceEntry;
      }
      hasTadawul = true;
    } else {
      remainingForYahoo.push(item);
    }
  });

  if (hasTadawul) {
    addSource(SAUDI_EXCHANGE_SOURCE_NAME, SAUDI_EXCHANGE_SOURCE_URL);
  }

  // 2) Fallback / US equities via Yahoo Finance
  const yahooResults: Array<LiveQuoteResult | null> = [];
  const CHUNK_SIZE = 10;
  for (let i = 0; i < remainingForYahoo.length; i += CHUNK_SIZE) {
    const chunk = remainingForYahoo.slice(i, i + CHUNK_SIZE);
    const chunkQuotes = await Promise.all(
      chunk.map((item) => fetchYahooQuote(item.symbol, item.currency))
    );
    yahooResults.push(...chunkQuotes);
  }

  const unresolved: typeof sanitized = [];

  remainingForYahoo.forEach((item, idx) => {
    const quote = yahooResults[idx];
    if (quote) {
      const code = extractTadawulCode(item.symbol);
      const priceEntry = {
        symbol: quote.symbol,
        price: quote.price,
        changePercent: quote.changePercent,
        currency: quote.currency,
        sourceName: quote.sourceName,
        asOf: quote.asOf,
      };
      validPrices[item.symbol] = priceEntry;
      if (code && code !== item.symbol) {
        validPrices[code] = priceEntry;
      }
      if (code || item.market === 'TADAWUL') {
        hasTadawul = true;
        addSource(SAUDI_EXCHANGE_SOURCE_NAME, SAUDI_EXCHANGE_SOURCE_URL);
      } else {
        addSource(`Yahoo Finance · ${quote.symbol}`, quote.sourceUrl);
      }
    } else {
      unresolved.push(item);
    }
  });

  if (unresolved.length > 0 && env?.GEMINI_API_KEY) {
    try {
      const ai = getGeminiClient(env);
      const stockListText = unresolved
        .map(
          (s) =>
            `- Symbol: ${s.symbol} | Name: ${s.name} | Market: ${s.market} | Currency: ${s.currency}`
        )
        .join('\n');

      const prompt = `Search trusted financial websites (Saudi Exchange / Tadawul saudiexchange.sa, Argaam argaam.com, Yahoo Finance, Google Finance) for the latest official market or closing stock price and daily percentage change for EACH of these stocks:

${stockListText}

Return ONLY a valid JSON object inside a \`\`\`json code block:
{
  "prices": {
    "SYMBOL_EXACT": {
      "price": 27.85,
      "changePercent": 0.45,
      "currency": "SAR",
      "sourceName": "أرقام / تداول السعودية",
      "asOf": "أحدث إغلاق"
    }
  }
}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const parsed = extractJsonFromText<{
        prices?: Record<
          string,
          {
            price?: number;
            changePercent?: number;
            currency?: string;
            sourceName?: string;
            asOf?: string;
          }
        >;
      }>(response.text);

      for (const src of extractGroundedSources(response)) {
        addSource(src.title, src.uri);
      }

      if (parsed?.prices) {
        for (const item of unresolved) {
          const entry =
            parsed.prices[item.symbol] ?? parsed.prices[item.symbol.replace('.SR', '')];
          if (
            entry &&
            typeof entry.price === 'number' &&
            Number.isFinite(entry.price) &&
            entry.price > 0
          ) {
            validPrices[item.symbol] = {
              symbol: item.symbol,
              price: Math.round(entry.price * 100) / 100,
              changePercent:
                typeof entry.changePercent === 'number' && Number.isFinite(entry.changePercent)
                  ? Math.round(entry.changePercent * 100) / 100
                  : 0,
              currency: entry.currency === 'USD' ? 'USD' : item.currency,
              sourceName: entry.sourceName || 'مصادر السوق الموثوقة',
              asOf: entry.asOf || 'تحديث مباشر',
            };
          }
        }
      }
    } catch (fallbackErr) {
      if (Object.keys(validPrices).length === 0) {
        throw fallbackErr;
      }
    }
  }

  if (Object.keys(validPrices).length === 0) {
    return jsonResponse(
      {
        error: 'لم نتمكن من جلب أسعار مؤكدة من المصادر المالية حالياً. يرجى إعادة المحاولة.',
        sources,
      },
      502
    );
  }

  return jsonResponse({
    prices: validPrices,
    sources: sources.slice(0, 6),
    updatedAt: new Date().toISOString(),
  });
}

async function handleLookup(body: Record<string, unknown>, env: CloudflareEnv): Promise<Response> {
  const query = String(body.query ?? '').trim();
  if (query.length < 2 || query.length > 80) {
    return jsonResponse({ error: 'يرجى إدخال اسم الشركة أو رمز السهم للبحث.' }, 400);
  }

  const lower = query.toLowerCase();
  const tadawulMatch = findTadawulCompanyByArabicQuery(query);
  const usHint = US_TICKER_HINTS.find((h) =>
    h.keywords.some((kw) => lower.includes(kw.toLowerCase()))
  );

  let candidateSymbol = tadawulMatch?.code ?? usHint?.symbol;
  if (!candidateSymbol) {
    const tadawulFromQuery = extractTadawulCode(query);
    if (tadawulFromQuery) {
      candidateSymbol = tadawulFromQuery;
    } else if (/^[A-Za-z0-9.-]{1,10}$/.test(query)) {
      candidateSymbol = stripTadawulSuffix(query);
    }
  }

  if (candidateSymbol) {
    const tadawulCode = extractTadawulCode(candidateSymbol);
    const isTadawul = Boolean(tadawulCode);

    let quote: LiveQuoteResult | null = null;
    if (tadawulCode) {
      const tadawulMap = await fetchTadawulBatchQuotes([tadawulCode]);
      quote = tadawulMap.get(tadawulCode) ?? null;
    }
    if (!quote) {
      quote = await fetchYahooQuote(candidateSymbol, isTadawul ? 'SAR' : 'USD');
    }

    if (quote) {
      const cleanSymbol = isTadawul ? stripTadawulSuffix(quote.symbol) : quote.symbol;
      const officialTadawul = tadawulCode
        ? await resolveOfficialTadawulCompany(tadawulCode, quote.longName, quote.sector)
        : null;
      const resolvedName = isTadawul
        ? officialTadawul?.name || tadawulMatch?.name || quote.longName || cleanSymbol
        : usHint?.name || quote.longName || cleanSymbol;
      const resolvedSector = isTadawul
        ? officialTadawul?.sector || tadawulMatch?.sector || translateTadawulSector(quote.sector)
        : usHint?.sector || 'السوق الأمريكي';
      const resolvedYield = officialTadawul?.yieldPercent ?? tadawulMatch?.yieldPercent ?? usHint?.yieldPercent ?? 0;
      const resolvedPe = quote.peRatio ?? officialTadawul?.peRatio ?? tadawulMatch?.peRatio ?? usHint?.peRatio;

      const zakatStatus = isTadawul ? 'company_pays' : 'investor_pays';
      const zakatNote = isTadawul
        ? 'شركة مساهمة سعودية مدرجة في تداول — تدفع الزكاة لهيئة الزكاة والضريبة والجمارك سنوياً.'
        : 'شركة / صندوق خارج السوق السعودي — الشركة لا تدفع الزكاة عن المساهمين، ويلزم المستثمر حساب زكاتها.';
      const dividendMonths = isTadawul
        ? resolvedYield >= 4
          ? [3, 6, 9, 12]
          : [4, 10]
        : [3, 6, 9, 12];
      return jsonResponse({
        symbol: cleanSymbol,
        name: resolvedName,
        sector: resolvedSector,
        market: isTadawul ? 'TADAWUL' : 'US',
        currency: quote.currency,
        currentPrice: quote.price,
        changePercent: quote.changePercent,
        dividendYieldPercent: resolvedYield,
        peRatio: resolvedPe,
        zakatStatus,
        zakatNote,
        purificationRatioPercent: 0,
        dividendMonths,
        sourceName: quote.sourceName,
        sources: [{ title: quote.sourceName, uri: quote.sourceUrl }],
      });
    }
  }

  const ai = getGeminiClient(env);
  const prompt = `Search trusted financial sites (Saudi Exchange / Tadawul saudiexchange.sa, Argaam, ZATCA, Yahoo Finance, Google Finance) for the stock matching: "${query}".
If it is a Saudi company (Tadawul), return ONLY the 4-digit numeric symbol WITHOUT ".SR" suffix (e.g. "2010" for SABIC, "2280" for Almarai) and currency "SAR".
If it is a US stock/ETF, use its ticker (e.g. "AAPL") and currency "USD".
Also determine whether the company pays Islamic Zakat on its own (e.g., Saudi joint-stock companies paying Zakat to ZATCA -> "company_pays", foreign/US companies or companies that do not pay Zakat -> "investor_pays") and write a concise Arabic note in "zakatNote" explicitly stating whether the company pays Zakat or does not pay Zakat.

Return ONLY valid JSON inside \`\`\`json:
{
  "symbol": "2010",
  "name": "سابك",
  "sector": "المواد الأساسية",
  "market": "TADAWUL",
  "currency": "SAR",
  "currentPrice": 68.5,
  "changePercent": 0.4,
  "dividendYieldPercent": 4.8,
  "peRatio": 18.5,
  "zakatStatus": "company_pays",
  "zakatNote": "شركة مساهمة سعودية تدفع الزكاة الشرعية لهيئة الزكاة والضريبة والجمارك.",
  "purificationRatioPercent": 0,
  "dividendMonths": [4, 10],
  "sourceName": "سوق الأسهم السعودي (تداول)"
}`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  const parsed = extractJsonFromText<{
    symbol?: string;
    name?: string;
    sector?: string;
    market?: string;
    currency?: string;
    currentPrice?: number;
    changePercent?: number;
    dividendYieldPercent?: number;
    peRatio?: number;
    zakatStatus?: string;
    zakatNote?: string;
    purificationRatioPercent?: number;
    dividendMonths?: number[];
    sourceName?: string;
  }>(response.text);

  const sources = extractGroundedSources(response);

  if (!parsed || !parsed.symbol || typeof parsed.currentPrice !== 'number' || parsed.currentPrice <= 0) {
    return jsonResponse(
      {
        error: 'لم يتم العثور على بيانات مؤكدة لهذا السهم. جرب إدخال الرمز (مثل 2010 أو AAPL).',
      },
      404
    );
  }

  const market = parsed.market === 'US' ? 'US' : 'TADAWUL';
  const cleanSymbol =
    market === 'TADAWUL'
      ? stripTadawulSuffix(String(parsed.symbol))
      : String(parsed.symbol).trim().toUpperCase();
  const zakatStatus =
    parsed.zakatStatus === 'company_pays' || parsed.zakatStatus === 'investor_pays'
      ? parsed.zakatStatus
      : market === 'TADAWUL'
      ? 'company_pays'
      : 'investor_pays';
  const zakatNote =
    parsed.zakatNote && parsed.zakatNote.trim().length > 0
      ? parsed.zakatNote.trim()
      : zakatStatus === 'company_pays'
      ? 'الشركة تدفع الزكاة الشرعية وفق نظام هيئة الزكاة والضريبة والجمارك.'
      : 'الشركة لا تدفع الزكاة نيابةً عن المساهمين — يلزم المستثمر حساب زكاتها.';

  return jsonResponse({
    symbol: cleanSymbol,
    name: String(parsed.name || cleanSymbol).trim(),
    sector: String(parsed.sector || 'عام').trim(),
    market,
    currency: parsed.currency === 'USD' ? 'USD' : 'SAR',
    currentPrice: Math.round(parsed.currentPrice * 100) / 100,
    changePercent:
      typeof parsed.changePercent === 'number' ? Math.round(parsed.changePercent * 100) / 100 : 0,
    dividendYieldPercent:
      typeof parsed.dividendYieldPercent === 'number' && parsed.dividendYieldPercent >= 0
        ? Math.round(parsed.dividendYieldPercent * 100) / 100
        : 0,
    peRatio:
      typeof parsed.peRatio === 'number' && Number.isFinite(parsed.peRatio) && parsed.peRatio > 0
        ? Math.round(parsed.peRatio * 100) / 100
        : undefined,
    zakatStatus,
    zakatNote,
    purificationRatioPercent:
      typeof parsed.purificationRatioPercent === 'number' &&
      parsed.purificationRatioPercent >= 0 &&
      parsed.purificationRatioPercent <= 100
        ? Math.round(parsed.purificationRatioPercent * 100) / 100
        : 0,
    dividendMonths: Array.isArray(parsed.dividendMonths)
      ? parsed.dividendMonths
          .map((m) => Math.trunc(Number(m)))
          .filter((m) => m >= 1 && m <= 12)
          .slice(0, 12)
      : market === 'US'
      ? [3, 6, 9, 12]
      : [4, 10],
    sourceName:
      parsed.sourceName ||
      (market === 'TADAWUL' ? SAUDI_EXCHANGE_SOURCE_NAME : sources[0]?.title || 'مصدر السوق'),
    sources:
      sources.length > 0
        ? sources
        : market === 'TADAWUL'
        ? [{ title: SAUDI_EXCHANGE_SOURCE_NAME, uri: SAUDI_EXCHANGE_SOURCE_URL }]
        : [],
  });
}

async function handleZakatResearch(
  body: Record<string, unknown>,
  env: CloudflareEnv
): Promise<Response> {
  const symbolsInput = Array.isArray(body.symbols) ? body.symbols : [];
  if (symbolsInput.length === 0) {
    return jsonResponse({ error: 'يرجى تمرير قائمة بالأسهم المراد فحص حالة زكاتها.' }, 400);
  }

  const sanitized: Array<{
    symbol: string;
    name: string;
    market: 'TADAWUL' | 'US';
    sector: string;
  }> = symbolsInput
    .slice(0, 40)
    .map((item: Record<string, unknown>) => ({
      symbol: String(item.symbol ?? '').trim().toUpperCase(),
      name: String(item.name ?? '').trim(),
      market: item.market === 'US' ? ('US' as const) : ('TADAWUL' as const),
      sector: String(item.sector ?? 'عام').trim(),
    }))
    .filter((s: { symbol: string }) => s.symbol.length > 0 && s.symbol !== PORTFOLIO_DIVIDEND_SYMBOL);

  if (sanitized.length === 0) {
    return jsonResponse({ error: 'لا توجد أسهم صالحة للفحص.' }, 400);
  }

  const results: Record<
    string,
    {
      symbol: string;
      zakatStatus: 'company_pays' | 'investor_pays' | 'unknown';
      zakatNote: string;
      purificationRatioPercent: number;
      dividendMonths: number[];
      dividendYieldPercent?: number;
    }
  > = {};
  let sources: Array<{ title: string; uri: string }> = [];

  if (env?.GEMINI_API_KEY) {
    try {
      const ai = getGeminiClient(env);
      const listText = sanitized
        .map((s) => `- ${s.symbol} | ${s.name} | Market: ${s.market} | Sector: ${s.sector}`)
        .join('\n');

      const prompt = `Search trusted financial and Islamic finance websites (Saudi Exchange Tadawul saudiexchange.sa, Argaam argaam.com, ZATCA zatca.gov.sa, Al Rajhi Capital / Alinma / Islamicly Shariah lists, company annual financial statements) for EACH of these stocks:

${listText}

For EACH stock determine:
1. "zakatStatus": "company_pays", "investor_pays", or "unknown".
2. "zakatNote": Concise 1-sentence Arabic note explicitly stating whether the company pays Zakat or does not pay Zakat.
3. "purificationRatioPercent": Estimated dividend purification percentage (0 if pure).
4. "dividendMonths": Array of typical payout months (1-12).
5. "dividendYieldPercent": Latest approximate annual dividend yield %.

Return ONLY valid JSON inside \`\`\`json:
{
  "results": {
    "SYMBOL_EXACT": {
      "zakatStatus": "company_pays",
      "zakatNote": "الشركة تدفع الزكاة...",
      "purificationRatioPercent": 0,
      "dividendMonths": [3, 6, 9, 12],
      "dividendYieldPercent": 5.2
    }
  }
}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      sources = extractGroundedSources(response);
      const parsed = extractJsonFromText<{
        results?: Record<
          string,
          {
            zakatStatus?: string;
            zakatNote?: string;
            purificationRatioPercent?: number;
            dividendMonths?: number[];
            dividendYieldPercent?: number;
          }
        >;
      }>(response.text);

      if (parsed?.results) {
        for (const item of sanitized) {
          const entry =
            parsed.results[item.symbol] ?? parsed.results[item.symbol.replace('.SR', '')];
          if (entry) {
            const status =
              entry.zakatStatus === 'company_pays' ||
              entry.zakatStatus === 'investor_pays' ||
              entry.zakatStatus === 'unknown'
                ? entry.zakatStatus
                : item.market === 'TADAWUL'
                ? 'company_pays'
                : 'investor_pays';
            results[item.symbol] = {
              symbol: item.symbol,
              zakatStatus: status,
              zakatNote:
                typeof entry.zakatNote === 'string' && entry.zakatNote.trim().length > 0
                  ? entry.zakatNote.trim()
                  : status === 'company_pays'
                  ? 'الشركة تدفع الزكاة الشرعية لهيئة الزكاة والضريبة والجمارك.'
                  : 'الشركة لا تدفع الزكاة نيابةً عن المساهمين — يلزم المستثمر حسابها.',
              purificationRatioPercent:
                typeof entry.purificationRatioPercent === 'number' &&
                Number.isFinite(entry.purificationRatioPercent) &&
                entry.purificationRatioPercent >= 0
                  ? Math.min(100, Math.round(entry.purificationRatioPercent * 100) / 100)
                  : 0,
              dividendMonths: Array.isArray(entry.dividendMonths)
                ? entry.dividendMonths
                    .map((m) => Math.trunc(Number(m)))
                    .filter((m) => m >= 1 && m <= 12)
                    .slice(0, 12)
                : item.market === 'US'
                ? [3, 6, 9, 12]
                : [4, 10],
              dividendYieldPercent:
                typeof entry.dividendYieldPercent === 'number' &&
                Number.isFinite(entry.dividendYieldPercent) &&
                entry.dividendYieldPercent >= 0
                  ? Math.round(entry.dividendYieldPercent * 100) / 100
                  : undefined,
            };
          }
        }
      }
    } catch {
      // Deterministic baseline below guarantees every symbol is covered
    }
  }

  for (const item of sanitized) {
    if (!results[item.symbol]) {
      const isSaudi = item.market === 'TADAWUL' || item.symbol.endsWith('.SR');
      results[item.symbol] = {
        symbol: item.symbol,
        zakatStatus: isSaudi ? 'company_pays' : 'investor_pays',
        zakatNote: isSaudi
          ? 'شركة مساهمة سعودية مدرجة في تداول — تدفع الزكاة لهيئة الزكاة والضريبة والجمارك.'
          : 'شركة / صندوق خارج السوق السعودي — الشركة لا تدفع الزكاة ويلزم المستثمر إخراجها بنفسه.',
        purificationRatioPercent: 0,
        dividendMonths: isSaudi ? [4, 10] : [3, 6, 9, 12],
      };
    }
  }

  if (sources.length === 0) {
    sources = [
      { title: 'هيئة الزكاة والضريبة والجمارك (ZATCA)', uri: 'https://zatca.gov.sa/' },
      { title: 'تداول السعودية (Saudi Exchange)', uri: 'https://www.saudiexchange.sa/' },
    ];
  }

  return jsonResponse({
    results,
    sources: sources.slice(0, 6),
    checkedAt: new Date().toISOString(),
  });
}

async function handleEvents(body: Record<string, unknown>, env: CloudflareEnv): Promise<Response> {
  const symbolsInput = Array.isArray(body.symbols) ? body.symbols : [];
  if (symbolsInput.length === 0) {
    return jsonResponse({ error: 'لا توجد شركات في المحفظة لجلب إعلاناتها.' }, 400);
  }

  const sanitized: Array<{ symbol: string; name: string; market: 'TADAWUL' | 'US' }> = symbolsInput
    .slice(0, 15)
    .map((item: Record<string, unknown>) => ({
      symbol: String(item.symbol ?? '').trim().toUpperCase(),
      name: String(item.name ?? '').trim(),
      market: item.market === 'US' ? ('US' as const) : ('TADAWUL' as const),
    }))
    .filter((s: { symbol: string }) => s.symbol.length > 0 && s.symbol !== PORTFOLIO_DIVIDEND_SYMBOL);

  if (sanitized.length === 0) {
    return jsonResponse({ error: 'لا توجد رموز شركات صالحة.' }, 400);
  }

  const stockList = sanitized.map((s) => `- ${s.symbol} | ${s.name} (${s.market})`).join('\n');
  const prompt = `Search official financial portals (Saudi Exchange Tadawul saudiexchange.sa, Argaam argaam.com, company IR, SEC/Yahoo Finance) for the latest official LONG-TERM INVESTOR announcements for ONLY these portfolio companies:

${stockList}

Focus strictly on:
- "dividend": Cash dividend announcements, ex-dividend dates, payout amounts
- "earnings": Quarterly or annual financial results / net profit growth
- "corporate_action": Bonus shares (أسهم منحة), capital increases, stock splits, AGM dates
- "zakat": Zakat / Shariah compliance or purification updates if announced

Exclude day-trading noise, technical chart chatter, or price speculation.
Return between 4 and 10 verified recent announcements in clean Arabic, sorted newest first, inside a \`\`\`json block:
{
  "events": [
    {
      "id": "evt-1",
      "symbol": "2222.SR",
      "companyName": "أرامكو السعودية",
      "category": "dividend",
      "title": "توزيع أرباح نقدية عن الربع...",
      "summary": "ملخص واضح ومختصر من جملة أو جملتين بأهم الأرقام للمستثمر طويل المدى.",
      "date": "2026-03-15",
      "sourceName": "تداول السعودية / أرقام",
      "sourceUrl": "https://www.saudiexchange.sa/"
    }
  ]
}`;

  type ParsedEventsPayload = {
    events?: Array<{
      id?: string;
      symbol?: string;
      companyName?: string;
      category?: string;
      title?: string;
      summary?: string;
      date?: string;
      sourceName?: string;
      sourceUrl?: string;
    }>;
  };
  let sources: Array<{ title: string; uri: string }> = [];
  let parsed: ParsedEventsPayload | null = null;

  if (env?.GEMINI_API_KEY) {
    const ai = getGeminiClient(env);
    for (const modelName of ['gemini-2.5-flash', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen']) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            tools: [{ googleSearch: {} }],
          },
        });
        sources = extractGroundedSources(response);
        parsed = extractJsonFromText<ParsedEventsPayload>(response.text);
        if (parsed?.events && parsed.events.length > 0) {
          break;
        }
      } catch {
        // Fall through to next model / live feed cleanly
      }
    }
  }

  const allowedCategories = new Set(['dividend', 'earnings', 'corporate_action', 'zakat']);
  let events = (parsed?.events ?? [])
    .map((ev, idx) => {
      const title = String(ev.title ?? '').trim();
      const summary = String(ev.summary ?? '').trim();
      if (!title || !summary) return null;
      const rawCategory = String(ev.category ?? 'earnings');
      const category = allowedCategories.has(rawCategory) ? rawCategory : 'earnings';
      const matchedStock = sanitized.find(
        (s) =>
          s.symbol === String(ev.symbol ?? '').trim().toUpperCase() ||
          s.symbol.replace('.SR', '') === String(ev.symbol ?? '').trim().toUpperCase()
      );
      return {
        id: String(ev.id || `evt-${Date.now()}-${idx}`),
        symbol: matchedStock?.symbol || String(ev.symbol ?? sanitized[0].symbol).toUpperCase(),
        companyName: String(
          ev.companyName || matchedStock?.name || ev.symbol || 'شركة بالمحفظة'
        ).trim(),
        category: category as 'dividend' | 'earnings' | 'corporate_action' | 'zakat',
        title,
        summary,
        date: String(ev.date || new Date().toISOString().slice(0, 10)).trim(),
        sourceName: String(ev.sourceName || sources[0]?.title || 'تداول السعودية / أرقام').trim(),
        sourceUrl: isSafeHttpUrl(ev.sourceUrl) ? ev.sourceUrl : sources[0]?.uri,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .slice(0, 12);

  if (events.length === 0) {
    const rssEvents: typeof events = [];
    const symsParam = sanitized
      .slice(0, 8)
      .map((s) => encodeURIComponent(s.symbol))
      .join(',');
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const rssRes = await fetch(
        `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${symsParam}&region=US&lang=en-US`,
        {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; NamaaPortfolio/1.0)' },
          signal: controller.signal,
        }
      );
      clearTimeout(timer);
      if (rssRes.ok) {
        const xml = await rssRes.text();
        const itemMatches = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].slice(0, 8);
        itemMatches.forEach((m, idx) => {
          const block = m[1];
          const rawTitle = (block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '')
            .replace(/<!\[CDATA\[|\]\]>/g, '')
            .trim();
          const rawLink = (block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? '').trim();
          const rawPub = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] ?? '').trim();
          if (!rawTitle) return;
          const matched =
            sanitized.find(
              (s) =>
                rawTitle.toLowerCase().includes(s.symbol.replace('.SR', '').toLowerCase()) ||
                rawTitle.toLowerCase().includes(s.name.toLowerCase())
            ) ?? sanitized[idx % sanitized.length];
          const lowerTitle = rawTitle.toLowerCase();
          const category: 'dividend' | 'earnings' | 'corporate_action' | 'zakat' =
            lowerTitle.includes('dividend')
              ? 'dividend'
              : lowerTitle.includes('split') || lowerTitle.includes('bonus')
              ? 'corporate_action'
              : 'earnings';
          const parsedDate = rawPub ? new Date(rawPub) : new Date();
          const isoDate = Number.isNaN(parsedDate.getTime())
            ? new Date().toISOString().slice(0, 10)
            : parsedDate.toISOString().slice(0, 10);
          rssEvents.push({
            id: `rss-${idx}-${Date.now()}`,
            symbol: matched.symbol,
            companyName: matched.name,
            category,
            title: rawTitle,
            summary: `خبر مالي مباشر مرتبط بسهم ${matched.name} (${matched.symbol}) عبر Yahoo Finance.`,
            date: isoDate,
            sourceName: 'Yahoo Finance',
            sourceUrl: isSafeHttpUrl(rawLink)
              ? rawLink
              : `https://finance.yahoo.com/quote/${encodeURIComponent(matched.symbol)}`,
          });
        });
      }
    } catch {
      // Fall through to official portal links
    }

    if (rssEvents.length > 0) {
      events = rssEvents;
      sources = [{ title: 'Yahoo Finance News', uri: 'https://finance.yahoo.com/' }];
    } else {
      events = sanitized.slice(0, 6).map((s, idx) => {
        const isTadawul = s.market === 'TADAWUL' || s.symbol.endsWith('.SR');
        const code = s.symbol.replace('.SR', '');
        const officialUrl = isTadawul
          ? `https://www.saudiexchange.sa/wps/portal/saudiexchange/hidden/company-profile-main/!ut/p/z1/04_Sj9CPykssy0xPLMnMz0vMAfIjo8ziTR3NDIw8LAz83d2MXA0C3SydAl1c3Q0NvE30w8EKvI3d3Q0MPQ38DAz9g1w8jA0CjR0dTQ3dQ8w9DQ2MvQ30o9Jz8pOA9oR45mXn56QW6Uel5eQBADx8h48!/dz/d5/L2dBISEvZ0FBIS9nQSEh/?companySymbol=${encodeURIComponent(code)}`
          : `https://finance.yahoo.com/quote/${encodeURIComponent(s.symbol)}`;
        return {
          id: `portal-${idx}-${code}`,
          symbol: s.symbol,
          companyName: s.name,
          category: 'dividend' as const,
          title: `صفحة الإعلانات والتوزيعات الرسمية لشركة ${s.name}`,
          summary: isTadawul
            ? `تابع أحدث إعلانات النتائج المالية وتوزيعات الأرباح والمنح لسهم ${s.name} (${code}) مباشرة من صفحة الشركة الرسمية في تداول السعودية.`
            : `تابع أحدث الإفصاحات والنتائج المالية وتوزيعات سهم ${s.name} (${s.symbol}) مباشرة عبر Yahoo Finance.`,
          date: new Date().toISOString().slice(0, 10),
          sourceName: isTadawul ? 'تداول السعودية (Saudi Exchange)' : 'Yahoo Finance',
          sourceUrl: officialUrl,
        };
      });
      sources = [
        { title: 'تداول السعودية (Saudi Exchange)', uri: 'https://www.saudiexchange.sa/' },
        { title: 'أرقام (Argaam)', uri: 'https://www.argaam.com/' },
      ];
    }
  }

  return jsonResponse({
    events,
    sources: sources.slice(0, 6),
    fetchedAt: new Date().toISOString(),
  });
}

async function handleTasi(): Promise<Response> {
  const fetchChart = async (sym: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1wk&range=1y`,
        {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; NamaaPortfolio/1.0)',
            Accept: 'application/json',
          },
          signal: controller.signal,
        }
      );
      if (!response.ok) return null;
      const data = (await response.json()) as {
        chart?: {
          result?: Array<{
            meta?: { regularMarketPrice?: number; chartPreviousClose?: number };
            timestamp?: number[];
            indicators?: { quote?: Array<{ close?: Array<number | null> }> };
          }>;
        };
      };
      return data?.chart?.result?.[0] ?? null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const [tasiRaw, ksaRaw] = await Promise.all([fetchChart('^TASI.SR'), fetchChart('KSA')]);

  const extractSeries = (
    raw: Awaited<ReturnType<typeof fetchChart>>
  ): Array<{ date: string; close: number }> => {
    if (!raw) return [];
    const timestamps = raw.timestamp ?? [];
    const closes = raw.indicators?.quote?.[0]?.close ?? [];
    const series: Array<{ date: string; close: number }> = [];
    for (let i = 0; i < timestamps.length; i++) {
      const c = closes[i];
      if (typeof c === 'number' && Number.isFinite(c) && c > 0) {
        series.push({
          date: new Date(timestamps[i] * 1000).toISOString().slice(0, 10),
          close: c,
        });
      }
    }
    return series;
  };

  const tasiSeries = extractSeries(tasiRaw);
  const ksaSeries = extractSeries(ksaRaw);
  const useDirectTasiHistory = tasiSeries.length >= 6;
  const activeSeries = useDirectTasiHistory ? tasiSeries : ksaSeries;

  if (activeSeries.length === 0) {
    return jsonResponse({ error: 'تعذر جلب بيانات مؤشر تاسي (TASI) حالياً.' }, 502);
  }

  const baseClose = activeSeries[0].close;
  const liveTasiLevel =
    tasiRaw?.meta?.regularMarketPrice ??
    tasiSeries[tasiSeries.length - 1]?.close ??
    activeSeries[activeSeries.length - 1].close;

  const points = activeSeries.map((pt) => {
    const returnPercent =
      baseClose > 0 ? Math.round(((pt.close - baseClose) / baseClose) * 10000) / 100 : 0;
    return {
      date: pt.date,
      close: Math.round(pt.close * 100) / 100,
      returnPercent,
    };
  });

  const lastPoint = points[points.length - 1];
  const oneYearChangePercent = lastPoint ? lastPoint.returnPercent : 0;

  return jsonResponse({
    symbol: '^TASI.SR',
    name: 'مؤشر السوق السعودي (تاسي)',
    currentValue: Math.round(liveTasiLevel * 100) / 100,
    oneYearChangePercent,
    points,
    sourceName: useDirectTasiHistory
      ? 'Yahoo Finance (تداول السعودية)'
      : 'Yahoo Finance (^TASI.SR + MSCI Saudi Arabia KSA)',
    sourceUrl: 'https://finance.yahoo.com/quote/%5ETASI.SR',
    fetchedAt: new Date().toISOString(),
  });
}

async function handleStatement(body: Record<string, unknown>, env: CloudflareEnv): Promise<Response> {
  const rawMode = String(body.mode ?? 'text');
  const mode: 'files' | 'file' | 'text' =
    rawMode === 'files' ? 'files' : rawMode === 'file' ? 'file' : 'text';
  const fileName = String(body.fileName ?? '').trim();

  const incomingFiles: Array<{ fileName: string; mimeType: string; base64Data: string }> =
    mode === 'files' && Array.isArray(body.files)
      ? body.files
          .slice(0, 24)
          .map((f: Record<string, unknown>) => ({
            fileName: String(f.fileName ?? 'statement.pdf').trim(),
            mimeType: String(f.mimeType ?? '').trim(),
            base64Data: String(f.base64Data ?? '').trim(),
          }))
          .filter((f: { base64Data: string }) => f.base64Data.length > 0)
      : mode === 'file'
      ? [
          {
            fileName: fileName || 'statement.pdf',
            mimeType: String(body.mimeType ?? '').trim(),
            base64Data: String(body.base64Data ?? '').trim(),
          },
        ]
      : [];

  const instructionPrompt = `أنت محلل كشوفات حسابات استثمارية متخصص في السوق السعودي (تداول: الراجحي المالية، الأهلي المالية، دراية، الإنماء، سهم، إلخ) والأسواق الأمريكية.
مهمتك استخراج كافة العمليات المالية من كشف الحساب بدقة متناهية لتمكين النظام من فرز الأسهم المشتراة من المال الشخصي عن الأسهم الممولة من الأرباح.

قواعد الاستخراج:
1. استخرج كل عملية بتاريخها (YYYY-MM-DD)، ونوعها بدقة:
   - "deposit": إيداع نقدي أو تحويل وارد من البنك إلى المحفظة
   - "withdrawal": سحب نقدي من المحفظة
   - "dividend": توزيعات أرباح نقدية أو عائد توزيعات سهم
   - "buy": عملية شراء أسهم
   - "sell": عملية بيع أسهم
2. لأسهم السوق السعودي (تداول) أضف اللاحقة ".SR" لرمز السهم (مثل 2222.SR لأرامكو، 1120.SR للراجحي، 7010.SR للاتصالات، 1150.SR للإنماء، 2010.SR لسابك) والعملة "SAR" والسوق "TADAWUL".
3. لأسهم السوق الأمريكي استخدم الرمز مباشرة (مثل AAPL) والعملة "USD" والسوق "US"، وحوّل totalAmountSar للريال السعودي (بضرب الدولار في 3.75).
4. إذا كان الكشف يعرض فقط ملخص الأرصدة النهائية الحالية بدون سجل عمليات وتوزيعات تاريخي، اجعل statementKind = "holdings_snapshot" وسجل كل سهم مملوك كعملية "buy" بتاريخ اليوم أو تاريخ الكشف.
5. إذا كان الكشف يحتوي على سجل عمليات تاريخي (تواريخ شراء/توزيعات/إيداعات)، اجعل statementKind = "transaction_history".
6. لا تخترع أي عملية غير موجودة في المستند، واكتب ملخصاً موجزاً بالعربية في summaryNote.`;

  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [];

  if (mode === 'file' || mode === 'files') {
    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    const validFiles = incomingFiles.filter(
      (f) => allowed.includes(f.mimeType) && f.base64Data.length > 0
    );
    if (validFiles.length === 0) {
      return jsonResponse(
        { error: 'صيغة الملف غير صالحة. يرجى رفع PDF أو صورة (PNG/JPG/WEBP).' },
        400
      );
    }
    for (const f of validFiles.slice(0, 5)) {
      parts.push({ inlineData: { mimeType: f.mimeType, data: f.base64Data } });
    }
    parts.push({
      text: `${instructionPrompt}\n\nأسماء الملفات: ${validFiles
        .slice(0, 5)
        .map((f) => f.fileName)
        .join(', ')}`,
    });
  } else {
    const text = String(body.text ?? '').trim();
    if (text.length < 10 || text.length > 120000) {
      return jsonResponse({ error: 'نص كشف الحساب قصير جداً أو يتجاوز الحد المسموح.' }, 400);
    }
    parts.push({
      text: `${instructionPrompt}\n\nنص كشف الحساب:\n${text}`,
    });
  }

  const ai = getGeminiClient(env);
  const statementSchema = {
    type: Type.OBJECT,
    properties: {
      brokerName: { type: Type.STRING, description: 'Detected brokerage or bank name in Arabic.' },
      statementKind: { type: Type.STRING, description: 'Either "transaction_history" or "holdings_snapshot".' },
      summaryNote: { type: Type.STRING, description: 'Concise 1-sentence Arabic summary of extracted records.' },
      events: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            date: { type: Type.STRING, description: 'ISO date YYYY-MM-DD' },
            type: { type: Type.STRING, description: 'One of: deposit, withdrawal, dividend, buy, sell' },
            symbol: { type: Type.STRING, description: 'Ticker e.g. 2222.SR or AAPL' },
            name: { type: Type.STRING, description: 'Company name in Arabic' },
            sector: { type: Type.STRING, description: 'Sector in Arabic' },
            market: { type: Type.STRING, description: 'TADAWUL or US' },
            currency: { type: Type.STRING, description: 'SAR or USD' },
            shares: { type: Type.NUMBER, description: 'Share quantity for buy/sell' },
            pricePerShare: { type: Type.NUMBER, description: 'Price per share in native currency' },
            totalAmountSar: { type: Type.NUMBER, description: 'Positive total amount in SAR' },
            note: { type: Type.STRING, description: 'Optional concise Arabic note' },
          },
          required: ['date', 'type', 'totalAmountSar'],
        },
      },
    },
    required: ['brokerName', 'statementKind', 'summaryNote', 'events'],
  };

  let response: { text?: string } | null = null;
  let lastError: unknown = null;
  for (const modelName of ['gemini-2.5-flash', 'gemini-3.1-flash-lite']) {
    try {
      response = await ai.models.generateContent({
        model: modelName,
        contents: { parts },
        config: {
          responseMimeType: 'application/json',
          responseSchema: statementSchema,
        },
      });
      if (response?.text) break;
    } catch (err) {
      lastError = err;
    }
  }

  if (!response?.text) {
    throw lastError ?? new Error('Statement AI parsing failed');
  }

  const parsed = extractJsonFromText<{
    brokerName?: string;
    statementKind?: string;
    summaryNote?: string;
    events?: Array<Record<string, unknown>>;
  }>(response.text);

  if (!parsed || !Array.isArray(parsed.events)) {
    return jsonResponse(
      {
        error: 'تعذر استخراج جدول العمليات من هذا الكشف. جرّب رفع ملف أوضح أو بصيغة Excel/CSV.',
      },
      502
    );
  }

  const validTypes = new Set(['deposit', 'withdrawal', 'dividend', 'buy', 'sell']);
  const cleanedEvents = parsed.events
    .map((ev) => {
      const type = String(ev.type ?? '').toLowerCase();
      const totalAmountSar = Number(ev.totalAmountSar);
      if (!validTypes.has(type) || !Number.isFinite(totalAmountSar) || totalAmountSar <= 0) {
        return null;
      }
      const dateRaw = String(ev.date ?? '').trim();
      const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw)
        ? dateRaw
        : new Date().toISOString().slice(0, 10);
      const shares = Number(ev.shares);
      const pricePerShare = Number(ev.pricePerShare);
      return {
        date,
        type,
        symbol: ev.symbol ? String(ev.symbol).trim().toUpperCase() : undefined,
        name: ev.name ? String(ev.name).trim() : undefined,
        sector: ev.sector ? String(ev.sector).trim() : undefined,
        market: ev.market === 'US' ? 'US' : 'TADAWUL',
        currency: ev.currency === 'USD' ? 'USD' : 'SAR',
        shares: Number.isFinite(shares) && shares > 0 ? shares : undefined,
        pricePerShare:
          Number.isFinite(pricePerShare) && pricePerShare > 0 ? pricePerShare : undefined,
        totalAmountSar: Math.round(totalAmountSar * 100) / 100,
        note: ev.note ? String(ev.note).trim() : undefined,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return jsonResponse({
    brokerName: parsed.brokerName || 'كشف حساب استثماري',
    statementKind:
      parsed.statementKind === 'holdings_snapshot' ? 'holdings_snapshot' : 'transaction_history',
    summaryNote:
      parsed.summaryNote ||
      `تم استخراج ${cleanedEvents.length} عملية وترتيبها زمنياً لفرز الأسهم المجانية.`,
    events: cleanedEvents,
  });
}

/**
 * Cloudflare Pages Function: POST /api/gemini
 * Reads GEMINI_API_KEY exclusively from context.env on the server side so
 * no API key is ever bundled into or exposed in the user's browser.
 */
interface LiveDividendEntry {
  symbol: string;
  companyName: string;
  dividendPerShare: number;
  currency: 'SAR' | 'USD';
  eligibilityDate: string;
  paymentDate?: string;
  note?: string;
  sourceName: string;
  status: 'upcoming' | 'due_today' | 'recent';
}

function unixSecondsToIsoDate(raw: unknown): string | null {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  const iso = new Date(num * 1000).toISOString().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : null;
}

function classifyDividendStatus(eligIso: string, todayIso: string): 'upcoming' | 'due_today' | 'recent' {
  if (eligIso > todayIso) return 'upcoming';
  if (eligIso === todayIso) return 'due_today';
  return 'recent';
}

function isWithinRecentWindow(eligIso: string, todayIso: string, maxPastDays = 120): boolean {
  if (eligIso >= todayIso) return true;
  const msElig = Date.parse(`${eligIso}T00:00:00Z`);
  const msToday = Date.parse(`${todayIso}T00:00:00Z`);
  if (!Number.isFinite(msElig) || !Number.isFinite(msToday)) return false;
  const diffDays = Math.round((msToday - msElig) / 86400000);
  return diffDays >= 0 && diffDays <= maxPastDays;
}

async function fetchTadawulBatchDividends(
  items: Array<{ symbol: string; name: string; currency: 'SAR' | 'USD' }>,
  todayIso: string
): Promise<LiveDividendEntry[]> {
  const codeToItem = new Map<string, { symbol: string; name: string; currency: 'SAR' | 'USD' }>();
  for (const item of items) {
    const code = extractTadawulCode(item.symbol);
    if (code) {
      codeToItem.set(code, item);
    }
  }
  const codes = Array.from(codeToItem.keys());
  if (codes.length === 0) return [];

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch('https://scanner.tradingview.com/ksa/scan', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; NamaaPortfolio/1.0)',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        symbols: {
          tickers: codes.map((code) => `TADAWUL:${code}`),
        },
        columns: [
          'name',
          'dividend_ex_date_upcoming',
          'dividend_amount_upcoming',
          'dividend_payment_date_upcoming',
          'dividend_ex_date_recent',
          'dividend_amount_recent',
          'dividend_payment_date_recent',
        ],
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return [];

    const payload = (await res.json()) as {
      data?: Array<{
        s?: string;
        d?: [unknown, unknown, unknown, unknown, unknown, unknown, unknown];
      }>;
    };

    const entries: LiveDividendEntry[] = [];
    for (const row of payload?.data ?? []) {
      const ticker = typeof row.s === 'string' ? row.s : '';
      const rawCode = ticker.includes(':') ? ticker.split(':')[1] : String(row.d?.[0] ?? '');
      const code = extractTadawulCode(rawCode);
      if (!code) continue;
      const meta = codeToItem.get(code);
      if (!meta) continue;

      const upEx = unixSecondsToIsoDate(row.d?.[1]);
      const upAmt = Number(row.d?.[2]);
      const upPay = unixSecondsToIsoDate(row.d?.[3]) ?? undefined;
      if (upEx && Number.isFinite(upAmt) && upAmt > 0 && isWithinRecentWindow(upEx, todayIso, 120)) {
        const rounded = Math.round(upAmt * 10000) / 10000;
        entries.push({
          symbol: meta.symbol,
          companyName: meta.name || meta.symbol,
          dividendPerShare: rounded,
          currency: 'SAR',
          eligibilityDate: upEx,
          paymentDate: upPay,
          note: `توزيع أرباح معلن (${rounded} ر.س/سهم)`,
          sourceName: SAUDI_EXCHANGE_SOURCE_NAME,
          status: classifyDividendStatus(upEx, todayIso),
        });
      }

      const recEx = unixSecondsToIsoDate(row.d?.[4]);
      const recAmt = Number(row.d?.[5]);
      const recPay = unixSecondsToIsoDate(row.d?.[6]) ?? undefined;
      if (
        recEx &&
        recEx !== upEx &&
        Number.isFinite(recAmt) &&
        recAmt > 0 &&
        isWithinRecentWindow(recEx, todayIso, 120)
      ) {
        const rounded = Math.round(recAmt * 10000) / 10000;
        entries.push({
          symbol: meta.symbol,
          companyName: meta.name || meta.symbol,
          dividendPerShare: rounded,
          currency: 'SAR',
          eligibilityDate: recEx,
          paymentDate: recPay,
          note:
            recEx >= todayIso
              ? `توزيع أرباح معلن (${rounded} ر.س/سهم)`
              : `أحدث توزيع أرباح رسمي (${rounded} ر.س/سهم)`,
          sourceName: SAUDI_EXCHANGE_SOURCE_NAME,
          status: classifyDividendStatus(recEx, todayIso),
        });
      }
    }
    return entries;
  } catch {
    return [];
  }
}

async function fetchYahooDividendEvents(
  item: { symbol: string; name: string; market: 'TADAWUL' | 'US'; currency: 'SAR' | 'USD' },
  todayIso: string
): Promise<LiveDividendEntry[]> {
  try {
    const code = extractTadawulCode(item.symbol);
    const yahooSym = code ? `${code}.SR` : item.symbol.trim().toUpperCase();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?interval=1d&range=6mo&events=div`,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; NamaaPortfolio/1.0)',
          Accept: 'application/json',
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!res.ok) return [];

    const data = (await res.json()) as {
      chart?: {
        result?: Array<{
          events?: {
            dividends?: Record<string, { date?: number; amount?: number }>;
          };
        }>;
      };
    };

    const rawDivs = Object.values(data?.chart?.result?.[0]?.events?.dividends ?? {});
    const entries: LiveDividendEntry[] = [];
    for (const d of rawDivs) {
      const exIso = unixSecondsToIsoDate(d?.date);
      const amt = Number(d?.amount);
      if (!exIso || !Number.isFinite(amt) || amt <= 0) continue;
      if (!isWithinRecentWindow(exIso, todayIso, 120)) continue;
      const rounded = Math.round(amt * 10000) / 10000;
      const unit = item.currency === 'USD' ? '$' : 'ر.س';
      entries.push({
        symbol: item.symbol,
        companyName: item.name || item.symbol,
        dividendPerShare: rounded,
        currency: item.currency,
        eligibilityDate: exIso,
        note:
          exIso >= todayIso
            ? `توزيع أرباح معلن (${rounded} ${unit}/سهم)`
            : `أحدث توزيع أرباح رسمي (${rounded} ${unit}/سهم)`,
        sourceName: code ? SAUDI_EXCHANGE_SOURCE_NAME : 'Yahoo Finance',
        status: classifyDividendStatus(exIso, todayIso),
      });
    }
    return entries.sort((a, b) => b.eligibilityDate.localeCompare(a.eligibilityDate)).slice(0, 2);
  } catch {
    return [];
  }
}

async function handleDividendAnnouncements(
  body: Record<string, unknown>,
  env: CloudflareEnv
): Promise<Response> {
  const symbolsInput = Array.isArray(body.symbols) ? body.symbols : [];
  if (symbolsInput.length === 0) {
    return jsonResponse({ error: 'لا توجد شركات في المحفظة لفحص إعلانات توزيعاتها.' }, 400);
  }

  const sanitized: Array<{
    symbol: string;
    name: string;
    market: 'TADAWUL' | 'US';
    currency: 'SAR' | 'USD';
  }> = symbolsInput
    .slice(0, 60)
    .map((item: Record<string, unknown>) => ({
      symbol: String(item.symbol ?? '').trim().toUpperCase().replace(/\.SR$/i, ''),
      name: String(item.name ?? '').trim(),
      market: item.market === 'US' ? ('US' as const) : ('TADAWUL' as const),
      currency: item.currency === 'USD' ? ('USD' as const) : ('SAR' as const),
    }))
    .filter((s) => s.symbol.length > 0 && s.symbol !== PORTFOLIO_DIVIDEND_SYMBOL);

  if (sanitized.length === 0) {
    return jsonResponse({ announcements: [], sources: [], fetchedAt: new Date().toISOString() });
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const sources: Array<{ title: string; uri: string }> = [];
  const seenUris = new Set<string>();
  const addSource = (title: string, uri: string) => {
    if (isSafeHttpUrl(uri) && !seenUris.has(uri)) {
      seenUris.add(uri);
      sources.push({ title, uri });
    }
  };

  const dedupedMap = new Map<string, LiveDividendEntry>();
  const addEntry = (entry: LiveDividendEntry) => {
    const key = `${entry.symbol}|${entry.eligibilityDate}`;
    const existing = dedupedMap.get(key);
    if (!existing) {
      dedupedMap.set(key, entry);
    } else if (!existing.paymentDate && entry.paymentDate) {
      dedupedMap.set(key, { ...existing, paymentDate: entry.paymentDate });
    }
  };

  // 1) Fast direct batch query from Tadawul live scanner (covers upcoming & recent Saudi dividends, zero API key required)
  const saudiItems = sanitized.filter((s) => Boolean(extractTadawulCode(s.symbol)));
  const usItems = sanitized.filter((s) => !extractTadawulCode(s.symbol));

  const tadawulBatch = await fetchTadawulBatchDividends(saudiItems, todayIso);
  if (tadawulBatch.length > 0) {
    addSource(SAUDI_EXCHANGE_SOURCE_NAME, SAUDI_EXCHANGE_SOURCE_URL);
    for (const entry of tadawulBatch) {
      addEntry(entry);
    }
  }

  // 2) Direct Yahoo Finance dividend events for US stocks + any Saudi stock missing from batch
  const coveredSymbols = new Set(tadawulBatch.map((e) => e.symbol));
  const yahooTargets = [
    ...usItems,
    ...saudiItems.filter((s) => !coveredSymbols.has(s.symbol)).slice(0, 12),
  ];

  const CHUNK_SIZE = 8;
  for (let i = 0; i < yahooTargets.length; i += CHUNK_SIZE) {
    const chunk = yahooTargets.slice(i, i + CHUNK_SIZE);
    const chunkLists = await Promise.all(chunk.map((item) => fetchYahooDividendEvents(item, todayIso)));
    for (const list of chunkLists) {
      for (const entry of list) {
        addEntry(entry);
      }
    }
  }
  if (usItems.length > 0 && dedupedMap.size > tadawulBatch.length) {
    addSource('Yahoo Finance', 'https://finance.yahoo.com/');
  }

  // 3) Optional Gemini + Google Search enrichment for freshly announced upcoming Tadawul dividends when API key exists
  if (env?.GEMINI_API_KEY && sanitized.length <= 20) {
    const stockList = sanitized
      .map((s) => `- ${s.symbol} | ${s.name} (${s.market}, ${s.currency})`)
      .join('\n');
    const prompt = `Today's date is ${todayIso}.
Search official Saudi Exchange Tadawul (saudiexchange.sa), Argaam (argaam.com), and official company IR announcements for VERIFIED upcoming cash dividend distributions (توزيع أرباح نقدية معلن) for ONLY these companies:

${stockList}

Rules:
- Only include verified official announcements where a specific cash dividendPerShare number AND eligibilityDate (YYYY-MM-DD) were officially announced for today or upcoming dates.
- Never invent or estimate dividend amounts or dates. If none found, return an empty array.
- Return ONLY a \`\`\`json block:
{
  "announcements": [
    {
      "symbol": "2222",
      "companyName": "أرامكو السعودية",
      "dividendPerShare": 0.3393,
      "currency": "SAR",
      "eligibilityDate": "2026-12-15",
      "paymentDate": "2026-12-28",
      "note": "توزيع أرباح نقدية معلن",
      "sourceName": "تداول السعودية / أرقام"
    }
  ]
}`;

    type ParsedDividendPayload = {
      announcements?: Array<{
        symbol?: string;
        companyName?: string;
        dividendPerShare?: number | string;
        currency?: string;
        eligibilityDate?: string;
        paymentDate?: string;
        note?: string;
        sourceName?: string;
      }>;
    };

    try {
      const ai = getGeminiClient(env);
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });
      for (const src of extractGroundedSources(response)) {
        addSource(src.title, src.uri);
      }
      const parsed = extractJsonFromText<ParsedDividendPayload>(response.text);
      const allowedSymbols = new Map(sanitized.map((s) => [s.symbol, s]));
      for (const item of parsed?.announcements ?? []) {
        const cleanSym = String(item.symbol ?? '').trim().toUpperCase().replace(/\.SR$/i, '');
        const matched = allowedSymbols.get(cleanSym);
        const perShare = Number(item.dividendPerShare);
        const elig = String(item.eligibilityDate ?? '').trim().slice(0, 10);
        if (
          !matched ||
          !Number.isFinite(perShare) ||
          perShare <= 0 ||
          !/^\d{4}-\d{2}-\d{2}$/.test(elig) ||
          !isWithinRecentWindow(elig, todayIso, 120)
        ) {
          continue;
        }
        const pay = String(item.paymentDate ?? '').trim().slice(0, 10);
        addEntry({
          symbol: matched.symbol,
          companyName: matched.name || String(item.companyName ?? matched.symbol),
          dividendPerShare: Math.round(perShare * 10000) / 10000,
          currency: matched.currency,
          eligibilityDate: elig,
          paymentDate: /^\d{4}-\d{2}-\d{2}$/.test(pay) ? pay : undefined,
          note:
            typeof item.note === 'string' && item.note.trim()
              ? item.note.trim().slice(0, 200)
              : undefined,
          sourceName:
            typeof item.sourceName === 'string' && item.sourceName.trim()
              ? item.sourceName.trim().slice(0, 80)
              : SAUDI_EXCHANGE_SOURCE_NAME,
          status: classifyDividendStatus(elig, todayIso),
        });
      }
    } catch {
      // Live Tadawul & Yahoo feeds already populated verified announcements above
    }
  }

  // Sort: upcoming & due_today first (soonest eligibility first), then recent (newest first)
  const announcements = Array.from(dedupedMap.values()).sort((a, b) => {
    const aUpcoming = a.eligibilityDate >= todayIso;
    const bUpcoming = b.eligibilityDate >= todayIso;
    if (aUpcoming && !bUpcoming) return -1;
    if (!aUpcoming && bUpcoming) return 1;
    if (aUpcoming && bUpcoming) return a.eligibilityDate.localeCompare(b.eligibilityDate);
    return b.eligibilityDate.localeCompare(a.eligibilityDate);
  });

  return jsonResponse({
    announcements,
    sources: sources.slice(0, 6),
    fetchedAt: new Date().toISOString(),
  });
}

export async function onRequestPost(context: CloudflarePagesContext): Promise<Response> {
  try {
    let body: Record<string, unknown>;
    try {
      const raw = await context.request.json();
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return jsonResponse({ error: 'صيغة الطلب غير صالحة.' }, 400);
      }
      body = raw as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: 'تعذر قراءة بيانات الطلب (JSON غير صالح).' }, 400);
    }

    const action = typeof body.action === 'string' ? body.action.trim().toLowerCase() : 'analyze';

    switch (action) {
      case 'analyze':
      case 'chat':
        return await handleAnalyze(body, context.env);
      case 'rebalance':
        return await handleRebalance(body, context.env);
      case 'prices':
        return await handlePrices(body, context.env);
      case 'lookup':
        return await handleLookup(body, context.env);
      case 'zakat':
        return await handleZakatResearch(body, context.env);
      case 'events':
        return await handleEvents(body, context.env);
      case 'dividend_announcements':
        return await handleDividendAnnouncements(body, context.env);
      case 'tasi':
        return await handleTasi();
      case 'statement':
        return await handleStatement(body, context.env);
      default:
        return jsonResponse({ error: 'نوع العملية المطلوبة غير مدعوم.' }, 400);
    }
  } catch (err) {
    const formatted = formatApiError(err);
    return jsonResponse({ error: formatted.message }, formatted.status);
  }
}
