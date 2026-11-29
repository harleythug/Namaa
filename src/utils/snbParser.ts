import { round2, round4, toSar } from './portfolioMath';
import { findTadawulCompanyByCode } from '../data/tadawulCompanies';
import type { RawStatementEvent } from './statementClassifier';
import type { CurrencyCode, MarketType } from '../types/portfolio';

export interface SnbHoldingRow {
  portfolioId: string;
  symbol: string;
  rawDescription: string;
  name: string;
  sector: string;
  market: MarketType;
  currency: CurrencyCode;
  availableQty: number;
  pledgedQty: number;
  totalQty: number;
  averageCost: number;
  amountInvested: number;
  marketPrice: number;
  marketValue: number;
}

export interface SnbCashTransactionRow {
  cashAccountId: string;
  linkedPortfolioId?: string;
  refNo: string;
  date: string;
  type: 'dividend' | 'deposit' | 'withdrawal';
  currency: CurrencyCode;
  amount: number;
  amountSar: number;
  description: string;
}

export interface SnbTradeRow {
  portfolioId: string;
  tradeDate: string;
  settlDate: string;
  symbol: string;
  rawDescription: string;
  name: string;
  sector: string;
  market: MarketType;
  currency: CurrencyCode;
  type: 'buy' | 'sell';
  refNo: string;
  shares: number;
  pricePerShare: number;
  commission: number;
  vat: number;
  principalAmount: number;
  totalAmountSar: number;
  realizedGainLoss?: number;
}

export interface ParsedSnbStatement {
  fileName?: string;
  invoiceNumber?: string;
  startDate: string;
  endDate: string;
  periodLabel: string;
  fingerprint: string;
  holdings: SnbHoldingRow[];
  cashTransactions: SnbCashTransactionRow[];
  trades: SnbTradeRow[];
}

export interface MergedSnbImportResult {
  brokerName: string;
  statementKind: 'transaction_history' | 'holdings_snapshot';
  summaryNote: string;
  periodsCovered: string[];
  duplicateFilesSkipped: number;
  uniqueStatementsCount: number;
  holdingsCount: number;
  events: RawStatementEvent[];
}

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

/**
 * Known Saudi Tadawul stocks & ETFs with clean Arabic display names and sectors.
 * Any unlisted ticker falls back gracefully to the formatted brokerage name.
 */
