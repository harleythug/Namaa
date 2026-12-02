import type {
  CurrencyCode,
  DividendAnnouncement,
  PortfolioTransaction,
  StockAsset,
} from '../types/portfolio';
import {
  canonicalSymbolKey,
  formatShares,
  round2,
  round4,
  stripTadawulSuffix,
  toSar,
} from './portfolioMath';

export const PROFIT_WITHDRAWAL_SYMBOL = 'PROFIT-WITHDRAWAL';
export const ANNOUNCED_DIVIDEND_PREFIX = 'ANNOUNCED:';

/**
 * Returns today's date in the user's local timezone formatted as YYYY-MM-DD.
 */
export function getLocalTodayIso(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Deterministic Firestore-safe ID for an auto-credited dividend on its eligibility date.
 * Guarantees idempotency across reloads and multiple devices (laptop + phone).
 */
export function buildAutoDividendTxId(
  symbol: string,
  eligibilityDate: string,
  dividendPerShare: number
): string {
  const safeSym = stripTadawulSuffix(symbol).replace(/[^A-Z0-9]/gi, '') || 'STK';
  const safeDate = eligibilityDate.replace(/[^0-9]/g, '').slice(0, 8) || '00000000';
  const rateBasis = Math.round(Math.max(0, dividendPerShare) * 10000);
  return `div_auto_${safeSym}_${safeDate}_${rateBasis}`;
}

/**
 * Computes how many shares of a given symbol the investor owned on or before `asOfDate`
 * (replaying buys, sells, bonus shares, and splits chronologically).
 */
export function calculateEligibleSharesAsOf(
  transactions: PortfolioTransaction[],
  symbol: string,
  asOfDate?: string
): number {
  const targetKey = canonicalSymbolKey(symbol);
  if (!targetKey) return 0;

  const ordered = [...transactions].sort((a, b) => a.date.localeCompare(b.date));
  let shares = 0;

  for (const tx of ordered) {
    if (canonicalSymbolKey(tx.symbol) !== targetKey) continue;
    if (asOfDate && tx.date > asOfDate) continue;

    if (tx.type === 'buy') {
      shares = round4(shares + Math.max(0, tx.shares ?? 0));
    } else if (tx.type === 'bonus') {
      shares = round4(shares + Math.max(0, tx.shares ?? 0));
    } else if (tx.type === 'sell') {
      shares = round4(Math.max(0, shares - Math.max(0, tx.shares ?? 0)));
    } else if (tx.type === 'split') {
      const factor = tx.splitFactor ?? 0;
      if (Number.isFinite(factor) && factor > 0 && shares > 0) {
        shares = round4(shares * factor);
      }
    }
  }

  return Math.max(0, shares);
}

export interface CalculatedAnnouncementPayout {
  eligibleShares: number;
  payoutSar: number;
  currency: CurrencyCode;
  resolvedSymbol: string;
}

/**
 * Calculates the expected dividend payout in SAR for an announced distribution.
 * Uses shares owned on or before `eligibilityDate` (falling back to current shares if the user
 * entered an eligibility date earlier than their recorded buy date while still holding the stock).
 */
export function calculateAnnouncementPayoutSar(
  announcement: Pick<DividendAnnouncement, 'symbol' | 'dividendPerShare' | 'currency' | 'eligibilityDate'>,
  transactions: PortfolioTransaction[],
  assets: StockAsset[]
): CalculatedAnnouncementPayout {
  const targetKey = canonicalSymbolKey(announcement.symbol);
  const matchedAsset = assets.find((a) => canonicalSymbolKey(a.symbol) === targetKey);
  const resolvedSymbol = matchedAsset?.symbol ?? stripTadawulSuffix(announcement.symbol);
  const currency: CurrencyCode = matchedAsset?.currency ?? announcement.currency ?? 'SAR';

  let eligibleShares = calculateEligibleSharesAsOf(
    transactions,
    resolvedSymbol,
    announcement.eligibilityDate
  );

  // If user holds shares now and manually logged a retroactive eligibility date earlier than their buy log
  if (eligibleShares <= 0) {
    const currentShares = calculateEligibleSharesAsOf(transactions, resolvedSymbol);
    if (currentShares > 0) {
      eligibleShares = currentShares;
    }
  }

  const perShare = Math.max(0, Number(announcement.dividendPerShare) || 0);
  const payoutSar = round2(toSar(eligibleShares * perShare, currency));

  return {
    eligibleShares,
    payoutSar,
    currency,
    resolvedSymbol,
  };
}

export interface ReconcileAnnouncementsResult {
  remainingAnnouncements: DividendAnnouncement[];
  addedTransactions: PortfolioTransaction[];
  changed: boolean;
}

/**
 * Automatically converts any announced dividend whose eligibility date (`يوم الاستحقاق`)
 * is today or earlier (`eligibilityDate <= todayIso`) into a real credited `dividend`
 * transaction in the portfolio ledger, with deterministic ID deduplication.
 */
export function reconcileDueDividendAnnouncements(params: {
  announcements: DividendAnnouncement[];
  transactions: PortfolioTransaction[];
  assets: StockAsset[];
  todayIso: string;
}): ReconcileAnnouncementsResult {
  const { announcements, transactions, assets, todayIso } = params;
  if (announcements.length === 0) {
    return { remainingAnnouncements: [], addedTransactions: [], changed: false };
  }

  const existingTxIds = new Set(transactions.map((tx) => tx.id));
  const remainingAnnouncements: DividendAnnouncement[] = [];
  const addedTransactions: PortfolioTransaction[] = [];
  let changed = false;

  for (const ann of announcements) {
    if (!ann.eligibilityDate || ann.eligibilityDate > todayIso) {
      remainingAnnouncements.push(ann);
      continue;
    }

    // Eligibility date has arrived (`todayIso >= eligibilityDate`) — settle automatically!
    changed = true;
    const calc = calculateAnnouncementPayoutSar(ann, transactions, assets);
    if (calc.payoutSar <= 0) {
      continue;
    }

    const txId = buildAutoDividendTxId(
      calc.resolvedSymbol,
      ann.eligibilityDate,
      ann.dividendPerShare
    );

    if (existingTxIds.has(txId)) {
      continue;
    }

    existingTxIds.add(txId);
    const unitLabel = calc.currency === 'USD' ? '$' : 'ر.س';
    const baseNote =
      ann.note?.trim() ||
      `توزيع أرباح تلقائي يوم الاستحقاق (${ann.dividendPerShare} ${unitLabel} × ${formatShares(calc.eligibleShares)} سهم)`;

    addedTransactions.push({
      id: txId,
      date: ann.eligibilityDate,
      type: 'dividend',
      symbol: calc.resolvedSymbol,
      shares: calc.eligibleShares,
      pricePerShare: ann.dividendPerShare,
      totalAmountSar: calc.payoutSar,
      note: baseNote,
    });
  }

  return {
    remainingAnnouncements,
    addedTransactions,
    changed,
  };
}

const NOTE_META_DELIMITER = ' ||META:';

/**
 * Encodes a pending DividendAnnouncement into a Firestore-rules-compatible transaction shape
 * (`type: 'dividend'`, `symbol: 'ANNOUNCED:<CODE>'`) so it syncs seamlessly on standalone Firebase
 * projects without requiring manual Firestore security rule redeployment.
 */
export function encodeAnnouncementAsTxRecord(
  announcement: DividendAnnouncement,
  transactions: PortfolioTransaction[],
  assets: StockAsset[]
): PortfolioTransaction {
  const calc = calculateAnnouncementPayoutSar(announcement, transactions, assets);
  const cleanSym = stripTadawulSuffix(announcement.symbol).slice(0, 20);
  const metaParts: string[] = [`cur=${announcement.currency}`];
  if (announcement.paymentDate) metaParts.push(`pay=${announcement.paymentDate}`);
  if (announcement.createdAt) metaParts.push(`at=${announcement.createdAt.slice(0, 24)}`);
  const metaSuffix = `${NOTE_META_DELIMITER}${metaParts.join(';')}`;
  const cleanUserNote = (announcement.note ?? '').replace(NOTE_META_DELIMITER, '').trim();
  const maxNoteLen = Math.max(0, 390 - metaSuffix.length);
  const packedNote = `${cleanUserNote.slice(0, maxNoteLen)}${metaSuffix}`;

  return {
    id: announcement.id,
    date: announcement.eligibilityDate,
    type: 'dividend',
    symbol: `${ANNOUNCED_DIVIDEND_PREFIX}${cleanSym}`,
    shares: calc.eligibleShares,
    pricePerShare: Math.max(0, announcement.dividendPerShare),
    totalAmountSar: calc.payoutSar,
    note: packedNote,
  };
}

/**
 * Decodes a Firestore `ANNOUNCED:<CODE>` transaction document back into a DividendAnnouncement.
 * Returns null if the document is a regular portfolio transaction.
 */
export function decodeAnnouncementFromTxDoc(
  docId: string,
  data: Record<string, unknown>
): DividendAnnouncement | null {
  const rawSymbol = String(data.symbol ?? '');
  if (!rawSymbol.startsWith(ANNOUNCED_DIVIDEND_PREFIX)) {
    return null;
  }

  const symbol = stripTadawulSuffix(rawSymbol.slice(ANNOUNCED_DIVIDEND_PREFIX.length));
  const eligibilityDate = String(data.date ?? '').slice(0, 10);
  const dividendPerShare =
    typeof data.pricePerShare === 'number' && Number.isFinite(data.pricePerShare)
      ? Math.max(0, data.pricePerShare)
      : 0;

  let currency: CurrencyCode = /^\d{4}$/.test(symbol) ? 'SAR' : 'USD';
  let paymentDate: string | undefined;
  let createdAt = eligibilityDate || getLocalTodayIso();
  let note = typeof data.note === 'string' ? data.note : undefined;

  if (note && note.includes(NOTE_META_DELIMITER)) {
    const [visibleNote, rawMeta] = note.split(NOTE_META_DELIMITER);
    note = visibleNote.trim() || undefined;
    for (const part of (rawMeta ?? '').split(';')) {
      const [k, v] = part.split('=');
      if (k === 'cur' && (v === 'SAR' || v === 'USD')) currency = v;
      if (k === 'pay' && v) paymentDate = v;
      if (k === 'at' && v) createdAt = v;
    }
  }

  return {
    id: docId,
    symbol,
    dividendPerShare,
    currency,
    eligibilityDate,
    paymentDate,
    note,
    createdAt,
  };
}
