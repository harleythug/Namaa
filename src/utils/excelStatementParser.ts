import * as XLSX from 'xlsx';
import {
  findTadawulCompanyByArabicQuery,
  findTadawulCompanyByCode,
} from '../data/tadawulCompanies';
import type { CurrencyCode } from '../types/portfolio';
import { round2, toSar } from './portfolioMath';
import {
  normalizeSymbol,
  type RawEventType,
  type RawStatementEvent,
} from './statementClassifier';

export interface ParsedSpreadsheetResult {
  events: RawStatementEvent[];
  statementKind: 'transaction_history' | 'holdings_snapshot';
  sheetName: string;
  summaryNote: string;
}

export interface WorkbookExtractionResult {
  parsed: ParsedSpreadsheetResult | null;
  compactText: string;
  sheetNames: string[];
  nonEmptyRowCount: number;
}

function normalizeHeaderText(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[_/\\-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function toWesternDigits(text: string): string {
  return text
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

export function parseSpreadsheetNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.abs(raw) : 0;
  }
  const str = toWesternDigits(String(raw ?? '')).trim();
  if (!str) return 0;
  // Remove thousand separators (English & Arabic) and normalize Arabic decimal mark before matching
  const normalized = str
    .replace(/٬/g, '')
    .replace(/٫/g, '.')
    .replace(/,/g, '');
  // Extract numeric value safely even when currency abbreviations contain dots (e.g., "12345.50 ر.س")
  const match = normalized.match(/-?\d+(?:\.\d+)?/);
  if (!match) return 0;
  const num = Number(match[0]);
  return Number.isFinite(num) ? Math.abs(num) : 0;
}

export function parseSpreadsheetDate(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const year = raw.getUTCFullYear();
    const month = String(raw.getUTCMonth() + 1).padStart(2, '0');
    const day = String(raw.getUTCDate()).padStart(2, '0');
    if (year >= 1990 && year <= 2100) {
      return `${year}-${month}-${day}`;
    }
    return null;
  }

  // Excel serial date numbers (1899-12-30 UTC epoch accounts for Excel's 1900 leap-year offset)
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 32000 && raw <= 75000) {
    const excelEpochUtcMs = Date.UTC(1899, 11, 30);
    const dt = new Date(excelEpochUtcMs + Math.floor(raw) * 86400000);
    const year = dt.getUTCFullYear();
    if (year >= 1990 && year <= 2100) {
      const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
      const day = String(dt.getUTCDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
  }

  const str = toWesternDigits(String(raw ?? '')).trim();
  if (!str) return null;

  // Strip time portion if present (e.g. "2025-04-10 11:30:00" or "10/04/2025T09:00")
  const datePart = str.split(/[T\s]+/)[0].trim();

  // YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
  const ymd = datePart.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]);
    const d = Number(ymd[3]);
    if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY or MM/DD/YYYY
  const dmy = datePart.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmy) {
    const first = Number(dmy[1]);
    const second = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (y >= 1990 && y <= 2100) {
      // Saudi/Arabic sheets almost always use DD/MM/YYYY unless second > 12
      const day = second > 12 ? second : first;
      const month = second > 12 ? first : second;
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
  }

  // DD/MM/YY
  const dmyShort = datePart.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/);
  if (dmyShort) {
    const first = Number(dmyShort[1]);
    const second = Number(dmyShort[2]);
    const y = 2000 + Number(dmyShort[3]);
    const day = second > 12 ? second : first;
    const month = second > 12 ? first : second;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return null;
}

function detectRowEventType(raw: unknown): RawEventType | null {
  const norm = normalizeHeaderText(raw);
  if (!norm) return null;
  if (/(dividend|cash div|distribution|توزيع|ربح نقدي|ارباح|عائد نقدي|توزيعات)/.test(norm)) {
    return 'dividend';
  }
  if (/(deposit|cash in|transfer in|ايداع|تحويل وارد|تمويل محفظه|اضافه نقد)/.test(norm)) {
    return 'deposit';
  }
  if (/(withdraw|cash out|transfer out|سحب|تحويل صادر)/.test(norm)) {
    return 'withdrawal';
  }
  if (/(buy|purchase|bought|شراء|مشتريات)/.test(norm)) {
    return 'buy';
  }
  if (/(sell|sold|sale|بيع|مبيعات)/.test(norm)) {
    return 'sell';
  }
  return null;
}

function isSummaryOrFooterRow(rowCells: unknown[]): boolean {
  const joined = rowCells.map((c) => normalizeHeaderText(c)).join(' ');
  return (
    /\b(total|grand total|subtotal|summary|cash balance)\b/.test(joined) ||
    /(الاجمالي|المجموع|مجموع المحفظه|اجمالي المحفظه|الرصيد النقدي|النقد المتاح)/.test(joined)
  );
}

