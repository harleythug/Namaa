import { useMemo, useState } from 'react';
import {
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Gift,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type {
  GroundedSource,
  HoldingPosition,
  PortfolioSummary,
  TransactionType,
} from '../types/portfolio';
import { formatShares, stripTadawulSuffix } from '../utils/portfolioMath';
import { Money, SharesDisplay, SignedPercent } from './Formatters';

interface OverviewViewProps {
  summary: PortfolioSummary;
  isRefreshingPrices: boolean;
  lastSyncedAt: string | null;
  priceSources: GroundedSource[];
  syncError: string | null;
  onRefreshPrices: () => void;
  onOpenModal: (opts?: {
    type?: TransactionType;
    symbol?: string;
    preferProfits?: boolean;
  }) => void;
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
  isRefreshingPrices,
  lastSyncedAt,
  priceSources,
  syncError,
  onRefreshPrices,
  onOpenModal,
  onLoadExample10050,
  onOpenAdvisor,
  onOpenStatementImport,
  onOpenReport,
  onDeleteStock,
  onOpenDeleteData,
}: OverviewViewProps) {
  const [filter, setFilter] = useState<HoldingFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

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

      {/* Primary Focal Anchor: Market Value vs Out-of-Pocket Capital & Free Shares */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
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

          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap sm:items-center lg:flex-nowrap lg:shrink-0">
            <button
              type="button"
              onClick={onOpenStatementImport}
              className="col-span-2 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-emerald-900/20 bg-emerald-50/70 px-3.5 py-2 text-xs font-semibold text-[#0F5132] transition-colors hover:bg-emerald-100/70 sm:col-span-1 sm:px-3.5 sm:text-sm whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0" />
              <span>استيراد كشف حساب</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenModal({ type: 'dividend' })}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-stone-50 sm:px-4 sm:text-sm whitespace-nowrap shrink-0"
            >
              <TrendingUp className="h-4 w-4 text-emerald-800 shrink-0" />
              <span>تسجيل أرباح</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onOpenModal({ type: 'buy', preferProfits: summary.availableProfitPoolSar > 0 })
              }
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#0F5132] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0B3D26] sm:px-4 sm:text-sm whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>شراء أسهم</span>
            </button>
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
            <p className="text-xs font-medium text-slate-500">رصيد الأرباح المتاح لإعادة الاستثمار</p>
            <p data-testid="available-profit-pool" className="text-2xl font-semibold text-slate-950">
              <Money
                value={summary.availableProfitPoolSar}
                unitClassName="text-sm font-sans font-normal text-slate-500"
              />
            </p>
            {summary.availableProfitPoolSar > 0 ? (
              <button
                type="button"
                onClick={() => onOpenModal({ type: 'buy', preferProfits: true })}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F5132] underline-offset-4 hover:underline"
              >
                <Gift className="h-3.5 w-3.5" />
                <span>اشترِ بها أسهماً مجانية الآن</span>
              </button>
            ) : (
              <p className="text-xs text-slate-500">
                أعيد استثمار <Money value={summary.totalProfitsReinvestedSar} /> بالكامل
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
                    <th className="py-3 pr-3 pl-6 text-left">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-sm">
                  {filteredHoldings.map((h) => (
                    <DesktopHoldingRow
                      key={h.asset.symbol}
                      holding={h}
                      onOpenModal={onOpenModal}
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
                  onOpenModal={onOpenModal}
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
  onOpenModal,
  onDeleteStock,
}: {
  holding: HoldingPosition;
  onOpenModal: OverviewViewProps['onOpenModal'];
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
  onOpenModal,
  onDeleteStock,
}: {
  holding: HoldingPosition;
  onOpenModal: OverviewViewProps['onOpenModal'];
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

      <div className="grid grid-cols-2 gap-3 border-t border-stone-100 pt-2.5 text-xs">
        <div>
          <span className="block text-slate-500">التكلفة من مالك الخاص</span>
          <span
            className={`mt-0.5 block font-semibold ${
              isFullyFree ? 'text-[#0F5132]' : 'text-slate-900'
            }`}
          >
            <Money value={holding.outOfPocketCostSar} />
          </span>
        </div>
        <div className="text-left">
          <span className="block text-slate-500">متوسط التكلفة الفعلي</span>
          <span
            className={`mt-0.5 block font-semibold ${
              isFullyFree ? 'text-[#0F5132]' : 'text-slate-900'
            }`}
          >
            <Money value={holding.effectiveCostPerShareSar} /> / سهم
          </span>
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