export const SAUDI_STOCK_DIRECTORY: Record<string, { name: string; sector: string }> = {
  '1120.SR': { name: 'مصرف الراجحي', sector: 'المصارف' },
  '1150.SR': { name: 'مصرف الإنماء', sector: 'المصارف' },
  '1180.SR': { name: 'البنك الأهلي السعودي', sector: 'المصارف' },
  '1211.SR': { name: 'معادن', sector: 'المواد الأساسية' },
  '1323.SR': { name: 'المتحدة لصناعات الكرتون', sector: 'المواد الأساسية' },
  '1834.SR': { name: 'سماسكو (الموارد البشرية)', sector: 'الخدمات التجارية والمهنية' },
  '1835.SR': { name: 'تمكين للموارد البشرية', sector: 'الخدمات التجارية والمهنية' },
  '2010.SR': { name: 'سابك', sector: 'المواد الأساسية' },
  '2020.SR': { name: 'سابك للمغذيات الزراعية', sector: 'المواد الأساسية' },
  '2222.SR': { name: 'أرامكو السعودية', sector: 'الطاقة' },
  '2223.SR': { name: 'لوبريف (أرامكو لزيوت الأساس)', sector: 'الطاقة' },
  '2280.SR': { name: 'المراعي', sector: 'إنتاج الأغذية' },
  '2284.SR': { name: 'المطاحن الحديثة', sector: 'إنتاج الأغذية' },
  '2287.SR': { name: 'إنتاج (العربية للتنمية الزراعية)', sector: 'إنتاج الأغذية' },
  '2290.SR': { name: 'ينساب', sector: 'المواد الأساسية' },
  '2382.SR': { name: 'أديس القابضة', sector: 'الطاقة' },
  '3030.SR': { name: 'أسمنت السعودية', sector: 'المواد الأساسية' },
  '3040.SR': { name: 'أسمنت القصيم', sector: 'المواد الأساسية' },
  '3080.SR': { name: 'أسمنت الشرقية', sector: 'المواد الأساسية' },
  '4001.SR': { name: 'أسواق عبدالله العثيم', sector: 'تجزئة السلع الاستهلاكية' },
  '4013.SR': { name: 'سليمان الحبيب', sector: 'الرعاية الصحية' },
  '4017.SR': { name: 'مستشفى الدكتور سليمان فقيه', sector: 'الرعاية الصحية' },
  '4018.SR': { name: 'الموسى الصحية', sector: 'الرعاية الصحية' },
  '4030.SR': { name: 'البحري (النقل البحري)', sector: 'الطاقة' },
  '4031.SR': { name: 'الخدمات الأرضية', sector: 'النقل' },
  '4040.SR': { name: 'سابتكو (النقل الجماعي)', sector: 'النقل' },
  '4142.SR': { name: 'مجموعة كابلات الرياض', sector: 'السلع الرأسمالية' },
  '4164.SR': { name: 'النهدي الطبية', sector: 'تجزئة السلع الاستهلاكية' },
  '4190.SR': { name: 'مكتبة جرير (جرير للتسويق)', sector: 'تجزئة السلع الكمالية' },
  '4192.SR': { name: 'السيف غاليري', sector: 'تجزئة السلع الكمالية' },
  '4193.SR': { name: 'نايس ون', sector: 'تجزئة السلع الكمالية' },
  '4200.SR': { name: 'الدريس للخدمات البترولية', sector: 'الطاقة' },
  '4264.SR': { name: 'طيران ناس (Flynas)', sector: 'النقل' },
  '4321.SR': { name: 'سينومي سنترز (المراكز العربية)', sector: 'إدارة وتطوير العقارات' },
  '4325.SR': { name: 'أم القرى للتنمية والإعمار (مسار)', sector: 'إدارة وتطوير العقارات' },
  '4336.SR': { name: 'ملكية ريت', sector: 'الصناديق العقارية المتداولة' },
  '4337.SR': { name: 'العزيزية ريت', sector: 'الصناديق العقارية المتداولة' },
  '4342.SR': { name: 'جدوى ريت السعودية', sector: 'الصناديق العقارية المتداولة' },
  '4348.SR': { name: 'الخبير ريت', sector: 'الصناديق العقارية المتداولة' },
  '4701.SR': { name: 'الخبير للنمو والدخل المتداول', sector: 'الصناديق الاستثمارية المتداولة' },
  '4703.SR': { name: 'سدكو كابيتال متعدد الأصول المتداول', sector: 'الصناديق الاستثمارية المتداولة' },
  '5110.SR': { name: 'السعودية للكهرباء', sector: 'المرافق العامة' },
  '6004.SR': { name: 'كاتريون (التموين)', sector: 'الخدمات التجارية والمهنية' },
  '6014.SR': { name: 'الآمار الغذائية', sector: 'الخدمات الاستهلاكية' },
  '6018.SR': { name: 'الأندية الرياضية', sector: 'الخدمات الاستهلاكية' },
  '7010.SR': { name: 'شركة الاتصالات السعودية (stc)', sector: 'الاتصالات' },
};

export const PORTFOLIO_DIVIDEND_SYMBOL = 'PORTFOLIO-DIV';