function resolveStockIdentity(rawSymbol: unknown, rawName: unknown): {
  symbol: string;
  name?: string;
  sector?: string;
  market: 'TADAWUL' | 'US';
  currencyHint: CurrencyCode;
} {
  const symStr = toWesternDigits(String(rawSymbol ?? '')).trim();
  const nameStr = String(rawName ?? '').trim();

  // Check if symbol is a direct 4-digit Saudi code (or e.g. 2222.SR / 2222.0 from Excel float)
  const numericSymMatch = symStr.match(/^(\d{4})(?:\.0+|\.SR)?$/i);
  let tadawulCode = numericSymMatch?.[1] ?? null;

  // Or check if a 4-digit code is embedded inside symbol/name like "2222 - أرامكو" or "الراجحي (1120)"
  if (!tadawulCode) {
    const embedded = `${symStr} ${toWesternDigits(nameStr)}`.match(/\b(\d{4})\b/);
    if (embedded?.[1] && findTadawulCompanyByCode(embedded[1])) {
      tadawulCode = embedded[1];
    }
  }

  if (tadawulCode) {
    const official = findTadawulCompanyByCode(tadawulCode);
    return {
      symbol: normalizeSymbol(tadawulCode, 'TADAWUL'),
      name: official?.name || (nameStr || undefined),
      sector: official?.sector || 'السوق السعودي',
      market: 'TADAWUL',
      currencyHint: 'SAR',
    };
  }

  // Try matching Arabic company name directly against the official Tadawul directory
  if (nameStr) {
    const byArabic = findTadawulCompanyByArabicQuery(nameStr);
    if (byArabic) {
      return {
        symbol: normalizeSymbol(byArabic.code, 'TADAWUL'),
        name: byArabic.name,
        sector: byArabic.sector,
        market: 'TADAWUL',
        currencyHint: 'SAR',
      };
    }
  }

  // Check if rawSymbol is itself an Arabic company name (some sheets put company name in symbol column)
  if (symStr && /[\u0600-\u06FF]/.test(symStr)) {
    const byArabic = findTadawulCompanyByArabicQuery(symStr);
    if (byArabic) {
      return {
        symbol: normalizeSymbol(byArabic.code, 'TADAWUL'),
        name: byArabic.name,
        sector: byArabic.sector,
        market: 'TADAWUL',
        currencyHint: 'SAR',
      };
    }
  }

  // US or other symbol
  const cleanedSym = symStr.replace(/\.0+$/, '').toUpperCase();
  if (/^[A-Z]{1,6}(?:\.[A-Z])?$/.test(cleanedSym)) {
    return {
      symbol: cleanedSym,
      name: nameStr || cleanedSym,
      sector: 'السوق الأمريكي',
      market: 'US',
      currencyHint: 'USD',
    };
  }

  // Fallback for arbitrary 4-digit Tadawul code (Nomu / new IPO)
  const fallback4 = `${symStr} ${toWesternDigits(nameStr)}`.match(/\b(\d{4})\b/);
  if (fallback4?.[1]) {
    return {
      symbol: normalizeSymbol(fallback4[1], 'TADAWUL'),
      name: nameStr || fallback4[1],
      sector: 'السوق السعودي',
      market: 'TADAWUL',
      currencyHint: 'SAR',
    };
  }

  return {
    symbol: normalizeSymbol(cleanedSym),
    name: nameStr || undefined,
    sector: undefined,
    market: 'TADAWUL',
    currencyHint: 'SAR',
  };
}

interface ColumnMap {
  dateCol: number;
  typeCol: number;
  symbolCol: number;
  nameCol: number;
  sharesCol: number;
  avgCostCol: number;
  priceCol: number;
  currentPriceCol: number;
  totalCostCol: number;
  amountCol: number;
  marketValueCol: number;
  debitCol: number;
  creditCol: number;
  dividendsCol: number;
  currencyCol: number;
  noteCol: number;
  score: number;
}

function matchColumnHeader(headers: string[], patterns: string[], exclude?: string[]): number {
  // Match patterns in priority order (more specific phrases win over broad fallbacks)
  for (const pattern of patterns) {
    const idx = headers.findIndex((h) => {
      if (!h) return false;
      if (exclude && exclude.some((ex) => h.includes(ex))) return false;
      return h.includes(pattern);
    });
    if (idx !== -1) return idx;
  }
  return -1;
}

function detectColumnsInRow(row: unknown[]): ColumnMap {
  const headers = row.map(normalizeHeaderText);

  const dateCol = matchColumnHeader(headers, [
    'التاريخ',
    'تاريخ',
    'date',
    'trade date',
    'settlement',
  ]);
  const typeCol = matchColumnHeader(
    headers,
    ['نوع العمليه', 'العمليه', 'نوع الحركه', 'الحركه', 'نوع', 'type', 'action', 'side', 'operation', 'transaction'],
    ['رمز', 'كود', 'تاريخ']
  );
  const symbolCol = matchColumnHeader(headers, [
    'رمز الشركه',
    'رقم الشركه',
    'رمز السهم',
    'الرمز',
    'رمز',
    'كود',
    'symbol',
    'ticker',
    'code',
    'stock code',
  ]);
  const nameCol = matchColumnHeader(
    headers,
    ['اسم الشركه', 'الشركه', 'اسم السهم', 'السهم', 'الاسم', 'الاصل', 'company', 'stock name', 'security', 'instrument', 'name'],
    ['رمز', 'رقم', 'كود', 'عميل', 'محفظه', 'حساب']
  );
  const sharesCol = matchColumnHeader(
    headers,
    ['عدد الاسهم', 'الكميه', 'كميه', 'الاسهم', 'اسهم', 'الرصيد المتاح', 'الرصيد الحالي', 'shares', 'qty', 'quantity', 'units', 'holding'],
    ['سعر', 'قيمه', 'تكلفه', 'ربح', 'نقد']
  );
  const avgCostCol = matchColumnHeader(headers, [
    'متوسط التكلفه',
    'سعر التكلفه',
    'متوسط الشراء',
    'سعر الشراء',
    'متوسط السعر',
    'التكلفه المتوسطه',
    'avg cost',
    'average cost',
    'avg price',
    'average price',
    'cost price',
    'purchase price',
    'unit cost',
  ]);
  const currentPriceCol = matchColumnHeader(headers, [
    'السعر الحالي',
    'سعر السوق',
    'سعر الاغلاق',
    'اخر سعر',
    'سعر السهم الحالي',
    'current price',
    'market price',
    'last price',
    'close price',
    'closing price',
  ]);
  const priceCol = matchColumnHeader(
    headers,
    ['سعر التنفيذ', 'سعر السهم', 'السعر', 'سعر', 'price', 'exec price', 'unit price'],
    ['متوسط', 'حالي', 'سوق', 'اغلاق', 'مستهدف']
  );
  const totalCostCol = matchColumnHeader(
    headers,
    [
      'اجمالي التكلفه',
      'التكلفه الاجماليه',
      'تكلفه الشراء',
      'التكلفه الكليه',
      'التكلفه',
      'تكلفه',
      'total cost',
      'cost basis',
      'book value',
      'invested',
    ],
    ['متوسط', 'سعر', 'avg', 'average', 'unit', 'price']
  );
  const marketValueCol = matchColumnHeader(headers, [
    'القيمه السوقيه',
    'القيمه الحاليه',
    'قيمه السوق',
    'market value',
    'current value',
    'valuation',
  ]);
  const amountCol = matchColumnHeader(
    headers,
    ['صافي القيمه', 'صافي المبلغ', 'المبلغ', 'مبلغ', 'الاجمالي', 'اجمالي', 'القيمه', 'قيمه', 'amount', 'total', 'net value', 'value'],
    ['سوقيه', 'تكلفه', 'ربح', 'خساره', 'نسبه']
  );
  const debitCol = matchColumnHeader(headers, ['مدين', 'debit']);
  const creditCol = matchColumnHeader(headers, ['دائن', 'credit']);
  const dividendsCol = matchColumnHeader(headers, [
    'التوزيعات',
    'توزيعات',
    'الارباح المستلمه',
    'الارباح النقديه',
    'dividends',
    'dividend',
  ]);
  const currencyCol = matchColumnHeader(headers, ['العمله', 'عمله', 'currency']);
  const noteCol = matchColumnHeader(headers, ['ملاحظ', 'البيان', 'الوصف', 'تفاصيل', 'note', 'memo', 'description', 'remarks']);

  let score = 0;
  if (symbolCol !== -1) score += 3;
  if (nameCol !== -1) score += 3;
  if (sharesCol !== -1) score += 3;
  if (dateCol !== -1) score += 2;
  if (typeCol !== -1) score += 2;
  if (avgCostCol !== -1) score += 2;
  if (priceCol !== -1) score += 2;
  if (currentPriceCol !== -1) score += 1;
  if (totalCostCol !== -1) score += 2;
  if (amountCol !== -1) score += 2;
  if (marketValueCol !== -1) score += 1;
  if (debitCol !== -1 || creditCol !== -1) score += 1;

  return {
    dateCol,
    typeCol,
    symbolCol,
    nameCol,
    sharesCol,
    avgCostCol,
    priceCol,
    currentPriceCol,
    totalCostCol,
    amountCol,
    marketValueCol,
    debitCol,
    creditCol,
    dividendsCol,
    currencyCol,
    noteCol,
    score,
  };
}

