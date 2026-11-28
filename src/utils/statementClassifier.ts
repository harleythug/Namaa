import type {
  CurrencyCode,
  FundingSource,
  MarketType,
  PortfolioTransaction,
  StockAsset,
} from '../types/portfolio';
import { round2, round4, toSar } from './portfolioMath';

export type RawEventType = 'deposit' | 'withdrawal' | 'dividend' | 'buy' | 'sell';

export interface RawStatementEvent {
  id?: string;
  date: string;
  type: RawEventType;
  symbol?: string;
  name?: string;
  sector?: string;
  market?: MarketType;
  currency?: CurrencyCode;
  shares?: number;
  pricePerShare?: number;
  currentMarketPrice?: number;
  totalAmountSar: number;
  note?: string;
  isOpeningBalance?: boolean;
}

export interface ClassifiedStatementItem {
  id: string;
  include: boolean;
  raw: RawStatementEvent;
  /** Mapped portfolio transaction type (deposits/withdrawals are cash-tracking only) */
  portfolioType: 'buy' | 'dividend' | 'sell' | null;
  fundingSource?: FundingSource;
  capitalFundedAmountSar: number;
  profitFundedAmountSar: number;
  capitalShares: number;
  profitFundedShares: number;
  profitPoolBeforeSar: number;
  profitPoolAfterSar: number;
  realizedGainSar: number;
  reasoning: string;
}

export interface StatementClassificationResult {
  items: ClassifiedStatementItem[];
  summary: {
    depositsTotalSar: number;
    dividendsTotalSar: number;
    realizedGainsTotalSar: number;
    buyFromCapitalTotalSar: number;
    buyFromProfitsTotalSar: number;
    endingProfitPoolSar: number;
    freeBuyCount: number;
    mixedBuyCount: number;
    capitalBuyCount: number;
  };
}

const EVENT_TYPE_DAY_ORDER: Record<RawEventType, number> = {
  deposit: 0,
  dividend: 1,
  sell: 2,
  buy: 3,
  withdrawal: 4,
};

const KNOWN_SAUDI_NAMES: Record<string, { name: string; sector: string }> = {
  '2222.SR': { name: 'أرامكو السعودية', sector: 'الطاقة' },
  '1120.SR': { name: 'مصرف الراجحي', sector: 'المصارف' },
  '7010.SR': { name: 'شركة الاتصالات السعودية (stc)', sector: 'الاتصالات' },
  '1180.SR': { name: 'البنك الأهلي السعودي', sector: 'المصارف' },
  '1150.SR': { name: 'مصرف الإنماء', sector: 'المصارف' },
  '2010.SR': { name: 'سابك', sector: 'المواد الأساسية' },
  '2280.SR': { name: 'المراعي', sector: 'إنتاج الأغذية' },
  '1211.SR': { name: 'معادن', sector: 'المواد الأساسية' },
  '5110.SR': { name: 'السعودية للكهرباء', sector: 'المرافق العامة' },
  '4013.SR': { name: 'سليمان الحبيب', sector: 'الرعاية الصحية' },
};

export function normalizeSymbol(rawSymbol: string | undefined, marketHint?: MarketType): string {
  const clean = (rawSymbol ?? '').trim().toUpperCase();
  if (!clean) return '';
  if (/^\d{4}$/.test(clean)) return `${clean}.SR`;
  if (marketHint === 'TADAWUL' && /^\d{4}$/.test(clean.replace('.SR', ''))) {
    return `${clean.replace('.SR', '')}.SR`;
  }
  return clean;
}

/**
 * Deterministically classifies brokerage statement events chronologically into:
 * - Own Capital buys (من مالك الخاص)
 * - Free Profit-Funded buys (من أرباح الأسهم — تكلفة 0 ريال من مالك الخاص)
 * - Mixed buys (جزء من الأرباح + جزء من مالك الخاص)
 *
 * Uses strict chronological cash-flow tracking:
 * dividends and realized sell profits fill the Profit Pool;
 * subsequent buys consume available Profit Pool first (when priority === 'profits_first').
 */
