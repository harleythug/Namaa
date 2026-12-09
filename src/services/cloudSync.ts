import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type Query,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from '../utils/firestoreError';
import type { PortfolioState } from '../data/seedPortfolio';
import {
  DEFAULT_ZAKAT_SETTINGS,
  type DividendAnnouncement,
  type PortfolioTransaction,
  type StockAsset,
  type WatchlistItem,
  type ZakatSettings,
} from '../types/portfolio';
import {
  decodeAnnouncementFromTxDoc,
  encodeAnnouncementAsTxRecord,
  PROFIT_WITHDRAWAL_SYMBOL,
  WALLET_DEPOSIT_SYMBOL,
} from '../utils/dividendAnnouncements';

export interface CloudPortfolioPayload {
  portfolio: PortfolioState;
  zakatSettings: ZakatSettings;
  monthlyDividendGoalSar: number;
  watchlist: WatchlistItem[];
  dividendAnnouncements?: DividendAnnouncement[];
  updatedAtMs?: number | null;
}

export interface CloudPortfolioMetaSnapshot {
  exists: boolean;
  updatedAtMs: number | null;
}

function extractTimestampMs(raw: unknown): number | null {
  if (raw && typeof raw === 'object' && typeof (raw as { toMillis?: unknown }).toMillis === 'function') {
    const ms = (raw as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function isOfflineFirestoreError(err: unknown): boolean {
  const code = (err as { code?: string })?.code ?? '';
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('network')
  );
}

async function readDocSmart(ref: DocumentReference, fromServer: boolean) {
  if (!fromServer) {
    return getDoc(ref);
  }
  try {
    return await getDocFromServer(ref);
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      return getDoc(ref);
    }
    throw err;
  }
}

async function readQuerySmart(q: Query, fromServer: boolean) {
  if (!fromServer) {
    return getDocs(q);
  }
  try {
    return await getDocsFromServer(q);
  } catch (err) {
    if (isOfflineFirestoreError(err)) {
      return getDocs(q);
    }
    throw err;
  }
}

/**
 * Sanitizes any symbol or transaction ID so it strictly satisfies
 * Firestore security rule `isValidId`: `^[a-zA-Z0-9_-]+$` (max 128 chars).
 */
export function toSafeFirestoreId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!cleaned) return `doc_${Date.now()}`;
  return cleaned.slice(0, 120);
}

function buildAssetPayload(
  uid: string,
  asset: StockAsset,
  includeCreatedAt: boolean
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    ownerId: uid,
    symbol: asset.symbol.trim().toUpperCase().slice(0, 32),
    name: (asset.name || asset.symbol).trim().slice(0, 160),
    sector: (asset.sector || 'عام').trim().slice(0, 80),
    market: asset.market === 'US' ? 'US' : 'TADAWUL',
    currency: asset.currency === 'USD' ? 'USD' : 'SAR',
    currentPrice: Number.isFinite(asset.currentPrice) && asset.currentPrice >= 0 ? asset.currentPrice : 0,
    changePercent: Number.isFinite(asset.changePercent) ? asset.changePercent : 0,
    dividendYieldPercent:
      Number.isFinite(asset.dividendYieldPercent) && asset.dividendYieldPercent >= 0
        ? Math.min(100, asset.dividendYieldPercent)
        : 0,
    updatedAt: serverTimestamp(),
  };

  if (includeCreatedAt) {
    payload.createdAt = serverTimestamp();
  }
  if (asset.zakatStatus) {
    payload.zakatStatus = asset.zakatStatus;
  }
  if (asset.zakatNote) {
    payload.zakatNote = asset.zakatNote.slice(0, 400);
  }
  if (typeof asset.purificationRatioPercent === 'number' && Number.isFinite(asset.purificationRatioPercent)) {
    payload.purificationRatioPercent = Math.min(100, Math.max(0, asset.purificationRatioPercent));
  }
  if (Array.isArray(asset.dividendMonths)) {
    payload.dividendMonths = Array.from(
      new Set(
        asset.dividendMonths
          .map((m) => Math.trunc(m))
          .filter((m) => m >= 1 && m <= 12)
      )
    ).slice(0, 12);
  }
  if (asset.priceSource) {
    payload.priceSource = asset.priceSource.slice(0, 160);
  }
  if (asset.lastUpdatedAt) {
    payload.lastUpdatedAt = asset.lastUpdatedAt.slice(0, 64);
  }

  return payload;
}

