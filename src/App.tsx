import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  LayoutGrid,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Scale,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  DEFAULT_ZAKAT_SETTINGS,
  type ActiveTab,
  type DividendAnnouncement,
  type FetchedDividendAnnouncement,
  type GroundedSource,
  type PortfolioTransaction,
  type StockAsset,
  type TransactionType,
  type WatchlistItem,
  type ZakatSettings,
} from './types/portfolio';
import {
  EXAMPLE_100_50_PORTFOLIO,
  SEED_PORTFOLIO,
  type PortfolioState,
} from './data/seedPortfolio';
import {
  calculatePortfolioSummary,
  canonicalSymbolKey,
  updateTransactionTotalAmount,
} from './utils/portfolioMath';
import {
  buildAnnouncementDedupeKey,
  getLocalTodayIso,
  mergeLiveFetchedAnnouncements,
  PROFIT_WITHDRAWAL_SYMBOL,
  reconcileDueDividendAnnouncements,
  WALLET_DEPOSIT_SYMBOL,
} from './utils/dividendAnnouncements';
import {
  fetchAnnouncedDividends,
  refreshLivePrices,
  researchPortfolioZakat,
} from './services/api';
import { auth, googleProvider } from './firebase';
import {
  deleteCloudPortfolio,
  loadCloudPortfolio,
  saveCloudPortfolio,
  subscribeToCloudPortfolioMeta,
  type CloudPortfolioMetaSnapshot,
  type CloudPortfolioPayload,
} from './services/cloudSync';
import { OverviewView } from './components/OverviewView';
import { AnalyticsView } from './components/AnalyticsView';
import { ZakatView } from './components/ZakatView';
import { LedgerView } from './components/LedgerView';
import { AdvisorView } from './components/AdvisorView';
import { TransactionModal } from './components/TransactionModal';
import { ProfitActionsModal, type ProfitModalMode } from './components/ProfitActionsModal';
import { StatementImportModal } from './components/StatementImportModal';
import { InvestorReportModal } from './components/InvestorReportModal';
import { AccountSyncControl, type CloudSyncState } from './components/AccountSyncControl';
import { AuthModal } from './components/AuthModal';
import { DeleteDataModal } from './components/DeleteDataModal';
import { Money } from './components/Formatters';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { mapFirebaseAuthError } from './utils/authValidation';
import {
  decideCloudSyncAction,
  parseStoredCloudSyncMeta,
  shouldApplyPulledCloudSnapshot,
  shouldProcessDeferredRealtimeSnapshot,
  type CloudSyncTrigger,
  type StoredCloudSyncMeta,
} from './utils/cloudSyncReconcile';
import {
  applyDeleteScope,
  removeStockFromPortfolio,
  type DeleteDataScope,
} from './utils/portfolioDeletion';

const STORAGE_KEY = 'namaa_investment_portfolio_v1';
const ZAKAT_SETTINGS_KEY = 'namaa_zakat_settings_v1';
const MONTHLY_GOAL_KEY = 'namaa_monthly_goal_v1';
const WATCHLIST_KEY = 'namaa_watchlist_v1';
const DIVIDEND_ANNOUNCEMENTS_KEY = 'namaa_dividend_announcements_v1';
const DISMISSED_DIVIDENDS_KEY = 'namaa_dismissed_dividends_v1';
const CLOUD_SYNC_META_KEY = 'namaa_cloud_sync_meta_v1';
const SIDEBAR_OPEN_KEY = 'namaa_sidebar_open_v1';

