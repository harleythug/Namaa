import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  LayoutGrid,
  Plus,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type {
  ActiveTab,
  GroundedSource,
  PortfolioTransaction,
  StockAsset,
  TransactionType,
} from './types/portfolio';
import {
  EXAMPLE_100_50_PORTFOLIO,
  SEED_PORTFOLIO,
  type PortfolioState,
} from './data/seedPortfolio';
import { calculatePortfolioSummary } from './utils/portfolioMath';
import { refreshLivePrices } from './services/api';
import { OverviewView } from './components/OverviewView';
import { LedgerView } from './components/LedgerView';
import { AdvisorView } from './components/AdvisorView';
import { SnowballView } from './components/SnowballView';
import { TransactionModal } from './components/TransactionModal';
import { StatementImportModal } from './components/StatementImportModal';
import { Money } from './components/Formatters';

const STORAGE_KEY = 'namaa_investment_portfolio_v1';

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

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  shortLabel: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'overview', label: 'المحفظة والأسهم', shortLabel: 'المحفظة', icon: LayoutGrid },
  { id: 'ledger', label: 'سجل العمليات والأرباح', shortLabel: 'السجل', icon: BookOpen },
  { id: 'advisor', label: 'المستشار الذكي', shortLabel: 'المستشار', icon: Sparkles },
  { id: 'snowball', label: 'الأثر التراكمي', shortLabel: 'التراكمي', icon: TrendingUp },
];

export default function App() {
  const [portfolio, setPortfolio] = useState<PortfolioState>(loadInitialPortfolio);
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [isRefreshingPrices, setIsRefreshingPrices] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [priceSources, setPriceSources] = useState<GroundedSource[]>([]);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [modalState, setModalState] = useState<{
    open: boolean;
    type: TransactionType;
    symbol?: string;
    preferProfits?: boolean;
  }>({ open: false, type: 'buy' });
  const [isStatementModalOpen, setIsStatementModalOpen] = useState(false);

  const hasAutoSyncedOnOpen = useRef(false);

  // Persist to localStorage automatically
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(portfolio));
    } catch {
      // Ignore quota errors cleanly
    }
  }, [portfolio]);

  const summary = useMemo(
    () => calculatePortfolioSummary(portfolio.assets, portfolio.transactions),
    [portfolio.assets, portfolio.transactions]
  );

  const holdingSharesBySymbol = useMemo(() => {
    const map: Record<string, number> = {};
    for (const h of summary.holdings) {
      map[h.asset.symbol.toUpperCase()] = h.totalShares;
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
            const live = result.prices[asset.symbol.toUpperCase()];
            if (!live) return asset;
            return {
              ...asset,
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

  const handleOpenModal = (opts?: {
    type?: TransactionType;
    symbol?: string;
    preferProfits?: boolean;
  }) => {
    setModalState({
      open: true,
      type: opts?.type ?? 'buy',
      symbol: opts?.symbol,
      preferProfits: opts?.preferProfits,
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

  const handleClearPortfolio = () => {
    setPortfolio({ assets: [], transactions: [] });
    setActiveTab('overview');
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(portfolio, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `namaa-portfolio-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (rawJson: string): { ok: boolean; message: string } => {
    try {
      const parsed = JSON.parse(rawJson) as Partial<PortfolioState>;
      if (!Array.isArray(parsed.assets) || !Array.isArray(parsed.transactions)) {
        return { ok: false, message: 'صيغة الملف غير صالحة. يرجى اختيار ملف محفظة نماء.' };
      }
      setPortfolio({ assets: parsed.assets, transactions: parsed.transactions });
      return { ok: true, message: 'تم استيراد المحفظة بنجاح وتحديث كافة الحسابات.' };
    } catch {
      return { ok: false, message: 'تعذر قراءة الملف. تأكد أنه ملف JSON سليم.' };
    }
  };

  const activeNavTitle =
    NAV_ITEMS.find((item) => item.id === activeTab)?.label ?? 'المحفظة والأسهم';

  return (
    <div className="min-h-screen bg-[#F6F6F3] text-slate-900">
      <div className="mx-auto flex min-h-screen max-w-[1440px]">
        {/* Desktop Right-Side Navigation Sidebar (RTL) */}
        <aside className="hidden w-64 shrink-0 flex-col border-l border-stone-200 bg-white lg:flex">
          <div className="flex h-16 items-center px-6 border-b border-stone-200">
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('overview');
              }}
              className="text-xl font-bold tracking-tight text-slate-950 whitespace-nowrap"
            >
              نماء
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

          {/* Compact Free-Shares Summary inside Sidebar Footer */}
          <div className="border-t border-stone-200 p-4 space-y-1.5">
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
        </aside>

        {/* Main Workspace Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Sticky Top Bar (Compact 56px on Mobile, 64px on Desktop — Clean 3-Zone Contract) */}
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-stone-200 bg-white/95 px-4 backdrop-blur-md sm:px-6 lg:h-16">
            <div className="flex items-center gap-3 min-w-0">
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

            <button
              type="button"
              onClick={() => handleOpenModal({ type: 'buy' })}
              className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0F5132] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0B3D26] sm:px-4 sm:text-sm whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>عملية جديدة</span>
            </button>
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
              />
            )}

            {activeTab === 'advisor' && <AdvisorView summary={summary} />}

            {activeTab === 'snowball' && (
              <SnowballView
                summary={summary}
                onLoadExample10050={handleLoadExample10050}
                onRestoreSeed={handleRestoreSeed}
                onClearPortfolio={handleClearPortfolio}
                onExportJson={handleExportJson}
                onImportJson={handleImportJson}
              />
            )}
          </main>
        </div>
      </div>

      {/* Mobile Fixed Bottom Tab Bar (64px height; top 56px + bottom 64px = 120px <= 14.2% of 844px!) */}
      <nav
        aria-label="شريط التنقل السفلي"
        className="fixed right-0 bottom-0 left-0 z-40 border-t border-stone-200 bg-white/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <div className="grid h-16 grid-cols-4 items-center">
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

      {/* Responsive Add Transaction / Dividend / Sell Modal */}
      <TransactionModal
        isOpen={modalState.open}
        initialType={modalState.type}
        initialSymbol={modalState.symbol}
        preferProfits={modalState.preferProfits}
        assets={portfolio.assets}
        availableProfitPoolSar={summary.availableProfitPoolSar}
        holdingSharesBySymbol={holdingSharesBySymbol}
        onClose={() => setModalState((prev) => ({ ...prev, open: false }))}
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
    </div>
  );
}