function buildTransactionPayload(
  uid: string,
  tx: PortfolioTransaction,
  includeCreatedAt: boolean
): Record<string, unknown> {
  const isWithdrawal = tx.type === 'withdrawal';
  const isDeposit = tx.type === 'deposit';
  const allowedTypes = new Set(['buy', 'dividend', 'sell', 'bonus', 'split']);
  const wireType =
    isWithdrawal || isDeposit ? 'dividend' : allowedTypes.has(tx.type) ? tx.type : 'buy';
  const wireSymbol = isWithdrawal
    ? PROFIT_WITHDRAWAL_SYMBOL
    : isDeposit
    ? WALLET_DEPOSIT_SYMBOL
    : tx.symbol.trim().toUpperCase().slice(0, 32);
  const safeTotal =
    Number.isFinite(tx.totalAmountSar) && tx.totalAmountSar >= 0 ? tx.totalAmountSar : 0;

  const payload: Record<string, unknown> = {
    ownerId: uid,
    date: (tx.date || new Date().toISOString().slice(0, 10)).slice(0, 20),
    type: wireType,
    symbol: wireSymbol,
    totalAmountSar: safeTotal,
    updatedAt: serverTimestamp(),
  };

  if (includeCreatedAt) {
    payload.createdAt = serverTimestamp();
  }
  if (typeof tx.shares === 'number' && Number.isFinite(tx.shares) && tx.shares >= 0) {
    payload.shares = tx.shares;
  }
  if (typeof tx.pricePerShare === 'number' && Number.isFinite(tx.pricePerShare) && tx.pricePerShare >= 0) {
    payload.pricePerShare = tx.pricePerShare;
  }
  if (typeof tx.splitFactor === 'number' && Number.isFinite(tx.splitFactor) && tx.splitFactor > 0) {
    payload.splitFactor = Math.min(1000, tx.splitFactor);
  }
  if (isWithdrawal) {
    payload.fundingSource = 'profits';
    payload.profitFundedAmountSar = safeTotal;
  } else if (isDeposit) {
    payload.fundingSource = 'capital';
    payload.capitalFundedAmountSar = safeTotal;
  } else {
    if (tx.fundingSource === 'capital' || tx.fundingSource === 'profits' || tx.fundingSource === 'mixed') {
      payload.fundingSource = tx.fundingSource;
    }
    if (typeof tx.profitFundedAmountSar === 'number' && Number.isFinite(tx.profitFundedAmountSar) && tx.profitFundedAmountSar >= 0) {
      payload.profitFundedAmountSar = tx.profitFundedAmountSar;
    }
    if (typeof tx.capitalFundedAmountSar === 'number' && Number.isFinite(tx.capitalFundedAmountSar) && tx.capitalFundedAmountSar >= 0) {
      payload.capitalFundedAmountSar = tx.capitalFundedAmountSar;
    }
  }
  if (tx.note) {
    payload.note = tx.note.slice(0, 400);
  }

  return payload;
}