export function classifyStatementEvents(
  rawEvents: RawStatementEvent[],
  options?: {
    initialProfitPoolSar?: number;
    priority?: 'profits_first' | 'capital_first';
    manualOverrides?: Record<string, FundingSource>;
  }
): StatementClassificationResult {
  const priority = options?.priority ?? 'profits_first';
  const overrides = options?.manualOverrides ?? {};
  let profitPoolSar = round2(Math.max(0, options?.initialProfitPoolSar ?? 0));

  const sorted = rawEvents
    .map((ev, index) => ({
      ev: {
        ...ev,
        id: ev.id || `stmt-${index + 1}`,
        symbol: normalizeSymbol(ev.symbol, ev.market),
      },
      originalIndex: index,
    }))
    .sort((a, b) => {
      const dateCmp = a.ev.date.localeCompare(b.ev.date);
      if (dateCmp !== 0) return dateCmp;
      const typeCmp = EVENT_TYPE_DAY_ORDER[a.ev.type] - EVENT_TYPE_DAY_ORDER[b.ev.type];
      if (typeCmp !== 0) return typeCmp;
      return a.originalIndex - b.originalIndex;
    });

  // Track running cost basis per stock so sell events compute exact realized gain
  const stockState = new Map<string, { totalShares: number; outOfPocketCostSar: number }>();
  const getStock = (sym: string) => {
    let s = stockState.get(sym);
    if (!s) {
      s = { totalShares: 0, outOfPocketCostSar: 0 };
      stockState.set(sym, s);
    }
    return s;
  };

  let depositsTotalSar = 0;
  let dividendsTotalSar = 0;
  let realizedGainsTotalSar = 0;
  let buyFromCapitalTotalSar = 0;
  let buyFromProfitsTotalSar = 0;
  let freeBuyCount = 0;
  let mixedBuyCount = 0;
  let capitalBuyCount = 0;

  const items: ClassifiedStatementItem[] = [];

  for (const { ev } of sorted) {
    const id = ev.id!;
    const amount = round2(Math.max(0, ev.totalAmountSar));
    const poolBefore = profitPoolSar;

    if (ev.type === 'deposit') {
      depositsTotalSar = round2(depositsTotalSar + amount);
      items.push({
        id,
        include: true,
        raw: ev,
        portfolioType: null,
        capitalFundedAmountSar: amount,
        profitFundedAmountSar: 0,
        capitalShares: 0,
        profitFundedShares: 0,
        profitPoolBeforeSar: poolBefore,
        profitPoolAfterSar: profitPoolSar,
        realizedGainSar: 0,
        reasoning: 'إيداع نقدي من حسابك البنكي (مرجع لتتبع رأس المال الشخصي)',
      });
      continue;
    }

    if (ev.type === 'withdrawal') {
      items.push({
        id,
        include: true,
        raw: ev,
        portfolioType: null,
        capitalFundedAmountSar: 0,
        profitFundedAmountSar: 0,
        capitalShares: 0,
        profitFundedShares: 0,
        profitPoolBeforeSar: poolBefore,
        profitPoolAfterSar: profitPoolSar,
        realizedGainSar: 0,
        reasoning: 'سحب نقدي من المحفظة (لا يضيف أسهماً)',
      });
      continue;
    }

    if (ev.type === 'dividend') {
      dividendsTotalSar = round2(dividendsTotalSar + amount);
      profitPoolSar = round2(profitPoolSar + amount);
      items.push({
        id,
        include: true,
        raw: ev,
        portfolioType: 'dividend',
        capitalFundedAmountSar: 0,
        profitFundedAmountSar: amount,
        capitalShares: 0,
        profitFundedShares: 0,
        profitPoolBeforeSar: poolBefore,
        profitPoolAfterSar: profitPoolSar,
        realizedGainSar: 0,
        reasoning: `أُضيف ${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س إلى رصيد الأرباح المتاح لشراء أسهم مجانية`,
      });
      continue;
    }

    if (ev.type === 'sell') {
      const sym = ev.symbol || 'UNKNOWN';
      const sharesSold = Math.max(0, ev.shares ?? 0);
      const st = getStock(sym);
      let realizedGain = 0;

      if (st.totalShares > 0 && sharesSold > 0) {
        const actualSold = Math.min(sharesSold, st.totalShares);
        const fraction = actualSold / st.totalShares;
        const costBasisSold = round2(st.outOfPocketCostSar * fraction);
        realizedGain = round2(Math.max(0, amount - costBasisSold));
        st.totalShares = round4(Math.max(0, st.totalShares - actualSold));
        st.outOfPocketCostSar = round2(Math.max(0, st.outOfPocketCostSar - costBasisSold));
      } else {
        // If statement starts with a sell without prior buy history, don't assume 100% profit
        realizedGain = 0;
      }

      realizedGainsTotalSar = round2(realizedGainsTotalSar + realizedGain);
      profitPoolSar = round2(profitPoolSar + realizedGain);

      items.push({
        id,
        include: true,
        raw: ev,
        portfolioType: 'sell',
        capitalFundedAmountSar: 0,
        profitFundedAmountSar: 0,
        capitalShares: 0,
        profitFundedShares: 0,
        profitPoolBeforeSar: poolBefore,
        profitPoolAfterSar: profitPoolSar,
        realizedGainSar: realizedGain,
        reasoning:
          realizedGain > 0
            ? `عملية بيع حققت ربحاً صافياً ${realizedGain.toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س أُضيف لرصيد الأرباح`
            : 'عملية بيع (استرداد رأس مال بدون ربح إضافي في الرصيد)',
      });
      continue;
    }

    // Buy event
    const sym = ev.symbol || 'UNKNOWN';
    const shares = Math.max(0, ev.shares ?? 0);
    const manual = overrides[id];

    let profitUsed = 0;
    let capitalUsed = amount;
    let fundingSource: FundingSource = 'capital';
    let reasoning = '';

    if (manual === 'capital') {
      fundingSource = 'capital';
      profitUsed = 0;
      capitalUsed = amount;
      reasoning = 'تم التحديد يدوياً: شراء من مالك الخاص (يُضاف للتكلفة الفعلية)';
    } else if (manual === 'profits') {
      fundingSource = 'profits';
      profitUsed = amount;
      capitalUsed = 0;
      profitPoolSar = round2(Math.max(0, profitPoolSar - amount));
      reasoning = 'تم التحديد يدوياً: أسهم مجانية ممولة من الأرباح (تكلفة 0 ر.س من مالك)';
    } else if (manual === 'mixed') {
      profitUsed = round2(Math.min(amount, profitPoolSar > 0 ? profitPoolSar : amount * 0.5));
      capitalUsed = round2(Math.max(0, amount - profitUsed));
      profitPoolSar = round2(Math.max(0, profitPoolSar - profitUsed));
      fundingSource = profitUsed > 0 && capitalUsed > 0 ? 'mixed' : profitUsed > 0 ? 'profits' : 'capital';
      reasoning = `تمويل مختلط: ${profitUsed.toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س من الأرباح + ${capitalUsed.toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س من مالك الخاص`;
    } else if (ev.isOpeningBalance) {
      fundingSource = 'capital';
      profitUsed = 0;
      capitalUsed = amount;
      reasoning = 'رصيد افتتاحي سابق لبداية فترة الكشف (يُحتسب مبدئياً ضمن رأس المال الأساسي)';
    } else if (priority === 'profits_first' && profitPoolSar > 0.005) {
      profitUsed = round2(Math.min(amount, profitPoolSar));
      capitalUsed = round2(Math.max(0, amount - profitUsed));
      profitPoolSar = round2(Math.max(0, profitPoolSar - profitUsed));

      if (capitalUsed <= 0.005) {
        fundingSource = 'profits';
        capitalUsed = 0;
        profitUsed = amount;
        reasoning = `مُموّلة بالكامل من رصيد الأرباح المتاح (${poolBefore.toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س) ← تُحسب أسهم مجانية بتكلفة 0 ر.س`;
      } else {
        fundingSource = 'mixed';
        reasoning = `استُخدم كامل رصيد الأرباح (${profitUsed.toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س) وأُكمل الباقي (${capitalUsed.toLocaleString('en-US', { minimumFractionDigits: 2 })} ر.س) من مالك الخاص`;
      }
    } else {
      fundingSource = 'capital';
      profitUsed = 0;
      capitalUsed = amount;
      reasoning =
        priority === 'capital_first'
          ? 'تم احتسابها من مالك الخاص حسب الإعداد المختار'
          : 'لا يوجد رصيد أرباح متاح وقت الشراء ← تُحسب من مالك الخاص';
    }

    const profitRatio = amount > 0 ? profitUsed / amount : 0;
    const profitFundedShares = round4(shares * profitRatio);
    const capitalShares = round4(Math.max(0, shares - profitFundedShares));

    const st = getStock(sym);
    st.totalShares = round4(st.totalShares + shares);
    st.outOfPocketCostSar = round2(st.outOfPocketCostSar + capitalUsed);

    buyFromCapitalTotalSar = round2(buyFromCapitalTotalSar + capitalUsed);
    buyFromProfitsTotalSar = round2(buyFromProfitsTotalSar + profitUsed);

    if (fundingSource === 'profits') freeBuyCount++;
    else if (fundingSource === 'mixed') mixedBuyCount++;
    else capitalBuyCount++;

    items.push({
      id,
      include: true,
      raw: ev,
      portfolioType: 'buy',
      fundingSource,
      capitalFundedAmountSar: capitalUsed,
      profitFundedAmountSar: profitUsed,
      capitalShares,
      profitFundedShares,
      profitPoolBeforeSar: poolBefore,
      profitPoolAfterSar: profitPoolSar,
      realizedGainSar: 0,
      reasoning,
    });
  }

  return {
    items,
    summary: {
      depositsTotalSar,
      dividendsTotalSar,
      realizedGainsTotalSar,
      buyFromCapitalTotalSar,
      buyFromProfitsTotalSar,
      endingProfitPoolSar: profitPoolSar,
      freeBuyCount,
      mixedBuyCount,
      capitalBuyCount,
    },
  };
}

