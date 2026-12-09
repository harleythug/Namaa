import type {
  CurrencyCode,
  DividendAnnouncement,
  FetchedDividendAnnouncement,
  PortfolioTransaction,
  StockAsset,
} from '../types/portfolio';
import {
  canonicalSymbolKey,
  formatShares,
  normalizeArabicDigits,
  round2,
  round4,
  stripTadawulSuffix,
  toSar,
} from './portfolioMath';

export const PROFIT_WITHDRAWAL_SYMBOL = 'PROFIT-WITHDRAWAL';
export const WALLET_DEPOSIT_SYMBOL = 'WALLET-DEPOSIT';
export const ANNOUNCED_DIVIDEND_PREFIX = 'ANNOUNCED:';

/**
 * Parses a numeric input that may contain Arabic-Indic digits (٠-٩) or Arabic/European decimal separators.
 */
export function parseArabicNumber(raw: string | number): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  const normalized = normalizeArabicDigits(String(raw ?? ''))
    .trim()
    .replace(/٫/g, '.')
    .replace(/,/g, '.')
    .replace(/[^\d.-]/g, '');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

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
 * Canonical deduplication key for an announced or detected dividend event (`SYMBOL|YYYY-MM-DD|RATE_BASIS`).
 */
export function buildAnnouncementDedupeKey(
  symbol: string,
  eligibilityDate: string,
  dividendPerShare: number
): string {
  const safeSym = canonicalSymbolKey(symbol) || 'STK';
  const safeDate = String(eligibilityDate ?? '').trim().slice(0, 10);
  const rateBasis = Math.round(Math.max(0, dividendPerShare) * 10000);
  return `${safeSym}|${safeDate}|${rateBasis}`;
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

function daysBetweenIso(isoA: string, isoB: string): number {
  const msA = Date.parse(`${isoA.slice(0, 10)}T00:00:00Z`);
  const msB = Date.parse(`${isoB.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(msA) || !Number.isFinite(msB)) return Number.POSITIVE_INFINITY;
  return Math.abs(Math.round((msA - msB) / 86400000));
}

export interface MergeLiveAnnouncementsResult {
  /** Official upcoming or due-today announcements not yet tracked, credited, or dismissed. */
  newUpcomingToTrack: DividendAnnouncement[];
  /** Official recent past distributions (< todayIso, within 120d) not yet credited in the ledger. */
  unrecordedRecentDividends: FetchedDividendAnnouncement[];
}

/**
 * Reconciles live fetched market dividend announcements against the user's current holdings,
 * tracked announcements, existing dividend transactions, and dismissed keys.
 *
 * - Upcoming & due-today announcements (`eligibilityDate >= todayIso`) are returned in `newUpcomingToTrack`
 *   so they calculate immediately in the Profits box and auto-credit on `يوم الاستحقاق`.
 * - Recent past distributions (`eligibilityDate < todayIso`) are returned in `unrecordedRecentDividends`
 *   only when the investor currently holds shares and has no recorded dividend for that symbol within ±25 days.
 */
export function mergeLiveFetchedAnnouncements(params: {
  fetched: FetchedDividendAnnouncement[];
  existingAnnouncements: DividendAnnouncement[];
  transactions: PortfolioTransaction[];
  assets: StockAsset[];
  dismissedKeys?: Set<string>;
  todayIso: string;
}): MergeLiveAnnouncementsResult {
  const { fetched, existingAnnouncements, transactions, assets, dismissedKeys, todayIso } = params;
  const dismissed = dismissedKeys ?? new Set<string>();

  const existingAnnKeys = new Set(
    existingAnnouncements.map((a) =>
      buildAnnouncementDedupeKey(a.symbol, a.eligibilityDate, a.dividendPerShare)
    )
  );
  const existingAnnSymDate = new Set(
    existingAnnouncements.map(
      (a) => `${canonicalSymbolKey(a.symbol)}|${a.eligibilityDate.slice(0, 10)}`
    )
  );
  const existingTxIds = new Set(transactions.map((tx) => tx.id));
  const dividendTxsBySymbol = new Map<string, PortfolioTransaction[]>();
  for (const tx of transactions) {
    if (tx.type !== 'dividend') continue;
    const key = canonicalSymbolKey(tx.symbol);
    const list = dividendTxsBySymbol.get(key) ?? [];
    list.push(tx);
    dividendTxsBySymbol.set(key, list);
  }

  const newUpcomingToTrack: DividendAnnouncement[] = [];
  const unrecordedRecentDividends: FetchedDividendAnnouncement[] = [];
  const seenInBatch = new Set<string>();

  for (const item of fetched) {
    const symKey = canonicalSymbolKey(item.symbol);
    const eligDate = String(item.eligibilityDate ?? '').trim().slice(0, 10);
    const perShare = Math.max(0, Number(item.dividendPerShare) || 0);
    if (!symKey || !/^\d{4}-\d{2}-\d{2}$/.test(eligDate) || perShare <= 0) continue;

    const dedupeKey = buildAnnouncementDedupeKey(symKey, eligDate, perShare);
    const symDateKey = `${symKey}|${eligDate}`;
    if (seenInBatch.has(symDateKey) || dismissed.has(dedupeKey) || dismissed.has(symDateKey)) {
      continue;
    }
    seenInBatch.add(symDateKey);

    const calc = calculateAnnouncementPayoutSar(
      {
        symbol: item.symbol,
        dividendPerShare: perShare,
        currency: item.currency,
        eligibilityDate: eligDate,
      },
      transactions,
      assets
    );
    if (calc.eligibleShares <= 0 || calc.payoutSar <= 0) continue;

    const autoTxId = buildAutoDividendTxId(calc.resolvedSymbol, eligDate, perShare);
    if (existingTxIds.has(autoTxId)) continue;

    const existingDivs = dividendTxsBySymbol.get(symKey) ?? [];
    const hasNearbyRecordedDividend = existingDivs.some(
      (tx) => daysBetweenIso(tx.date, eligDate) <= 25
    );
    if (hasNearbyRecordedDividend) continue;

    if (eligDate >= todayIso) {
      if (existingAnnKeys.has(dedupeKey) || existingAnnSymDate.has(symDateKey)) {
        continue;
      }
      const safeDate = eligDate.replace(/[^0-9]/g, '').slice(0, 8);
      const rateBasis = Math.round(perShare * 10000);
      newUpcomingToTrack.push({
        id: `ann_live_${symKey}_${safeDate}_${rateBasis}`,
        symbol: calc.resolvedSymbol,
        dividendPerShare: perShare,
        currency: calc.currency,
        eligibilityDate: eligDate,
        paymentDate: item.paymentDate,
        note: item.note || `إعلان توزيع أرباح رسمي (${item.sourceName ?? 'تداول'})`,
        createdAt: new Date().toISOString(),
      });
    } else if (daysBetweenIso(todayIso, eligDate) <= 120) {
      unrecordedRecentDividends.push({
        ...item,
        symbol: calc.resolvedSymbol,
        currency: calc.currency,
        eligibilityDate: eligDate,
        status: 'recent',
      });
    }
  }

  newUpcomingToTrack.sort((a, b) => a.eligibilityDate.localeCompare(b.eligibilityDate));
  unrecordedRecentDividends.sort((a, b) => b.eligibilityDate.localeCompare(a.eligibilityDate));

  return { newUpcomingToTrack, unrecordedRecentDividends };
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