function buildWatchlistPayload(
  uid: string,
  item: WatchlistItem,
  includeCreatedAt: boolean
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    ownerId: uid,
    symbol: item.symbol.trim().toUpperCase().slice(0, 32),
    name: (item.name || item.symbol).trim().slice(0, 160),
    sector: (item.sector || 'عام').trim().slice(0, 80),
    market: item.market === 'US' ? 'US' : 'TADAWUL',
    currency: item.currency === 'USD' ? 'USD' : 'SAR',
    currentPrice: Number.isFinite(item.currentPrice) && item.currentPrice >= 0 ? item.currentPrice : 0,
    targetPrice: Number.isFinite(item.targetPrice) && item.targetPrice >= 0 ? item.targetPrice : 0,
    dividendYieldPercent:
      Number.isFinite(item.dividendYieldPercent) && item.dividendYieldPercent >= 0
        ? Math.min(100, item.dividendYieldPercent)
        : 0,
    updatedAt: serverTimestamp(),
  };

  if (includeCreatedAt) {
    payload.createdAt = serverTimestamp();
  }
  if (typeof item.peRatio === 'number' && Number.isFinite(item.peRatio) && item.peRatio >= 0) {
    payload.peRatio = Math.min(10000, item.peRatio);
  }
  if (item.zakatStatus) {
    payload.zakatStatus = item.zakatStatus;
  }
  if (item.zakatNote) {
    payload.zakatNote = item.zakatNote.slice(0, 400);
  }
  if (item.note) {
    payload.note = item.note.slice(0, 400);
  }
  if (item.addedAt) {
    payload.addedAt = item.addedAt.slice(0, 64);
  }

  return payload;
}

/**
 * Loads the authenticated user's cloud portfolio, Zakat settings, freedom goal, and watchlist from Firestore.
 * Defaults to server-fresh reads so deletions/edits on another device are never masked by stale local SDK cache.
 */