function parseSheetRows(rows: unknown[][], sheetName: string): ParsedSpreadsheetResult | null {
  if (rows.length < 2) return null;

  // Scan the first 25 rows to locate the actual table header row (skips brokerage title/metadata rows)
  let bestHeaderIdx = -1;
  let bestCols: ColumnMap | null = null;
  const maxScan = Math.min(rows.length - 1, 25);

  for (let r = 0; r < maxScan; r++) {
    const nonEmptyCount = rows[r].filter((cell) => String(cell ?? '').trim().length > 0).length;
    if (nonEmptyCount < 2) continue;
    const cols = detectColumnsInRow(rows[r]);
    if (cols.score >= 5 && (!bestCols || cols.score > bestCols.score)) {
      bestCols = cols;
      bestHeaderIdx = r;
    }
  }

  if (!bestCols || bestHeaderIdx === -1) {
    return null;
  }

  const todayIso = new Date().toISOString().slice(0, 10);

  // Mode A: Transaction history sheet (has date column + either explicit type column or debit/credit/note)
  const hasTransactionStructure =
    bestCols.dateCol !== -1 &&
    (bestCols.typeCol !== -1 || bestCols.noteCol !== -1) &&
    (bestCols.amountCol !== -1 ||
      bestCols.totalCostCol !== -1 ||
      bestCols.debitCol !== -1 ||
      bestCols.creditCol !== -1 ||
      (bestCols.sharesCol !== -1 && (bestCols.priceCol !== -1 || bestCols.avgCostCol !== -1)));

  if (hasTransactionStructure) {
    const events: RawStatementEvent[] = [];

    for (let i = bestHeaderIdx + 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.every((c) => String(c ?? '').trim() === '')) continue;
      if (isSummaryOrFooterRow(row)) continue;

      const date = parseSpreadsheetDate(row[bestCols.dateCol]);
      if (!date) continue;

      const typeSource =
        bestCols.typeCol !== -1 ? row[bestCols.typeCol] : row[bestCols.noteCol];
      let mappedType = detectRowEventType(typeSource);
      if (!mappedType && bestCols.noteCol !== -1 && bestCols.noteCol !== bestCols.typeCol) {
        mappedType = detectRowEventType(row[bestCols.noteCol]);
      }
      if (!mappedType) continue;

      const identity = resolveStockIdentity(
        bestCols.symbolCol !== -1 ? row[bestCols.symbolCol] : '',
        bestCols.nameCol !== -1 ? row[bestCols.nameCol] : ''
      );

      const shares = bestCols.sharesCol !== -1 ? parseSpreadsheetNumber(row[bestCols.sharesCol]) : 0;
      const price =
        bestCols.priceCol !== -1
          ? parseSpreadsheetNumber(row[bestCols.priceCol])
          : bestCols.avgCostCol !== -1
          ? parseSpreadsheetNumber(row[bestCols.avgCostCol])
          : bestCols.currentPriceCol !== -1
          ? parseSpreadsheetNumber(row[bestCols.currentPriceCol])
          : 0;

      let rawAmount = 0;
      if (bestCols.amountCol !== -1) rawAmount = parseSpreadsheetNumber(row[bestCols.amountCol]);
      if (rawAmount <= 0 && bestCols.totalCostCol !== -1) {
        rawAmount = parseSpreadsheetNumber(row[bestCols.totalCostCol]);
      }
      if (rawAmount <= 0 && bestCols.debitCol !== -1 && (mappedType === 'buy' || mappedType === 'withdrawal')) {
        rawAmount = parseSpreadsheetNumber(row[bestCols.debitCol]);
      }
      if (rawAmount <= 0 && bestCols.creditCol !== -1 && (mappedType === 'sell' || mappedType === 'dividend' || mappedType === 'deposit')) {
        rawAmount = parseSpreadsheetNumber(row[bestCols.creditCol]);
      }
      if (rawAmount <= 0 && bestCols.debitCol !== -1) {
        rawAmount = parseSpreadsheetNumber(row[bestCols.debitCol]);
      }
      if (rawAmount <= 0 && bestCols.creditCol !== -1) {
        rawAmount = parseSpreadsheetNumber(row[bestCols.creditCol]);
      }

      const rawCurr =
        bestCols.currencyCol !== -1 ? String(row[bestCols.currencyCol] ?? '').toUpperCase() : '';
      const currency: CurrencyCode =
        rawCurr.includes('USD') || rawCurr.includes('$')
          ? 'USD'
          : rawCurr.includes('SAR') || rawCurr.includes('ريال') || rawCurr.includes('ر.س')
          ? 'SAR'
          : identity.currencyHint;

      const computedAmountSar =
        rawAmount > 0 ? toSar(rawAmount, currency) : toSar(shares * price, currency);
      if (computedAmountSar <= 0) continue;

      const effectivePrice =
        price > 0 ? price : shares > 0 ? round2(rawAmount > 0 ? rawAmount / shares : computedAmountSar / shares) : undefined;

      events.push({
        id: `xls-tx-${sheetName}-${i}`,
        date,
        type: mappedType,
        symbol: identity.symbol || undefined,
        name: identity.name,
        sector: identity.sector,
        market: currency === 'USD' ? 'US' : identity.market,
        currency,
        shares: shares > 0 ? shares : undefined,
        pricePerShare: effectivePrice && effectivePrice > 0 ? effectivePrice : undefined,
        totalAmountSar: round2(computedAmountSar),
        note:
          bestCols.noteCol !== -1 && String(row[bestCols.noteCol] ?? '').trim()
            ? String(row[bestCols.noteCol]).trim()
            : undefined,
      });
    }

    if (events.length > 0) {
      return {
        events,
        statementKind: 'transaction_history',
        sheetName,
        summaryNote: `تمت قراءة ${events.length} عملية تاريخية مباشرة من ورقة «${sheetName}» وترتيبها زمنياً لفرز الأسهم المجانية.`,
      };
    }
  }

  // Mode B: Portfolio holdings snapshot sheet (Symbol/Name + Shares + Cost/Price/Value — no Date/Type required!)
  const hasHoldingsStructure =
    (bestCols.symbolCol !== -1 || bestCols.nameCol !== -1) &&
    bestCols.sharesCol !== -1;

  if (hasHoldingsStructure) {
    const events: RawStatementEvent[] = [];

    for (let i = bestHeaderIdx + 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.every((c) => String(c ?? '').trim() === '')) continue;
      if (isSummaryOrFooterRow(row)) continue;

      const identity = resolveStockIdentity(
        bestCols.symbolCol !== -1 ? row[bestCols.symbolCol] : '',
        bestCols.nameCol !== -1 ? row[bestCols.nameCol] : ''
      );
      if (!identity.symbol) continue;

      const shares = parseSpreadsheetNumber(row[bestCols.sharesCol]);
      if (shares <= 0) continue;

      const rawCurr =
        bestCols.currencyCol !== -1 ? String(row[bestCols.currencyCol] ?? '').toUpperCase() : '';
      const currency: CurrencyCode =
        rawCurr.includes('USD') || rawCurr.includes('$')
          ? 'USD'
          : rawCurr.includes('SAR') || rawCurr.includes('ريال') || rawCurr.includes('ر.س')
          ? 'SAR'
          : identity.currencyHint;

      const avgCost =
        bestCols.avgCostCol !== -1
          ? parseSpreadsheetNumber(row[bestCols.avgCostCol])
          : bestCols.priceCol !== -1
          ? parseSpreadsheetNumber(row[bestCols.priceCol])
          : 0;
      const currentPrice =
        bestCols.currentPriceCol !== -1
          ? parseSpreadsheetNumber(row[bestCols.currentPriceCol])
          : bestCols.priceCol !== -1
          ? parseSpreadsheetNumber(row[bestCols.priceCol])
          : 0;
      const totalCostRaw =
        bestCols.totalCostCol !== -1
          ? parseSpreadsheetNumber(row[bestCols.totalCostCol])
          : bestCols.amountCol !== -1
          ? parseSpreadsheetNumber(row[bestCols.amountCol])
          : 0;
      const marketValueRaw =
        bestCols.marketValueCol !== -1
          ? parseSpreadsheetNumber(row[bestCols.marketValueCol])
          : 0;

      const unitCost =
        avgCost > 0
          ? avgCost
          : totalCostRaw > 0
          ? round2(totalCostRaw / shares)
          : currentPrice > 0
          ? currentPrice
          : marketValueRaw > 0
          ? round2(marketValueRaw / shares)
          : 0;

      const totalCostNative =
        totalCostRaw > 0
          ? totalCostRaw
          : unitCost > 0
          ? shares * unitCost
          : marketValueRaw;

      const totalAmountSar = round2(toSar(totalCostNative, currency));
      if (totalAmountSar <= 0) continue;

      const effectiveCurrentPrice =
        currentPrice > 0
          ? currentPrice
          : marketValueRaw > 0
          ? round2(marketValueRaw / shares)
          : unitCost > 0
          ? unitCost
          : undefined;

      const rowDate =
        bestCols.dateCol !== -1 ? parseSpreadsheetDate(row[bestCols.dateCol]) ?? todayIso : todayIso;

      events.push({
        id: `xls-hold-${sheetName}-${i}`,
        date: rowDate,
        type: 'buy',
        symbol: identity.symbol,
        name: identity.name,
        sector: identity.sector,
        market: currency === 'USD' ? 'US' : identity.market,
        currency,
        shares,
        pricePerShare: unitCost > 0 ? unitCost : undefined,
        currentMarketPrice: effectiveCurrentPrice,
        totalAmountSar,
        note: `مستورد من جدول المحفظة (${sheetName})`,
      });

      // If the holdings Excel sheet also includes a received dividends column, record it cleanly
      if (bestCols.dividendsCol !== -1) {
        const divRaw = parseSpreadsheetNumber(row[bestCols.dividendsCol]);
        if (divRaw > 0) {
          events.push({
            id: `xls-div-${sheetName}-${i}`,
            date: rowDate,
            type: 'dividend',
            symbol: identity.symbol,
            name: identity.name,
            sector: identity.sector,
            market: currency === 'USD' ? 'US' : identity.market,
            currency,
            totalAmountSar: round2(toSar(divRaw, currency)),
            note: `توزيعات أرباح مستوردة من جدول الإكسل (${sheetName})`,
          });
        }
      }
    }

    if (events.length > 0) {
      return {
        events,
        statementKind: 'holdings_snapshot',
        sheetName,
        summaryNote: `تم استخراج ${events.length} سجل من ملخص المحفظة في ورقة «${sheetName}» بنجاح.`,
      };
    }
  }

  return null;
}