/**
 * Converts approved classified items into StockAsset[] + PortfolioTransaction[] ready for App state.
 */
export function buildImportPayload(
  items: ClassifiedStatementItem[],
  existingAssets: StockAsset[]
): { newAssets: StockAsset[]; transactions: PortfolioTransaction[] } {
  const knownSymbols = new Set(existingAssets.map((a) => a.symbol.toUpperCase()));
  const discoveredAssets = new Map<string, StockAsset>();
  const transactions: PortfolioTransaction[] = [];

  for (const item of items) {
    if (!item.include || !item.portfolioType) continue;
    const raw = item.raw;
    const sym = normalizeSymbol(raw.symbol, raw.market);
    if (!sym) continue;

    const currency: CurrencyCode = raw.currency ?? (sym.endsWith('.SR') ? 'SAR' : 'USD');
    const market: MarketType = raw.market ?? (sym.endsWith('.SR') ? 'TADAWUL' : 'US');

    const isPortfolioLevelDividend = sym === 'PORTFOLIO-DIV' && item.portfolioType === 'dividend';

    if (!isPortfolioLevelDividend && !knownSymbols.has(sym) && !discoveredAssets.has(sym)) {
      const knownInfo = KNOWN_SAUDI_NAMES[sym];
      const inferredPrice =
        raw.currentMarketPrice && raw.currentMarketPrice > 0
          ? raw.currentMarketPrice
          : raw.pricePerShare && raw.pricePerShare > 0
          ? raw.pricePerShare
          : raw.shares && raw.shares > 0
          ? round2(raw.totalAmountSar / raw.shares / (currency === 'USD' ? 3.75 : 1))
          : 1;

      discoveredAssets.set(sym, {
        symbol: sym,
        name: raw.name?.trim() || knownInfo?.name || sym,
        sector: raw.sector?.trim() || knownInfo?.sector || (market === 'TADAWUL' ? 'السوق السعودي' : 'السوق الأمريكي'),
        market,
        currency,
        currentPrice: Math.max(0.01, inferredPrice),
        changePercent: 0,
        dividendYieldPercent: 0,
        priceSource: 'مستورد من كشف الحساب',
      });
    }

    const txBase = {
      id: `imp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${item.id}`,
      date: raw.date,
      symbol: sym,
      totalAmountSar: round2(raw.totalAmountSar),
      note: raw.note || item.reasoning,
    };

    if (item.portfolioType === 'dividend') {
      transactions.push({
        ...txBase,
        type: 'dividend',
      });
    } else if (item.portfolioType === 'sell') {
      transactions.push({
        ...txBase,
        type: 'sell',
        shares: raw.shares,
        pricePerShare: raw.pricePerShare,
      });
    } else {
      transactions.push({
        ...txBase,
        type: 'buy',
        shares: raw.shares,
        pricePerShare: raw.pricePerShare,
        fundingSource: item.fundingSource ?? 'capital',
        capitalFundedAmountSar: item.capitalFundedAmountSar,
        profitFundedAmountSar: item.profitFundedAmountSar,
      });
    }
  }

  return {
    newAssets: Array.from(discoveredAssets.values()),
    transactions,
  };
}

