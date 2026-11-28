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

const ARABIC_TO_TICKER_HINTS: Array<{ keywords: string[]; symbol: string; name: string; sector: string; yieldPercent: number }> = [
  { keywords: ['أرامكو', 'ارامكو', '2222'], symbol: '2222.SR', name: 'أرامكو السعودية', sector: 'الطاقة', yieldPercent: 6.4 },
  { keywords: ['الراجحي', 'راجحي', '1120'], symbol: '1120.SR', name: 'مصرف الراجحي', sector: 'المصارف', yieldPercent: 3.0 },
  { keywords: ['الاتصالات', 'اتصالات', 'stc', '7010'], symbol: '7010.SR', name: 'شركة الاتصالات السعودية (stc)', sector: 'الاتصالات', yieldPercent: 5.3 },
  { keywords: ['الأهلي', 'الاهلي', '1180'], symbol: '1180.SR', name: 'البنك الأهلي السعودي', sector: 'المصارف', yieldPercent: 5.1 },
  { keywords: ['الإنماء', 'الانماء', '1150'], symbol: '1150.SR', name: 'مصرف الإنماء', sector: 'المصارف', yieldPercent: 3.9 },
  { keywords: ['سابك', '2010'], symbol: '2010.SR', name: 'سابك', sector: 'المواد الأساسية', yieldPercent: 4.8 },
  { keywords: ['المراعي', '2280'], symbol: '2280.SR', name: 'المراعي', sector: 'إنتاج الأغذية', yieldPercent: 1.8 },
  { keywords: ['معادن', '1211'], symbol: '1211.SR', name: 'معادن', sector: 'المواد الأساسية', yieldPercent: 0 },
  { keywords: ['الكهرباء', '5110'], symbol: '5110.SR', name: 'السعودية للكهرباء', sector: 'المرافق العامة', yieldPercent: 4.2 },
  { keywords: ['الحبيب', 'سليمان الحبيب', '4013'], symbol: '4013.SR', name: 'سليمان الحبيب', sector: 'الرعاية الصحية', yieldPercent: 1.6 },
  { keywords: ['أبل', 'ابل', 'apple', 'aapl'], symbol: 'AAPL', name: 'أبل (Apple)', sector: 'التقنية', yieldPercent: 0.45 },
  { keywords: ['مايكروسوفت', 'microsoft', 'msft'], symbol: 'MSFT', name: 'مايكروسوفت (Microsoft)', sector: 'التقنية', yieldPercent: 0.72 },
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
          res.json({
            symbol: quote.symbol,
            name: hint?.name || quote.longName || quote.symbol,
            sector: hint?.sector || (isTadawul ? 'السوق السعودي' : 'السوق الأمريكي'),
            market: isTadawul ? 'TADAWUL' : 'US',
            currency: quote.currency,
            currentPrice: quote.price,
            changePercent: quote.changePercent,
            dividendYieldPercent: hint?.yieldPercent ?? 0,
            sourceName: quote.sourceName,
            sources: [{ title: quote.sourceName, uri: quote.sourceUrl }],
          });
          return;
        }
      }

      // Fallback to Gemini with Google Search grounding for any other company name
      const ai = getGeminiClient();
      const prompt = `Search trusted financial sites (Tadawul / Saudi Exchange, Argaam, Yahoo Finance, Google Finance) for the stock matching: "${query}".
If it is a Saudi company (Tadawul), format symbol with ".SR" suffix (e.g. "2010.SR" for SABIC, "2280.SR" for Almarai) and currency "SAR".
If it is a US stock/ETF, use its ticker (e.g. "AAPL") and currency "USD".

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
        sourceName?: string;
      }>(response.text);

      const sources = extractGroundedSources(response);

      if (!parsed || !parsed.symbol || typeof parsed.currentPrice !== 'number' || parsed.currentPrice <= 0) {
        res.status(404).json({
          error: 'لم يتم العثور على بيانات مؤكدة لهذا السهم. جرب إدخال الرمز (مثل 2010.SR أو AAPL).',
        });
        return;
      }

      res.json({
        symbol: String(parsed.symbol).trim().toUpperCase(),
        name: String(parsed.name || parsed.symbol).trim(),
        sector: String(parsed.sector || 'عام').trim(),
        market: parsed.market === 'US' ? 'US' : 'TADAWUL',
        currency: parsed.currency === 'USD' ? 'USD' : 'SAR',
        currentPrice: Math.round(parsed.currentPrice * 100) / 100,
        changePercent:
          typeof parsed.changePercent === 'number' ? Math.round(parsed.changePercent * 100) / 100 : 0,
        dividendYieldPercent:
          typeof parsed.dividendYieldPercent === 'number' && parsed.dividendYieldPercent >= 0
            ? Math.round(parsed.dividendYieldPercent * 100) / 100
            : 0,
        sourceName: parsed.sourceName || sources[0]?.title || 'مصدر السوق',
        sources,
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
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `بيانات محفظة المستثمر الحالية (بالريال السعودي):
${JSON.stringify(portfolioContext, null, 2)}

سؤال المستثمر:
${question}`,
        config: {
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          systemInstruction: `أنت مستشار استثماري ذكي متخصص حصراً في "الاستثمار طويل المدى" وتنمية التوزيعات النقدية والأثر التراكمي (وليس المضاربة اليومية أبداً).
قواعد إجابتك الصارمة:
1. تحدث باللغة العربية الواضحة والمهنية والهادئة والمباشرة.
2. لا تقدم أبداً توصيات مضاربة سريعة أو نقاط دخول/خروج لحظية أو تداول يومي. ركّز دائماً على التنوع القطاعي، جودة الشركات، استدامة التوزيعات، واستراتيجية إعادة استثمار الأرباح لامتلاك "أسهم مجانية" بتكلفة صفرية من المال الشخصي.
3. استخدم أرقام محفظة المستثمر الحقيقية المرفقة في الإجابة (التكلفة الفعلية من ماله الخاص مقابل القيمة السوقية، نسبة الأسهم المجانية، ورصيد الأرباح المتاح).
4. نظم الإجابة بعناوين قصيرة ونقاط عملية مختصرة (3 إلى 5 فقرات مركزة دون إطالة مملة).
5. اختم دائماً بتنبيه مقتضب بأن هذا تحليل استثماري إرشادي لا يغني عن قرار المستثمر الشخصي.`,
        },
      });

      const sources = extractGroundedSources(response);

      res.json({
        answer: response.text?.trim() || 'لم يتمكن المستشار من توليد إجابة حالياً.',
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
      server: { middlewareMode: true },
      appType: 'spa',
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