function trimMatrixRow(row: unknown[]): string[] {
  const formatted = row.map((cell) => {
    if (cell instanceof Date && !Number.isNaN(cell.getTime())) {
      return parseSpreadsheetDate(cell) ?? '';
    }
    return String(cell ?? '').trim();
  });
  let end = formatted.length;
  while (end > 0 && formatted[end - 1] === '') {
    end--;
  }
  return formatted.slice(0, end);
}

/**
 * Parses an Excel workbook buffer (.xlsx, .xls, .xlsm, .xlsb, .ods) across ALL sheets.
 * 1) Attempts instant deterministic parsing for both transaction histories AND portfolio holdings sheets.
 * 2) Always builds a clean, compact text representation (stripping empty Excel rows/columns)
 *    for seamless Gemini AI fallback if the workbook uses an unconventional layout.
 */
export function parseExcelWorkbookBuffer(
  data: Uint8Array | ArrayBuffer
): WorkbookExtractionResult {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const workbook = XLSX.read(bytes, { type: 'array', cellDates: true });
  const sheetNames = workbook.SheetNames ?? [];

  let bestParsed: ParsedSpreadsheetResult | null = null;
  const compactChunks: string[] = [];
  let nonEmptyRowCount = 0;

  for (const sheetName of sheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: true,
      defval: '',
    });

    const parsedSheet = parseSheetRows(matrix, sheetName);
    if (parsedSheet) {
      // Prefer transaction history over holdings snapshot, or the sheet with more events
      if (
        !bestParsed ||
        (bestParsed.statementKind === 'holdings_snapshot' &&
          parsedSheet.statementKind === 'transaction_history') ||
        (bestParsed.statementKind === parsedSheet.statementKind &&
          parsedSheet.events.length > bestParsed.events.length)
      ) {
        bestParsed = parsedSheet;
      }
    }

    // Build compact trimmed CSV text (no trailing empty commas or blank lines)
    const sheetLines: string[] = [];
    for (const row of matrix) {
      const trimmed = trimMatrixRow(row);
      if (trimmed.length === 0) continue;
      nonEmptyRowCount++;
      sheetLines.push(trimmed.join(' | '));
    }

    if (sheetLines.length > 0) {
      compactChunks.push(`=== ورقة: ${sheetName} ===\n${sheetLines.join('\n')}`);
    }
  }

  const compactText = compactChunks.join('\n\n').slice(0, 80000);

  return {
    parsed: bestParsed,
    compactText,
    sheetNames,
    nonEmptyRowCount,
  };
}