/**
 * Deterministic CSV parser for standard Arabic & English brokerage statements
 * (handles comma or semicolon delimiters, quoted values, and Arabic/English column headers).
 * Returns null if the CSV format cannot be confidently parsed so the caller can escalate to Gemini AI.
 */
export function tryParseStructuredCsv(csvText: string): RawStatementEvent[] | null {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) return null;

  const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const splitRow = (row: string): string[] => {
    const out: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === delimiter && !inQuotes) {
        out.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    out.push(current.trim());
    return out;
  };

  const headers = splitRow(lines[0]).map((h) => h.toLowerCase());
  const findCol = (patterns: string[]) =>
    headers.findIndex((h) => patterns.some((p) => h.includes(p)));

  const dateCol = findCol(['date', 'التاريخ', 'تاريخ']);
  const typeCol = findCol(['type', 'action', 'operation', 'نوع', 'العملية', 'البيان']);
  const symbolCol = findCol(['symbol', 'ticker', 'code', 'رمز', 'كود']);
  const nameCol = findCol(['name', 'company', 'stock', 'الشركة', 'الاسم', 'السهم']);
  const sharesCol = findCol(['shares', 'qty', 'quantity', 'الكمية', 'عدد', 'الأسهم', 'الاسهم']);
  const priceCol = findCol(['price', 'السعر', 'سعر']);
  const amountCol = findCol(['amount', 'total', 'value', 'المبلغ', 'القيمة', 'الإجمالي', 'الاجمالي']);
  const currencyCol = findCol(['currency', 'العملة']);
  const noteCol = findCol(['note', 'memo', 'description', 'ملاحظ', 'وصف']);

  if (dateCol === -1 || typeCol === -1 || (amountCol === -1 && (sharesCol === -1 || priceCol === -1))) {
    return null;
  }

  const events: RawStatementEvent[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitRow(lines[i]);
    if (cols.length < 2) continue;

    const rawDate = cols[dateCol] ?? '';
    const date = normalizeDateString(rawDate);
    if (!date) continue;

    const rawTypeText = (cols[typeCol] ?? '').toLowerCase();
    const mappedType = detectEventType(rawTypeText);
    if (!mappedType) continue;

    const rawSymbol = symbolCol !== -1 ? cols[symbolCol] : '';
    const rawName = nameCol !== -1 ? cols[nameCol] : '';
    const shares = sharesCol !== -1 ? parseCleanNumber(cols[sharesCol]) : 0;
    const price = priceCol !== -1 ? parseCleanNumber(cols[priceCol]) : 0;
    const rawAmount = amountCol !== -1 ? parseCleanNumber(cols[amountCol]) : 0;
    const rawCurr = currencyCol !== -1 ? (cols[currencyCol] ?? '').toUpperCase() : '';

    const symbol = normalizeSymbol(rawSymbol);
    const currency: CurrencyCode =
      rawCurr.includes('USD') || rawCurr.includes('$')
        ? 'USD'
        : symbol && !symbol.endsWith('.SR') && /^[A-Z]{1,5}$/.test(symbol)
        ? 'USD'
        : 'SAR';

    const computedAmount =
      rawAmount > 0 ? toSar(rawAmount, currency) : toSar(shares * price, currency);
    if (computedAmount <= 0) continue;

    events.push({
      id: `csv-${i}`,
      date,
      type: mappedType,
      symbol: symbol || undefined,
      name: rawName || (symbol ? KNOWN_SAUDI_NAMES[symbol]?.name : undefined),
      sector: symbol ? KNOWN_SAUDI_NAMES[symbol]?.sector : undefined,
      market: currency === 'USD' ? 'US' : 'TADAWUL',
      currency,
      shares: shares > 0 ? shares : undefined,
      pricePerShare: price > 0 ? price : undefined,
      totalAmountSar: round2(computedAmount),
      note: noteCol !== -1 && cols[noteCol] ? cols[noteCol] : undefined,
    });
  }

  return events.length > 0 ? events : null;
}