export async function loadCloudPortfolio(
  uid: string,
  options?: { fromServer?: boolean }
): Promise<CloudPortfolioPayload | null> {
  const fromServer = options?.fromServer ?? true;
  const userDocPath = `users/${uid}`;
  let userSnap;
  try {
    userSnap = await readDocSmart(doc(db, 'users', uid), fromServer);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userDocPath);
  }

  if (!userSnap.exists()) {
    return null;
  }

  const metaData = userSnap.data();
  const updatedAtMs = extractTimestampMs(metaData.updatedAt);
  const zakatSettings: ZakatSettings = {
    excludeCompanyPaidZakat:
      typeof metaData.excludeCompanyPaidZakat === 'boolean'
        ? metaData.excludeCompanyPaidZakat
        : DEFAULT_ZAKAT_SETTINGS.excludeCompanyPaidZakat,
    zakatBasis:
      metaData.zakatBasis === 'full_market_value'
        ? 'full_market_value'
        : 'zakatable_pool_25',
  };
  const monthlyDividendGoalSar =
    typeof metaData.monthlyDividendGoalSar === 'number' &&
    Number.isFinite(metaData.monthlyDividendGoalSar) &&
    metaData.monthlyDividendGoalSar > 0
      ? metaData.monthlyDividendGoalSar
      : 3000;

  let assetsSnap;
  try {
    assetsSnap = await readQuerySmart(
      query(collection(db, 'users', uid, 'assets'), where('ownerId', '==', uid)),
      fromServer
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/assets`);
  }

  let txSnap;
  try {
    txSnap = await readQuerySmart(
      query(collection(db, 'users', uid, 'transactions'), where('ownerId', '==', uid)),
      fromServer
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/transactions`);
  }

  let watchlistSnap;
  try {
    watchlistSnap = await readQuerySmart(
      query(collection(db, 'users', uid, 'watchlist'), where('ownerId', '==', uid)),
      fromServer
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/watchlist`);
  }

  const assets: StockAsset[] = assetsSnap.docs.map((d) => {
    const data = d.data();
    return {
      symbol: String(data.symbol ?? ''),
      name: String(data.name ?? ''),
      sector: String(data.sector ?? 'عام'),
      market: data.market === 'US' ? 'US' : 'TADAWUL',
      currency: data.currency === 'USD' ? 'USD' : 'SAR',
      currentPrice: Number(data.currentPrice ?? 0),
      changePercent: Number(data.changePercent ?? 0),
      dividendYieldPercent: Number(data.dividendYieldPercent ?? 0),
      zakatStatus:
        data.zakatStatus === 'company_pays' ||
        data.zakatStatus === 'investor_pays' ||
        data.zakatStatus === 'unknown'
          ? data.zakatStatus
          : undefined,
      zakatNote: typeof data.zakatNote === 'string' ? data.zakatNote : undefined,
      purificationRatioPercent:
        typeof data.purificationRatioPercent === 'number'
          ? data.purificationRatioPercent
          : undefined,
      dividendMonths: Array.isArray(data.dividendMonths)
        ? data.dividendMonths.filter((m: unknown): m is number => typeof m === 'number')
        : undefined,
      priceSource: typeof data.priceSource === 'string' ? data.priceSource : undefined,
      lastUpdatedAt: typeof data.lastUpdatedAt === 'string' ? data.lastUpdatedAt : undefined,
    };
  });

  const allowedTxTypes = new Set([
    'buy',
    'dividend',
    'sell',
    'bonus',
    'split',
    'withdrawal',
    'deposit',
  ]);
  const transactions: PortfolioTransaction[] = [];
  const dividendAnnouncements: DividendAnnouncement[] = [];

  for (const d of txSnap.docs) {
    const data = d.data() as Record<string, unknown>;
    const decodedAnnouncement = decodeAnnouncementFromTxDoc(d.id, data);
    if (decodedAnnouncement) {
      dividendAnnouncements.push(decodedAnnouncement);
      continue;
    }

    const rawSymbol = String(data.symbol ?? '');
    const upperSym = rawSymbol.toUpperCase();
    const isWithdrawalDoc = upperSym === PROFIT_WITHDRAWAL_SYMBOL;
    const isDepositDoc = upperSym === WALLET_DEPOSIT_SYMBOL;
    const rawType = isWithdrawalDoc
      ? 'withdrawal'
      : isDepositDoc
      ? 'deposit'
      : String(data.type ?? 'buy');

    transactions.push({
      id: d.id,
      date: String(data.date ?? ''),
      type: (allowedTxTypes.has(rawType) ? rawType : 'buy') as PortfolioTransaction['type'],
      symbol: rawSymbol,
      shares: typeof data.shares === 'number' ? data.shares : undefined,
      pricePerShare: typeof data.pricePerShare === 'number' ? data.pricePerShare : undefined,
      splitFactor: typeof data.splitFactor === 'number' ? data.splitFactor : undefined,
      totalAmountSar: Number(data.totalAmountSar ?? 0),
      fundingSource:
        data.fundingSource === 'capital' ||
        data.fundingSource === 'profits' ||
        data.fundingSource === 'mixed'
          ? (data.fundingSource as 'capital' | 'profits' | 'mixed')
          : undefined,
      profitFundedAmountSar:
        typeof data.profitFundedAmountSar === 'number'
          ? data.profitFundedAmountSar
          : undefined,
      capitalFundedAmountSar:
        typeof data.capitalFundedAmountSar === 'number'
          ? data.capitalFundedAmountSar
          : undefined,
      note: typeof data.note === 'string' ? data.note : undefined,
    });
  }

  transactions.sort((a, b) => a.date.localeCompare(b.date));
  dividendAnnouncements.sort((a, b) => a.eligibilityDate.localeCompare(b.eligibilityDate));

  const watchlist: WatchlistItem[] = watchlistSnap.docs.map((d) => {
    const data = d.data();
    return {
      symbol: String(data.symbol ?? ''),
      name: String(data.name ?? ''),
      sector: String(data.sector ?? 'عام'),
      market: data.market === 'US' ? 'US' : 'TADAWUL',
      currency: data.currency === 'USD' ? 'USD' : 'SAR',
      currentPrice: Number(data.currentPrice ?? 0),
      targetPrice: Number(data.targetPrice ?? 0),
      dividendYieldPercent: Number(data.dividendYieldPercent ?? 0),
      peRatio: typeof data.peRatio === 'number' ? data.peRatio : undefined,
      zakatStatus:
        data.zakatStatus === 'company_pays' ||
        data.zakatStatus === 'investor_pays' ||
        data.zakatStatus === 'unknown'
          ? data.zakatStatus
          : undefined,
      zakatNote: typeof data.zakatNote === 'string' ? data.zakatNote : undefined,
      note: typeof data.note === 'string' ? data.note : undefined,
      addedAt: typeof data.addedAt === 'string' ? data.addedAt : new Date().toISOString().slice(0, 10),
    };
  });

  return {
    portfolio: { assets, transactions },
    zakatSettings,
    monthlyDividendGoalSar,
    watchlist,
    dividendAnnouncements,
    updatedAtMs,
  };
}

/**
 * Persists the investor's full portfolio, Zakat settings, freedom goal, and watchlist to Firestore.
 * Bumps `/users/{uid}.updatedAt` AFTER all subcollection batches finish so real-time listeners on
 * other devices always read the complete committed state. Returns the committed server updatedAtMs.
 */
export async function saveCloudPortfolio(
  uid: string,
  payload: CloudPortfolioPayload
): Promise<number | null> {
  const userRef = doc(db, 'users', uid);
  const userPath = `users/${uid}`;

  // Step 1: Ensure parent `/users/{uid}` exists BEFORE subcollection writes (Master Gate!)
  let existingUserSnap;
  try {
    existingUserSnap = await readDocSmart(userRef, true);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  const safeGoal = Math.min(10000000, Math.max(0, Number(payload.monthlyDividendGoalSar) || 3000));
  const parentExisted = existingUserSnap.exists();

  // Only create `/users/{uid}` in Step 1 when it does not exist yet (Master Gate).
  // Do NOT bump `updatedAt` before subcollection batches commit, otherwise real-time
  // `onSnapshot` listeners fire early and read stale subcollections before the new buy is saved.
  if (!parentExisted) {
    try {
      await setDoc(userRef, {
        ownerId: uid,
        excludeCompanyPaidZakat: payload.zakatSettings.excludeCompanyPaidZakat,
        zakatBasis: payload.zakatSettings.zakatBasis,
        monthlyDividendGoalSar: safeGoal,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }
  }

  // Step 2: Fetch server-fresh existing asset, transaction, and watchlist IDs to diff cleanly
  let existingAssetsSnap;
  let existingTxsSnap;
  let existingWatchlistSnap;
  try {
    [existingAssetsSnap, existingTxsSnap, existingWatchlistSnap] = await Promise.all([
      readQuerySmart(query(collection(db, 'users', uid, 'assets'), where('ownerId', '==', uid)), true),
      readQuerySmart(query(collection(db, 'users', uid, 'transactions'), where('ownerId', '==', uid)), true),
      readQuerySmart(query(collection(db, 'users', uid, 'watchlist'), where('ownerId', '==', uid)), true),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/assets`);
  }

  const existingAssetIds = new Set(existingAssetsSnap.docs.map((d) => d.id));
  const existingTxIds = new Set(existingTxsSnap.docs.map((d) => d.id));
  const existingWatchIds = new Set(existingWatchlistSnap.docs.map((d) => d.id));

  const nextAssetIds = new Set<string>();
  const nextTxIds = new Set<string>();
  const nextWatchIds = new Set<string>();

  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  for (const asset of payload.portfolio.assets) {
    const docId = toSafeFirestoreId(asset.symbol);
    nextAssetIds.add(docId);
    const ref = doc(db, 'users', uid, 'assets', docId);
    if (existingAssetIds.has(docId)) {
      const updateData = buildAssetPayload(uid, asset, false);
      delete updateData.ownerId;
      delete updateData.symbol;
      ops.push((b) => b.update(ref, updateData));
    } else {
      ops.push((b) => b.set(ref, buildAssetPayload(uid, asset, true)));
    }
  }

  for (const oldId of existingAssetIds) {
    if (!nextAssetIds.has(oldId)) {
      ops.push((b) => b.delete(doc(db, 'users', uid, 'assets', oldId)));
    }
  }

  const announcementTxRecords = (payload.dividendAnnouncements ?? []).map((ann) =>
    encodeAnnouncementAsTxRecord(ann, payload.portfolio.transactions, payload.portfolio.assets)
  );
  const allTxRecords = [...payload.portfolio.transactions, ...announcementTxRecords];

  for (const tx of allTxRecords) {
    const docId = toSafeFirestoreId(tx.id);
    nextTxIds.add(docId);
    const ref = doc(db, 'users', uid, 'transactions', docId);
    if (existingTxIds.has(docId)) {
      const updateData = buildTransactionPayload(uid, tx, false);
      delete updateData.ownerId;
      ops.push((b) => b.update(ref, updateData));
    } else {
      ops.push((b) => b.set(ref, buildTransactionPayload(uid, tx, true)));
    }
  }

  for (const oldId of existingTxIds) {
    if (!nextTxIds.has(oldId)) {
      ops.push((b) => b.delete(doc(db, 'users', uid, 'transactions', oldId)));
    }
  }

  for (const item of payload.watchlist) {
    const docId = toSafeFirestoreId(item.symbol);
    nextWatchIds.add(docId);
    const ref = doc(db, 'users', uid, 'watchlist', docId);
    if (existingWatchIds.has(docId)) {
      const updateData = buildWatchlistPayload(uid, item, false);
      delete updateData.ownerId;
      delete updateData.symbol;
      ops.push((b) => b.update(ref, updateData));
    } else {
      ops.push((b) => b.set(ref, buildWatchlistPayload(uid, item, true)));
    }
  }

  for (const oldId of existingWatchIds) {
    if (!nextWatchIds.has(oldId)) {
      ops.push((b) => b.delete(doc(db, 'users', uid, 'watchlist', oldId)));
    }
  }

  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    for (const apply of ops.slice(i, i + CHUNK_SIZE)) {
      apply(batch);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
    }
  }

  // Step 3: Commit parent settings + updatedAt AFTER all subcollection batches finish so
  // real-time listeners on all devices only ever read the complete committed portfolio.
  if (parentExisted || ops.length > 0) {
    try {
      await updateDoc(userRef, {
        excludeCompanyPaidZakat: payload.zakatSettings.excludeCompanyPaidZakat,
        zakatBasis: payload.zakatSettings.zakatBasis,
        monthlyDividendGoalSar: safeGoal,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }

  try {
    const committedSnap = await readDocSmart(userRef, true);
    return committedSnap.exists() ? extractTimestampMs(committedSnap.data().updatedAt) : Date.now();
  } catch {
    return Date.now();
  }
}

/**
 * Permanently clears all cloud portfolio data (assets, transactions, watchlist) and resets
 * settings to defaults while preserving `/users/{uid}` with a fresh server `updatedAt` timestamp.
 *
 * Keeping `/users/{uid}` as an authoritative empty snapshot guarantees that any other signed-in
 * device (e.g. mobile phone) immediately sees the newer empty state and wipes its local cache
 * instead of treating the missing document as a brand-new account and re-uploading stale data.
 */
export async function deleteCloudPortfolio(uid: string): Promise<number | null> {
  return saveCloudPortfolio(uid, {
    portfolio: { assets: [], transactions: [] },
    zakatSettings: { ...DEFAULT_ZAKAT_SETTINGS },
    monthlyDividendGoalSar: 3000,
    watchlist: [],
    dividendAnnouncements: [],
  });
}

/**
 * Subscribes to real-time updates on `/users/{uid}` so edits or deletions made on one device
 * (e.g. laptop) propagate immediately to other signed-in devices (e.g. mobile phone).
 */
export function subscribeToCloudPortfolioMeta(
  uid: string,
  onMetaChange: (meta: CloudPortfolioMetaSnapshot) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const userRef = doc(db, 'users', uid);
  return onSnapshot(
    userRef,
    (snap) => {
      // Skip local optimistic writes so we never self-echo before server timestamp settles
      if (snap.metadata.hasPendingWrites) {
        return;
      }
      onMetaChange({
        exists: snap.exists(),
        updatedAtMs: snap.exists() ? extractTimestampMs(snap.data().updatedAt) : null,
      });
    },
    (error) => {
      if (onError) {
        onError(error);
      }
    }
  );
}