/**
 * Also supports parsing raw CSV/TSV text with title rows or holdings-snapshot tables.
 */
export function parseDelimitedTextFallback(rawText: string): ParsedSpreadsheetResult | null {
  const clean = rawText.replace(/^\uFEFF/, '').trim();
  if (!clean) return null;
  const workbook = XLSX.read(clean, { type: 'string', cellDates: true });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return null;
  const sheet = workbook.Sheets[firstSheetName];
  if (!sheet) return null;
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
  });
  return parseSheetRows(matrix, 'CSV');
}

// ============================================================================
// Interactive Column Mapping API (User chooses what each Excel/CSV column is)
// ============================================================================

export type SpreadsheetColumnRole =
  | 'ignore'
  | 'symbol'
  | 'name'
  | 'shares'
  | 'avgCost'
  | 'totalCost'
  | 'currentPrice'
  | 'marketValue'
  | 'date'
  | 'type'
  | 'dividends'
  | 'currency'
  | 'note';

export interface ColumnRoleOption {
  value: SpreadsheetColumnRole;
  label: string;
  shortLabel: string;
}

export const COLUMN_ROLE_OPTIONS: ColumnRoleOption[] = [
  { value: 'ignore', label: '— تجاهل هذا العمود —', shortLabel: 'تجاهل' },
  { value: 'symbol', label: 'رمز الشركة (مثل 2222)', shortLabel: 'رمز الشركة' },
  { value: 'name', label: 'اسم الشركة', shortLabel: 'اسم الشركة' },
  { value: 'shares', label: 'عدد الأسهم / الكمية', shortLabel: 'عدد الأسهم' },
  { value: 'avgCost', label: 'متوسط التكلفة / سعر الشراء', shortLabel: 'سعر الشراء' },
  { value: 'totalCost', label: 'إجمالي التكلفة / المبلغ', shortLabel: 'إجمالي التكلفة' },
  { value: 'currentPrice', label: 'السعر الحالي للسهم', shortLabel: 'السعر الحالي' },
  { value: 'marketValue', label: 'القيمة السوقية', shortLabel: 'القيمة السوقية' },
  { value: 'date', label: 'تاريخ العملية', shortLabel: 'التاريخ' },
  { value: 'type', label: 'نوع العملية (شراء / بيع / توزيع)', shortLabel: 'نوع العملية' },
  { value: 'dividends', label: 'التوزيعات / الأرباح المستلمة', shortLabel: 'التوزيعات' },
  { value: 'currency', label: 'العملة (SAR / USD)', shortLabel: 'العملة' },
  { value: 'note', label: 'ملاحظات / البيان', shortLabel: 'ملاحظات' },
];

export interface SpreadsheetSheetPreview {
  name: string;
  rows: unknown[][];
  columnCount: number;
  suggestedHeaderRowIndex: number; // -1 means no header row (data starts at row 0)
  suggestedStatementKind: 'holdings_snapshot' | 'transaction_history';
  suggestedMapping: Record<number, SpreadsheetColumnRole>;
}

export interface WorkbookSheetsInspection {
  sheets: SpreadsheetSheetPreview[];
  bestSheetIndex: number;
  compactText: string;
}

export interface ManualMappingOptions {
  rows: unknown[][];
  sheetName: string;
  headerRowIndex: number; // -1 means no header row (data starts at row 0)
  statementKind: 'holdings_snapshot' | 'transaction_history';
  columnMapping: Record<number, SpreadsheetColumnRole>;
}

export interface ManualMappingExtractionResult {
  events: RawStatementEvent[];
  statementKind: 'holdings_snapshot' | 'transaction_history';
  sheetName: string;
  skippedRowCount: number;
  missingRequirementsHint: string | null;
  summaryNote: string;
}

export function getExcelColumnLetter(index: number): string {
  let n = index;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

export function formatPreviewCell(cell: unknown): string {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date && !Number.isNaN(cell.getTime())) {
    return parseSpreadsheetDate(cell) ?? '';
  }
  if (typeof cell === 'number') {
    if (!Number.isFinite(cell)) return '';
    return Number.isInteger(cell) ? String(cell) : String(round2(cell));
  }
  return String(cell).trim();
}

function buildMappingFromColumnMap(cols: ColumnMap): Record<number, SpreadsheetColumnRole> {
  const mapping: Record<number, SpreadsheetColumnRole> = {};
  const assign = (colIdx: number, role: SpreadsheetColumnRole) => {
    if (colIdx >= 0 && !(colIdx in mapping)) {
      mapping[colIdx] = role;
    }
  };
  assign(cols.symbolCol, 'symbol');
  assign(cols.nameCol, 'name');
  assign(cols.sharesCol, 'shares');
  assign(cols.avgCostCol, 'avgCost');
  assign(cols.priceCol, 'avgCost');
  assign(cols.totalCostCol, 'totalCost');
  assign(cols.amountCol, 'totalCost');
  assign(cols.currentPriceCol, 'currentPrice');
  assign(cols.marketValueCol, 'marketValue');
  assign(cols.dateCol, 'date');
  assign(cols.typeCol, 'type');
  assign(cols.dividendsCol, 'dividends');
  assign(cols.currencyCol, 'currency');
  assign(cols.noteCol, 'note');
  return mapping;
}