function loadInitialSidebarOpen(): boolean {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_OPEN_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

function readStoredSyncMeta(uid: string): StoredCloudSyncMeta | null {
  try {
    const parsed = parseStoredCloudSyncMeta(window.localStorage.getItem(CLOUD_SYNC_META_KEY));
    if (!parsed || parsed.uid !== uid) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredSyncMeta(meta: StoredCloudSyncMeta): void {
  try {
    window.localStorage.setItem(CLOUD_SYNC_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

const STARTER_WATCHLIST: WatchlistItem[] = [
  {
    symbol: '2010.SR',
    name: 'سابك',
    sector: 'المواد الأساسية',
    market: 'TADAWUL',
    currency: 'SAR',
    currentPrice: 64.5,
    targetPrice: 66.0,
    dividendYieldPercent: 4.8,
    peRatio: 28.4,
    zakatStatus: 'company_pays',
    zakatNote: 'شركة مساهمة سعودية مدرجة في تداول — تدفع الزكاة لهيئة الزكاة والضريبة والجمارك سنوياً.',
    note: 'متابعة للاستثمار طويل المدى عند التوزيعات المجزية',
    addedAt: '2026-01-15T09:00:00.000Z',
  },
  {
    symbol: 'AAPL',
    name: 'أبل (Apple)',
    sector: 'التقنية',
    market: 'US',
    currency: 'USD',
    currentPrice: 224.0,
    targetPrice: 205.0,
    dividendYieldPercent: 0.45,
    peRatio: 32.5,
    zakatStatus: 'investor_pays',
    zakatNote: 'شركة أمريكية خارج السوق السعودي — لا تدفع الزكاة ويلزم المستثمر إخراج زكاتها بنفسه.',
    note: 'بانتظار سعر دخول استثماري مناسب',
    addedAt: '2026-01-20T09:00:00.000Z',
  },
];

function loadInitialPortfolio(): PortfolioState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return SEED_PORTFOLIO;
    const parsed = JSON.parse(raw) as Partial<PortfolioState>;
    if (Array.isArray(parsed.assets) && Array.isArray(parsed.transactions)) {
      return {
        assets: parsed.assets,
        transactions: parsed.transactions,
      };
    }
    return SEED_PORTFOLIO;
  } catch {
    return SEED_PORTFOLIO;
  }
}

function loadInitialZakatSettings(): ZakatSettings {
  try {
    const raw = window.localStorage.getItem(ZAKAT_SETTINGS_KEY);
    if (!raw) return DEFAULT_ZAKAT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ZakatSettings>;
    return {
      excludeCompanyPaidZakat:
        typeof parsed.excludeCompanyPaidZakat === 'boolean'
          ? parsed.excludeCompanyPaidZakat
          : DEFAULT_ZAKAT_SETTINGS.excludeCompanyPaidZakat,
      zakatBasis:
        parsed.zakatBasis === 'full_market_value'
          ? 'full_market_value'
          : 'zakatable_pool_25',
    };
  } catch {
    return DEFAULT_ZAKAT_SETTINGS;
  }
}

function loadInitialMonthlyGoal(): number {
  try {
    const raw = window.localStorage.getItem(MONTHLY_GOAL_KEY);
    if (!raw) return 3000;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 100 ? Math.round(parsed) : 3000;
  } catch {
    return 3000;
  }
}

function loadInitialWatchlist(): WatchlistItem[] {
  try {
    const raw = window.localStorage.getItem(WATCHLIST_KEY);
    if (!raw) return STARTER_WATCHLIST;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WatchlistItem[]) : STARTER_WATCHLIST;
  } catch {
    return STARTER_WATCHLIST;
  }
}

function loadInitialDividendAnnouncements(): DividendAnnouncement[] {
  try {
    const raw = window.localStorage.getItem(DIVIDEND_ANNOUNCEMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DividendAnnouncement[]) : [];
  } catch {
    return [];
  }
}

function loadInitialDismissedDividends(): string[] {
  try {
    const raw = window.localStorage.getItem(DISMISSED_DIVIDENDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  shortLabel: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'overview', label: 'المحفظة والأسهم', shortLabel: 'المحفظة', icon: LayoutGrid },
  { id: 'analytics', label: 'التحليلات والتقويم', shortLabel: 'التحليلات', icon: BarChart3 },
  { id: 'zakat', label: 'الزكاة والتطهير', shortLabel: 'الزكاة', icon: Scale },
  { id: 'ledger', label: 'سجل العمليات والأرباح', shortLabel: 'السجل', icon: BookOpen },
  { id: 'advisor', label: 'المستشار الذكي', shortLabel: 'المستشار', icon: Sparkles },
];

export default function App() {
  const [portfolio, setPortfolio] = useState<PortfolioState>(loadInitialPortfolio);
  const [zakatSettings, setZakatSettings] = useState<ZakatSettings>(loadInitialZakatSettings);
  const [monthlyDividendGoalSar, setMonthlyDividendGoalSar] = useState<number>(loadInitialMonthlyGoal);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>(loadInitialWatchlist);
  const [dividendAnnouncements, setDividendAnnouncements] = useState<DividendAnnouncement[]>(
    loadInitialDividendAnnouncements
  );
  const [dismissedDividendKeys, setDismissedDividendKeys] = useState<string[]>(
    loadInitialDismissedDividends
  );
  const [rawFetchedDividends, setRawFetchedDividends] = useState<FetchedDividendAnnouncement[]>([]);
  const [isCheckingDividends, setIsCheckingDividends] = useState(false);
  const [todayIso, setTodayIso] = useState<string>(() => getLocalTodayIso());
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');

  // Live market quotes state
  const [isRefreshingPrices, setIsRefreshingPrices] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [priceSources, setPriceSources] = useState<GroundedSource[]>([]);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Zakat web research state
  const [isResearchingZakat, setIsResearchingZakat] = useState(false);
  const [zakatSources, setZakatSources] = useState<GroundedSource[]>([]);
  const [zakatCheckedAt, setZakatCheckedAt] = useState<string | null>(null);
  const [zakatError, setZakatError] = useState<string | null>(null);

  // Firebase Auth & Cloud Sync state
  const [user, setUser] = useState<User | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [cloudSyncState, setCloudSyncState] = useState<CloudSyncState>('idle');
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(loadInitialSidebarOpen);
  const [userEditVersion, setUserEditVersion] = useState(0);
  const cloudReadyRef = useRef(false);
  const isReconcilingRef = useRef(false);
  const isSavingCloudRef = useRef(false);
  const pendingCloudSaveRef = useRef(false);
  const localMutationSeqRef = useRef(0);
  const lastFlushedMutationSeqRef = useRef(0);
  const deferredRealtimeMetaRef = useRef<CloudPortfolioMetaSnapshot | null>(null);
  const flushImmediateCloudSaveRef = useRef<((signedInUser: User) => Promise<void>) | null>(null);
  const reconcileWithCloudRef = useRef<
    ((signedInUser: User, trigger: CloudSyncTrigger, meta?: CloudPortfolioMetaSnapshot) => Promise<void>) | null
  >(null);
  const activeUserRef = useRef<User | null>(null);
  activeUserRef.current = user;

  const [modalState, setModalState] = useState<{
    open: boolean;
    type: TransactionType;
    symbol?: string;
    preferProfits?: boolean;
    prefillWatchlistItem?: WatchlistItem | null;
  }>({ open: false, type: 'buy' });
  const [profitModalState, setProfitModalState] = useState<{
    open: boolean;
    mode: ProfitModalMode;
    symbol?: string;
  }>({ open: false, mode: 'announce' });
  const [isStatementModalOpen, setIsStatementModalOpen] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isDeleteDataModalOpen, setIsDeleteDataModalOpen] = useState(false);

  const hasAutoSyncedOnOpen = useRef(false);
  const isCheckingDividendsRef = useRef(false);
  const lastAutoCheckedDividendsKeyRef = useRef<string>('');
  const dismissedDividendKeysRef = useRef<string[]>(dismissedDividendKeys);
  dismissedDividendKeysRef.current = dismissedDividendKeys;
  const latestStateRef = useRef({
    portfolio,
    zakatSettings,
    monthlyDividendGoalSar,
    watchlist,
    dividendAnnouncements,
  });
  latestStateRef.current = {
    portfolio,
    zakatSettings,
    monthlyDividendGoalSar,
    watchlist,
    dividendAnnouncements,
  };

  // Persist to localStorage automatically
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(portfolio));
    } catch {
      // Ignore quota errors cleanly
    }
  }, [portfolio]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ZAKAT_SETTINGS_KEY, JSON.stringify(zakatSettings));
    } catch {
      // Ignore quota errors cleanly
    }
  }, [zakatSettings]);

  useEffect(() => {
    try {
      window.localStorage.setItem(MONTHLY_GOAL_KEY, String(monthlyDividendGoalSar));
    } catch {
      // Ignore quota errors cleanly
    }
  }, [monthlyDividendGoalSar]);

  useEffect(() => {
    try {
      window.localStorage.setItem(WATCHLIST_KEY, JSON.stringify(watchlist));
    } catch {
      // Ignore quota errors cleanly
    }
  }, [watchlist]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        DIVIDEND_ANNOUNCEMENTS_KEY,
        JSON.stringify(dividendAnnouncements)
      );
    } catch {
      // Ignore quota errors cleanly
    }
  }, [dividendAnnouncements]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        DISMISSED_DIVIDENDS_KEY,
        JSON.stringify(dismissedDividendKeys.slice(-200))
      );
    } catch {
      // Ignore quota errors cleanly
    }
  }, [dismissedDividendKeys]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_OPEN_KEY, String(isSidebarOpen));
    } catch {
      // Ignore quota errors cleanly
    }
  }, [isSidebarOpen]);

  // Keep `todayIso` fresh across midnight or tab resume so announced dividends credit automatically on eligibility day
  useEffect(() => {
    const syncDate = () => {
      const next = getLocalTodayIso();
      setTodayIso((prev) => (prev === next ? prev : next));
    };
    const intervalId = window.setInterval(syncDate, 60_000);
    document.addEventListener('visibilitychange', syncDate);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', syncDate);
    };
  }, []);

  const markUserMutation = useCallback(() => {
    localMutationSeqRef.current += 1;
    const currentUser = activeUserRef.current;
    if (currentUser) {
      const prevMeta = readStoredSyncMeta(currentUser.uid);
      writeStoredSyncMeta({
        uid: currentUser.uid,
        lastSyncedCloudUpdatedAtMs: prevMeta?.lastSyncedCloudUpdatedAtMs ?? null,
        hasUnsyncedLocalChanges: true,
      });
    }
    setUserEditVersion((v) => v + 1);
  }, []);

  const applyPulledCloudState = useCallback((uid: string, cloudData: CloudPortfolioPayload) => {
    setPortfolio(cloudData.portfolio);
    setZakatSettings(cloudData.zakatSettings);
    const nextGoal =
      typeof cloudData.monthlyDividendGoalSar === 'number' &&
      cloudData.monthlyDividendGoalSar >= 100
        ? cloudData.monthlyDividendGoalSar
        : 3000;
    setMonthlyDividendGoalSar(nextGoal);
    const nextWatchlist = Array.isArray(cloudData.watchlist) ? cloudData.watchlist : [];
    setWatchlist(nextWatchlist);
    const nextAnnouncements = Array.isArray(cloudData.dividendAnnouncements)
      ? cloudData.dividendAnnouncements
      : [];
    setDividendAnnouncements(nextAnnouncements);

    if (cloudData.portfolio.assets.length === 0) {
      setPriceSources([]);
      setZakatSources([]);
    }

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cloudData.portfolio));
      window.localStorage.setItem(ZAKAT_SETTINGS_KEY, JSON.stringify(cloudData.zakatSettings));
      window.localStorage.setItem(MONTHLY_GOAL_KEY, String(nextGoal));
      window.localStorage.setItem(WATCHLIST_KEY, JSON.stringify(nextWatchlist));
      window.localStorage.setItem(DIVIDEND_ANNOUNCEMENTS_KEY, JSON.stringify(nextAnnouncements));
    } catch {
      // Ignore storage errors
    }

    writeStoredSyncMeta({
      uid,
      lastSyncedCloudUpdatedAtMs: cloudData.updatedAtMs ?? Date.now(),
      hasUnsyncedLocalChanges: false,
    });
  }, []);

  const applyClearedStateFromCloud = useCallback((uid: string) => {
    const emptySnapshot = applyDeleteScope(latestStateRef.current, 'all');
    setPortfolio(emptySnapshot.portfolio);
    setWatchlist(emptySnapshot.watchlist);
    setZakatSettings(emptySnapshot.zakatSettings);
    setMonthlyDividendGoalSar(emptySnapshot.monthlyDividendGoalSar);
    setDividendAnnouncements([]);
    setRawFetchedDividends([]);
    setDismissedDividendKeys([]);
    lastAutoCheckedDividendsKeyRef.current = '';
    setPriceSources([]);
    setZakatSources([]);

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(emptySnapshot.portfolio));
      window.localStorage.setItem(WATCHLIST_KEY, JSON.stringify(emptySnapshot.watchlist));
      window.localStorage.setItem(DIVIDEND_ANNOUNCEMENTS_KEY, JSON.stringify([]));
      window.localStorage.removeItem(DISMISSED_DIVIDENDS_KEY);
      window.localStorage.removeItem(ZAKAT_SETTINGS_KEY);
      window.localStorage.removeItem(MONTHLY_GOAL_KEY);
    } catch {
      // Ignore storage errors
    }

    writeStoredSyncMeta({
      uid,
      lastSyncedCloudUpdatedAtMs: null,
      hasUnsyncedLocalChanges: false,
    });
  }, []);

  const reconcileWithCloud = useCallback(
    async (
      signedInUser: User,
      trigger: CloudSyncTrigger,
      realtimeMeta?: CloudPortfolioMetaSnapshot
    ) => {
      const saveActive = isSavingCloudRef.current || pendingCloudSaveRef.current;

      // Never let our own in-flight Firestore save echo back and pull stale subcollections
      if (saveActive && trigger === 'realtime_snapshot') {
        if (realtimeMeta) {
          deferredRealtimeMetaRef.current = realtimeMeta;
        }
        return;
      }

      if (saveActive && trigger === 'visibility_resume') {
        return;
      }

      const storedMeta = readStoredSyncMeta(signedInUser.uid);

      // Fast-path check for real-time snapshot events so self-echoes never cause extra reads
      if (trigger === 'realtime_snapshot' && realtimeMeta) {
        const preDecision = decideCloudSyncAction({
          trigger,
          cloudExists: realtimeMeta.exists,
          cloudUpdatedAtMs: realtimeMeta.updatedAtMs,
          lastSyncedCloudUpdatedAtMs: storedMeta?.lastSyncedCloudUpdatedAtMs ?? null,
          hasUnsyncedLocalChanges: storedMeta?.hasUnsyncedLocalChanges ?? false,
          hasPreviouslySyncedAccount: storedMeta !== null,
          isLocalSaveInFlight: saveActive,
        });
        if (preDecision === 'noop') {
          return;
        }
      }

      if (isReconcilingRef.current) return;
      isReconcilingRef.current = true;
      const mutationSeqAtStart = localMutationSeqRef.current;
      setCloudSyncState('syncing');
      setCloudSyncError(null);

      let shouldFlushPendingAfterReconcile = false;

      try {
        const cloudData = await loadCloudPortfolio(signedInUser.uid, { fromServer: true });
        const latestStoredMeta = readStoredSyncMeta(signedInUser.uid);
        const decision = decideCloudSyncAction({
          trigger,
          cloudExists: cloudData !== null,
          cloudUpdatedAtMs: cloudData?.updatedAtMs ?? null,
          lastSyncedCloudUpdatedAtMs: latestStoredMeta?.lastSyncedCloudUpdatedAtMs ?? null,
          hasUnsyncedLocalChanges: latestStoredMeta?.hasUnsyncedLocalChanges ?? false,
          hasPreviouslySyncedAccount: latestStoredMeta !== null,
          isLocalSaveInFlight: isSavingCloudRef.current || pendingCloudSaveRef.current,
        });

        const canApplyPulled = shouldApplyPulledCloudSnapshot({
          mutationSeqAtStart,
          currentMutationSeq: localMutationSeqRef.current,
          isLocalSaveInFlight: isSavingCloudRef.current,
          hasPendingLocalSave: pendingCloudSaveRef.current,
        });

        if (decision === 'pull_cloud' && cloudData) {
          if (canApplyPulled) {
            applyPulledCloudState(signedInUser.uid, cloudData);
          } else {
            shouldFlushPendingAfterReconcile = true;
          }
        } else if (decision === 'clear_local') {
          if (canApplyPulled) {
            applyClearedStateFromCloud(signedInUser.uid);
          } else {
            shouldFlushPendingAfterReconcile = true;
          }
        } else if (decision === 'push_local') {
          const seqBeingPushed = localMutationSeqRef.current;
          isSavingCloudRef.current = true;
          try {
            const snapshot = latestStateRef.current;
            const committedMs = await saveCloudPortfolio(signedInUser.uid, {
              portfolio: snapshot.portfolio,
              zakatSettings: snapshot.zakatSettings,
              monthlyDividendGoalSar: snapshot.monthlyDividendGoalSar,
              watchlist: snapshot.watchlist,
              dividendAnnouncements: snapshot.dividendAnnouncements,
            });
            const hasNewerLocalEdit = localMutationSeqRef.current !== seqBeingPushed;
            writeStoredSyncMeta({
              uid: signedInUser.uid,
              lastSyncedCloudUpdatedAtMs: committedMs ?? Date.now(),
              hasUnsyncedLocalChanges: hasNewerLocalEdit,
            });
            lastFlushedMutationSeqRef.current = seqBeingPushed;
            if (hasNewerLocalEdit) {
              shouldFlushPendingAfterReconcile = true;
            }
          } finally {
            isSavingCloudRef.current = false;
          }
        }

        cloudReadyRef.current = true;
        if (localMutationSeqRef.current > lastFlushedMutationSeqRef.current) {
          shouldFlushPendingAfterReconcile = true;
        }
        setCloudSyncState('synced');
      } catch {
        setCloudSyncState('error');
        setCloudSyncError('تعذرت المزامنة السحابية مؤقتاً، بياناتك محفوظة محلياً.');
      } finally {
        isReconcilingRef.current = false;
      }

      if (shouldFlushPendingAfterReconcile && !isSavingCloudRef.current) {
        void flushImmediateCloudSaveRef.current?.(signedInUser);
      }
    },
    [applyClearedStateFromCloud, applyPulledCloudState]
  );
  reconcileWithCloudRef.current = reconcileWithCloud;

  // Listen to Firebase Auth state and reconcile cloud portfolio immediately for any signed-in user
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setIsAuthLoading(false);
      setCloudSyncError(null);

      if (!nextUser) {
        cloudReadyRef.current = false;
        setCloudSyncState('idle');
        return;
      }

      await reconcileWithCloud(nextUser, 'auth_hydrate');
    });

    return () => unsubscribe();
  }, [reconcileWithCloud]);

  // Real-time Firestore listener + tab-focus/online resume so edits & deletions on another device sync automatically
  useEffect(() => {
    if (!user) return;

    const unsubscribeMeta = subscribeToCloudPortfolioMeta(
      user.uid,
      (meta) => {
        if (!cloudReadyRef.current) return;
        void reconcileWithCloud(user, 'realtime_snapshot', meta);
      },
      () => {
        // Keep manual sync working cleanly even if snapshot listener encounters transient errors
      }
    );

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && cloudReadyRef.current) {
        void reconcileWithCloud(user, 'visibility_resume');
      }
    };

    const handleOnline = () => {
      if (cloudReadyRef.current) {
        void reconcileWithCloud(user, 'visibility_resume');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);

    return () => {
      unsubscribeMeta();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
    };
  }, [user, reconcileWithCloud]);

  // Immediate (zero-delay) cloud sync to Firestore whenever the user records or edits any data,
  // using a serialized latest-snapshot queue so rapid back-to-back saves never race or drop updates.
  const flushImmediateCloudSave = useCallback(async (signedInUser: User) => {
    if (isSavingCloudRef.current) {
      pendingCloudSaveRef.current = true;
      return;
    }

    isSavingCloudRef.current = true;
    deferredRealtimeMetaRef.current = null;
    setCloudSyncState('syncing');
    setCloudSyncError(null);

    let lastCommittedMs: number | null = null;

    try {
      do {
        pendingCloudSaveRef.current = false;
        const seqBeingSaved = localMutationSeqRef.current;
        const snapshot = latestStateRef.current;
        const committedMs = await saveCloudPortfolio(signedInUser.uid, {
          portfolio: snapshot.portfolio,
          zakatSettings: snapshot.zakatSettings,
          monthlyDividendGoalSar: snapshot.monthlyDividendGoalSar,
          watchlist: snapshot.watchlist,
          dividendAnnouncements: snapshot.dividendAnnouncements,
        });
        lastCommittedMs = committedMs ?? Date.now();
        lastFlushedMutationSeqRef.current = seqBeingSaved;
        const hasMorePending =
          pendingCloudSaveRef.current || localMutationSeqRef.current !== seqBeingSaved;
        writeStoredSyncMeta({
          uid: signedInUser.uid,
          lastSyncedCloudUpdatedAtMs: lastCommittedMs,
          hasUnsyncedLocalChanges: hasMorePending,
        });
      } while (
        pendingCloudSaveRef.current ||
        localMutationSeqRef.current > lastFlushedMutationSeqRef.current
      );

      setCloudSyncState('synced');
      setCloudSyncError(null);
    } catch {
      setCloudSyncState('error');
      setCloudSyncError('تعذر حفظ آخر تعديل سحابياً، سيُعاد الحفظ عند المزامنة.');
    } finally {
      isSavingCloudRef.current = false;
    }

    // If a real-time snapshot arrived from ANOTHER device with a strictly newer timestamp while we were saving, process it now
    const deferredMeta = deferredRealtimeMetaRef.current as CloudPortfolioMetaSnapshot | null;
    deferredRealtimeMetaRef.current = null;
    if (
      deferredMeta &&
      shouldProcessDeferredRealtimeSnapshot({
        deferredExists: deferredMeta.exists,
        deferredUpdatedAtMs: deferredMeta.updatedAtMs,
        committedUpdatedAtMs: lastCommittedMs,
        hasUnsyncedLocalChanges: localMutationSeqRef.current > lastFlushedMutationSeqRef.current,
      })
    ) {
      void reconcileWithCloudRef.current?.(signedInUser, 'realtime_snapshot', deferredMeta);
    }
  }, []);
  flushImmediateCloudSaveRef.current = flushImmediateCloudSave;

  useEffect(() => {
    if (!user || !cloudReadyRef.current || userEditVersion === 0) return;
    void flushImmediateCloudSave(user);
  }, [user, userEditVersion, flushImmediateCloudSave]);

  const handleGoogleSignIn = async () => {
    setCloudSyncError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      const mapped = mapFirebaseAuthError(code, {
        hostname: typeof window !== 'undefined' ? window.location.hostname : undefined,
        provider: 'google',
      });
      if (mapped) {
        throw new Error(mapped);
      }
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    setCloudSyncError(null);
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      throw new Error(
        mapFirebaseAuthError(code, {
          hostname: typeof window !== 'undefined' ? window.location.hostname : undefined,
          provider: 'email',
        })
      );
    }
  };

  const handleEmailSignUp = async (email: string, password: string, displayName: string) => {
    setCloudSyncError(null);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (displayName) {
        await updateProfile(cred.user, { displayName });
      }
      // Send optional verification email in the background without blocking immediate cloud sync
      void sendEmailVerification(cred.user).catch(() => {});
    } catch (err) {
      const code = (err as { code?: string })?.code;
      throw new Error(
        mapFirebaseAuthError(code, {
          hostname: typeof window !== 'undefined' ? window.location.hostname : undefined,
          provider: 'email',
        })
      );
    }
  };

  const handlePasswordReset = async (email: string) => {
    try {
      await sendPasswordResetEmail(auth, email);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      throw new Error(
        mapFirebaseAuthError(code, {
          hostname: typeof window !== 'undefined' ? window.location.hostname : undefined,
          provider: 'email',
        })
      );
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      cloudReadyRef.current = false;
      setCloudSyncState('idle');
      setCloudSyncError(null);
    } catch {
      setCloudSyncError('تعذر تسجيل الخروج حالياً.');
    }
  };

  const handleManualCloudSync = async () => {
    if (!user) return;
    await reconcileWithCloud(user, 'manual_sync');
  };

  // Automatically credit any announced dividend whose eligibility date (يوم الاستحقاق) is today or earlier
  useEffect(() => {
    if (dividendAnnouncements.length === 0) return;
    const result = reconcileDueDividendAnnouncements({
      announcements: dividendAnnouncements,
      transactions: portfolio.transactions,
      assets: portfolio.assets,
      todayIso,
    });
    if (!result.changed) return;

    setDividendAnnouncements(result.remainingAnnouncements);
    if (result.addedTransactions.length > 0) {
      setPortfolio((prev) => {
        const existingIds = new Set(prev.transactions.map((tx) => tx.id));
        const uniqueAdded = result.addedTransactions.filter((tx) => !existingIds.has(tx.id));
        if (uniqueAdded.length === 0) return prev;
        return {
          ...prev,
          transactions: [...prev.transactions, ...uniqueAdded],
        };
      });
    }
    markUserMutation();
  }, [dividendAnnouncements, portfolio.transactions, portfolio.assets, todayIso, markUserMutation]);

  const summary = useMemo(
    () => calculatePortfolioSummary(portfolio.assets, portfolio.transactions),
    [portfolio.assets, portfolio.transactions]
  );

  const holdingSharesBySymbol = useMemo(() => {
    const map: Record<string, number> = {};
    for (const h of summary.holdings) {
      map[h.asset.symbol.toUpperCase()] = h.totalShares;
      map[canonicalSymbolKey(h.asset.symbol)] = h.totalShares;
    }
    return map;
  }, [summary.holdings]);

  const detectedRecentDividends = useMemo(() => {
    if (rawFetchedDividends.length === 0) return [];
    const merged = mergeLiveFetchedAnnouncements({
      fetched: rawFetchedDividends,
      existingAnnouncements: dividendAnnouncements,
      transactions: portfolio.transactions,
      assets: portfolio.assets,
      dismissedKeys: new Set(dismissedDividendKeys),
      todayIso,
    });
    return merged.unrecordedRecentDividends;
  }, [
    rawFetchedDividends,
    dividendAnnouncements,
    portfolio.transactions,
    portfolio.assets,
    dismissedDividendKeys,
    todayIso,
  ]);

  const handleCheckLiveDividends = useCallback(
    async (assetsOverride?: StockAsset[]) => {
      const currentState = latestStateRef.current;
      const targetAssets = assetsOverride ?? currentState.portfolio.assets;
      if (targetAssets.length === 0 || isCheckingDividendsRef.current) return;

      isCheckingDividendsRef.current = true;
      setIsCheckingDividends(true);
      try {
        const res = await fetchAnnouncedDividends(targetAssets);
        const fetchedList = Array.isArray(res.announcements) ? res.announcements : [];
        setRawFetchedDividends(fetchedList);

        if (fetchedList.length === 0) return;

        const freshState = latestStateRef.current;
        const currentToday = getLocalTodayIso();
        const merged = mergeLiveFetchedAnnouncements({
          fetched: fetchedList,
          existingAnnouncements: freshState.dividendAnnouncements,
          transactions: freshState.portfolio.transactions,
          assets: freshState.portfolio.assets,
          dismissedKeys: new Set(dismissedDividendKeysRef.current),
          todayIso: currentToday,
        });

        if (merged.newUpcomingToTrack.length > 0) {
          const reconciled = reconcileDueDividendAnnouncements({
            announcements: merged.newUpcomingToTrack,
            transactions: freshState.portfolio.transactions,
            assets: freshState.portfolio.assets,
            todayIso: currentToday,
          });

          let mutated = false;
          if (reconciled.addedTransactions.length > 0) {
            setPortfolio((prev) => {
              const existingIds = new Set(prev.transactions.map((tx) => tx.id));
              const uniqueAdded = reconciled.addedTransactions.filter(
                (tx) => !existingIds.has(tx.id)
              );
              if (uniqueAdded.length === 0) return prev;
              return {
                ...prev,
                transactions: [...prev.transactions, ...uniqueAdded],
              };
            });
            mutated = true;
          }

          if (reconciled.remainingAnnouncements.length > 0) {
            setDividendAnnouncements((prev) => {
              const existingKeys = new Set(
                prev.map(
                  (a) => `${canonicalSymbolKey(a.symbol)}|${a.eligibilityDate.slice(0, 10)}`
                )
              );
              const uniqueNext = reconciled.remainingAnnouncements.filter(
                (a) =>
                  !existingKeys.has(
                    `${canonicalSymbolKey(a.symbol)}|${a.eligibilityDate.slice(0, 10)}`
                  )
              );
              if (uniqueNext.length === 0) return prev;
              return [...prev, ...uniqueNext].sort((a, b) =>
                a.eligibilityDate.localeCompare(b.eligibilityDate)
              );
            });
            mutated = true;
          }

          if (mutated) {
            markUserMutation();
          }
        }
      } catch {
        // Keep UI smooth if live dividend endpoint is temporarily unavailable
      } finally {
        isCheckingDividendsRef.current = false;
        setIsCheckingDividends(false);
      }
    },
    [markUserMutation]
  );

  const heldSymbolsKey = useMemo(
    () =>
      summary.holdings
        .map((h) => canonicalSymbolKey(h.asset.symbol))
        .filter(Boolean)
        .sort()
        .join(','),
    [summary.holdings]
  );

  // Automatically check official Tadawul & US dividend announcements on load and whenever holdings change
  useEffect(() => {
    if (!heldSymbolsKey) {
      lastAutoCheckedDividendsKeyRef.current = '';
      setRawFetchedDividends([]);
      return;
    }
    if (lastAutoCheckedDividendsKeyRef.current === heldSymbolsKey) return;
    lastAutoCheckedDividendsKeyRef.current = heldSymbolsKey;
    const heldAssets = summary.holdings.map((h) => h.asset);
    void handleCheckLiveDividends(heldAssets);
  }, [heldSymbolsKey, summary.holdings, handleCheckLiveDividends]);

  const handleRefreshPrices = useCallback(
    async (assetsOverride?: StockAsset[]) => {
      const targetAssets = assetsOverride ?? portfolio.assets;
      if (targetAssets.length === 0) return;

      setIsRefreshingPrices(true);
      setSyncError(null);
      try {
        const result = await refreshLivePrices(targetAssets);
        setPortfolio((prev) => ({
          ...prev,
          assets: prev.assets.map((asset) => {
            const live =
              result.prices[asset.symbol.toUpperCase()] ??
              result.prices[canonicalSymbolKey(asset.symbol)];
            if (!live) return asset;
            return {
              ...asset,
              name:
                asset.market === 'TADAWUL' && live.officialName
                  ? live.officialName
                  : asset.name,
              sector:
                asset.market === 'TADAWUL' &&
                live.officialSector &&
                (!asset.sector || asset.sector === 'عام' || asset.sector === 'السوق السعودي')
                  ? live.officialSector
                  : asset.sector,
              currentPrice: live.price,
              changePercent: live.changePercent,
              dividendYieldPercent:
                typeof live.dividendYieldPercent === 'number' && live.dividendYieldPercent > 0
                  ? live.dividendYieldPercent
                  : asset.dividendYieldPercent,
              priceSource: live.sourceName,
              lastUpdatedAt: result.updatedAt,
            };
          }),
        }));
        setPriceSources(result.sources || []);
        setLastSyncedAt(result.updatedAt);
      } catch (err) {
        setSyncError(
          err instanceof Error ? err.message : 'تعذر تحديث الأسعار من المصادر الموثوقة حالياً.'
        );
      } finally {
        setIsRefreshingPrices(false);
      }
    },
    [portfolio.assets]
  );

  // Automatically fetch latest stock prices from trusted web sources whenever the app opens
  useEffect(() => {
    if (hasAutoSyncedOnOpen.current) return;
    hasAutoSyncedOnOpen.current = true;
    if (portfolio.assets.length > 0) {
      void handleRefreshPrices(portfolio.assets);
    }
  }, [handleRefreshPrices, portfolio.assets]);

  const handleRunZakatResearch = useCallback(async () => {
    if (summary.holdings.length === 0) return;
    setIsResearchingZakat(true);
    setZakatError(null);
    try {
      const targetAssets = summary.holdings.map((h) => h.asset);
      const res = await researchPortfolioZakat(targetAssets);
      setPortfolio((prev) => ({
        ...prev,
        assets: prev.assets.map((asset) => {
          const item = res.results[asset.symbol.toUpperCase()];
          if (!item) return asset;
          return {
            ...asset,
            zakatStatus: item.zakatStatus,
            zakatNote: item.zakatNote,
            purificationRatioPercent: item.purificationRatioPercent,
            dividendMonths:
              item.dividendMonths && item.dividendMonths.length > 0
                ? item.dividendMonths
                : asset.dividendMonths,
            dividendYieldPercent:
              typeof item.dividendYieldPercent === 'number' && item.dividendYieldPercent > 0
                ? item.dividendYieldPercent
                : asset.dividendYieldPercent,
          };
        }),
      }));
      setZakatSources(res.sources || []);
      setZakatCheckedAt(res.checkedAt);
      markUserMutation();
    } catch (err) {
      setZakatError(
        err instanceof Error ? err.message : 'تعذر فحص حالة الزكاة من المواقع الموثوقة حالياً.'
      );
    } finally {
      setIsResearchingZakat(false);
    }
  }, [markUserMutation, summary.holdings]);

  const handleUpdateAssetZakat = (
    symbol: string,
    patch: Partial<Pick<StockAsset, 'zakatStatus' | 'zakatNote' | 'purificationRatioPercent'>>
  ) => {
    const symUpper = symbol.toUpperCase();
    setPortfolio((prev) => ({
      ...prev,
      assets: prev.assets.map((a) =>
        a.symbol.toUpperCase() === symUpper ? { ...a, ...patch } : a
      ),
    }));
    markUserMutation();
  };

  const handleChangeZakatSettings = (next: ZakatSettings) => {
    setZakatSettings(next);
    markUserMutation();
  };

  const handleChangeMonthlyGoal = (nextGoal: number) => {
    setMonthlyDividendGoalSar(nextGoal);
    markUserMutation();
  };

  const handleOpenModal = (opts?: {
    type?: TransactionType;
    symbol?: string;
    preferProfits?: boolean;
    prefillWatchlistItem?: WatchlistItem | null;
  }) => {
    setModalState({
      open: true,
      type: opts?.type ?? 'buy',
      symbol: opts?.symbol,
      preferProfits: opts?.preferProfits,
      prefillWatchlistItem: opts?.prefillWatchlistItem ?? null,
    });
  };

  const handleAddWatchlistItem = (item: WatchlistItem) => {
    setWatchlist((prev) => {
      const filtered = prev.filter((w) => w.symbol.toUpperCase() !== item.symbol.toUpperCase());
      return [item, ...filtered];
    });
    markUserMutation();
  };

  const handleUpdateWatchlistTarget = (symbol: string, targetPrice: number) => {
    const symUpper = symbol.toUpperCase();
    setWatchlist((prev) =>
      prev.map((w) => (w.symbol.toUpperCase() === symUpper ? { ...w, targetPrice } : w))
    );
    markUserMutation();
  };

  const handleUpdateWatchlistPrices = (pricesBySymbol: Record<string, number>) => {
    setWatchlist((prev) =>
      prev.map((w) => {
        const nextPrice = pricesBySymbol[w.symbol.toUpperCase()];
        return typeof nextPrice === 'number' && nextPrice > 0
          ? { ...w, currentPrice: nextPrice }
          : w;
      })
    );
  };

  const handleDeleteWatchlistItem = (symbol: string) => {
    const symUpper = symbol.toUpperCase();
    setWatchlist((prev) => prev.filter((w) => w.symbol.toUpperCase() !== symUpper));
    markUserMutation();
  };

  const handleBuyFromWatchlist = (item: WatchlistItem) => {
    handleOpenModal({
      type: 'buy',
      preferProfits: summary.availableProfitPoolSar > 0,
      prefillWatchlistItem: item,
    });
  };

  const handleAddTransaction = (payload: {
    transaction: Omit<PortfolioTransaction, 'id'>;
    newAsset?: StockAsset;
  }) => {
    const newTx: PortfolioTransaction = {
      ...payload.transaction,
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };
    let nextAssetsList: StockAsset[] = [];
    setPortfolio((prev) => {
      const nextAssets = payload.newAsset
        ? [...prev.assets, payload.newAsset]
        : prev.assets;
      nextAssetsList = nextAssets;
      return {
        assets: nextAssets,
        transactions: [...prev.transactions, newTx],
      };
    });
    markUserMutation();
    if (payload.newAsset) {
      void handleRefreshPrices([payload.newAsset]);
    } else if (nextAssetsList.length > 0 && payload.transaction.type === 'buy') {
      const target = nextAssetsList.find(
        (a) => canonicalSymbolKey(a.symbol) === canonicalSymbolKey(payload.transaction.symbol)
      );
      if (target) {
        void handleRefreshPrices([target]);
      }
    }
  };

  const handleDeleteTransaction = (id: string) => {
    setPortfolio((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((tx) => tx.id !== id),
    }));
    markUserMutation();
  };

  const handleDeleteStock = (symbol: string) => {
    setPortfolio((prev) => removeStockFromPortfolio(prev, symbol));
    const targetKey = canonicalSymbolKey(symbol);
    setDividendAnnouncements((prev) =>
      prev.filter((ann) => canonicalSymbolKey(ann.symbol) !== targetKey)
    );
    markUserMutation();
  };

  const handleAddDividendAnnouncement = (
    payload: Omit<DividendAnnouncement, 'id' | 'createdAt'>
  ) => {
    const cleanSym = canonicalSymbolKey(payload.symbol);
    const safeDate = payload.eligibilityDate.replace(/[^0-9]/g, '').slice(0, 8);
    const newAnn: DividendAnnouncement = {
      ...payload,
      id: `ann_${cleanSym}_${safeDate}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    };

    const currentToday = getLocalTodayIso();
    const reconciled = reconcileDueDividendAnnouncements({
      announcements: [newAnn],
      transactions: portfolio.transactions,
      assets: portfolio.assets,
      todayIso: currentToday,
    });

    if (reconciled.addedTransactions.length > 0) {
      setPortfolio((prev) => {
        const existingIds = new Set(prev.transactions.map((tx) => tx.id));
        const uniqueAdded = reconciled.addedTransactions.filter((tx) => !existingIds.has(tx.id));
        if (uniqueAdded.length === 0) return prev;
        return {
          ...prev,
          transactions: [...prev.transactions, ...uniqueAdded],
        };
      });
    } else if (reconciled.remainingAnnouncements.length > 0) {
      setDividendAnnouncements((prev) =>
        [...prev, ...reconciled.remainingAnnouncements].sort((a, b) =>
          a.eligibilityDate.localeCompare(b.eligibilityDate)
        )
      );
    }
    markUserMutation();
  };

  const handleDeleteDividendAnnouncement = (id: string) => {
    const target = latestStateRef.current.dividendAnnouncements.find((ann) => ann.id === id);
    if (target) {
      const dedupeKey = buildAnnouncementDedupeKey(
        target.symbol,
        target.eligibilityDate,
        target.dividendPerShare
      );
      const symDateKey = `${canonicalSymbolKey(target.symbol)}|${target.eligibilityDate.slice(0, 10)}`;
      setDismissedDividendKeys((prev) => Array.from(new Set([...prev, dedupeKey, symDateKey])));
    }
    setDividendAnnouncements((prev) => prev.filter((ann) => ann.id !== id));
    markUserMutation();
  };

  const handleAcceptDetectedDividend = (item: FetchedDividendAnnouncement) => {
    handleAddDividendAnnouncement({
      symbol: item.symbol,
      dividendPerShare: item.dividendPerShare,
      currency: item.currency,
      eligibilityDate: item.eligibilityDate,
      paymentDate: item.paymentDate,
      note: item.note || `توزيع أرباح رسمي (${item.sourceName ?? 'تداول'})`,
    });
  };

  const handleAcceptAllDetectedDividends = () => {
    if (detectedRecentDividends.length === 0) return;
    const currentToday = getLocalTodayIso();
    const batchAnnouncements: DividendAnnouncement[] = detectedRecentDividends.map((item) => {
      const cleanSym = canonicalSymbolKey(item.symbol);
      const safeDate = item.eligibilityDate.replace(/[^0-9]/g, '').slice(0, 8);
      return {
        id: `ann_accept_${cleanSym}_${safeDate}_${Math.random().toString(36).slice(2, 6)}`,
        symbol: item.symbol,
        dividendPerShare: item.dividendPerShare,
        currency: item.currency,
        eligibilityDate: item.eligibilityDate,
        paymentDate: item.paymentDate,
        note: item.note || `توزيع أرباح رسمي (${item.sourceName ?? 'تداول'})`,
        createdAt: new Date().toISOString(),
      };
    });

    const reconciled = reconcileDueDividendAnnouncements({
      announcements: batchAnnouncements,
      transactions: portfolio.transactions,
      assets: portfolio.assets,
      todayIso: currentToday,
    });

    if (reconciled.addedTransactions.length > 0) {
      setPortfolio((prev) => {
        const existingIds = new Set(prev.transactions.map((tx) => tx.id));
        const uniqueAdded = reconciled.addedTransactions.filter((tx) => !existingIds.has(tx.id));
        if (uniqueAdded.length === 0) return prev;
        return {
          ...prev,
          transactions: [...prev.transactions, ...uniqueAdded],
        };
      });
      markUserMutation();
    }
  };

  const handleDismissDetectedDividend = (item: FetchedDividendAnnouncement) => {
    const dedupeKey = buildAnnouncementDedupeKey(
      item.symbol,
      item.eligibilityDate,
      item.dividendPerShare
    );
    const symDateKey = `${canonicalSymbolKey(item.symbol)}|${item.eligibilityDate.slice(0, 10)}`;
    setDismissedDividendKeys((prev) => Array.from(new Set([...prev, dedupeKey, symDateKey])));
  };

  const handleDepositCash = (payload: { amountSar: number; date: string; note: string }) => {
    const amount = Math.max(0, payload.amountSar);
    if (amount <= 0) return;
    const rounded = Math.round(amount * 100) / 100;
    const depositTx: PortfolioTransaction = {
      id: `tx-deposit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: payload.date,
      type: 'deposit',
      symbol: WALLET_DEPOSIT_SYMBOL,
      totalAmountSar: rounded,
      fundingSource: 'capital',
      capitalFundedAmountSar: rounded,
      note: payload.note || 'إيداع رصيد نقدي يدوي في المحفظة',
    };
    setPortfolio((prev) => ({
      ...prev,
      transactions: [...prev.transactions, depositTx],
    }));
    markUserMutation();
  };

  const handleUpdateTransactionTotal = (txId: string, nextTotalSar: number) => {
    if (!Number.isFinite(nextTotalSar) || nextTotalSar < 0) return;
    setPortfolio((prev) => {
      let changed = false;
      const nextTransactions = prev.transactions.map((tx) => {
        if (tx.id !== txId) return tx;
        if (tx.type !== 'sell' && tx.type !== 'dividend' && tx.type !== 'deposit') return tx;
        const matchedAsset = prev.assets.find(
          (a) => canonicalSymbolKey(a.symbol) === canonicalSymbolKey(tx.symbol)
        );
        changed = true;
        return updateTransactionTotalAmount(tx, nextTotalSar, matchedAsset?.currency ?? 'SAR');
      });
      if (!changed) return prev;
      return {
        ...prev,
        transactions: nextTransactions,
      };
    });
    markUserMutation();
  };

  const handleWithdrawProfits = (payload: { amountSar: number; date: string; note: string }) => {
    const amount = Math.max(0, payload.amountSar);
    if (amount <= 0) return;
    const withdrawalTx: PortfolioTransaction = {
      id: `tx-withdraw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: payload.date,
      type: 'withdrawal',
      symbol: PROFIT_WITHDRAWAL_SYMBOL,
      totalAmountSar: Math.round(amount * 100) / 100,
      fundingSource: 'profits',
      profitFundedAmountSar: Math.round(amount * 100) / 100,
      note: payload.note || 'سحب نقدي من المحفظة',
    };
    setPortfolio((prev) => ({
      ...prev,
      transactions: [...prev.transactions, withdrawalTx],
    }));
    markUserMutation();
  };

  const handleStatementImportConfirm = (payload: {
    mode: 'merge' | 'replace';
    newAssets: StockAsset[];
    transactions: PortfolioTransaction[];
  }) => {
    let nextAssetsList: StockAsset[] = [];
    setPortfolio((prev) => {
      if (payload.mode === 'replace') {
        nextAssetsList = payload.newAssets;
        return {
          assets: payload.newAssets,
          transactions: payload.transactions,
        };
      }
      const existingBySym = new Set(prev.assets.map((a) => a.symbol.toUpperCase()));
      const mergedAssets = [
        ...prev.assets,
        ...payload.newAssets.filter((a) => !existingBySym.has(a.symbol.toUpperCase())),
      ];
      nextAssetsList = mergedAssets;
      return {
        assets: mergedAssets,
        transactions: [...prev.transactions, ...payload.transactions],
      };
    });
    markUserMutation();
    setActiveTab('overview');
    if (nextAssetsList.length > 0) {
      void handleRefreshPrices(nextAssetsList);
    }
  };

  const handleLoadExample10050 = () => {
    setPortfolio(EXAMPLE_100_50_PORTFOLIO);
    markUserMutation();
    setActiveTab('overview');
  };

  const handleRestoreSeed = () => {
    setPortfolio(SEED_PORTFOLIO);
    markUserMutation();
    setActiveTab('overview');
  };

  const handleDeleteData = async (scope: DeleteDataScope) => {
    pendingCloudSaveRef.current = false;
    localMutationSeqRef.current += 1;
    const seqAtDelete = localMutationSeqRef.current;

    const nextSnapshot = applyDeleteScope(
      {
        portfolio,
        watchlist,
        zakatSettings,
        monthlyDividendGoalSar,
      },
      scope
    );

    try {
      setPortfolio(nextSnapshot.portfolio);
      setWatchlist(nextSnapshot.watchlist);
      setZakatSettings(nextSnapshot.zakatSettings);
      setMonthlyDividendGoalSar(nextSnapshot.monthlyDividendGoalSar);
      const nextAnnouncements = scope === 'portfolio' || scope === 'all' ? [] : dividendAnnouncements;
      if (scope === 'portfolio' || scope === 'all') {
        setDividendAnnouncements([]);
        setRawFetchedDividends([]);
        setDismissedDividendKeys([]);
        lastAutoCheckedDividendsKeyRef.current = '';
      }

      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSnapshot.portfolio));
        window.localStorage.setItem(WATCHLIST_KEY, JSON.stringify(nextSnapshot.watchlist));
        if (scope === 'portfolio' || scope === 'all') {
          window.localStorage.setItem(DIVIDEND_ANNOUNCEMENTS_KEY, JSON.stringify([]));
          window.localStorage.removeItem(DISMISSED_DIVIDENDS_KEY);
        }
        if (scope === 'all') {
          window.localStorage.removeItem(ZAKAT_SETTINGS_KEY);
          window.localStorage.removeItem(MONTHLY_GOAL_KEY);
        }
      } catch {
        // Ignore storage errors
      }

      if (user) {
        isSavingCloudRef.current = true;
        deferredRealtimeMetaRef.current = null;
        setCloudSyncState('syncing');
        setCloudSyncError(null);
        try {
          const committedMs =
            scope === 'all'
              ? await deleteCloudPortfolio(user.uid)
              : await saveCloudPortfolio(user.uid, {
                  portfolio: nextSnapshot.portfolio,
                  zakatSettings: nextSnapshot.zakatSettings,
                  monthlyDividendGoalSar: nextSnapshot.monthlyDividendGoalSar,
                  watchlist: nextSnapshot.watchlist,
                  dividendAnnouncements: nextAnnouncements,
                });
          lastFlushedMutationSeqRef.current = seqAtDelete;
          writeStoredSyncMeta({
            uid: user.uid,
            lastSyncedCloudUpdatedAtMs: committedMs ?? Date.now(),
            hasUnsyncedLocalChanges: false,
          });
          cloudReadyRef.current = true;
          setCloudSyncState('synced');
        } finally {
          isSavingCloudRef.current = false;
        }
      }

      if (scope === 'portfolio' || scope === 'all') {
        setPriceSources([]);
        setZakatSources([]);
        setActiveTab('overview');
      }
    } catch {
      if (user) {
        const prevMeta = readStoredSyncMeta(user.uid);
        writeStoredSyncMeta({
          uid: user.uid,
          lastSyncedCloudUpdatedAtMs: prevMeta?.lastSyncedCloudUpdatedAtMs ?? null,
          hasUnsyncedLocalChanges: true,
        });
      }
      setCloudSyncState('error');
      setCloudSyncError('تم حذف البيانات محلياً لكن تعذر تحديث النسخة السحابية. اضغط «مزامنة» لإعادة المحاولة.');
      throw new Error('تعذر إتمام حذف النسخة السحابية حالياً. يرجى المحاولة مجدداً.');
    }
  };

  const handleExportJson = () => {
    const blob = new Blob(
      [JSON.stringify({ ...portfolio, zakatSettings, monthlyDividendGoalSar, watchlist }, null, 2)],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `namaa-portfolio-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (rawJson: string): { ok: boolean; message: string } => {
    try {
      const parsed = JSON.parse(rawJson) as Partial<PortfolioState> & {
        zakatSettings?: Partial<ZakatSettings>;
        monthlyDividendGoalSar?: number;
        watchlist?: WatchlistItem[];
      };
      if (!Array.isArray(parsed.assets) || !Array.isArray(parsed.transactions)) {
        return { ok: false, message: 'صيغة الملف غير صالحة. يرجى اختيار ملف محفظة نماء.' };
      }
      setPortfolio({ assets: parsed.assets, transactions: parsed.transactions });
      if (parsed.zakatSettings) {
        setZakatSettings((prev) => ({
          excludeCompanyPaidZakat:
            typeof parsed.zakatSettings?.excludeCompanyPaidZakat === 'boolean'
              ? parsed.zakatSettings.excludeCompanyPaidZakat
              : prev.excludeCompanyPaidZakat,
          zakatBasis:
            parsed.zakatSettings?.zakatBasis === 'full_market_value'
              ? 'full_market_value'
              : 'zakatable_pool_25',
        }));
      }
      if (typeof parsed.monthlyDividendGoalSar === 'number' && parsed.monthlyDividendGoalSar >= 100) {
        setMonthlyDividendGoalSar(Math.round(parsed.monthlyDividendGoalSar));
      }
      if (Array.isArray(parsed.watchlist)) {
        setWatchlist(parsed.watchlist);
      }
      markUserMutation();
      return { ok: true, message: 'تم استيراد المحفظة بنجاح وتحديث كافة الحسابات.' };
    } catch {
      return { ok: false, message: 'تعذر قراءة الملف. تأكد أنه ملف JSON سليم.' };
    }
  };

  const activeNavTitle =
    NAV_ITEMS.find((item) => item.id === activeTab)?.label ?? 'المحفظة والأسهم';

  return (
    <div className="min-h-screen bg-[#F6F6F3] text-slate-900">
      <div className="no-print mx-auto flex min-h-screen max-w-[1440px]">
        {/* Desktop Right-Side Navigation Sidebar (RTL, sticky viewport height, collapsible) */}
        {isSidebarOpen && (
          <aside
            data-testid="desktop-sidebar"
            className="hidden w-64 shrink-0 flex-col border-l border-stone-200 bg-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:overflow-y-auto"
          >
            <div className="flex h-16 items-center justify-between px-5 border-b border-stone-200">
              <a
                href="#top"
                onClick={(e) => {
                  e.preventDefault();
                  setActiveTab('overview');
                }}
                className="flex items-center gap-2.5 text-xl font-bold tracking-tight text-slate-950 whitespace-nowrap"
              >
                <img
                  src="/icon.svg"
                  alt=""
                  aria-hidden="true"
                  className="h-7 w-7 rounded-lg shrink-0"
                />
                <span>نماء</span>
              </a>
              <button
                type="button"
                onClick={() => setIsSidebarOpen(false)}
                aria-label="إخفاء القائمة الجانبية"
                title="إخفاء القائمة"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-stone-100 hover:text-slate-900"
              >
                <PanelRightClose className="h-4.5 w-4.5" />
              </button>
            </div>

          <nav aria-label="التنقل الرئيسي" className="flex-1 space-y-1 p-4">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#0F5132] text-white'
                      : 'text-slate-600 hover:bg-stone-100 hover:text-slate-950'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Compact Free-Shares Summary, Cloud Sync Account & PWA Install inside Sidebar Footer */}
          <div className="border-t border-stone-200 p-4 space-y-3">
            <div className="space-y-1">
              <div className="text-xs text-slate-500">الأسهم المجانية من الأرباح</div>
              <div className="text-lg font-bold text-[#0F5132]">
                <Money
                  value={summary.totalFreeSharesMarketValueSar}
                  unitClassName="text-xs font-sans font-normal text-emerald-800/70"
                />
              </div>
              <div className="text-[11px] text-slate-500">
                استثمار طويل المدى · بدون مضاربة
              </div>
            </div>

            <AccountSyncControl
              variant="sidebar"
              user={user}
              isAuthLoading={isAuthLoading}
              syncState={cloudSyncState}
              syncErrorMessage={cloudSyncError}
              onOpenAuth={() => setIsAuthModalOpen(true)}
              onSignOut={() => void handleSignOut()}
              onManualSync={() => void handleManualCloudSync()}
              onEmailSignIn={handleEmailSignIn}
              onEmailSignUp={handleEmailSignUp}
              onPasswordReset={handlePasswordReset}
              onGoogleSignIn={handleGoogleSignIn}
            />

            <PWAInstallButton variant="sidebar" />

            <button
              type="button"
              onClick={() => setIsDeleteDataModalOpen(true)}
              className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200/80 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>حذف البيانات</span>
            </button>
          </div>
          </aside>
        )}

        {/* Main Workspace Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Sticky Top Bar (Compact 56px on Mobile, 64px on Desktop) */}
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-stone-200 bg-white/95 px-4 backdrop-blur-md sm:px-6 lg:h-16">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                data-testid="toggle-sidebar-btn"
                onClick={() => setIsSidebarOpen((prev) => !prev)}
                aria-label={isSidebarOpen ? 'إخفاء القائمة الجانبية' : 'إظهار القائمة الجانبية'}
                aria-expanded={isSidebarOpen}
                title={isSidebarOpen ? 'إخفاء القائمة' : 'إظهار القائمة'}
                className="hidden lg:inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-stone-100 hover:text-slate-950 shrink-0 whitespace-nowrap"
              >
                {isSidebarOpen ? (
                  <>
                    <PanelRightClose className="h-4 w-4 text-slate-600" />
                    <span>إخفاء القائمة</span>
                  </>
                ) : (
                  <>
                    <PanelRightOpen className="h-4 w-4 text-[#0F5132]" />
                    <span>إظهار القائمة</span>
                  </>
                )}
              </button>
              <img
                src="/icon.svg"
                alt=""
                aria-hidden="true"
                className={`h-6 w-6 rounded-md shrink-0 ${isSidebarOpen ? 'lg:hidden' : ''}`}
              />
              <span
                className={`text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0 ${
                  isSidebarOpen ? 'lg:hidden' : ''
                }`}
              >
                نماء
              </span>
              <span
                aria-hidden="true"
                className={`text-stone-300 ${isSidebarOpen ? 'lg:hidden' : ''}`}
              >
                /
              </span>
              <h1 className="truncate text-sm font-bold text-slate-900 sm:text-base">
                {activeNavTitle}
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <AccountSyncControl
                variant="header"
                forceShowOnDesktop={!isSidebarOpen}
                user={user}
                isAuthLoading={isAuthLoading}
                syncState={cloudSyncState}
                syncErrorMessage={cloudSyncError}
                onOpenAuth={() => setIsAuthModalOpen(true)}
                onSignOut={() => void handleSignOut()}
                onManualSync={() => void handleManualCloudSync()}
              />
              <PWAInstallButton variant="header" />
              <button
                type="button"
                onClick={() => handleOpenModal({ type: 'buy' })}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0F5132] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0B3D26] sm:px-4 sm:text-sm whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>عملية جديدة</span>
              </button>
            </div>
          </header>

          {/* Scrollable Main Content (with bottom padding for mobile nav bar) */}
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 pb-24 sm:px-6 sm:py-6 lg:pb-10">
            {activeTab === 'overview' && (
              <OverviewView
                summary={summary}
                assets={portfolio.assets}
                transactions={portfolio.transactions}
                pendingAnnouncements={dividendAnnouncements}
                detectedRecentDividends={detectedRecentDividends}
                isCheckingDividends={isCheckingDividends}
                isRefreshingPrices={isRefreshingPrices}
                lastSyncedAt={lastSyncedAt}
                priceSources={priceSources}
                syncError={syncError}
                onRefreshPrices={() => {
                  void handleRefreshPrices();
                  void handleCheckLiveDividends();
                }}
                onCheckLiveDividends={() => void handleCheckLiveDividends()}
                onAcceptDetectedDividend={handleAcceptDetectedDividend}
                onAcceptAllDetectedDividends={handleAcceptAllDetectedDividends}
                onDismissDetectedDividend={handleDismissDetectedDividend}
                onOpenModal={handleOpenModal}
                onOpenProfitModal={({ mode, symbol }) =>
                  setProfitModalState({ open: true, mode, symbol })
                }
                onDeleteAnnouncement={handleDeleteDividendAnnouncement}
                onUpdateTransactionTotal={handleUpdateTransactionTotal}
                onLoadExample10050={handleLoadExample10050}
                onOpenAdvisor={() => setActiveTab('advisor')}
                onOpenStatementImport={() => setIsStatementModalOpen(true)}
                onOpenReport={() => setIsReportModalOpen(true)}
                onDeleteStock={handleDeleteStock}
                onOpenDeleteData={() => setIsDeleteDataModalOpen(true)}
              />
            )}

            {activeTab === 'analytics' && (
              <AnalyticsView
                summary={summary}
                monthlyDividendGoalSar={monthlyDividendGoalSar}
                onChangeMonthlyGoal={handleChangeMonthlyGoal}
                watchlist={watchlist}
                onAddWatchlistItem={handleAddWatchlistItem}
                onUpdateWatchlistTarget={handleUpdateWatchlistTarget}
                onUpdateWatchlistPrices={handleUpdateWatchlistPrices}
                onDeleteWatchlistItem={handleDeleteWatchlistItem}
                onBuyFromWatchlist={handleBuyFromWatchlist}
                onOpenModal={handleOpenModal}
                onLoadExample10050={handleLoadExample10050}
                onRestoreSeed={handleRestoreSeed}
                onClearPortfolio={() => setIsDeleteDataModalOpen(true)}
                onExportJson={handleExportJson}
                onImportJson={handleImportJson}
              />
            )}

            {activeTab === 'zakat' && (
              <ZakatView
                summary={summary}
                zakatSettings={zakatSettings}
                onChangeZakatSettings={handleChangeZakatSettings}
                onUpdateAssetZakat={handleUpdateAssetZakat}
                onRunZakatResearch={handleRunZakatResearch}
                isResearchingZakat={isResearchingZakat}
                zakatSources={zakatSources}
                zakatCheckedAt={zakatCheckedAt}
                zakatError={zakatError}
                onOpenReport={() => setIsReportModalOpen(true)}
              />
            )}

            {activeTab === 'ledger' && (
              <LedgerView
                transactions={portfolio.transactions}
                assets={portfolio.assets}
                summary={summary}
                onDeleteTransaction={handleDeleteTransaction}
                onUpdateTransactionTotal={handleUpdateTransactionTotal}
                onOpenModal={handleOpenModal}
                onOpenStatementImport={() => setIsStatementModalOpen(true)}
                onOpenDeleteData={() => setIsDeleteDataModalOpen(true)}
              />
            )}

            {activeTab === 'advisor' && <AdvisorView summary={summary} />}
          </main>
        </div>
      </div>

      {/* Mobile Fixed Bottom Tab Bar (5 crisp tabs) */}
      <nav
        aria-label="شريط التنقل السفلي"
        className="no-print fixed right-0 bottom-0 left-0 z-40 border-t border-stone-200 bg-white/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <div className="grid h-16 grid-cols-5 items-center">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-1 transition-colors ${
                  isActive ? 'text-[#0F5132]' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={isActive ? 2.4 : 1.8} />
                <span className="text-[11px] font-semibold whitespace-nowrap">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Responsive Add Transaction / Dividend / Bonus / Split / Sell Modal */}
      <TransactionModal
        isOpen={modalState.open}
        initialType={modalState.type}
        initialSymbol={modalState.symbol}
        preferProfits={modalState.preferProfits}
        prefillWatchlistItem={modalState.prefillWatchlistItem}
        assets={portfolio.assets}
        availableProfitPoolSar={summary.availableProfitPoolSar}
        holdingSharesBySymbol={holdingSharesBySymbol}
        onClose={() => setModalState((prev) => ({ ...prev, open: false, prefillWatchlistItem: null }))}
        onSubmit={handleAddTransaction}
      />

      {/* Wallet Deposit, Announced Dividends & Withdrawal Modal */}
      <ProfitActionsModal
        isOpen={profitModalState.open}
        initialMode={profitModalState.mode}
        initialSymbol={profitModalState.symbol}
        holdings={summary.holdings}
        assets={portfolio.assets}
        transactions={portfolio.transactions}
        walletBalanceSar={summary.walletBalanceSar}
        pendingAnnouncements={dividendAnnouncements}
        onClose={() => setProfitModalState((prev) => ({ ...prev, open: false }))}
        onDepositCash={handleDepositCash}
        onAddAnnouncement={handleAddDividendAnnouncement}
        onDeleteAnnouncement={handleDeleteDividendAnnouncement}
        onWithdrawProfits={handleWithdrawProfits}
      />

      {/* AI Brokerage Statement Importer & Chronological Profit/Capital Classifier */}
      <StatementImportModal
        isOpen={isStatementModalOpen}
        existingAssets={portfolio.assets}
        currentAvailableProfitPoolSar={summary.availableProfitPoolSar}
        onClose={() => setIsStatementModalOpen(false)}
        onImportConfirm={handleStatementImportConfirm}
      />

      {/* Printable Annual Investor & Zakat PDF Report Modal */}
      <InvestorReportModal
        isOpen={isReportModalOpen}
        summary={summary}
        zakatSettings={zakatSettings}
        monthlyDividendGoalSar={monthlyDividendGoalSar}
        onClose={() => setIsReportModalOpen(false)}
      />

      {/* Universal Email & Google Cloud Sync Auth Modal */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onEmailSignIn={handleEmailSignIn}
        onEmailSignUp={handleEmailSignUp}
        onPasswordReset={handlePasswordReset}
        onGoogleSignIn={handleGoogleSignIn}
      />

      {/* Scoped Local + Cloud Data Deletion Modal */}
      <DeleteDataModal
        isOpen={isDeleteDataModalOpen}
        onClose={() => setIsDeleteDataModalOpen(false)}
        onConfirmDelete={handleDeleteData}
        assetsCount={portfolio.assets.length}
        transactionsCount={portfolio.transactions.length}
        watchlistCount={watchlist.length}
        isSignedIn={Boolean(user)}
        userEmail={user?.email}
      />

      {/* Non-intrusive Offline Connectivity Indicator */}
      <div className="no-print">
        <OfflineIndicator />
      </div>
    </div>
  );
}
