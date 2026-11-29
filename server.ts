import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { extractText } from 'unpdf';
import {
  PORTFOLIO_DIVIDEND_SYMBOL,
  mergeMultiMonthSnbStatements,
  parseSnbCapitalPages,
  type ParsedSnbStatement,
} from './src/utils/snbParser.ts';
import { onRequestPost as cloudflareGeminiHandler } from './functions/api/gemini.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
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

function extractGroundedSources(response: unknown): Array<{ title: string; uri: string }> {
  const candidates = (response as { candidates?: Array<{ groundingMetadata?: { groundingChunks?: GroundedChunk[] } }> })
    ?.candidates;
  const chunks = candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const seen = new Set<string>();
  const sources: Array<{ title: string; uri: string }> = [];

  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title || uri;
    if (uri && !seen.has(uri)) {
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
      message: 'مفتاح خدمة الذكاء الاصطناعي غير مضبوط حالياً في إعدادات البيئة (Settings > Secrets).',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'تم الوصول للحد المؤقت لطلبات التحديث الذكي. يرجى المحاولة مجدداً بعد قليل.',
    };
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'يرجى التحقق من صلاحية مفتاح الذكاء الاصطناعي في إعدادات التطبيق.',
    };
  }
  return {
    status: 500,
    message: 'تعذر إتمام البحث في المصادر الموثوقة حالياً. يرجى المحاولة مرة أخرى.',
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
}

const ARABIC_TO_TICKER_HINTS: Array<{ keywords: string[]; symbol: string; name: string; sector: string; yieldPercent: number; peRatio?: number }> = [
  { keywords: ['أرامكو', 'ارامكو', '2222'], symbol: '2222.SR', name: 'أرامكو السعودية', sector: 'الطاقة', yieldPercent: 6.4, peRatio: 16.2 },
  { keywords: ['الراجحي', 'راجحي', '1120'], symbol: '1120.SR', name: 'مصرف الراجحي', sector: 'المصارف', yieldPercent: 3.0, peRatio: 20.5 },
  { keywords: ['الاتصالات', 'اتصالات', 'stc', '7010'], symbol: '7010.SR', name: 'شركة الاتصالات السعودية (stc)', sector: 'الاتصالات', yieldPercent: 5.3, peRatio: 14.8 },
  { keywords: ['الأهلي', 'الاهلي', '1180'], symbol: '1180.SR', name: 'البنك الأهلي السعودي', sector: 'المصارف', yieldPercent: 5.1, peRatio: 10.6 },
  { keywords: ['الإنماء', 'الانماء', '1150'], symbol: '1150.SR', name: 'مصرف الإنماء', sector: 'المصارف', yieldPercent: 3.9, peRatio: 14.1 },
  { keywords: ['سابك', '2010'], symbol: '2010.SR', name: 'سابك', sector: 'المواد الأساسية', yieldPercent: 4.8, peRatio: 28.4 },
  { keywords: ['المراعي', '2280'], symbol: '2280.SR', name: 'المراعي', sector: 'إنتاج الأغذية', yieldPercent: 1.8, peRatio: 24.5 },
  { keywords: ['معادن', '1211'], symbol: '1211.SR', name: 'معادن', sector: 'المواد الأساسية', yieldPercent: 0, peRatio: 31.2 },
  { keywords: ['الكهرباء', '5110'], symbol: '5110.SR', name: 'السعودية للكهرباء', sector: 'المرافق العامة', yieldPercent: 4.2, peRatio: 18.0 },
  { keywords: ['الحبيب', 'سليمان الحبيب', '4013'], symbol: '4013.SR', name: 'سليمان الحبيب', sector: 'الرعاية الصحية', yieldPercent: 1.6, peRatio: 42.0 },
  { keywords: ['أبل', 'ابل', 'apple', 'aapl'], symbol: 'AAPL', name: 'أبل (Apple)', sector: 'التقنية', yieldPercent: 0.45, peRatio: 32.5 },
  { keywords: ['مايكروسوفت', 'microsoft', 'msft'], symbol: 'MSFT', name: 'مايكروسوفت (Microsoft)', sector: 'التقنية', yieldPercent: 0.72, peRatio: 33.8 },
];

