import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  Check,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Gift,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  DividendAnnouncement,
  FetchedDividendAnnouncement,
  GroundedSource,
  HoldingPosition,
  PortfolioSummary,
  PortfolioTransaction,
  StockAsset,
  TransactionType,
} from '../types/portfolio';
import {
  canonicalSymbolKey,
  formatShares,
  round2,
  stripTadawulSuffix,
} from '../utils/portfolioMath';
import {
  calculateAnnouncementPayoutSar,
  parseArabicNumber,
  WALLET_DEPOSIT_SYMBOL,
} from '../utils/dividendAnnouncements';
import { Money, SharesDisplay, SignedPercent } from './Formatters';
import type { ProfitModalMode } from './ProfitActionsModal';

interface OverviewViewProps {
  summary: PortfolioSummary;
  assets: StockAsset[];
  transactions: PortfolioTransaction[];
  pendingAnnouncements: DividendAnnouncement[];
  detectedRecentDividends: FetchedDividendAnnouncement[];
  isCheckingDividends: boolean;
  isRefreshingPrices: boolean;
  lastSyncedAt: string | null;
  priceSources: GroundedSource[];
  syncError: string | null;
  onRefreshPrices: () => void;
  onCheckLiveDividends: () => void;
  onAcceptDetectedDividend: (item: FetchedDividendAnnouncement) => void;
  onAcceptAllDetectedDividends: () => void;
  onDismissDetectedDividend: (item: FetchedDividendAnnouncement) => void;
  onOpenModal: (opts?: {
    type?: TransactionType;
    symbol?: string;
    preferProfits?: boolean;
  }) => void;
  onOpenProfitModal: (opts: { mode: ProfitModalMode; symbol?: string }) => void;
  onDeleteAnnouncement: (id: string) => void;
  onUpdateTransactionTotal: (txId: string, newTotalSar: number) => void;
  onLoadExample10050: () => void;
  onOpenAdvisor: () => void;
  onOpenStatementImport: () => void;
  onOpenReport: () => void;
  onDeleteStock: (symbol: string) => void;
  onOpenDeleteData: () => void;
}

type HoldingFilter = 'all' | 'has_free' | 'capital_only';