function suggestMappingForHeaderRow(
  rows: unknown[][],
  headerRowIndex: number,
  columnCount: number
): {
  mapping: Record<number, SpreadsheetColumnRole>;
  statementKind: 'holdings_snapshot' | 'transaction_history';
} {
  let mapping: Record<number, SpreadsheetColumnRole> = {};

  if (headerRowIndex >= 0 && headerRowIndex < rows.length) {
    const detected = detectColumnsInRow(rows[headerRowIndex]);
    mapping = buildMappingFromColumnMap(detected);
  }

  // Content-based heuristic for any missing core columns (symbol / name / date)
  const usedRoles = new Set<SpreadsheetColumnRole>(Object.values(mapping));
  const dataStart = headerRowIndex >= 0 ? headerRowIndex + 1 : 0;
  const sampleRows = rows.slice(dataStart, dataStart + 15);

  if (sampleRows.length > 0) {
    for (let c = 0; c < columnCount; c++) {
      if (mapping[c]) continue;
      let tadawulCodeHits = 0;
      let arabicNameHits = 0;
      let dateHits = 0;
      let typeHits = 0;

      for (const row of sampleRows) {
        const val = row?.[c];
        if (val === null || val === undefined || String(val).trim() === '') continue;

        const str = toWesternDigits(String(val)).trim();
        const codeMatch = str.match(/^(\d{4})(?:\.0+|\.SR)?$/i);
        if (codeMatch && findTadawulCompanyByCode(codeMatch[1])) {
          tadawulCodeHits++;
          continue;
        }
        if (/[\u0600-\u06FF]/.test(str) && findTadawulCompanyByArabicQuery(str)) {
          arabicNameHits++;
          continue;
        }
        if (detectRowEventType(val)) {
          typeHits++;
          continue;
        }
        if (
          (val instanceof Date || (typeof val === 'string' && /[-/.]/.test(str))) &&
          parseSpreadsheetDate(val)
        ) {
          dateHits++;
        }
      }

      if (!usedRoles.has('symbol') && tadawulCodeHits >= 2) {
        mapping[c] = 'symbol';
        usedRoles.add('symbol');
      } else if (!usedRoles.has('name') && arabicNameHits >= 2) {
        mapping[c] = 'name';
        usedRoles.add('name');
      } else if (!usedRoles.has('type') && typeHits >= 2) {
        mapping[c] = 'type';
        usedRoles.add('type');
      } else if (!usedRoles.has('date') && dateHits >= 2) {
        mapping[c] = 'date';
        usedRoles.add('date');
      }
    }
  }

  const hasDateAndType = usedRoles.has('date') && usedRoles.has('type');
  return {
    mapping,
    statementKind: hasDateAndType ? 'transaction_history' : 'holdings_snapshot',
  };
}

export function suggestMappingForSheetHeader(
  rows: unknown[][],
  headerRowIndex: number,
  columnCount: number
): {
  mapping: Record<number, SpreadsheetColumnRole>;
  statementKind: 'holdings_snapshot' | 'transaction_history';
} {
  return suggestMappingForHeaderRow(rows, headerRowIndex, columnCount);
}

function buildSheetPreview(matrix: unknown[][], sheetName: string): SpreadsheetSheetPreview {
  // Trim trailing completely empty rows
  let lastNonEmptyRow = matrix.length - 1;
  while (
    lastNonEmptyRow >= 0 &&
    (!matrix[lastNonEmptyRow] ||
      matrix[lastNonEmptyRow].every((c) => formatPreviewCell(c) === ''))
  ) {
    lastNonEmptyRow--;
  }
  const trimmedRows = matrix.slice(0, lastNonEmptyRow + 1);

  // Determine true column count (ignoring trailing empty columns; cap at 30 for clean UI)
  let maxCol = 0;
  for (const row of trimmedRows) {
    if (!row) continue;
    for (let c = Math.min(row.length - 1, 29); c >= 0; c--) {
      if (formatPreviewCell(row[c]) !== '') {
        if (c + 1 > maxCol) maxCol = c + 1;
        break;
      }
    }
  }

  const normalizedRows = trimmedRows.map((row) => {
    const out: unknown[] = new Array(maxCol).fill('');
    for (let c = 0; c < maxCol; c++) {
      out[c] = row?.[c] ?? '';
    }
    return out;
  });

  // Auto-detect best header row across first 25 rows
  let bestHeaderIdx = -1;
  let bestScore = 0;
  const maxScan = Math.min(normalizedRows.length, 25);
  for (let r = 0; r < maxScan; r++) {
    const nonEmptyCount = normalizedRows[r].filter((c) => formatPreviewCell(c) !== '').length;
    if (nonEmptyCount < 2) continue;
    const cols = detectColumnsInRow(normalizedRows[r]);
    if (cols.score >= 3 && cols.score > bestScore) {
      bestScore = cols.score;
      bestHeaderIdx = r;
    }
  }

  // If no known header keywords matched, check if row 0 looks like a text header row
  if (bestHeaderIdx === -1 && normalizedRows.length >= 2) {
    const firstNonEmptyIdx = normalizedRows.findIndex(
      (r) => r.filter((c) => formatPreviewCell(c) !== '').length >= 2
    );
    if (firstNonEmptyIdx >= 0) {
      const candidateRow = normalizedRows[firstNonEmptyIdx];
      const nonEmptyCells = candidateRow.map(formatPreviewCell).filter(Boolean);
      const numericCells = nonEmptyCells.filter((s) => /^[-+]?\d+(?:[.,]\d+)?$/.test(s)).length;
      if (nonEmptyCells.length >= 2 && numericCells === 0) {
        bestHeaderIdx = firstNonEmptyIdx;
      }
    }
  }

  const { mapping, statementKind } = suggestMappingForHeaderRow(
    normalizedRows,
    bestHeaderIdx,
    maxCol
  );

  return {
    name: sheetName,
    rows: normalizedRows,
    columnCount: maxCol,
    suggestedHeaderRowIndex: bestHeaderIdx,
    suggestedStatementKind: statementKind,
    suggestedMapping: mapping,
  };
}

