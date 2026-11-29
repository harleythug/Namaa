import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  LayoutGrid,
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
import { calculatePortfolioSummary, canonicalSymbolKey } from './utils/portfolioMath';
import { refreshLivePrices, researchPortfolioZakat } from './services/api';
import { auth, googleProvider } from './firebase';
import {
  deleteCloudPortfolio,
  loadCloudPortfolio,
  saveCloudPortfolio,
} from './services/cloudSync';
import { OverviewView } from './components/OverviewView';
import { AnalyticsView } from './components/AnalyticsView';
import { ZakatView } from './components/ZakatView';
import { LedgerView } from './components/LedgerView';
import { AdvisorView } from './components/AdvisorView';
import { TransactionModal } from './components/TransactionModal';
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
  applyDeleteScope,
  removeStockFromPortfolio,
  type DeleteDataScope,
} from './utils/portfolioDeletion';

const STORAGE_KEY = 'namaa_investment_portfolio_v1';
const ZAKAT_SETTINGS_KEY = 'namaa_zakat_settings_v1';
const MONTHLY_GOAL_KEY = 'namaa_monthly_goal_v1';
const WATCHLIST_KEY = 'namaa_watchlist_v1';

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
  const isHydratingCloudRef = useRef(false);
  const cloudReadyRef = useRef(false);

  const [modalState, setModalState] = useState<{
    open: boolean;
    type: TransactionType;
    symbol?: string;
    preferProfits?: boolean;
    prefillWatchlistItem?: WatchlistItem | null;
  }>({ open: false, type: 'buy' });
  const [isStatementModalOpen, setIsStatementModalOpen] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isDeleteDataModalOpen, setIsDeleteDataModalOpen] = useState(false);

  const hasAutoSyncedOnOpen = useRef(false);
  const latestStateRef = useRef({
    portfolio,
    zakatSettings,
    monthlyDividendGoalSar,
    watchlist,
  });
  latestStateRef.current = {
    portfolio,
    zakatSettings,
    monthlyDividendGoalSar,
    watchlist,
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

  const hydrateOrPushCloudPortfolio = useCallback(async (signedInUser: User) => {
    setCloudSyncState('syncing');
    setCloudSyncError(null);
    try {
      const cloudData = await loadCloudPortfolio(signedInUser.uid);
      if (cloudData) {
        isHydratingCloudRef.current = true;
        setPortfolio(cloudData.portfolio);
        setZakatSettings(cloudData.zakatSettings);
        if (
          typeof cloudData.monthlyDividendGoalSar === 'number' &&
          cloudData.monthlyDividendGoalSar >= 100
        ) {
          setMonthlyDividendGoalSar(cloudData.monthlyDividendGoalSar);
        }
        if (Array.isArray(cloudData.watchlist)) {
          setWatchlist(cloudData.watchlist);
        }
        setTimeout(() => {
          isHydratingCloudRef.current = false;
        }, 0);
      } else {
        const snapshot = latestStateRef.current;
        await saveCloudPortfolio(signedInUser.uid, {
          portfolio: snapshot.portfolio,
          zakatSettings: snapshot.zakatSettings,
          monthlyDividendGoalSar: snapshot.monthlyDividendGoalSar,
          watchlist: snapshot.watchlist,
        });
      }
      cloudReadyRef.current = true;
      setCloudSyncState('synced');
    } catch {
      cloudReadyRef.current = false;
      setCloudSyncState('error');
      setCloudSyncError('تعذرت المزامنة السحابية مؤقتاً، بياناتك محفوظة محلياً.');
    }
  }, []);

  // Listen to Firebase Auth state and hydrate/push cloud portfolio immediately for any signed-in email or Google user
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

      await hydrateOrPushCloudPortfolio(nextUser);
    });

    return () => unsubscribe();
  }, [hydrateOrPushCloudPortfolio]);

  // Debounced auto-save to Firestore whenever signed-in user modifies portfolio, Zakat, goal, or watchlist
  useEffect(() => {
    if (!user || !cloudReadyRef.current || isHydratingCloudRef.current) return;

    const timer = window.setTimeout(async () => {
      setCloudSyncState('syncing');
      try {
        await saveCloudPortfolio(user.uid, {
          portfolio,
          zakatSettings,
          monthlyDividendGoalSar,
          watchlist,
        });
        setCloudSyncState('synced');
        setCloudSyncError(null);
      } catch {
        setCloudSyncState('error');
        setCloudSyncError('تعذر حفظ آخر تعديل سحابياً، سيُعاد الحفظ عند المزامنة.');
      }
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [user, portfolio, zakatSettings, monthlyDividendGoalSar, watchlist]);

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
    setCloudSyncState('syncing');
    setCloudSyncError(null);
    try {
      await saveCloudPortfolio(user.uid, {
        portfolio,
        zakatSettings,
        monthlyDividendGoalSar,
        watchlist,
      });
      cloudReadyRef.current = true;
      setCloudSyncState('synced');
    } catch {
      setCloudSyncState('error');
      setCloudSyncError('تعذرت المزامنة السحابية حالياً.');
    }
  };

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
    } catch (err) {
      setZakatError(
        err instanceof Error ? err.message : 'تعذر فحص حالة الزكاة من المواقع الموثوقة حالياً.'
      );
    } finally {
      setIsResearchingZakat(false);
    }
  }, [summary.holdings]);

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
  };

  const handleUpdateWatchlistTarget = (symbol: string, targetPrice: number) => {
    const symUpper = symbol.toUpperCase();
    setWatchlist((prev) =>
      prev.map((w) => (w.symbol.toUpperCase() === symUpper ? { ...w, targetPrice } : w))
    );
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
    setPortfolio((prev) => {
      const nextAssets = payload.newAsset
        ? [...prev.assets, payload.newAsset]
        : prev.assets;
      return {
        assets: nextAssets,
        transactions: [...prev.transactions, newTx],
      };
    });
  };

  const handleDeleteTransaction = (id: string) => {
    setPortfolio((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((tx) => tx.id !== id),
    }));
  };

  const handleDeleteStock = (symbol: string) => {
    setPortfolio((prev) => removeStockFromPortfolio(prev, symbol));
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
    setActiveTab('overview');
    if (nextAssetsList.length > 0) {
      void handleRefreshPrices(nextAssetsList);
    }
  };

  const handleLoadExample10050 = () => {
    setPortfolio(EXAMPLE_100_50_PORTFOLIO);
    setActiveTab('overview');
  };

  const handleRestoreSeed = () => {
    setPortfolio(SEED_PORTFOLIO);
    setActiveTab('overview');
  };

  const handleDeleteData = async (scope: DeleteDataScope) => {
    const nextSnapshot = applyDeleteScope(
      {
        portfolio,
        watchlist,
        zakatSettings,
        monthlyDividendGoalSar,
      },
      scope
    );

    isHydratingCloudRef.current = true;
    try {
      setPortfolio(nextSnapshot.portfolio);
      setWatchlist(nextSnapshot.watchlist);
      setZakatSettings(nextSnapshot.zakatSettings);
      setMonthlyDividendGoalSar(nextSnapshot.monthlyDividendGoalSar);

      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSnapshot.portfolio));
        window.localStorage.setItem(WATCHLIST_KEY, JSON.stringify(nextSnapshot.watchlist));
        if (scope === 'all') {
          window.localStorage.removeItem(ZAKAT_SETTINGS_KEY);
          window.localStorage.removeItem(MONTHLY_GOAL_KEY);
        }
      } catch {
        // Ignore storage errors
      }

      if (user) {
        setCloudSyncState('syncing');
        setCloudSyncError(null);
        if (scope === 'all') {
          await deleteCloudPortfolio(user.uid);
        } else {
          await saveCloudPortfolio(user.uid, {
            portfolio: nextSnapshot.portfolio,
            zakatSettings: nextSnapshot.zakatSettings,
            monthlyDividendGoalSar: nextSnapshot.monthlyDividendGoalSar,
            watchlist: nextSnapshot.watchlist,
          });
        }
        cloudReadyRef.current = true;
        setCloudSyncState('synced');
      }

      if (scope === 'portfolio' || scope === 'all') {
        setPriceSources([]);
        setZakatSources([]);
        setActiveTab('overview');
      }
    } catch {
      setCloudSyncState('error');
      setCloudSyncError('تم حذف البيانات محلياً لكن تعذر تحديث النسخة السحابية. اضغط «مزامنة» لإعادة المحاولة.');
      throw new Error('تعذر إتمام حذف النسخة السحابية حالياً. يرجى المحاولة مجدداً.');
    } finally {
      window.setTimeout(() => {
        isHydratingCloudRef.current = false;
      }, 0);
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
        {/* Desktop Right-Side Navigation Sidebar (RTL, sticky viewport height) */}
        <aside className="hidden w-64 shrink-0 flex-col border-l border-stone-200 bg-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:overflow-y-auto">
          <div className="flex h-16 items-center px-6 border-b border-stone-200">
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

        {/* Main Workspace Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Sticky Top Bar (Compact 56px on Mobile, 64px on Desktop) */}
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-stone-200 bg-white/95 px-4 backdrop-blur-md sm:px-6 lg:h-16">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/icon.svg"
                alt=""
                aria-hidden="true"
                className="h-6 w-6 rounded-md shrink-0 lg:hidden"
              />
              <span className="text-lg font-bold tracking-tight text-slate-950 lg:hidden whitespace-nowrap shrink-0">
                نماء
              </span>
              <span aria-hidden="true" className="text-stone-300 lg:hidden">
                /
              </span>
              <h1 className="truncate text-sm font-bold text-slate-900 sm:text-base">
                {activeNavTitle}
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <AccountSyncControl
                variant="header"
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
                isRefreshingPrices={isRefreshingPrices}
                lastSyncedAt={lastSyncedAt}
                priceSources={priceSources}
                syncError={syncError}
                onRefreshPrices={() => void handleRefreshPrices()}
                onOpenModal={handleOpenModal}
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
                onChangeMonthlyGoal={setMonthlyDividendGoalSar}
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
                onChangeZakatSettings={setZakatSettings}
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