export function OverviewView({
  summary,
  assets,
  transactions,
  pendingAnnouncements,
  detectedRecentDividends,
  isCheckingDividends,
  isRefreshingPrices,
  lastSyncedAt,
  priceSources,
  syncError,
  onRefreshPrices,
  onCheckLiveDividends,
  onAcceptDetectedDividend,
  onAcceptAllDetectedDividends,
  onDismissDetectedDividend,
  onOpenModal,
  onOpenProfitModal,
  onDeleteAnnouncement,
  onUpdateTransactionTotal,
  onLoadExample10050,
  onOpenAdvisor,
  onOpenStatementImport,
  onOpenReport,
  onDeleteStock,
  onOpenDeleteData,
}: OverviewViewProps) {
  const [filter, setFilter] = useState<HoldingFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingWalletTxId, setEditingWalletTxId] = useState<string | null>(null);
  const [editingWalletAmountStr, setEditingWalletAmountStr] = useState('');

  const announcedBySymbol = useMemo(() => {
    const map = new Map<
      string,
      Array<{ announcement: DividendAnnouncement; payoutSar: number }>
    >();
    for (const ann of pendingAnnouncements) {
      const calc = calculateAnnouncementPayoutSar(ann, transactions, assets);
      const key = canonicalSymbolKey(ann.symbol);
      const list = map.get(key) ?? [];
      list.push({ announcement: ann, payoutSar: calc.payoutSar });
      map.set(key, list);
    }
    return map;
  }, [pendingAnnouncements, transactions, assets]);

  const totalPendingAnnouncedSar = useMemo(() => {
    let total = 0;
    for (const items of announcedBySymbol.values()) {
      for (const item of items) {
        total = round2(total + item.payoutSar);
      }
    }
    return total;
  }, [announcedBySymbol]);

  const detectedRecentWithPayouts = useMemo(() => {
    return detectedRecentDividends
      .map((item) => {
        const calc = calculateAnnouncementPayoutSar(
          {
            symbol: item.symbol,
            dividendPerShare: item.dividendPerShare,
            currency: item.currency,
            eligibilityDate: item.eligibilityDate,
          },
          transactions,
          assets
        );
        const matchedAsset = assets.find(
          (a) => canonicalSymbolKey(a.symbol) === canonicalSymbolKey(item.symbol)
        );
        return {
          item,
          payoutSar: calc.payoutSar,
          eligibleShares: calc.eligibleShares,
          displayName: matchedAsset?.name ?? item.companyName ?? stripTadawulSuffix(item.symbol),
        };
      })
      .filter((row) => row.payoutSar > 0);
  }, [detectedRecentDividends, transactions, assets]);

  const totalDetectedRecentSar = useMemo(
    () => detectedRecentWithPayouts.reduce((sum, row) => round2(sum + row.payoutSar), 0),
    [detectedRecentWithPayouts]
  );

  const recentWalletMovements = useMemo(() => {
    const assetLookup = new Map<string, StockAsset>();
    for (const a of assets) {
      assetLookup.set(canonicalSymbolKey(a.symbol), a);
    }
    return [...transactions]
      .filter((tx) => tx.type === 'deposit' || tx.type === 'sell' || tx.type === 'dividend')
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 6)
      .map((tx) => {
        const matched = assetLookup.get(canonicalSymbolKey(tx.symbol));
        const stockName =
          tx.type === 'deposit' || tx.symbol === WALLET_DEPOSIT_SYMBOL
            ? ''
            : matched?.name ?? (tx.symbol === 'PORTFOLIO-DIV' ? 'المحفظة' : stripTadawulSuffix(tx.symbol));
        const kindLabel =
          tx.type === 'deposit'
            ? 'إيداع مبلغ'
            : tx.type === 'sell'
            ? `بيع سهم · ${stockName}`
            : `توزيع أرباح · ${stockName}`;
        const modeTag = tx.type === 'deposit' ? 'يدوي' : 'تلقائي';
        return {
          tx,
          kindLabel,
          modeTag,
        };
      });
  }, [transactions, assets]);

  const startEditingWalletTx = (tx: PortfolioTransaction) => {
    setEditingWalletTxId(tx.id);
    setEditingWalletAmountStr(String(tx.totalAmountSar));
  };

  const commitEditingWalletTx = (txId: string) => {
    const parsed = parseArabicNumber(editingWalletAmountStr);
    if (Number.isFinite(parsed) && parsed >= 0) {
      onUpdateTransactionTotal(txId, parsed);
    }
    setEditingWalletTxId(null);
    setEditingWalletAmountStr('');
  };

  const filteredHoldings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summary.holdings.filter((h) => {
      if (filter === 'has_free' && h.profitFundedShares <= 0) return false;
      if (filter === 'capital_only' && h.profitFundedShares > 0) return false;
      if (!q) return true;
      return (
        h.asset.name.toLowerCase().includes(q) ||
        h.asset.symbol.toLowerCase().includes(q) ||
        h.asset.sector.toLowerCase().includes(q)
      );
    });
  }, [summary.holdings, filter, searchQuery]);

  const freeSharesBarPercent = useMemo(() => {
    if (summary.totalMarketValueSar <= 0) return 0;
    return Math.min(
      100,
      Math.max(0, (summary.totalFreeSharesMarketValueSar / summary.totalMarketValueSar) * 100)
    );
  }, [summary.totalMarketValueSar, summary.totalFreeSharesMarketValueSar]);

  const capitalBarPercent = useMemo(() => {
    if (summary.totalMarketValueSar <= 0) return 0;
    const rawCapital = (summary.totalOutOfPocketCostSar / summary.totalMarketValueSar) * 100;
    return Math.min(100 - freeSharesBarPercent, Math.max(0, rawCapital));
  }, [summary.totalMarketValueSar, summary.totalOutOfPocketCostSar, freeSharesBarPercent]);

  const formattedSyncTime = useMemo(() => {
    if (!lastSyncedAt) return 'جاري التحقق';
    try {
      return new Intl.DateTimeFormat('ar-SA', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(lastSyncedAt));
    } catch {
      return 'تم التحديث';
    }
  }, [lastSyncedAt]);

  return (
    <div className="space-y-6">
      {/* Live Trusted Sources Price Sync Bar */}
      <section
        aria-label="حالة تحديث الأسعار من المصادر الموثوقة"
        className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
            <span className="font-semibold text-slate-900">
              {isRefreshingPrices
                ? 'جاري تحديث أسعار أسهمك من المصادر الموثوقة...'
                : 'الأسعار محدثة من مصادر السوق الموثوقة'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-500">آخر تحديث: {formattedSyncTime}</span>
            {priceSources.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                  {priceSources.slice(0, 3).map((src, idx) => (
                    <a
                      key={src.uri}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-emerald-800 underline-offset-2 hover:underline"
                    >
                      <span className="max-w-[160px] truncate">{src.title}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                      {idx < Math.min(priceSources.length, 3) - 1 && (
                        <span className="text-slate-300" aria-hidden="true">
                          /
                        </span>
                      )}
                    </a>
                  ))}
                </span>
              </>
            )}
          </div>
          {syncError && (
            <p role="alert" className="text-xs font-medium text-amber-800">
              {syncError} — يتم عرض آخر أسعار محفوظة لديك.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenReport}
            disabled={summary.holdings.length === 0}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-[#0F5132]" />
            <span>تقرير PDF</span>
          </button>
          <button
            type="button"
            onClick={onRefreshPrices}
            disabled={isRefreshingPrices || summary.holdings.length === 0}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshingPrices ? 'animate-spin' : ''}`} />
            <span>{isRefreshingPrices ? 'جاري التحديث...' : 'تحديث الأسعار الآن'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenDeleteData}
            data-testid="open-delete-data-btn"
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>حذف البيانات</span>
          </button>
        </div>
      </section>

      {/* Primary Focal Anchor: Market Value alongside Profits Box */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-7">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
          {/* Right Column (RTL): Total Market Value + Primary Actions */}
          <div className="flex flex-col justify-between gap-4 lg:col-span-7">
            <div className="space-y-2">
              <p className="text-sm font-medium text-slate-500">
                القيمة السوقية الإجمالية للمحفظة الاستثمارية
              </p>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1.5">
                <h2
                  data-testid="total-market-value"
                  className="text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl"
                >
                  <Money
                    value={summary.totalMarketValueSar}
                    unitClassName="text-base sm:text-lg font-sans font-medium text-slate-500"
                  />
                </h2>
                <div className="inline-flex items-center gap-2 text-sm font-semibold">
                  <Money
                    value={summary.netGainSar}
                    showPlus
                    className={summary.netGainSar >= 0 ? 'text-emerald-800' : 'text-rose-700'}
                    unitClassName="text-xs font-sans font-medium opacity-80"
                  />
                  <SignedPercent percent={summary.netGainPercent} className="text-sm" />
                </div>
              </div>
              <p className="max-w-2xl text-xs leading-relaxed text-slate-500 sm:text-sm">
                تملك حالياً{' '}
                <SharesDisplay
                  shares={summary.totalSharesCount}
                  className="font-semibold text-slate-800"
                  unitClassName="font-sans font-semibold text-slate-800"
                />{' '}
                بقيمة سوقية{' '}
                <Money
                  value={summary.totalMarketValueSar}
                  className="font-semibold text-slate-800"
                  unitClassName="font-sans font-semibold text-slate-800"
                />
                ، بينما التكلفة الفعلية من مالك الخاص هي{' '}
                <Money
                  value={summary.totalOutOfPocketCostSar}
                  className="font-semibold text-slate-950"
                  unitClassName="font-sans font-semibold text-slate-950"
                />{' '}
                فقط.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              <button
                type="button"
                onClick={() =>
                  onOpenModal({ type: 'buy', preferProfits: summary.availableProfitPoolSar > 0 })
                }
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#0F5132] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0B3D26] sm:text-sm whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>شراء أسهم</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenModal({ type: 'dividend' })}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-stone-50 sm:text-sm whitespace-nowrap shrink-0"
              >
                <TrendingUp className="h-4 w-4 text-emerald-800 shrink-0" />
                <span>تسجيل أرباح</span>
              </button>
              <button
                type="button"
                onClick={onOpenStatementImport}
                className="col-span-2 inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-emerald-900/20 bg-emerald-50/70 px-3.5 py-2 text-xs font-semibold text-[#0F5132] transition-colors hover:bg-emerald-100/70 sm:col-span-1 sm:text-sm whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="h-4 w-4 shrink-0" />
                <span>استيراد كشف حساب</span>
              </button>
            </div>
          </div>

          {/* Left Column (RTL — Directly Opposite Market Value): Dedicated Wallet Box (المحفظة) */}
          <div
            data-testid="hero-profits-box"
            className="flex flex-col justify-between gap-3.5 rounded-2xl border border-emerald-900/15 bg-emerald-50/40 p-4 sm:p-5 lg:col-span-5"
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <p data-testid="wallet-box-title" className="text-sm font-bold text-emerald-950">
                    المحفظة
                  </p>
                  {totalPendingAnnouncedSar > 0 && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F5132]">
                      <CalendarClock className="h-3.5 w-3.5" />
                      <span>
                        معلن <Money value={totalPendingAnnouncedSar} showPlus />
                      </span>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  data-testid="check-live-dividends-btn"
                  onClick={onCheckLiveDividends}
                  disabled={isCheckingDividends || summary.holdings.length === 0}
                  aria-label="فحص التوزيعات الرسمية من تداول الآن"
                  className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-emerald-900/15 bg-white/80 px-2 py-1 text-[11px] font-semibold text-emerald-900 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3 w-3 ${isCheckingDividends ? 'animate-spin' : ''}`} />
                  <span>{isCheckingDividends ? 'جاري الفحص...' : 'فحص التوزيعات'}</span>
                </button>
              </div>

              <div className="space-y-1">
                <p
                  data-testid="hero-profits-balance"
                  className="text-2xl font-bold tracking-tight text-[#0F5132] sm:text-3xl"
                >
                  <Money
                    value={summary.walletBalanceSar}
                    unitClassName="text-sm sm:text-base font-sans font-medium text-emerald-900/70"
                  />
                </p>

                {/* Cash Source Summary (Deposits / Sales / Dividends / Withdrawals) */}
                <div
                  data-testid="wallet-source-breakdown"
                  className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-600"
                >
                  {summary.totalCashDepositedSar > 0 && (
                    <span>
                      إيداع{' '}
                      <Money
                        value={summary.totalCashDepositedSar}
                        className="font-semibold text-slate-900"
                      />
                    </span>
                  )}
                  {summary.totalSaleProceedsSar > 0 && (
                    <span>
                      بيع{' '}
                      <Money
                        value={summary.totalSaleProceedsSar}
                        className="font-semibold text-slate-900"
                      />
                    </span>
                  )}
                  {summary.totalDividendsReceivedSar > 0 && (
                    <span>
                      توزيعات{' '}
                      <Money
                        value={summary.totalDividendsReceivedSar}
                        className="font-semibold text-[#0F5132]"
                      />
                    </span>
                  )}
                  {summary.totalProfitsWithdrawnSar > 0 && (
                    <span>
                      سحب{' '}
                      <Money
                        value={summary.totalProfitsWithdrawnSar}
                        className="font-semibold text-amber-800"
                      />
                    </span>
                  )}
                  {summary.totalCashDepositedSar === 0 &&
                    summary.totalSaleProceedsSar === 0 &&
                    summary.totalDividendsReceivedSar === 0 && (
                      <span className="text-emerald-950/75">
                        يُحدَّث تلقائياً عند بيع الأسهم أو توزيع الأرباح، أو يدوياً عند إيداع رصيد.
                      </span>
                    )}
                </div>
              </div>

              {/* Recent Wallet Cash Movements (Deposit / Sell / Dividend) with Inline Total Editing */}
              {recentWalletMovements.length > 0 && (
                <div
                  data-testid="wallet-movements-list"
                  className="mt-1.5 space-y-1 border-t border-emerald-900/10 pt-2"
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-950/80">
                    <span>حركات المحفظة (إيداع · بيع · توزيع)</span>
                    <span className="text-[10px] font-normal text-slate-500">اضغط القلم لتعديل الإجمالي</span>
                  </div>
                  <div className="max-h-28 space-y-1 overflow-y-auto pl-0.5">
                    {recentWalletMovements.map(({ tx, kindLabel, modeTag }) => {
                      const isEditing = editingWalletTxId === tx.id;
                      return (
                        <div
                          key={tx.id}
                          data-testid={`wallet-movement-${tx.type}`}
                          className="flex items-center justify-between gap-2 rounded-lg bg-white/85 px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-slate-900">
                              {kindLabel}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
                              <span className="font-mono num-ltr inline-block">{tx.date}</span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  tx.type === 'deposit'
                                    ? 'font-medium text-slate-700'
                                    : 'font-medium text-emerald-800'
                                }
                              >
                                {modeTag}
                              </span>
                            </div>
                          </div>

                          {isEditing ? (
                            <div className="flex items-center gap-1 shrink-0">
                              <input
                                type="text"
                                inputMode="decimal"
                                data-testid="wallet-edit-tx-input"
                                aria-label={`تعديل إجمالي ${kindLabel}`}
                                value={editingWalletAmountStr}
                                onChange={(e) => setEditingWalletAmountStr(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitEditingWalletTx(tx.id);
                                  } else if (e.key === 'Escape') {
                                    setEditingWalletTxId(null);
                                  }
                                }}
                                autoFocus
                                className="h-7 w-22 rounded-md border border-[#0F5132] bg-white px-2 text-xs font-mono font-bold text-slate-950 num-ltr focus:outline-none"
                              />
                              <button
                                type="button"
                                data-testid="wallet-save-tx-btn"
                                onClick={() => commitEditingWalletTx(tx.id)}
                                aria-label="حفظ الإجمالي الجديد"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[#0F5132] text-white hover:bg-[#0B3D26]"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingWalletTxId(null)}
                                aria-label="إلغاء التعديل"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-stone-200 bg-white text-slate-500 hover:bg-stone-100"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <Money
                                value={tx.totalAmountSar}
                                showPlus
                                className="font-bold text-[#0F5132]"
                              />
                              <button
                                type="button"
                                data-testid="wallet-edit-tx-btn"
                                onClick={() => startEditingWalletTx(tx)}
                                aria-label={`تعديل إجمالي ${kindLabel}`}
                                title="تعديل الإجمالي"
                                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 transition-colors hover:bg-emerald-50 hover:text-[#0F5132]"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {pendingAnnouncements.length > 0 && (
                <div
                  data-testid="pending-announced-dividends"
                  className="mt-2 space-y-1.5 border-t border-emerald-900/10 pt-2"
                >
                  {pendingAnnouncements.slice(0, 4).map((ann) => {
                    const calc = calculateAnnouncementPayoutSar(ann, transactions, assets);
                    const matchedAsset = assets.find(
                      (a) => canonicalSymbolKey(a.symbol) === canonicalSymbolKey(ann.symbol)
                    );
                    return (
                      <div
                        key={ann.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-white/85 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0 text-slate-700">
                          <div className="truncate font-semibold text-slate-900">
                            {matchedAsset?.name ?? stripTadawulSuffix(ann.symbol)}
                          </div>
                          <div className="text-[10px] text-slate-600">
                            استحقاق{' '}
                            <span className="font-mono font-medium text-slate-900 num-ltr inline-block">
                              {ann.eligibilityDate}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Money
                            value={calc.payoutSar}
                            showPlus
                            className="font-bold text-[#0F5132]"
                          />
                          <button
                            type="button"
                            onClick={() => onDeleteAnnouncement(ann.id)}
                            aria-label={`إلغاء إعلان توزيع ${matchedAsset?.name ?? ann.symbol}`}
                            className="text-slate-400 hover:text-rose-700"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {detectedRecentWithPayouts.length > 0 && (
                <div
                  data-testid="detected-recent-dividends"
                  className="mt-2 space-y-1.5 border-t border-emerald-900/15 pt-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-emerald-950">
                      توزيعات رسمية مرصودة ({' '}
                      <Money
                        value={totalDetectedRecentSar}
                        showPlus
                        className="text-[#0F5132]"
                      />{' '}
                      )
                    </span>
                    {detectedRecentWithPayouts.length > 1 && (
                      <button
                        type="button"
                        data-testid="accept-all-detected-dividends-btn"
                        onClick={onAcceptAllDetectedDividends}
                        className="inline-flex min-h-[26px] items-center gap-1 rounded-md bg-[#0F5132] px-2 py-0.5 text-[10px] font-bold text-white transition-colors hover:bg-[#0B3D26] whitespace-nowrap"
                      >
                        <Check className="h-3 w-3" />
                        <span>إضافة الكل</span>
                      </button>
                    )}
                  </div>

                  <div className="max-h-24 space-y-1 overflow-y-auto pl-0.5">
                    {detectedRecentWithPayouts.slice(0, 5).map((row) => (
                      <div
                        key={`${row.item.symbol}-${row.item.eligibilityDate}-${row.item.dividendPerShare}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-emerald-900/10 bg-white px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0 text-slate-700">
                          <div className="truncate font-semibold text-slate-900">
                            {row.displayName}
                          </div>
                          <div className="text-[10px] text-slate-600">
                            استحقاق{' '}
                            <span className="font-mono font-medium text-slate-900 num-ltr inline-block">
                              {row.item.eligibilityDate}
                            </span>
                            {' · '}
                            <span className="font-mono num-ltr inline-block">
                              {row.item.dividendPerShare}
                            </span>{' '}
                            {row.item.currency === 'USD' ? '$' : 'ر.س'}/سهم
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Money
                            value={row.payoutSar}
                            showPlus
                            className="font-bold text-[#0F5132]"
                          />
                          <button
                            type="button"
                            data-testid="accept-detected-dividend-btn"
                            onClick={() => onAcceptDetectedDividend(row.item)}
                            aria-label={`إضافة توزيع ${row.displayName} بقيمة ${row.payoutSar} ريال`}
                            className="inline-flex min-h-[26px] items-center rounded-md bg-emerald-50 border border-emerald-900/20 px-2 py-0.5 text-[10px] font-bold text-[#0F5132] transition-colors hover:bg-[#0F5132] hover:text-white whitespace-nowrap"
                          >
                            إضافة
                          </button>
                          <button
                            type="button"
                            onClick={() => onDismissDetectedDividend(row.item)}
                            aria-label={`تجاهل توزيع ${row.displayName}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-stone-100 hover:text-slate-700"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                data-testid="open-deposit-wallet-btn"
                onClick={() => onOpenProfitModal({ mode: 'deposit' })}
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0F5132] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0B3D26] whitespace-nowrap"
              >
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                <span>إيداع رصيد</span>
              </button>
              <button
                type="button"
                data-testid="open-withdraw-profits-btn"
                onClick={() => onOpenProfitModal({ mode: 'withdraw' })}
                disabled={summary.walletBalanceSar <= 0}
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-950 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
              >
                <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" />
                <span>سحب</span>
              </button>
              <button
                type="button"
                data-testid="open-announce-dividend-btn"
                onClick={() => onOpenProfitModal({ mode: 'announce' })}
                className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-900/25 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F5132] transition-colors hover:bg-emerald-50 whitespace-nowrap"
              >
                <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                <span>إعلان توزيع</span>
              </button>
            </div>
          </div>
        </div>

        {/* Visual Composition Bar: Out-of-pocket Capital vs Free Shares vs Market Growth */}
        {summary.totalMarketValueSar > 0 && (
          <div className="mt-6 space-y-2.5">
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-stone-100">
              <div
                style={{ width: `${capitalBarPercent}%` }}
                className="bg-slate-800 transition-all duration-300"
                title="التكلفة المدفوعة من مالك الخاص"
              />
              <div
                style={{ width: `${freeSharesBarPercent}%` }}
                className="bg-[#0F5132] transition-all duration-300"
                title="قيمة الأسهم المجانية الممولة من الأرباح"
              />
              <div
                style={{
                  width: `${Math.max(0, 100 - capitalBarPercent - freeSharesBarPercent)}%`,
                }}
                className="bg-emerald-300 transition-all duration-300"
                title="النمو السعري الصافي"
              />
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-slate-800" aria-hidden="true" />
                <span>
                  التكلفة من مالك الخاص (<span className="font-mono num-ltr">{capitalBarPercent.toFixed(0)}%</span>)
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#0F5132]" aria-hidden="true" />
                <span>
                  أسهم مجانية من الأرباح (<span className="font-mono num-ltr">{summary.freePortfolioPercent.toFixed(1)}%</span>)
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-300" aria-hidden="true" />
                <span>نمو سعري إضافي</span>
              </span>
            </div>
          </div>
        )}

        {/* 4-Column Flat KPI Strip separated by hairline dividers */}
        <div className="mt-7 grid grid-cols-1 gap-5 border-t border-stone-200 pt-6 sm:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1 text-right">
            <p className="text-xs font-medium text-slate-500">التكلفة الفعلية من مالك الخاص</p>
            <p data-testid="out-of-pocket-cost" className="text-2xl font-semibold text-slate-950">
              <Money
                value={summary.totalOutOfPocketCostSar}
                unitClassName="text-sm font-sans font-normal text-slate-500"
              />
            </p>
            <p className="text-xs text-slate-500">
              تغطي{' '}
              <SharesDisplay
                shares={summary.totalCapitalSharesCount}
                className="font-medium text-slate-700"
              />{' '}
              مشتراة من مالك
            </p>
          </div>

          <div className="space-y-1 text-right sm:border-r sm:border-stone-200 sm:pr-5">
            <p className="text-xs font-medium text-emerald-900">قيمة الأسهم المجانية (من الأرباح)</p>
            <p data-testid="free-shares-value" className="text-2xl font-semibold text-[#0F5132]">
              <Money
                value={summary.totalFreeSharesMarketValueSar}
                unitClassName="text-sm font-sans font-normal text-emerald-800/70"
              />
            </p>
            <p className="text-xs text-slate-600">
              <SharesDisplay
                shares={summary.totalProfitFundedSharesCount}
                className="font-semibold text-emerald-900"
                unitClassName="font-sans text-slate-600"
              />{' '}
              بتكلفة صفر ·{' '}
              <span className="font-mono num-ltr">{summary.freePortfolioPercent.toFixed(1)}%</span> من
              المحفظة
            </p>
          </div>

          <div className="space-y-1 text-right xl:border-r xl:border-stone-200 xl:pr-5">
            <p className="text-xs font-medium text-slate-500">رصيد المحفظة النقدي</p>
            <p data-testid="available-profit-pool" className="text-2xl font-semibold text-slate-950">
              <Money
                value={summary.walletBalanceSar}
                unitClassName="text-sm font-sans font-normal text-slate-500"
              />
            </p>
            {summary.walletBalanceSar > 0 ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <button
                  type="button"
                  onClick={() => onOpenModal({ type: 'buy', preferProfits: true })}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F5132] underline-offset-4 hover:underline"
                >
                  <Gift className="h-3.5 w-3.5" />
                  <span>اشترِ بها أسهماً مجانية</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenProfitModal({ mode: 'withdraw' })}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 underline-offset-4 hover:text-slate-950 hover:underline"
                >
                  <ArrowDownLeft className="h-3.5 w-3.5" />
                  <span>سحب</span>
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                أعيد استثمار <Money value={summary.totalProfitsReinvestedSar} />
                {summary.totalProfitsWithdrawnSar > 0 && (
                  <>
                    {' '}· سُحب <Money value={summary.totalProfitsWithdrawnSar} />
                  </>
                )}
              </p>
            )}
          </div>

          <div className="space-y-1 text-right sm:border-r sm:border-stone-200 sm:pr-5">
            <p className="text-xs font-medium text-slate-500">التوزيعات السنوية المقدرة</p>
            <p className="text-2xl font-semibold text-slate-950">
              <Money
                value={summary.estimatedAnnualDividendSar}
                unitClassName="text-sm font-sans font-normal text-slate-500"
              />
            </p>
            <p className="text-xs text-slate-500">
              إجمالي الأرباح المستلمة:{' '}
              <Money
                value={summary.totalDividendsReceivedSar}
                className="font-medium text-slate-700"
              />
            </p>
          </div>
        </div>
      </section>

      {/* Holdings Portfolio Table / Mobile Cards */}
      <section className="rounded-2xl border border-stone-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-stone-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
          <div>
            <h3 className="text-base font-bold text-slate-950">
              الشركات المسجلة في محفظتك ({summary.holdings.length})
            </h3>
            <p className="text-xs text-slate-500">
              مرتّبة حسب رقم الشركة · تُحسب الأسهم المشتراة من الأرباح بتكلفة صفرية وتُضاف قيمتها
              السوقية بالكامل.
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث باسم الشركة أو الرمز..."
                aria-label="ابحث في أسهم المحفظة"
                className="min-h-[40px] w-full rounded-xl border border-stone-200 bg-stone-50 py-1.5 pr-9 pl-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:bg-white focus:outline-none sm:w-52"
              />
            </div>

            <div
              role="group"
              aria-label="تصفية الأسهم حسب نوع التمويل"
              className="flex items-center gap-1 rounded-xl bg-stone-100 p-1"
            >
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'has_free', label: 'بها أسهم مجانية' },
                  { id: 'capital_only', label: 'من مالي فقط' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    filter === tab.id
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {summary.holdings.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <h4 className="text-base font-bold text-slate-900">محفظتك الاستثمارية فارغة حالياً</h4>
            <p className="mt-1.5 max-w-md text-sm text-slate-500">
              ابدأ بتسجيل أول عملية شراء سهم من مالك الخاص، أو جرّب مثال الـ 100 + 50 سهم لترى كيف
              يحتسب التطبيق الأسهم المجانية الممولة من الأرباح.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onOpenModal({ type: 'buy' })}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F5132] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3D26] whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>تسجيل أول عملية شراء</span>
              </button>
              <button
                type="button"
                onClick={onOpenStatementImport}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-emerald-900/20 bg-emerald-50 px-4 py-2 text-sm font-semibold text-[#0F5132] hover:bg-emerald-100 whitespace-nowrap"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>استيراد كشف حساب</span>
              </button>
              <button
                type="button"
                onClick={onLoadExample10050}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-stone-50 whitespace-nowrap"
              >
                <span>تحميل مثال (100 + 50 = 150)</span>
              </button>
            </div>
          </div>
        ) : filteredHoldings.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500">
            لا توجد شركات مطابقة لخيار البحث أو التصفية الحالي.
          </div>
        ) : (
          <>
            {/* Desktop High-Density Table */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-right">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/70 text-xs font-semibold text-slate-500">
                    <th className="py-3 pr-6 pl-3">الشركة</th>
                    <th className="px-3 py-3">سعر السهم</th>
                    <th className="px-3 py-3">الكمية (مالي / مجانية)</th>
                    <th className="px-3 py-3">التكلفة من مالك الخاص</th>
                    <th className="px-3 py-3">متوسط التكلفة الفعلي</th>
                    <th className="px-3 py-3">القيمة السوقية</th>
                    <th className="px-3 py-3">الأرباح</th>
                    <th className="py-3 pr-3 pl-6 text-left">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-sm">
                  {filteredHoldings.map((h) => (
                    <DesktopHoldingRow
                      key={h.asset.symbol}
                      holding={h}
                      pendingForStock={announcedBySymbol.get(canonicalSymbolKey(h.asset.symbol)) ?? []}
                      onOpenModal={onOpenModal}
                      onOpenProfitModal={onOpenProfitModal}
                      onDeleteStock={onDeleteStock}
                    />
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Clean Touch Cards */}
            <div className="divide-y divide-stone-100 lg:hidden">
              {filteredHoldings.map((h) => (
                <MobileHoldingRow
                  key={h.asset.symbol}
                  holding={h}
                  pendingForStock={announcedBySymbol.get(canonicalSymbolKey(h.asset.symbol)) ?? []}
                  onOpenModal={onOpenModal}
                  onOpenProfitModal={onOpenProfitModal}
                  onDeleteStock={onDeleteStock}
                />
              ))}
            </div>
          </>
        )}
      </section>

      {/* Quiet AI Advisor Prompt Strip */}
      <section className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <h3 className="text-sm font-bold text-slate-900">
            تحليل الذكاء الاصطناعي للاستثمار طويل المدى
          </h3>
          <p className="text-xs text-slate-500">
            احصل على تقييم موضوعي لتوزيع قطاعات محفظتك واستدامة توزيعاتها وخطة إعادة استثمار
            الأرباح — بدون توصيات مضاربة.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenAdvisor}
          className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-900/20 bg-emerald-50/70 px-4 py-2 text-xs font-semibold text-[#0F5132] transition-colors hover:bg-emerald-100/70 whitespace-nowrap"
        >
          <Sparkles className="h-4 w-4" />
          <span>استشر المستشار الذكي</span>
        </button>
      </section>
    </div>
  );
}

function DesktopHoldingRow({
  holding,
  pendingForStock,
  onOpenModal,
  onOpenProfitModal,
  onDeleteStock,
}: {
  holding: HoldingPosition;
  pendingForStock: Array<{ announcement: DividendAnnouncement; payoutSar: number }>;
  onOpenModal: OverviewViewProps['onOpenModal'];
  onOpenProfitModal: OverviewViewProps['onOpenProfitModal'];
  onDeleteStock: OverviewViewProps['onDeleteStock'];
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const isFullyFree = holding.outOfPocketCostSar === 0 && holding.profitFundedShares > 0;
  const change = holding.asset.changePercent || 0;

  return (
    <tr className="transition-colors hover:bg-stone-50/80">
      <td className="py-4 pr-6 pl-3">
        <div className="font-semibold text-slate-950">{holding.asset.name}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
          <span className="font-mono font-medium text-slate-600 num-ltr">
            {stripTadawulSuffix(holding.asset.symbol)}
          </span>
          <span aria-hidden="true">·</span>
          <span>{holding.asset.sector}</span>
          <span aria-hidden="true">·</span>
          <span>الوزن {holding.weightPercent.toFixed(1)}%</span>
          {holding.asset.zakatStatus && (
            <>
              <span aria-hidden="true">·</span>
              <span
                className={
                  holding.asset.zakatStatus === 'company_pays'
                    ? 'font-medium text-emerald-800'
                    : holding.asset.zakatStatus === 'investor_pays'
                    ? 'font-medium text-amber-800'
                    : 'text-slate-500'
                }
              >
                {holding.asset.zakatStatus === 'company_pays'
                  ? 'الشركة تدفع الزكاة'
                  : holding.asset.zakatStatus === 'investor_pays'
                  ? 'لا تدفع الزكاة'
                  : 'زكاة غير محددة'}
              </span>
            </>
          )}
        </div>
      </td>

      <td className="px-3 py-4">
        <div className="font-semibold text-slate-900">
          <Money value={holding.asset.currentPrice} currency={holding.asset.currency} />
        </div>
        <div className="mt-0.5 text-xs">
          <SignedPercent percent={change} />
        </div>
      </td>

      <td className="px-3 py-4">
        <div className="font-semibold text-slate-900">
          <SharesDisplay shares={holding.totalShares} />
        </div>
        <div className="mt-0.5 text-xs text-slate-500">
          {isFullyFree ? (
            <span className="font-semibold text-[#0F5132]">مجانية 100% من الأرباح</span>
          ) : holding.profitFundedShares > 0 ? (
            <span>
              <span className="font-mono num-ltr">{formatShares(holding.capitalShares)}</span> مالي ·{' '}
              <span className="font-mono font-semibold text-[#0F5132] num-ltr">
                {formatShares(holding.profitFundedShares)}
              </span>{' '}
              مجانية
            </span>
          ) : (
            <span>من مالك الخاص</span>
          )}
        </div>
        <div className="mt-1.5 flex h-1.5 w-28 overflow-hidden rounded-full bg-stone-200">
          <div
            style={{ width: `${100 - holding.freeShareRatioPercent}%` }}
            className="bg-slate-700"
          />
          <div
            style={{ width: `${holding.freeShareRatioPercent}%` }}
            className="bg-[#0F5132]"
          />
        </div>
      </td>

      <td className="px-3 py-4">
        {isFullyFree ? (
          <div>
            <div className="font-semibold text-[#0F5132]">
              <Money value={0} unitClassName="text-xs font-sans font-normal text-emerald-800/70" />
            </div>
            <div className="mt-0.5 text-xs text-emerald-800/80">
              مموّلة من أرباح (<Money value={holding.profitReinvestedCostSar} />)
            </div>
          </div>
        ) : (
          <div>
            <div className="font-semibold text-slate-900">
              <Money value={holding.outOfPocketCostSar} />
            </div>
            {holding.profitReinvestedCostSar > 0 && (
              <div className="mt-0.5 text-xs text-emerald-800">
                + <Money value={holding.profitReinvestedCostSar} /> من الأرباح
              </div>
            )}
          </div>
        )}
      </td>

      <td className="px-3 py-4">
        <div className={`font-semibold ${isFullyFree ? 'text-[#0F5132]' : 'text-slate-900'}`}>
          <Money
            value={holding.effectiveCostPerShareSar}
            unitClassName="text-xs font-sans font-normal text-slate-500"
          />
        </div>
        <div className="mt-0.5 text-xs text-slate-500">
          {isFullyFree
            ? 'تكلفة السهم صفر'
            : holding.profitFundedShares > 0
            ? 'انخفض بفضل الأسهم المجانية'
            : 'للسهم الواحد'}
        </div>
      </td>

      <td className="px-3 py-4">
        <div className="font-semibold text-slate-950">
          <Money value={holding.marketValueSar} />
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-xs">
          <Money
            value={holding.unrealizedGainVsOutOfPocketSar}
            showPlus
            className={
              holding.unrealizedGainVsOutOfPocketSar >= 0 ? 'text-emerald-800' : 'text-rose-700'
            }
            unitClassName="text-[11px] font-sans opacity-80"
          />
          {holding.returnOnOutOfPocketPercent !== null ? (
            <SignedPercent
              percent={holding.returnOnOutOfPocketPercent}
              showIcon={false}
              className="text-xs"
            />
          ) : (
            <span className="font-semibold text-[#0F5132]">· ربح صافٍ</span>
          )}
        </div>
      </td>

      <td className="px-3 py-4">
        <div className={`font-semibold ${holding.dividendsReceivedSar > 0 ? 'text-[#0F5132]' : 'text-slate-700'}`}>
          <Money value={holding.dividendsReceivedSar} />
        </div>
        {pendingForStock.length > 0 ? (
          <div className="mt-0.5 space-y-0.5 text-[11px] text-emerald-800">
            {pendingForStock.slice(0, 2).map((item) => (
              <div key={item.announcement.id} className="whitespace-nowrap">
                معلن <Money value={item.payoutSar} showPlus className="font-semibold" /> ·{' '}
                <span className="font-mono num-ltr">{item.announcement.eligibilityDate}</span>
              </div>
            ))}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onOpenProfitModal({ mode: 'announce', symbol: holding.asset.symbol })}
            aria-label={`إعلان توزيع أرباح لشركة ${holding.asset.name}`}
            className="mt-0.5 text-[11px] font-medium text-emerald-800/80 hover:text-[#0F5132] hover:underline whitespace-nowrap"
          >
            + إعلان توزيع
          </button>
        )}
      </td>

      <td className="py-4 pr-3 pl-6 text-left">
        {confirmingDelete ? (
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                onDeleteStock(holding.asset.symbol);
                setConfirmingDelete(false);
              }}
              aria-label={`تأكيد حذف سهم ${holding.asset.name}`}
              className="min-h-[34px] rounded-lg bg-rose-700 px-2.5 py-1 text-xs font-bold text-white transition-colors hover:bg-rose-800 whitespace-nowrap"
            >
              تأكيد الحذف
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDelete(false)}
              className="min-h-[34px] rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-stone-50 whitespace-nowrap"
            >
              إلغاء
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => onOpenModal({ type: 'buy', symbol: holding.asset.symbol })}
              aria-label={`شراء أسهم في ${holding.asset.name}`}
              className="min-h-[34px] rounded-lg border border-emerald-900/20 bg-emerald-50/70 px-3 py-1 text-xs font-semibold text-[#0F5132] transition-colors hover:bg-emerald-100 whitespace-nowrap"
            >
              شراء
            </button>
            <button
              type="button"
              onClick={() => onOpenModal({ type: 'sell', symbol: holding.asset.symbol })}
              aria-label={`بيع أسهم من ${holding.asset.name}`}
              className="min-h-[34px] rounded-lg border border-stone-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 transition-colors hover:border-amber-300 hover:bg-amber-50 hover:text-amber-900 whitespace-nowrap"
            >
              بيع
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              aria-label={`حذف سهم ${holding.asset.name} وجميع عملياته`}
              title="حذف السهم من المحفظة"
              className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-transparent text-slate-400 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </td>
    </tr>
  );
}

function MobileHoldingRow({
  holding,
  pendingForStock,
  onOpenModal,
  onOpenProfitModal,
  onDeleteStock,
}: {
  holding: HoldingPosition;
  pendingForStock: Array<{ announcement: DividendAnnouncement; payoutSar: number }>;
  onOpenModal: OverviewViewProps['onOpenModal'];
  onOpenProfitModal: OverviewViewProps['onOpenProfitModal'];
  onDeleteStock: OverviewViewProps['onDeleteStock'];
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const isFullyFree = holding.outOfPocketCostSar === 0 && holding.profitFundedShares > 0;
  const change = holding.asset.changePercent || 0;

  return (
    <div className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="truncate text-sm font-bold text-slate-950">{holding.asset.name}</h4>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
            <span className="font-mono num-ltr">{stripTadawulSuffix(holding.asset.symbol)}</span>
            <span aria-hidden="true">·</span>
            <span>{holding.asset.sector}</span>
            <span aria-hidden="true">·</span>
            <Money value={holding.asset.currentPrice} currency={holding.asset.currency} />
            {holding.asset.zakatStatus && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    holding.asset.zakatStatus === 'company_pays'
                      ? 'font-medium text-emerald-800'
                      : 'font-medium text-amber-800'
                  }
                >
                  {holding.asset.zakatStatus === 'company_pays'
                    ? 'تدفع الزكاة'
                    : 'لا تدفع الزكاة'}
                </span>
              </>
            )}
          </p>
        </div>
        <div className="shrink-0 text-left">
          <div className="text-sm font-bold text-slate-950">
            <Money value={holding.marketValueSar} />
          </div>
          <div className="mt-0.5 text-xs">
            <SignedPercent percent={change} />
          </div>
        </div>
      </div>

      {/* Ownership Bar */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-600">
            الإجمالي:{' '}
            <SharesDisplay shares={holding.totalShares} className="font-semibold text-slate-900" />
          </span>
          {isFullyFree ? (
            <span className="font-semibold text-[#0F5132]">مجانية 100% من الأرباح</span>
          ) : holding.profitFundedShares > 0 ? (
            <span className="font-medium text-[#0F5132]">
              منها <SharesDisplay shares={holding.profitFundedShares} /> مجانية
            </span>
          ) : (
            <span className="text-slate-500">مشتراة من مالك الخاص</span>
          )}
        </div>
        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-stone-200">
          <div
            style={{ width: `${100 - holding.freeShareRatioPercent}%` }}
            className="bg-slate-700"
          />
          <div style={{ width: `${holding.freeShareRatioPercent}%` }} className="bg-[#0F5132]" />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 border-t border-stone-100 pt-2.5 text-xs">
        <div>
          <span className="block text-slate-500">التكلفة من مالك</span>
          <span
            className={`mt-0.5 block font-semibold ${
              isFullyFree ? 'text-[#0F5132]' : 'text-slate-900'
            }`}
          >
            <Money value={holding.outOfPocketCostSar} />
          </span>
        </div>
        <div>
          <span className="block text-slate-500">متوسط التكلفة</span>
          <span
            className={`mt-0.5 block font-semibold ${
              isFullyFree ? 'text-[#0F5132]' : 'text-slate-900'
            }`}
          >
            <Money value={holding.effectiveCostPerShareSar} />
          </span>
        </div>
        <div className="text-left">
          <span className="block text-slate-500">الأرباح</span>
          <span className="mt-0.5 block font-semibold text-[#0F5132]">
            <Money value={holding.dividendsReceivedSar} />
          </span>
          {pendingForStock.length > 0 ? (
            <span className="block text-[10px] font-medium text-emerald-800">
              معلن <Money value={pendingForStock[0].payoutSar} showPlus /> ·{' '}
              <span className="font-mono num-ltr inline-block">
                {pendingForStock[0].announcement.eligibilityDate}
              </span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onOpenProfitModal({ mode: 'announce', symbol: holding.asset.symbol })}
              className="text-[10px] font-medium text-emerald-800 hover:underline"
            >
              + إعلان توزيع
            </button>
          )}
        </div>
      </div>

      {confirmingDelete ? (
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              onDeleteStock(holding.asset.symbol);
              setConfirmingDelete(false);
            }}
            aria-label={`تأكيد حذف سهم ${holding.asset.name}`}
            className="flex-1 min-h-[40px] rounded-xl bg-rose-700 px-3 py-2 text-xs font-bold text-white hover:bg-rose-800"
          >
            تأكيد حذف السهم وعملياته
          </button>
          <button
            type="button"
            onClick={() => setConfirmingDelete(false)}
            className="min-h-[40px] rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-stone-50"
          >
            إلغاء
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => onOpenModal({ type: 'buy', symbol: holding.asset.symbol })}
            aria-label={`شراء أسهم في ${holding.asset.name}`}
            className="flex-1 min-h-[40px] rounded-xl border border-emerald-900/20 bg-emerald-50 px-3 py-2 text-xs font-semibold text-[#0F5132] hover:bg-emerald-100"
          >
            شراء
          </button>
          <button
            type="button"
            onClick={() => onOpenModal({ type: 'sell', symbol: holding.asset.symbol })}
            aria-label={`بيع أسهم من ${holding.asset.name}`}
            className="flex-1 min-h-[40px] rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-900"
          >
            بيع
          </button>
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            aria-label={`حذف سهم ${holding.asset.name} وجميع عملياته`}
            className="inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