function detectEventType(text: string): RawEventType | null {
  if (/(dividend|توزيع|ربح نقدي|أرباح|ارباح|عائد نقدي)/.test(text)) return 'dividend';
  if (/(deposit|إيداع|ايداع|تحويل وارد|تمويل محفظة)/.test(text)) return 'deposit';
  if (/(withdraw|سحب|تحويل صادر)/.test(text)) return 'withdrawal';
  if (/(buy|purchase|شراء)/.test(text)) return 'buy';
  if (/(sell|بيع)/.test(text)) return 'sell';
  return null;
}

function parseCleanNumber(val: string | undefined): number {
  if (!val) return 0;
  // Convert Arabic-Indic digits if present
  const western = val
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^0-9.-]/g, '');
  const num = Number(western);
  return Number.isFinite(num) ? Math.abs(num) : 0;
}

function normalizeDateString(raw: string): string | null {
  const clean = raw
    .trim()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  const slashYmd = clean.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (slashYmd) {
    return `${slashYmd[1]}-${slashYmd[2].padStart(2, '0')}-${slashYmd[3].padStart(2, '0')}`;
  }
  const dmy = clean.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return null;
}

/**
 * Realistic sample Saudi brokerage statement CSV demonstrating automatic separation
 * between own-capital buys, 100% profit-funded free shares, and mixed-funding buys.
 */