/**
 * Extracts all non-empty worksheets from an Excel workbook (.xlsx/.xls/.xlsm/.xlsb/.ods)
 * for interactive column mapping, along with auto-suggested column roles and compact fallback text.
 */
export function extractWorkbookSheets(
  data: Uint8Array | ArrayBuffer,
  fileNamePrefix?: string
): WorkbookSheetsInspection {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const workbook = XLSX.read(bytes, { type: 'array', cellDates: true });
  const sheetNames = workbook.SheetNames ?? [];

  const sheets: SpreadsheetSheetPreview[] = [];
  const compactChunks: string[] = [];

  for (const sheetName of sheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: true,
      defval: '',
    });

    const displayName = fileNamePrefix ? `${fileNamePrefix} — ${sheetName}` : sheetName;
    const preview = buildSheetPreview(matrix, displayName);
    if (preview.rows.length > 0 && preview.columnCount > 0) {
      sheets.push(preview);
    }

    const sheetLines: string[] = [];
    for (const row of matrix) {
      const trimmed = trimMatrixRow(row);
      if (trimmed.length > 0) sheetLines.push(trimmed.join(' | '));
    }
    if (sheetLines.length > 0) {
      compactChunks.push(`=== ورقة: ${displayName} ===\n${sheetLines.join('\n')}`);
    }
  }

  // Pick the sheet with the most mapped columns / data rows as default
  let bestSheetIndex = 0;
  let bestSheetScore = -1;
  sheets.forEach((s, idx) => {
    const mappedCount = Object.values(s.suggestedMapping).filter((r) => r !== 'ignore').length;
    const score = mappedCount * 100 + Math.min(s.rows.length, 50);
    if (score > bestSheetScore) {
      bestSheetScore = score;
      bestSheetIndex = idx;
    }
  });

  return {
    sheets,
    bestSheetIndex,
    compactText: compactChunks.join('\n\n').slice(0, 80000),
  };
}

/**
 * Extracts a CSV/TSV text file into the same SpreadsheetSheetPreview format for interactive column mapping.
 */
export function extractDelimitedSheet(
  rawText: string,
  sheetName = 'ملف CSV'
): WorkbookSheetsInspection {
  const clean = rawText.replace(/^\uFEFF/, '').trim();
  if (!clean) {
    return { sheets: [], bestSheetIndex: 0, compactText: '' };
  }
  const workbook = XLSX.read(clean, { type: 'string', cellDates: true });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return { sheets: [], bestSheetIndex: 0, compactText: clean.slice(0, 80000) };
  }
  const sheet = workbook.Sheets[firstSheetName];
  if (!sheet) {
    return { sheets: [], bestSheetIndex: 0, compactText: clean.slice(0, 80000) };
  }
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
  });
  const preview = buildSheetPreview(matrix, sheetName);
  return {
    sheets: preview.rows.length > 0 && preview.columnCount > 0 ? [preview] : [],
    bestSheetIndex: 0,
    compactText: clean.slice(0, 80000),
  };
}

function findMappedCol(
  mapping: Record<number, SpreadsheetColumnRole>,
  role: SpreadsheetColumnRole
): number {
  for (const [key, value] of Object.entries(mapping)) {
    if (value === role) return Number(key);
  }
  return -1;
}

/**
 * Converts a spreadsheet sheet + user-selected column roles into RawStatementEvent[].
 * Never silently fails without explaining which column(s) are still needed.
 */