async function fetchYahooQuote(
  symbol: string,
  fallbackCurrency: 'SAR' | 'USD'
): Promise<LiveQuoteResult | null> {
  try {
    const encoded = encodeURIComponent(symbol);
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

    const isTadawul = symbol.toUpperCase().endsWith('.SR');
    return {
      symbol: symbol.toUpperCase(),
      price: Math.round(price * 100) / 100,
      changePercent,
      currency,
      sourceName: isTadawul ? 'Yahoo Finance (تداول السعودية)' : 'Yahoo Finance',
      asOf: meta?.regularMarketTime
        ? new Date(meta.regularMarketTime * 1000).toISOString()
        : new Date().toISOString(),
      sourceUrl: `https://finance.yahoo.com/quote/${encoded}`,
      longName: meta?.longName || meta?.shortName,
    };
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  /**
   * Unified server-side proxy endpoint matching the Cloudflare Pages Function (functions/api/gemini.ts).
   * In Node/Express, preserves fast deterministic SNB Capital PDF parsing before forwarding to onRequestPost.
   */
  app.post(['/api/gemini', '/api/chat'], async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const action = typeof body.action === 'string' ? body.action.trim().toLowerCase() : 'analyze';

      if (action === 'statement') {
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

        if (incomingFiles.length > 0) {
          const snbParsed: ParsedSnbStatement[] = [];
          let nonSnbCount = 0;

          for (const f of incomingFiles) {
            if (f.mimeType === 'application/pdf' || f.fileName.toLowerCase().endsWith('.pdf')) {
              try {
                const buffer = Buffer.from(f.base64Data, 'base64');
                const { text: pages } = await extractText(new Uint8Array(buffer), {
                  mergePages: false,
                });
                const parsed = parseSnbCapitalPages(pages, f.fileName);
                if (parsed) {
                  snbParsed.push(parsed);
                  continue;
                }
              } catch {
                // Fall through to Gemini parser if unpdf cannot extract text
              }
            }
            nonSnbCount++;
          }

          if (snbParsed.length > 0 && nonSnbCount === 0) {
            res.setHeader('Cache-Control', 'no-store');
            res.json(mergeMultiMonthSnbStatements(snbParsed));
            return;
          }
        }
      }

      const webRequest = new Request('http://localhost/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      const cfResponse = await cloudflareGeminiHandler({
        request: webRequest,
        env: { GEMINI_API_KEY: process.env.GEMINI_API_KEY },
      });

      res.status(cfResponse.status);
      cfResponse.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });
      res.send(await cfResponse.text());
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  /**
   * Live stock price refresh across trusted financial portals:
   * 1) Direct live market feed from Yahoo Finance (covering Tadawul .SR & US markets)
   * 2) Automatic Gemini + Google Search grounding fallback for any unresolved symbols
   */
  app.post('/api/prices/refresh', async (req, res) => {
    try {
      const symbolsInput = Array.isArray(req.body?.symbols) ? req.body.symbols : [];
      if (symbolsInput.length === 0) {
        res.status(400).json({ error: 'يرجى تمرير قائمة بالأسهم المراد تحديث أسعارها.' });
        return;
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
          (s: { symbol: string }) =>
            s.symbol.length > 0 && s.symbol !== PORTFOLIO_DIVIDEND_SYMBOL
        );

      if (sanitized.length === 0) {
        res.status(400).json({ error: 'رموز الأسهم غير صالحة.' });
        return;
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
        }
      > = {};
      const sources: Array<{ title: string; uri: string }> = [];
      const seenUris = new Set<string>();

      const addSource = (title: string, uri: string) => {
        if (!seenUris.has(uri)) {
          seenUris.add(uri);
          sources.push({ title, uri });
        }
      };

      // Step 1: Fetch real live quotes from Yahoo Finance in polite parallel chunks of 10
      const yahooResults: Array<LiveQuoteResult | null> = [];
      const CHUNK_SIZE = 10;
      for (let i = 0; i < sanitized.length; i += CHUNK_SIZE) {
        const chunk = sanitized.slice(i, i + CHUNK_SIZE);
        const chunkQuotes = await Promise.all(
          chunk.map((item) => fetchYahooQuote(item.symbol, item.currency))
        );
        yahooResults.push(...chunkQuotes);
      }

      const unresolved: typeof sanitized = [];
      let hasTadawul = false;

      sanitized.forEach((item, idx) => {
        const quote = yahooResults[idx];
        if (quote) {
          validPrices[item.symbol] = {
            symbol: quote.symbol,
            price: quote.price,
            changePercent: quote.changePercent,
            currency: quote.currency,
            sourceName: quote.sourceName,
            asOf: quote.asOf,
          };
          addSource(`Yahoo Finance · ${item.symbol}`, quote.sourceUrl);
          if (item.market === 'TADAWUL') hasTadawul = true;
        } else {
          unresolved.push(item);
        }
      });

      if (hasTadawul) {
        addSource('تداول السعودية (Saudi Exchange)', 'https://www.saudiexchange.sa/');
      }

      // Step 2: Gemini + Google Search grounding fallback for any unresolved symbols
      if (unresolved.length > 0 && process.env.GEMINI_API_KEY) {
        try {
          const ai = getGeminiClient();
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
                parsed.prices[item.symbol] ??
                parsed.prices[item.symbol.replace('.SR', '')];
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
                    typeof entry.changePercent === 'number' &&
                    Number.isFinite(entry.changePercent)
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
          // If Yahoo already succeeded for other stocks, don't fail the whole request
          if (Object.keys(validPrices).length === 0) {
            throw fallbackErr;
          }
        }
      }

      if (Object.keys(validPrices).length === 0) {
        res.status(502).json({
          error: 'لم نتمكن من جلب أسعار مؤكدة من المصادر المالية حالياً. يرجى إعادة المحاولة.',
          sources,
        });
        return;
      }

      res.json({
        prices: validPrices,
        sources: sources.slice(0, 6),
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  /**
   * Smart stock lookup via direct Yahoo Finance quote + Arabic Tadawul matching + Gemini Search grounding fallback.
   */
  app.post('/api/stocks/lookup', async (req, res) => {
    try {
      const query = String(req.body?.query ?? '').trim();
      if (query.length < 2 || query.length > 80) {
        res.status(400).json({ error: 'يرجى إدخال اسم الشركة أو رمز السهم للبحث.' });
        return;
      }

      const lower = query.toLowerCase();
      const hint = ARABIC_TO_TICKER_HINTS.find((h) =>
        h.keywords.some((kw) => lower.includes(kw.toLowerCase()))
      );

      // Direct ticker candidate (e.g., "2010" -> "2010.SR", "AAPL" -> "AAPL")
      let candidateSymbol = hint?.symbol;
      if (!candidateSymbol) {
        if (/^\d{4}$/.test(query)) {
          candidateSymbol = `${query}.SR`;
        } else if (/^[A-Za-z0-9.-]{1,10}$/.test(query)) {
          candidateSymbol = query.toUpperCase();
        }
      }

      if (candidateSymbol) {
        const isTadawul = candidateSymbol.endsWith('.SR');
        const quote = await fetchYahooQuote(candidateSymbol, isTadawul ? 'SAR' : 'USD');
        if (quote) {
          const zakatStatus = isTadawul ? 'company_pays' : 'investor_pays';
          const zakatNote = isTadawul
            ? 'شركة مساهمة سعودية مدرجة في تداول — تدفع الزكاة لهيئة الزكاة والضريبة والجمارك سنوياً.'
            : 'شركة / صندوق خارج السوق السعودي — الشركة لا تدفع الزكاة عن المساهمين، ويلزم المستثمر حساب زكاتها.';
          const dividendMonths = isTadawul
            ? hint?.yieldPercent && hint.yieldPercent >= 4
              ? [3, 6, 9, 12]
              : [4, 10]
            : [3, 6, 9, 12];
          res.json({
            symbol: quote.symbol,
            name: hint?.name || quote.longName || quote.symbol,
            sector: hint?.sector || (isTadawul ? 'السوق السعودي' : 'السوق الأمريكي'),
            market: isTadawul ? 'TADAWUL' : 'US',
            currency: quote.currency,
            currentPrice: quote.price,
            changePercent: quote.changePercent,
            dividendYieldPercent: hint?.yieldPercent ?? 0,
            peRatio: hint?.peRatio,
            zakatStatus,
            zakatNote,
            purificationRatioPercent: 0,
            dividendMonths,
            sourceName: quote.sourceName,
            sources: [{ title: quote.sourceName, uri: quote.sourceUrl }],
          });
          return;
        }
      }

      // Fallback to Gemini with Google Search grounding for any other company name
      const ai = getGeminiClient();
      const prompt = `Search trusted financial sites (Tadawul / Saudi Exchange, Argaam, ZATCA, Yahoo Finance, Google Finance) for the stock matching: "${query}".
If it is a Saudi company (Tadawul), format symbol with ".SR" suffix (e.g. "2010.SR" for SABIC, "2280.SR" for Almarai) and currency "SAR".
If it is a US stock/ETF, use its ticker (e.g. "AAPL") and currency "USD".
Also determine whether the company pays Islamic Zakat on its own (e.g., Saudi joint-stock companies paying Zakat to ZATCA -> "company_pays", foreign/US companies or companies that do not pay Zakat -> "investor_pays") and write a concise Arabic note in "zakatNote" explicitly stating whether the company pays Zakat or does not pay Zakat.

Return ONLY valid JSON inside \`\`\`json:
{
  "symbol": "2010.SR",
  "name": "سابك",
  "sector": "المواد الأساسية",
  "market": "TADAWUL",
  "currency": "SAR",
  "currentPrice": 68.5,
  "changePercent": 0.4,
  "dividendYieldPercent": 4.8,
  "zakatStatus": "company_pays",
  "zakatNote": "شركة مساهمة سعودية تدفع الزكاة الشرعية لهيئة الزكاة والضريبة والجمارك.",
  "purificationRatioPercent": 0,
  "dividendMonths": [4, 10],
  "sourceName": "أرقام / تداول"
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
        res.status(404).json({
          error: 'لم يتم العثور على بيانات مؤكدة لهذا السهم. جرب إدخال الرمز (مثل 2010.SR أو AAPL).',
        });
        return;
      }

      const market = parsed.market === 'US' ? 'US' : 'TADAWUL';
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

      res.json({
        symbol: String(parsed.symbol).trim().toUpperCase(),
        name: String(parsed.name || parsed.symbol).trim(),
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
        sourceName: parsed.sourceName || sources[0]?.title || 'مصدر السوق',
        sources,
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  /**
   * Researches trusted sites to verify whether each company pays Zakat on its own or not,
   * generates clear Arabic notes for both Zakat-paying and non-Zakat-paying companies,
   * and returns expected dividend payout months & purification ratio.
   */
  app.post('/api/stocks/zakat-research', async (req, res) => {
    try {
      const symbolsInput = Array.isArray(req.body?.symbols) ? req.body.symbols : [];
      if (symbolsInput.length === 0) {
        res.status(400).json({ error: 'يرجى تمرير قائمة بالأسهم المراد فحص حالة زكاتها.' });
        return;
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
        res.status(400).json({ error: 'لا توجد أسهم صالحة للفحص.' });
        return;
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

      if (process.env.GEMINI_API_KEY) {
        try {
          const ai = getGeminiClient();
          const listText = sanitized
            .map((s) => `- ${s.symbol} | ${s.name} | Market: ${s.market} | Sector: ${s.sector}`)
            .join('\n');

          const prompt = `Search trusted financial and Islamic finance websites (Saudi Exchange Tadawul saudiexchange.sa, Argaam argaam.com, ZATCA zatca.gov.sa, Al Rajhi Capital / Alinma / Islamicly Shariah lists, company annual financial statements) for EACH of these stocks:

${listText}

For EACH stock determine:
1. "zakatStatus":
   - "company_pays" if the company pays Zakat directly (for example Saudi joint-stock companies listed on Tadawul that pay Zakat to ZATCA / هيئة الزكاة والضريبة والجمارك, or REITs/funds whose manager pays Zakat).
   - "investor_pays" if the company does NOT pay Zakat (for example US/international stocks, foreign ETFs, or companies/funds that do not pay Zakat on behalf of shareholders).
   - "unknown" only if truly indeterminate.
2. "zakatNote": A clear, concise 1-sentence Arabic note explicitly stating whether the company pays Zakat (e.g. "الشركة تدفع الزكاة لهيئة الزكاة والضريبة والجمارك وفق قوائمها المالية") OR does NOT pay Zakat (e.g. "الشركة لا تدفع الزكاة نيابةً عن المساهمين، لذا يلزم المستثمر حساب زكاتها بنفسه").
3. "purificationRatioPercent": Estimated dividend purification percentage (0 if fully Shariah-pure like Al Rajhi/Alinma/Aramco, or a small percentage like 0.5-3 if mixed revenue applies).
4. "dividendMonths": Array of typical calendar payout months (1-12) based on historical dividends (e.g. [3, 6, 9, 12] for quarterly, [4, 10] for semi-annual, [] if no dividends).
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
                parsed.results[item.symbol] ??
                parsed.results[item.symbol.replace('.SR', '')];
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
          // Gracefully fall through to deterministic baseline below for any unmapped symbols
        }
      }

      // Guarantee every requested stock has an explicit, accurate Zakat status & note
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

      res.json({
        results,
        sources: sources.slice(0, 6),
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  /**
   * Grounded official company events & announcements strictly for the investor's held stocks
   * (dividends, financial results, bonus/splits, Zakat/Shariah updates — zero day-trading chatter).
   */
  app.post('/api/stocks/events', async (req, res) => {
    try {
      const symbolsInput = Array.isArray(req.body?.symbols) ? req.body.symbols : [];
      if (symbolsInput.length === 0) {
        res.status(400).json({ error: 'لا توجد شركات في المحفظة لجلب إعلاناتها.' });
        return;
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
        res.status(400).json({ error: 'لا توجد رموز شركات صالحة.' });
        return;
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

      if (process.env.GEMINI_API_KEY) {
        const ai = getGeminiClient();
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
            // Try next fallback model / live feed cleanly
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
            companyName: String(ev.companyName || matchedStock?.name || ev.symbol || 'شركة بالمحفظة').trim(),
            category: category as 'dividend' | 'earnings' | 'corporate_action' | 'zakat',
            title,
            summary,
            date: String(ev.date || new Date().toISOString().slice(0, 10)).trim(),
            sourceName: String(ev.sourceName || sources[0]?.title || 'تداول السعودية / أرقام').trim(),
            sourceUrl:
              typeof ev.sourceUrl === 'string' && ev.sourceUrl.startsWith('http')
                ? ev.sourceUrl
                : sources[0]?.uri,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .slice(0, 12);

      // Resilient Fallback: Direct Yahoo Finance live headlines RSS for the user's exact symbols
      if (events.length === 0) {
        const rssEvents: typeof events = [];
        const symsParam = sanitized.slice(0, 8).map((s) => encodeURIComponent(s.symbol)).join(',');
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
              const matched = sanitized.find(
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
                sourceUrl: rawLink || `https://finance.yahoo.com/quote/${encodeURIComponent(matched.symbol)}`,
              });
            });
          }
        } catch {
          // Handled below with official Saudi Exchange / Argaam company links
        }

        if (rssEvents.length > 0) {
          events = rssEvents;
          sources = [{ title: 'Yahoo Finance News', uri: 'https://finance.yahoo.com/' }];
        } else {
          // Direct official Tadawul / Yahoo IR links for each held company (zero 429!)
          events = sanitized.slice(0, 6).map((s, idx) => {
            const isTadawul = s.market === 'TADAWUL' || s.symbol.endsWith('.SR');
            const code = s.symbol.replace('.SR', '');
            const officialUrl = isTadawul
              ? `https://www.saudiexchange.sa/wps/portal/saudiexchange/hidden/company-profile-main/!ut/p/z1/04_Sj9CPykssy0xPLMnMz0vMAfIjo8ziTR3NDIw8LAz83d2MXA0C3SydAl1c3Q0NvE30w8EKvI3d3Q0MPQ38DAz9g1w8jA0CjR0dTQ3dQ8w9DQ2MvQ30o9Jz8pOA9oR45mXn56QW6Uel5eQBADx8h48!/dz/d5/L2dBISEvZ0FBIS9nQSEh/?companySymbol=${code}`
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

      res.json({
        events,
        sources: sources.slice(0, 6),
        fetchedAt: new Date().toISOString(),
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  /**
   * Fetches real 1-year weekly Saudi market benchmark data:
   * - Fetches live ^TASI.SR index points from Yahoo Finance
   * - If ^TASI.SR has < 5 historical candles on Yahoo, fetches 52-week iShares MSCI Saudi Arabia (KSA)
   *   weekly closes to build an accurate 1-year Saudi market performance curve alongside live TASI points.
   */
  app.get('/api/market/tasi', async (_req, res) => {
    try {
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
                meta?: { regularMarketPrice?: number };
                timestamp?: number[];
                indicators?: { quote?: Array<{ close?: Array<number | null> }> };
              }>;
            };
          };
          const result = data?.chart?.result?.[0];
          const timestamps = result?.timestamp ?? [];
          const closes = result?.indicators?.quote?.[0]?.close ?? [];
          const points: Array<{ date: string; close: number }> = [];
          for (let i = 0; i < timestamps.length; i++) {
            const c = closes[i];
            if (typeof c === 'number' && Number.isFinite(c) && c > 0) {
              points.push({
                date: new Date(timestamps[i] * 1000).toISOString().slice(0, 10),
                close: Math.round(c * 100) / 100,
              });
            }
          }
          return {
            currentPrice: result?.meta?.regularMarketPrice ?? points[points.length - 1]?.close ?? null,
            points,
          };
        } catch {
          return null;
        } finally {
          clearTimeout(timer);
        }
      };

      const [tasiChart, ksaChart] = await Promise.all([
        fetchChart('^TASI.SR'),
        fetchChart('KSA'),
      ]);

      const useDirectTasiHistory = tasiChart && tasiChart.points.length >= 5;
      const seriesSource = useDirectTasiHistory ? tasiChart : ksaChart ?? tasiChart;

      if (!seriesSource || seriesSource.points.length === 0) {
        res.status(502).json({ error: 'تعذر جلب بيانات مؤشر السوق السعودي من المصادر حالياً.' });
        return;
      }

      const baseClose = seriesSource.points[0].close;
      const latestSeriesClose =
        seriesSource.currentPrice ?? seriesSource.points[seriesSource.points.length - 1].close;

      const points = seriesSource.points.map((p) => ({
        date: p.date,
        close: p.close,
        indexedPercent: Math.round(((p.close - baseClose) / baseClose) * 10000) / 100,
      }));
      const oneYearChangePercent =
        Math.round(((latestSeriesClose - baseClose) / baseClose) * 10000) / 100;

      const liveTasiLevel = tasiChart?.currentPrice ?? latestSeriesClose;

      res.json({
        symbol: useDirectTasiHistory ? '^TASI.SR' : '^TASI.SR / KSA',
        name: useDirectTasiHistory
          ? 'مؤشر السوق السعودي الرئيسي (تاسي)'
          : 'مؤشر السوق السعودي (تاسي · منحنى MSCI Saudi Arabia)',
        currentValue: Math.round(liveTasiLevel * 100) / 100,
        oneYearChangePercent,
        points,
        sourceName: useDirectTasiHistory
          ? 'Yahoo Finance (تداول السعودية)'
          : 'Yahoo Finance (^TASI.SR + MSCI Saudi Arabia KSA)',
        sourceUrl: 'https://finance.yahoo.com/quote/%5ETASI.SR',
        fetchedAt: new Date().toISOString(),
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const advisorFlashModels = ['gemini-2.5-flash', 'gemini-3.1-flash-lite', 'gemini-4-hydrogen'] as const;
  const runAdvisorWithFlashFallback = async (
    ai: GoogleGenAI,
    contents: string,
    systemInstruction: string,
    useGoogleSearch = false
  ) => {
    const attempts: Array<{ model: string; withSearch: boolean }> = [
      { model: advisorFlashModels[0], withSearch: useGoogleSearch },
      ...(useGoogleSearch ? [{ model: advisorFlashModels[0], withSearch: false }] : []),
      ...advisorFlashModels.slice(1).map((model) => ({ model, withSearch: false })),
    ];
    let lastError: unknown;
    for (let i = 0; i < attempts.length; i += 1) {
      const attempt = attempts[i];
      try {
        return await ai.models.generateContent({
          model: attempt.model,
          contents,
          config: {
            ...(attempt.withSearch ? { tools: [{ googleSearch: {} }] } : {}),
            systemInstruction,
          },
        });
      } catch (err) {
        lastError = err;
        const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
        const isAuthErr =
          msg.includes('api_key_invalid') || msg.includes('permission_denied') || msg.includes('403');
        if (!isAuthErr && i < attempts.length - 1) {
          continue;
        }
        throw err;
      }
    }
    throw lastError;
  };

  /**
   * AI rationale for the no-sell profit-funded rebalancing plan.
   */
  app.post('/api/ai/rebalance', async (req, res) => {
    try {
      const { budgetSar, strategy, totalMarketValueSar, freePortfolioPercent, recommendations } =
        req.body ?? {};
      if (!Array.isArray(recommendations) || recommendations.length === 0) {
        res.status(400).json({ error: 'لا توجد توزيعات مقترحة لتحليلها حالياً.' });
        return;
      }

      const formatConciseReply = (rawText: string | undefined, fallback: string) => {
        const lines = (rawText ?? '')
          .replace(/\r\n/g, '\n')
          .replace(/^#{1,6}\s*/gm, '')
          .replace(/\*\*/g, '')
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line.length > 0);
        return lines.length > 0 ? lines.slice(0, 5).join('\n') : fallback;
      };

      const ai = getGeminiClient();
      const response = await runAdvisorWithFlashFallback(
        ai,
        `خطة إعادة التوازن المقترحة باستخدام الأرباح النقدية فقط (بدون بيع أي سهم):
- ميزانية الأرباح المتاحة: ${budgetSar} ر.س
- الاستراتيجية المختارة: ${strategy}
- القيمة السوقية للمحفظة: ${totalMarketValueSar} ر.س (نسبة الأسهم المجانية ${freePortfolioPercent}%)
- الأسهم المقترح شراؤها مجاناً من الأرباح:
${JSON.stringify(recommendations, null, 2)}`,
        `أنت مستثمر سعودي خبير تتحدث بأسلوب بشري طبيعي ومختصر يعطي الزبدة مباشرة. اشرح في بحد أقصى 5 أسطر قصيرة لماذا خطة إعادة التوازن بالأرباح (بدون بيع) تخدم المستثمر في تقليل التركز وزيادة الأسهم المجانية والتوزيعات، بدون مقدمات آلية أو مضاربة.`
      );

      res.json({
        answer: formatConciseReply(
          response.text,
          'خطة إعادة التوازن بالأرباح تعزز التنويع وتزيد أسهمك المجانية دون بيع.'
        ),
        sources: [],
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  /**
   * Long-Term Value & Dividend AI Portfolio Advisor (strictly non-speculative).
   */
  app.post('/api/ai/analyze', async (req, res) => {
    try {
      const question = String(req.body?.question ?? '').trim();
      const portfolioContext = req.body?.portfolioContext;

      if (!question || question.length > 1000) {
        res.status(400).json({ error: 'يرجى كتابة سؤالك الاستثماري بشكل واضح.' });
        return;
      }

      const ai = getGeminiClient();
      const response = await runAdvisorWithFlashFallback(
        ai,
        `بيانات محفظة المستثمر الحالية (بالريال السعودي):
${JSON.stringify(portfolioContext, null, 2)}

سؤال المستثمر:
${question}`,
        `أنت مستثمر سعودي خبير تتكلم بأسلوب إنساني طبيعي ومباشر كأنك تنصح صديقاً وتعطيه «الزبدة» من الآخر، ومتخصص حصراً في الاستثمار طويل المدى والتوزيعات النقدية.
القواعد الصارمة:
1. ردك بالكامل بحد أقصى 5 أسطر قصيرة فقط (لا تزد عن 5 أسطر أبداً).
2. ادخل في الزبدة مباشرة بدون مقدمات رسمية أو عبارات آلية (لا تقل «بصفتي مستشارك» ولا تستخدم عناوين طويلة أو رموز نجمية).
3. اعتمد على أرقام محفظة المستثمر الحقيقية المرفقة (القيمة، التكلفة، نسبة الأسهم المجانية، التركز، رصيد الأرباح).
4. ركّز فقط على التوزيعات، الجودة، التنويع، وإعادة استثمار الأرباح لزيادة الأسهم المجانية؛ ممنوع أي مضاربة أو توصيات لحظية.
5. اختم السطر الأخير بخطوة عملية واحدة واضحة، مع إشارة خفيفة في كلمتين أن القرار النهائي لك.`,
        true
      );

      const sources = extractGroundedSources(response);
      const conciseLines = (response.text ?? '')
        .replace(/\r\n/g, '\n')
        .replace(/^#{1,6}\s*/gm, '')
        .replace(/\*\*/g, '')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0);

      res.json({
        answer:
          conciseLines.length > 0
            ? conciseLines.slice(0, 5).join('\n')
            : 'لم يتمكن المستشار من توليد إجابة حالياً.',
        sources,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  /**
   * AI Brokerage Statement Parser (PDF, PNG/JPG/WEBP images, or unstructured statement text).
   * Extracts chronological deposits, dividends, buys, and sells so the deterministic classifier
   * can separate own-capital purchases from profit-funded free shares.
   */
  app.post('/api/statements/parse', async (req, res) => {
    try {
      const rawMode = String(req.body?.mode ?? 'text');
      const mode: 'files' | 'file' | 'text' =
        rawMode === 'files' ? 'files' : rawMode === 'file' ? 'file' : 'text';
      const fileName = String(req.body?.fileName ?? '').trim();

      // Normalize uploaded file list for both single-file and multi-file batches
      const incomingFiles: Array<{ fileName: string; mimeType: string; base64Data: string }> =
        mode === 'files' && Array.isArray(req.body?.files)
          ? req.body.files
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
                mimeType: String(req.body?.mimeType ?? '').trim(),
                base64Data: String(req.body?.base64Data ?? '').trim(),
              },
            ]
          : [];

      // Fast deterministic SNB Capital (الأهلي المالية) PDF parser for single or multi-month PDF uploads
      if (incomingFiles.length > 0) {
        const snbParsed: ParsedSnbStatement[] = [];
        let nonSnbCount = 0;

        for (const f of incomingFiles) {
          if (f.mimeType === 'application/pdf' || f.fileName.toLowerCase().endsWith('.pdf')) {
            try {
              const buffer = Buffer.from(f.base64Data, 'base64');
              const { text: pages } = await extractText(new Uint8Array(buffer), {
                mergePages: false,
              });
              const parsed = parseSnbCapitalPages(pages, f.fileName);
              if (parsed) {
                snbParsed.push(parsed);
                continue;
              }
            } catch {
              // Fall through to Gemini parser if unpdf cannot extract text (e.g. scanned PDF)
            }
          }
          nonSnbCount++;
        }

        if (snbParsed.length > 0 && nonSnbCount === 0) {
          const merged = mergeMultiMonthSnbStatements(snbParsed);
          res.json(merged);
          return;
        }
      }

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
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [];

      if (mode === 'file' || mode === 'files') {
        const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
        const validFiles = incomingFiles.filter(
          (f) => allowed.includes(f.mimeType) && f.base64Data.length > 0
        );
        if (validFiles.length === 0) {
          res.status(400).json({
            error: 'صيغة الملف غير صالحة. يرجى رفع PDF أو صورة (PNG/JPG/WEBP).',
          });
          return;
        }
        // Attach up to 5 non-SNB files to Gemini multimodal request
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
        const text = String(req.body?.text ?? '').trim();
        if (text.length < 10 || text.length > 120000) {
          res.status(400).json({ error: 'نص كشف الحساب قصير جداً أو يتجاوز الحد المسموح.' });
          return;
        }
        parts.push({
          text: `${instructionPrompt}\n\nنص كشف الحساب:\n${text}`,
        });
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              brokerName: {
                type: Type.STRING,
                description: 'Detected brokerage or bank name in Arabic.',
              },
              statementKind: {
                type: Type.STRING,
                description: 'Either "transaction_history" or "holdings_snapshot".',
              },
              summaryNote: {
                type: Type.STRING,
                description: 'Concise 1-sentence Arabic summary of extracted records.',
              },
              events: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    date: { type: Type.STRING, description: 'ISO date YYYY-MM-DD' },
                    type: {
                      type: Type.STRING,
                      description: 'One of: deposit, withdrawal, dividend, buy, sell',
                    },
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
          },
        },
      });

      const parsed = extractJsonFromText<{
        brokerName?: string;
        statementKind?: string;
        summaryNote?: string;
        events?: Array<Record<string, unknown>>;
      }>(response.text);

      if (!parsed || !Array.isArray(parsed.events)) {
        res.status(502).json({
          error: 'تعذر استخراج جدول العمليات من هذا الكشف. جرّب رفع ملف أوضح أو بصيغة Excel/CSV.',
        });
        return;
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

      res.json({
        brokerName: parsed.brokerName || 'كشف حساب استثماري',
        statementKind:
          parsed.statementKind === 'holdings_snapshot'
            ? 'holdings_snapshot'
            : 'transaction_history',
        summaryNote:
          parsed.summaryNote ||
          `تم استخراج ${cleanedEvents.length} عملية وترتيبها زمنياً لفرز الأسهم المجانية.`,
        events: cleanedEvents,
      });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    // When HMR/WS is disabled in middlewareMode, Vite's default /@vite/client still attempts
    // to connect to ws://...:24678 and throws "WebSocket closed without opened.".
    // Serve a spec-compliant client shim that preserves CSS injection & HMR API exports with zero WebSocket traffic.
    const noHmrViteClient = `
const sheetsMap = new Map();

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
  } else {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}

export function injectQuery(url, queryToInject) {
  if (typeof url !== 'string' || (!url.startsWith('.') && !url.startsWith('/'))) {
    return url;
  }
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.local');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + hash;
}

export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

export class ErrorOverlay extends (typeof HTMLElement !== 'undefined' ? HTMLElement : Object) {}
`;

    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(noHmrViteClient);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Namaa investment server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