export const SAMPLE_BROKERAGE_CSV = `التاريخ,العملية,الرمز,الشركة,الكمية,السعر,المبلغ,العملة,ملاحظات
2025-01-05,إيداع نقدي,,,,,25000,SAR,تحويل من الحساب الجاري إلى المحفظة
2025-01-06,شراء,2222.SR,أرامكو السعودية,500,28.00,14000,SAR,تأسيس مركز استثماري طويل المدى
2025-01-10,شراء,1120.SR,مصرف الراجحي,120,90.00,10800,SAR,شراء من رأس المال المودع
2025-03-20,توزيعات أرباح,2222.SR,أرامكو السعودية,,,1150,SAR,توزيعات أرباح نقدية ربع سنوية
2025-04-15,توزيعات أرباح,1120.SR,مصرف الراجحي,,,650,SAR,توزيعات نقدية نصف سنوية
2025-04-18,شراء,1150.SR,مصرف الإنماء,60,29.00,1740,SAR,شراء أسهم جديدة من الأرباح المتوفرة في المحفظة
2025-09-18,توزيعات أرباح,2222.SR,أرامكو السعودية,,,1200,SAR,توزيعات أرباح نقدية إضافية
2025-09-22,شراء,7010.SR,شركة الاتصالات السعودية (stc),50,40.00,2000,SAR,شراء أسهم اتصالات باستخدام الأرباح المتاحة مع إضافة مبلغ بسيط من مالي`;