export function buildEventsFromManualMapping(
  options: ManualMappingOptions
): ManualMappingExtractionResult {
  const { rows, sheetName, headerRowIndex, statementKind, columnMapping } = options;

  const symbolCol = findMappedCol(columnMapping, 'symbol');
  const nameCol = findMappedCol(columnMapping, 'name');
  const sharesCol = findMappedCol(columnMapping, 'shares');
  const avgCostCol = findMappedCol(columnMapping, 'avgCost');
  const totalCostCol = findMappedCol(columnMapping, 'totalCost');
  const currentPriceCol = findMappedCol(columnMapping, 'currentPrice');
  const marketValueCol = findMappedCol(columnMapping, 'marketValue');
  const dateCol = findMappedCol(columnMapping, 'date');
  const typeCol = findMappedCol(columnMapping, 'type');
  const dividendsCol = findMappedCol(columnMapping, 'dividends');
  const currencyCol = findMappedCol(columnMapping, 'currency');
  const noteCol = findMappedCol(columnMapping, 'note');

  const hasStockIdentifier = symbolCol !== -1 || nameCol !== -1;

  if (statementKind === 'holdings_snapshot') {
    if (!hasStockIdentifier) {
      return {
        events: [],
        statementKind,
        sheetName,
        skippedRowCount: 0,
        missingRequirementsHint: 'اختر عمود «رمز الشركة» أو «اسم الشركة» أولاً للتعرّف على أسهمك.',
        summaryNote: '',
      };
    }
    if (sharesCol === -1) {
      return {
        events: [],
        statementKind,
        sheetName,
        skippedRowCount: 0,
        missingRequirementsHint: 'اختر عمود «عدد الأسهم / الكمية» لاستخراج أسهم المحفظة.',
        summaryNote: '',
      };
    }
  } else {
    if (!hasStockIdentifier && typeCol === -1) {
      return {
        events: [],
        statementKind,
        sheetName,
        skippedRowCount: 0,
        missingRequirementsHint: 'اختر عمود «رمز الشركة» أو «اسم الشركة» (أو «نوع العملية») للبدء.',
        summaryNote: '',
      };
    }
    const hasValueColumn =
      totalCostCol !== -1 ||
      marketValueCol !== -1 ||
      dividendsCol !== -1 ||
      (sharesCol !== -1 && (avgCostCol !== -1 || currentPriceCol !== -1));
    if (!hasValueColumn) {
      return {
        events: [],
        statementKind,
        sheetName,
        skippedRowCount: 0,
        missingRequirementsHint:
          'اختر عمود «إجمالي التكلفة / المبلغ» أو عمودي «عدد الأسهم» و«سعر الشراء» لحساب قيمة كل عملية.',
        summaryNote: '',
      };
    }
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const startRow = headerRowIndex >= 0 ? headerRowIndex + 1 : 0;
  const events: RawStatementEvent[] = [];
  let skippedRowCount = 0;

  for (let i = startRow; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((c) => formatPreviewCell(c) === '')) continue;
    if (isSummaryOrFooterRow(row)) {
      skippedRowCount++;
      continue;
    }

    const rawSymCell = symbolCol !== -1 ? row[symbolCol] : '';
    const rawNameCell = nameCol !== -1 ? row[nameCol] : '';
    const identity = resolveStockIdentity(rawSymCell, rawNameCell);

    // If the user explicitly mapped a company name column that wasn't in Tadawul directory, keep it safely
    const fallbackName = formatPreviewCell(rawNameCell);
    const fallbackSym = formatPreviewCell(rawSymCell);
    const resolvedSymbol = identity.symbol || (fallbackName ? fallbackName : fallbackSym);
    const resolvedName = identity.name || fallbackName || fallbackSym || undefined;

    const rawCurr = currencyCol !== -1 ? String(row[currencyCol] ?? '').toUpperCase() : '';
    const currency: CurrencyCode =
      rawCurr.includes('USD') || rawCurr.includes('$')
        ? 'USD'
        : rawCurr.includes('SAR') || rawCurr.includes('ريال') || rawCurr.includes('ر.س')
        ? 'SAR'
        : identity.currencyHint;

    const shares = sharesCol !== -1 ? parseSpreadsheetNumber(row[sharesCol]) : 0;
    const avgCost = avgCostCol !== -1 ? parseSpreadsheetNumber(row[avgCostCol]) : 0;
    const totalCostRaw = totalCostCol !== -1 ? parseSpreadsheetNumber(row[totalCostCol]) : 0;
    const currentPrice = currentPriceCol !== -1 ? parseSpreadsheetNumber(row[currentPriceCol]) : 0;
    const marketValueRaw = marketValueCol !== -1 ? parseSpreadsheetNumber(row[marketValueCol]) : 0;
    const dividendsRaw = dividendsCol !== -1 ? parseSpreadsheetNumber(row[dividendsCol]) : 0;
    const rowDate =
      dateCol !== -1 ? parseSpreadsheetDate(row[dateCol]) ?? todayIso : todayIso;
    const noteText =
      noteCol !== -1 && formatPreviewCell(row[noteCol])
        ? formatPreviewCell(row[noteCol])
        : undefined;

    if (statementKind === 'holdings_snapshot') {
      if (!resolvedSymbol || shares <= 0) {
        skippedRowCount++;
        continue;
      }

      const unitCost =
        avgCost > 0
          ? avgCost
          : totalCostRaw > 0
          ? round2(totalCostRaw / shares)
          : currentPrice > 0
          ? currentPrice
          : marketValueRaw > 0
          ? round2(marketValueRaw / shares)
          : 0;

      const totalCostNative =
        totalCostRaw > 0
          ? totalCostRaw
          : unitCost > 0
          ? shares * unitCost
          : marketValueRaw;

      const totalAmountSar = round2(toSar(totalCostNative, currency));
      const effectiveCurrentPrice =
        currentPrice > 0
          ? currentPrice
          : marketValueRaw > 0
          ? round2(marketValueRaw / shares)
          : unitCost > 0
          ? unitCost
          : undefined;

      events.push({
        id: `xls-map-hold-${i}`,
        date: rowDate,
        type: 'buy',
        symbol: resolvedSymbol,
        name: resolvedName,
        sector: identity.sector || 'السوق السعودي',
        market: currency === 'USD' ? 'US' : identity.market,
        currency,
        shares,
        pricePerShare: unitCost > 0 ? unitCost : undefined,
        currentMarketPrice: effectiveCurrentPrice,
        totalAmountSar,
        note: noteText || `مستورد من جدول المحفظة (${sheetName})`,
      });

      if (dividendsRaw > 0) {
        events.push({
          id: `xls-map-div-${i}`,
          date: rowDate,
          type: 'dividend',
          symbol: resolvedSymbol,
          name: resolvedName,
          sector: identity.sector || 'السوق السعودي',
          market: currency === 'USD' ? 'US' : identity.market,
          currency,
          totalAmountSar: round2(toSar(dividendsRaw, currency)),
          note: noteText || `توزيعات أرباح مستوردة من ملف الإكسل (${sheetName})`,
        });
      }
    } else {
      // Transaction history mode
      let mappedType =
        typeCol !== -1 ? detectRowEventType(row[typeCol]) : null;
      if (!mappedType && noteCol !== -1) {
        mappedType = detectRowEventType(row[noteCol]);
      }
      if (!mappedType) {
        if (dividendsRaw > 0 && shares <= 0) {
          mappedType = 'dividend';
        } else if (shares > 0 || resolvedSymbol) {
          mappedType = 'buy';
        }
      }
      if (!mappedType) {
        skippedRowCount++;
        continue;
      }

      const rawAmount =
        mappedType === 'dividend' && dividendsRaw > 0
          ? dividendsRaw
          : totalCostRaw > 0
          ? totalCostRaw
          : marketValueRaw > 0
          ? marketValueRaw
          : shares * (avgCost > 0 ? avgCost : currentPrice);

      const totalAmountSar = round2(toSar(rawAmount, currency));
      if (totalAmountSar <= 0 && shares <= 0) {
        skippedRowCount++;
        continue;
      }

      const effectivePrice =
        avgCost > 0
          ? avgCost
          : currentPrice > 0
          ? currentPrice
          : shares > 0 && rawAmount > 0
          ? round2(rawAmount / shares)
          : undefined;

      events.push({
        id: `xls-map-tx-${i}`,
        date: rowDate,
        type: mappedType,
        symbol: resolvedSymbol || undefined,
        name: resolvedName,
        sector: identity.sector,
        market: currency === 'USD' ? 'US' : identity.market,
        currency,
        shares: shares > 0 ? shares : undefined,
        pricePerShare: effectivePrice,
        currentMarketPrice: currentPrice > 0 ? currentPrice : undefined,
        totalAmountSar,
        note: noteText,
      });
    }
  }

  return {
    events,
    statementKind,
    sheetName,
    skippedRowCount,
    missingRequirementsHint:
      events.length === 0
        ? 'لم يتم العثور على صفوف صالحة بهذا التحديد. تأكد من اختيار «صف العناوين» الصحيح وتعيين عمود الشركة والكمية.'
        : null,
    summaryNote:
      statementKind === 'holdings_snapshot'
        ? `تم استخراج ${events.length} سجل من جدول «${sheetName}» حسب الأعمدة التي حددتها.`
        : `تم استخراج ${events.length} عملية تاريخية من جدول «${sheetName}» حسب الأعمدة التي حددتها.`,
  };
}