function parseNum(raw: string | undefined): number {
  if (!raw) return 0;
  const n = Number(raw.replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

function parseSnbDate(raw: string): string | null {
  const clean = raw.trim();
  // Matches "1-Nov-2025", "30-Nov-2025", "26.Nov.25", "11.Nov.2025"
  const m = clean.match(/^(\d{1,2})[.-]([A-Za-z]{3})[.-](\d{2,4})$/);
  if (!m) return null;
  const day = m[1].padStart(2, '0');
  const month = MONTH_MAP[m[2].toLowerCase()];
  if (!month) return null;
  const year = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${year}-${month}-${day}`;
}

function addDaysIso(isoDate: string, daysDelta: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setUTCDate(d.getUTCDate() + daysDelta);
  return d.toISOString().slice(0, 10);
}

function cleanCompanyName(rawDesc: string, symbol: string): { name: string; sector: string } {
  const tadawulOfficial = findTadawulCompanyByCode(symbol);
  if (tadawulOfficial) {
    return { name: tadawulOfficial.name, sector: tadawulOfficial.sector };
  }

  const known = SAUDI_STOCK_DIRECTORY[symbol];
  if (known) return known;

  const formatted = rawDesc
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    name: formatted || symbol,
    sector: symbol.endsWith('.SR') ? 'السوق السعودي' : 'السوق الأمريكي',
  };
}

function normalizeSnbSymbol(rawSym: string, marketCode: string): {
  symbol: string;
  market: MarketType;
} {
  const sym = rawSym.trim().toUpperCase();
  const mkt = marketCode.trim().toUpperCase();
  if (mkt === 'SAM' || mkt === 'NOM' || /^\d{4}$/.test(sym)) {
    return { symbol: `${sym.replace(/\.SR$/, '')}.SR`, market: 'TADAWUL' };
  }
  return { symbol: sym, market: 'US' };
}

/**
 * Checks whether extracted PDF pages belong to an SNB Capital (الأهلي المالية) Statement of Account.
 */
export function isSnbCapitalStatement(pages: string[]): boolean {
  const combinedHead = pages.slice(0, 3).join('\n');
  return (
    /SNB\s*Capital/i.test(combinedHead) &&
    (/Statement\s*Of\s*Account/i.test(combinedHead) || /Statement\s*Period/i.test(combinedHead))
  );
}

/**
 * Deterministically parses an SNB Capital (الأهلي المالية) monthly PDF statement
 * from its extracted page texts. Extracts:
 * - Statement period & invoice number
 * - All sub-portfolio end-of-month holdings
 * - All cash dividends / deposits / withdrawals
 * - All executed securities buy / sell trades
 */
export function parseSnbCapitalPages(pages: string[], fileName?: string): ParsedSnbStatement | null {
  if (!isSnbCapitalStatement(pages)) return null;

  const normPages = pages.map((p) => p.replace(/\s+/g, ' ').trim());
  const fullText = normPages.join('\n');

  // 1. Statement period
  const periodMatch = fullText.match(
    /Statement\s*Period\s*:\s*(\d{1,2}[.-][A-Za-z]{3}[.-]\d{2,4})\s+to\s+(\d{1,2}[.-][A-Za-z]{3}[.-]\d{2,4})/i
  );
  const startDate = periodMatch ? parseSnbDate(periodMatch[1]) ?? '2025-01-01' : '2025-01-01';
  const endDate = periodMatch ? parseSnbDate(periodMatch[2]) ?? startDate : startDate;
  const periodLabel = periodMatch
    ? `${periodMatch[1]} → ${periodMatch[2]}`
    : `${startDate} → ${endDate}`;

  // 2. Invoice number for exact statement deduplication
  const invoiceMatch = fullText.match(/Invoice\s*Number\s*:\s*([A-Za-z0-9-]+)/i);
  const invoiceNumber = invoiceMatch?.[1]?.trim();

  // 3. Parse Holdings across all "Holdings as of" pages
  const holdings: SnbHoldingRow[] = [];
  let currentHoldingsPortfolioId = 'DEFAULT';

  // Pattern for a single SNB holding row:
  // Description + Symbol (4 digits or US ticker) + Market + AvailQty + PledgedQty + CCY + AvgCost + AmountInvested + MarketPrice + MarketValue + PledgedVal + UnrealGL + UnrealGL% + CurrConc% + MaxConc%
  const holdingRowRegex =
    /([A-Za-z][A-Za-z0-9 .,&'()/-]*?)(?:\s*(\d{4})|\s+([A-Z]{1,6}))\s+(SAM|NOM|US|USA|NYSE|NASDAQ)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)\s+(SAR|USD)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)\s+(-?[\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)/g;

  for (const page of normPages) {
    if (!/Holdings\s+as\s+of/i.test(page)) continue;

    // Detect portfolio ID if shown on this page (e.g. "Equity Portfolio 040-0-947000869761" or "Portfolio Name ... 040-0-...")
    const portMatch =
      page.match(/Equity\s*Portfolio\s+(0\d{2}-\d-\d+)/i) ||
      page.match(/Portfolio\s+Name[\s\S]*?(0\d{2}-\d-\d+)/i);
    if (portMatch) {
      currentHoldingsPortfolioId = portMatch[1];
    }

    // Split page into table sections after "Max Concentration %"
    const sections = page.split(/Max\s*Concentration\s*%/i).slice(1);
    for (const sec of sections) {
      // Stop at Subtotal or legal footer
      const body = sec.split(/Subtotal\s+(?:SAR|USD)|The\s+total\s+brokerage\s+charged/i)[0] ?? '';
      if (!body.trim()) continue;

      holdingRowRegex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = holdingRowRegex.exec(body)) !== null) {
        const rawDesc = match[1].trim();
        const rawSym = match[2] || match[3];
        const marketCode = match[4];
        const availableQty = parseNum(match[5]);
        const pledgedQty = parseNum(match[6]);
        const totalQty = round4(availableQty + pledgedQty);
        const currency: CurrencyCode = match[7] === 'USD' ? 'USD' : 'SAR';
        const averageCost = parseNum(match[8]);
        const amountInvested = round2(parseNum(match[9]));
        const marketPrice = parseNum(match[10]);
        const marketValue = round2(parseNum(match[11]));

        if (totalQty <= 0 || !rawSym) continue;
        const { symbol, market } = normalizeSnbSymbol(rawSym, marketCode);
        const info = cleanCompanyName(rawDesc, symbol);

        holdings.push({
          portfolioId: currentHoldingsPortfolioId,
          symbol,
          rawDescription: rawDesc,
          name: info.name,
          sector: info.sector,
          market,
          currency,
          availableQty,
          pledgedQty,
          totalQty,
          averageCost,
          amountInvested,
          marketPrice,
          marketValue,
        });
      }
    }
  }

  // Build map of portfolioId -> holdings count (to attribute single-asset sub-portfolio dividends!)
  const holdingsByPortfolio = new Map<string, SnbHoldingRow[]>();
  for (const h of holdings) {
    const list = holdingsByPortfolio.get(h.portfolioId) ?? [];
    list.push(h);
    holdingsByPortfolio.set(h.portfolioId, list);
  }

  // 4. Parse Cash Transactions & Portfolio Trades across "Transactions" pages
  const cashTransactions: SnbCashTransactionRow[] = [];
  const trades: SnbTradeRow[] = [];
  let activeCashAccountId = 'CASH-DEFAULT';
  let activeTradePortfolioId = 'DEFAULT';

  const cashRowAnchorRegex =
    /(\d{7,15})\s+(\d{1,2}\.[A-Za-z]{3}\.\d{2,4})\s+(SAR|USD)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)/g;

  const tradeRowRegex =
    /(\d{1,2}\.[A-Za-z]{3}\.\d{2,4})\s+(\d{1,2}\.[A-Za-z]{3}\.\d{2,4})\s+(?:[A-Za-z]+\s*Portfolio)\s*([A-Za-z][A-Za-z0-9 .,&'()/-]*?)(?:\s*(\d{4})|\s+([A-Z]{1,6}))\s+(SAM|NOM|US|USA|NYSE|NASDAQ)\s+(SECURITIES\s*PURCHASE|SECURITIES\s*SALE|PURCHASE|SALE|BUY|SELL)\s+(\d+)\s+([\d,]+(?:\.\d+)?)\s+(SAR|USD)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+(?:\.\d+)?)\s+([\d,]+\.\d{2})(?:\s+(-?[\d,]+\.\d{2}))?(?=\s*(?:\d{1,2}\.[A-Za-z]{3}\.\d{2,4}|Subtotal|The\s+total))/gi;

  for (const page of normPages) {
    if (!/Transactions/i.test(page)) continue;

    // Detect cash account and portfolio ID on this page
    const cashAccMatch = page.match(/Cash\s+(2\d{2}-\d-\d+)/i);
    if (cashAccMatch) {
      activeCashAccountId = cashAccMatch[1];
    }
    const pagePortMatch = page.match(/(0\d{2}-\d-\d+)/);
    const linkedPortfolioId = pagePortMatch?.[1];
    if (linkedPortfolioId) {
      activeTradePortfolioId = linkedPortfolioId;
    }

    // 4a. Cash table section
    const cashTableMatch = page.match(
      /Transaction\s*Type\s+Ref\.\s*No\.\s+Date\s+Currency\s+Debit\s+Credit\s+Description([\s\S]*?)Total\s+[\d,]+\.\d{2}\s+[\d,]+\.\d{2}/i
    );
    if (cashTableMatch) {
      const cashBody = cashTableMatch[1];
      const matches = Array.from(cashBody.matchAll(cashRowAnchorRegex));

      for (let i = 0; i < matches.length; i++) {
        const m = matches[i];
        const startIdx = m.index ?? 0;
        const prevEndIdx = i > 0 ? (matches[i - 1].index ?? 0) + matches[i - 1][0].length : 0;
        const nextStartIdx = i + 1 < matches.length ? (matches[i + 1].index ?? cashBody.length) : cashBody.length;

        const prefixChunk = cashBody.slice(prevEndIdx, startIdx).trim();
        const suffixChunk = cashBody.slice(startIdx + m[0].length, nextStartIdx).trim();

        const refNo = m[1];
        const isoDate = parseSnbDate(m[2]);
        const currency: CurrencyCode = m[3] === 'USD' ? 'USD' : 'SAR';
        const debit = round2(parseNum(m[4]));
        const credit = round2(parseNum(m[5]));
        if (!isoDate) continue;

        // Classify cash event by inspecting prefix (type) and suffix (description)
        const typeLookback = prefixChunk.slice(-45);
        const descLookahead = suffixChunk.slice(0, 45);

        if (
          credit > 0 &&
          (/Cash\s*Dividends?/i.test(typeLookback) || /Cash\s*Dividends?/i.test(descLookahead))
        ) {
          cashTransactions.push({
            cashAccountId: activeCashAccountId,
            linkedPortfolioId,
            refNo,
            date: isoDate,
            type: 'dividend',
            currency,
            amount: credit,
            amountSar: round2(toSar(credit, currency)),
            description: 'توزيعات أرباح نقدية (الأهلي المالية)',
          });
        } else if (
          credit > 0 &&
          /(?:Cash\s*Deposit|Fund\s*Transfer|Transfer\s*In|Inward|Credit\s*Transfer|Deposit)/i.test(
            `${typeLookback} ${descLookahead}`
          ) &&
          !/Dividend|SECURITIES\s*SALE/i.test(`${typeLookback} ${descLookahead}`)
        ) {
          cashTransactions.push({
            cashAccountId: activeCashAccountId,
            linkedPortfolioId,
            refNo,
            date: isoDate,
            type: 'deposit',
            currency,
            amount: credit,
            amountSar: round2(toSar(credit, currency)),
            description: 'إيداع نقدي إلى المحفظة',
          });
        } else if (
          debit > 0 &&
          /(?:Cash\s*Withdrawal|Transfer\s*Out|Outward|Withdrawal)/i.test(
            `${typeLookback} ${descLookahead}`
          ) &&
          !/SECURITIES\s*PURCHASE|VAT|COMMISSION/i.test(`${typeLookback} ${descLookahead}`)
        ) {
          cashTransactions.push({
            cashAccountId: activeCashAccountId,
            linkedPortfolioId,
            refNo,
            date: isoDate,
            type: 'withdrawal',
            currency,
            amount: debit,
            amountSar: round2(toSar(debit, currency)),
            description: 'سحب نقدي من المحفظة',
          });
        }
      }
    }

    // 4b. Portfolio Securities Trades table section
    const tradeHeaderIdx = page.search(/Trade\s*Date\s+Settl\.\s*Date/i);
    if (tradeHeaderIdx !== -1) {
      const afterHeader = page.slice(tradeHeaderIdx);
      const glIdx = afterHeader.search(/Realized\s*G\/L/i);
      if (glIdx !== -1) {
        const tradeBody = afterHeader.slice(glIdx + 12);
        tradeRowRegex.lastIndex = 0;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tradeRowRegex.exec(tradeBody)) !== null) {
          const tradeDate = parseSnbDate(tMatch[1]);
          const settlDate = parseSnbDate(tMatch[2]) ?? tradeDate;
          const rawDesc = tMatch[3].trim();
          const rawSym = tMatch[4] || tMatch[5];
          const marketCode = tMatch[6];
          const rawAction = tMatch[7].replace(/\s+/g, '').toUpperCase();
          const refNo = tMatch[8];
          const shares = round4(parseNum(tMatch[9]));
          const currency: CurrencyCode = tMatch[10] === 'USD' ? 'USD' : 'SAR';
          const pricePerShare = parseNum(tMatch[11]);
          const commission = round2(parseNum(tMatch[12]));
          const vat = round2(parseNum(tMatch[13]));
          const principalAmount = round2(parseNum(tMatch[15]));
          const realizedGL = tMatch[16] !== undefined ? round2(parseNum(tMatch[16])) : undefined;

          if (!tradeDate || !rawSym || shares <= 0) continue;

          const { symbol, market } = normalizeSnbSymbol(rawSym, marketCode);
          const info = cleanCompanyName(rawDesc, symbol);
          const isSell = rawAction.includes('SALE') || rawAction.includes('SELL');
          const cashAmount = isSell
            ? round2(Math.max(0, principalAmount - commission - vat))
            : round2(principalAmount + commission + vat);

          trades.push({
            portfolioId: activeTradePortfolioId,
            tradeDate,
            settlDate: settlDate ?? tradeDate,
            symbol,
            rawDescription: rawDesc,
            name: info.name,
            sector: info.sector,
            market,
            currency,
            type: isSell ? 'sell' : 'buy',
            refNo,
            shares,
            pricePerShare,
            commission,
            vat,
            principalAmount,
            totalAmountSar: round2(toSar(cashAmount, currency)),
            realizedGainLoss: realizedGL,
          });
        }
      }
    }
  }

  const fingerprint =
    invoiceNumber ||
    `${startDate}_${endDate}_${holdings.length}_${trades.length}_${cashTransactions.length}_${round2(
      holdings.reduce((s, h) => s + h.amountInvested, 0)
    )}`;

  return {
    fileName,
    invoiceNumber,
    startDate,
    endDate,
    periodLabel,
    fingerprint,
    holdings,
    cashTransactions,
    trades,
  };
}

/**
 * Merges one or more SNB Capital monthly statements:
 * 1. Automatically deduplicates identical PDF files (by invoice number / period fingerprint)
 *    and deduplicates individual transactions by reference number.
 * 2. Takes the latest statement's Holdings Snapshot and subtracts net trades covered in the
 *    uploaded months to reconstruct exact Opening Balances prior to the earliest period.
 * 3. Emits opening balances dated 1 day before the earliest period, followed chronologically
 *    by all dividends, deposits, withdrawals, buys, and sells across all uploaded months.
 */
export function mergeMultiMonthSnbStatements(
  parsedList: ParsedSnbStatement[]
): MergedSnbImportResult {
  const uniqueMap = new Map<string, ParsedSnbStatement>();
  let duplicateFilesSkipped = 0;

  for (const stmt of parsedList) {
    if (uniqueMap.has(stmt.fingerprint)) {
      duplicateFilesSkipped++;
      continue;
    }
    uniqueMap.set(stmt.fingerprint, stmt);
  }

  // Sort unique statements chronologically by startDate
  const uniqueStatements = Array.from(uniqueMap.values()).sort((a, b) =>
    a.startDate.localeCompare(b.startDate)
  );

  if (uniqueStatements.length === 0) {
    return {
      brokerName: 'الأهلي المالية (SNB Capital)',
      statementKind: 'transaction_history',
      summaryNote: 'لم يتم العثور على بيانات صالحة في الكشوفات المرفوعة.',
      periodsCovered: [],
      duplicateFilesSkipped,
      uniqueStatementsCount: 0,
      holdingsCount: 0,
      events: [],
    };
  }

  const earliest = uniqueStatements[0];
  const latest = uniqueStatements[uniqueStatements.length - 1];
  const openingDate = addDaysIso(earliest.startDate, -1);

  // Deduplicate trades & cash transactions by reference number across months
  const seenTradeRefs = new Set<string>();
  const allTrades: SnbTradeRow[] = [];
  const seenCashRefs = new Set<string>();
  const allCashTx: SnbCashTransactionRow[] = [];

  // Map single-holding portfolios from latest snapshot for clean dividend attribution
  const latestHoldingsByPortfolio = new Map<string, SnbHoldingRow[]>();
  for (const h of latest.holdings) {
    const arr = latestHoldingsByPortfolio.get(h.portfolioId) ?? [];
    arr.push(h);
    latestHoldingsByPortfolio.set(h.portfolioId, arr);
  }

  for (const stmt of uniqueStatements) {
    for (const tr of stmt.trades) {
      const key = `${tr.refNo}_${tr.symbol}_${tr.tradeDate}`;
      if (!seenTradeRefs.has(key)) {
        seenTradeRefs.add(key);
        allTrades.push(tr);
      }
    }
    for (const cx of stmt.cashTransactions) {
      const key = `${cx.refNo}_${cx.date}_${cx.type}`;
      if (!seenCashRefs.has(key)) {
        seenCashRefs.add(key);
        allCashTx.push(cx);
      }
    }
  }

  // Aggregate latest holdings by symbol (in case a user holds the same symbol in 2 sub-portfolios)
  const latestBySymbol = new Map<
    string,
    {
      symbol: string;
      name: string;
      sector: string;
      market: MarketType;
      currency: CurrencyCode;
      totalQty: number;
      amountInvestedSar: number;
      marketPrice: number;
    }
  >();

  for (const h of latest.holdings) {
    const existing = latestBySymbol.get(h.symbol);
    const investedSar = round2(toSar(h.amountInvested, h.currency));
    if (existing) {
      existing.totalQty = round4(existing.totalQty + h.totalQty);
      existing.amountInvestedSar = round2(existing.amountInvestedSar + investedSar);
      existing.marketPrice = h.marketPrice || existing.marketPrice;
    } else {
      latestBySymbol.set(h.symbol, {
        symbol: h.symbol,
        name: h.name,
        sector: h.sector,
        market: h.market,
        currency: h.currency,
        totalQty: h.totalQty,
        amountInvestedSar: investedSar,
        marketPrice: h.marketPrice,
      });
    }
  }

  // Track net period share & cost changes per symbol to back-calculate Opening Balances accurately
  const periodDeltaBySymbol = new Map<
    string,
    { netBoughtShares: number; boughtCostSar: number; soldShares: number }
  >();
  for (const tr of allTrades) {
    const d = periodDeltaBySymbol.get(tr.symbol) ?? {
      netBoughtShares: 0,
      boughtCostSar: 0,
      soldShares: 0,
    };
    if (tr.type === 'buy') {
      d.netBoughtShares = round4(d.netBoughtShares + tr.shares);
      d.boughtCostSar = round2(d.boughtCostSar + tr.totalAmountSar);
    } else {
      d.soldShares = round4(d.soldShares + tr.shares);
    }
    periodDeltaBySymbol.set(tr.symbol, d);
  }

  const events: RawStatementEvent[] = [];

  // 1. Emit Opening Balances (dated 1 day before earliest statement period)
  let openingIdx = 1;
  for (const h of latestBySymbol.values()) {
    const delta = periodDeltaBySymbol.get(h.symbol);
    const netChange = delta ? round4(delta.netBoughtShares - delta.soldShares) : 0;
    const openingShares = round4(Math.max(0, h.totalQty - netChange));

    if (openingShares <= 0.0001) continue;

    // Back-calculate opening cost basis so openingCost + periodBuyCost reconciles with SNB Amount Invested
    const periodBuyCost = delta?.boughtCostSar ?? 0;
    let openingCostSar = round2(Math.max(0, h.amountInvestedSar - periodBuyCost));
    if (openingCostSar <= 0 && h.totalQty > 0) {
      openingCostSar = round2((h.amountInvestedSar / h.totalQty) * openingShares);
    }
    const openingAvgPriceNative =
      openingShares > 0
        ? round2(openingCostSar / openingShares / (h.currency === 'USD' ? 3.75 : 1))
        : h.marketPrice;

    events.push({
      id: `snb-open-${openingIdx++}-${h.symbol}`,
      date: openingDate,
      type: 'buy',
      symbol: h.symbol,
      name: h.name,
      sector: h.sector,
      market: h.market,
      currency: h.currency,
      shares: openingShares,
      pricePerShare: openingAvgPriceNative,
      currentMarketPrice: h.marketPrice,
      totalAmountSar: openingCostSar,
      isOpeningBalance: true,
      note: `رصيد افتتاحي سابق لفترة كشف الأهلي المالية (قبل ${earliest.startDate})`,
    });
  }

  // 2. Emit Cash Dividends / Deposits / Withdrawals across all uploaded periods
  let cashIdx = 1;
  for (const cx of allCashTx) {
    let dividendSymbol: string | undefined;
    let dividendName: string | undefined;

    if (cx.type === 'dividend') {
      const linkedHoldings = cx.linkedPortfolioId
        ? latestHoldingsByPortfolio.get(cx.linkedPortfolioId)
        : undefined;
      if (linkedHoldings && linkedHoldings.length === 1) {
        dividendSymbol = linkedHoldings[0].symbol;
        dividendName = linkedHoldings[0].name;
      } else {
        dividendSymbol = PORTFOLIO_DIVIDEND_SYMBOL;
        dividendName = 'توزيعات أرباح المحفظة (الأهلي المالية)';
      }
    }

    events.push({
      id: `snb-cash-${cashIdx++}-${cx.refNo}`,
      date: cx.date,
      type: cx.type,
      symbol: dividendSymbol,
      name: dividendName,
      market: cx.currency === 'USD' ? 'US' : 'TADAWUL',
      currency: cx.currency,
      totalAmountSar: cx.amountSar,
      note: `${cx.description} · مرجع ${cx.refNo}`,
    });
  }

  // 3. Emit Executed Securities Buys & Sells across all uploaded periods
  let tradeIdx = 1;
  for (const tr of allTrades) {
    const latestAsset = latestBySymbol.get(tr.symbol);
    events.push({
      id: `snb-trade-${tradeIdx++}-${tr.refNo}`,
      date: tr.tradeDate,
      type: tr.type,
      symbol: tr.symbol,
      name: tr.name,
      sector: tr.sector,
      market: tr.market,
      currency: tr.currency,
      shares: tr.shares,
      pricePerShare: tr.pricePerShare,
      currentMarketPrice: latestAsset?.marketPrice ?? tr.pricePerShare,
      totalAmountSar: tr.totalAmountSar,
      note:
        tr.commission + tr.vat > 0
          ? `عملية ${tr.type === 'buy' ? 'شراء' : 'بيع'} الأهلي المالية (مرجع ${tr.refNo} · شاملة العمولة والضريبة)`
          : `عملية ${tr.type === 'buy' ? 'شراء' : 'بيع'} الأهلي المالية (مرجع ${tr.refNo})`,
    });
  }

  const periodsCovered = uniqueStatements.map((s) => s.periodLabel);
  const dupNote =
    duplicateFilesSkipped > 0
      ? ` (تم تجاهل ${duplicateFilesSkipped} ملفات مكررة لنفس الفترة تلقائياً)`
      : '';

  const totalDividendsCount = allCashTx.filter((c) => c.type === 'dividend').length;
  const summaryNote = `تمت قراءة كشف الأهلي المالية (${periodsCovered.join('، ')}) بدقة: ${latestBySymbol.size} شركة مملوكة، ${totalDividendsCount} إيداعات توزيعات أرباح، و${allTrades.length} عمليات تداول${dupNote}.`;

  return {
    brokerName: 'الأهلي المالية (SNB Capital)',
    statementKind: allTrades.length > 0 || allCashTx.length > 0 ? 'transaction_history' : 'holdings_snapshot',
    summaryNote,
    periodsCovered,
    duplicateFilesSkipped,
    uniqueStatementsCount: uniqueStatements.length,
    holdingsCount: latestBySymbol.size,
    events,
  };
}
