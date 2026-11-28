import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Target,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type { PortfolioSummary, WatchlistItem } from '../types/portfolio';
import { calculateFreedomProgress } from '../utils/wealthAnalytics';
import { lookupStockByQuery, refreshLivePrices } from '../services/api';
import { Money } from './Formatters';

interface FinancialFreedomPanelProps {
  summary: PortfolioSummary;
  monthlyDividendGoalSar: number;
  onChangeMonthlyGoal: (nextGoal: number) => void;
}

export function FinancialFreedomPanel({
  summary,
  monthlyDividendGoalSar,
  onChangeMonthlyGoal,
}: FinancialFreedomPanelProps) {
  const [goalInput, setGoalInput] = useState(String(monthlyDividendGoalSar));
  const [monthlyExtraContribution, setMonthlyExtraContribution] = useState(1000);

  const report = useMemo(
    () => calculateFreedomProgress(summary, monthlyDividendGoalSar, monthlyExtraContribution, 4),
    [summary, monthlyDividendGoalSar, monthlyExtraContribution]
  );

  const handleGoalChange = (raw: string) => {
    setGoalInput(raw);
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 100 && num <= 10000000) {
      onChangeMonthlyGoal(Math.round(num));
    }
  };

  return (
    <div className="space-y-6">
      {/* Freedom Goal Hero Card */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 space-y-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F5132]">
              <Target className="h-4 w-4" />
              <span>مقياس الحرية المالية واسترداد رأس المال</span>
            </div>
            <h2 className="text-xl font-bold text-slate-950">
              تغطية هدف الدخل السلبي الشهري من التوزيعات
            </h2>
            <p className="max-w-2xl text-xs leading-relaxed text-slate-600 sm:text-sm">
              حدد هدفك الشهري من أرباح الأسهم لقياس نسبة تغطيته حالياً ومعرفة متى تستعيد كل شركة
              رأس مالك المدفوع من جيبك بالكامل عبر التوزيعات والأسهم المجانية.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="monthly-freedom-goal"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                هدف الدخل الشهري (ر.س)
              </label>
              <input
                id="monthly-freedom-goal"
                type="number"
                min="100"
                step="500"
                value={goalInput}
                onChange={(e) => handleGoalChange(e.target.value)}
                className="min-h-[42px] w-40 rounded-xl border border-stone-200 bg-stone-50 px-3.5 text-sm font-mono font-bold num-ltr text-slate-950 focus:border-[#0F5132] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[2000, 5000, 10000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleGoalChange(String(preset))}
                  className={`min-h-[38px] rounded-xl border px-3 text-xs font-mono font-semibold num-ltr transition-colors ${
                    monthlyDividendGoalSar === preset
                      ? 'border-[#0F5132] bg-[#0F5132] text-white'
                      : 'border-stone-200 bg-white text-slate-700 hover:bg-stone-50'
                  }`}
                >
                  {preset.toLocaleString('en-US')}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Big Progress Bar */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span className="font-semibold text-slate-800">
              دخلك الشهري السلبي الحالي:{' '}
              <Money value={report.currentMonthlyDividendSar} className="font-bold text-[#0F5132]" />{' '}
              من أصل <Money value={report.monthlyGoalSar} className="font-bold text-slate-950" />
            </span>
            <span
              data-testid="freedom-progress-percent"
              className="font-mono text-lg font-bold text-[#0F5132] num-ltr"
            >
              {report.progressPercent.toFixed(1)}%
            </span>
          </div>
          <div className="h-3.5 w-full overflow-hidden rounded-full bg-stone-100">
            <div
              style={{ width: `${Math.min(100, report.progressPercent)}%` }}
              className="h-full rounded-full bg-[#0F5132] transition-all duration-300"
            />
          </div>
        </div>

        {/* 4 Flat Metrics */}
        <div className="grid grid-cols-1 gap-4 border-t border-stone-200 pt-5 sm:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1">
            <p className="text-xs text-slate-500">المتبقي لتحقيق الهدف الشهري</p>
            <p className="text-xl font-bold text-slate-950">
              {report.isGoalReached ? (
                <span className="text-[#0F5132]">تم تحقيق الهدف!</span>
              ) : (
                <Money value={report.monthlyGapSar} />
              )}
            </p>
            <p className="text-[11px] text-slate-500">دخل شهري إضافي مطلوب</p>
          </div>

          <div className="space-y-1 sm:border-r sm:border-stone-200 sm:pr-4">
            <p className="text-xs text-slate-500">المدة التقديرية للوصول للهدف</p>
            <p className="text-xl font-bold text-[#0F5132]">
              {report.isGoalReached
                ? 'محقق حالياً'
                : report.estimatedYearsToGoal !== null
                ? `${report.estimatedYearsToGoal} سنة`
                : 'أكثر من 45 سنة'}
            </p>
            <p className="text-[11px] text-slate-500">
              مع إعادة استثمار الأرباح + ادخار{' '}
              <span className="font-mono num-ltr">{monthlyExtraContribution.toLocaleString('en-US')}</span> ر.س/شهر
            </p>
          </div>

          <div className="space-y-1 xl:border-r xl:border-stone-200 xl:pr-4">
            <p className="text-xs text-slate-500">نسبة استرداد رأس مال المحفظة</p>
            <p className="text-xl font-bold text-slate-950 font-mono num-ltr">
              {report.portfolioPaybackPercent.toFixed(1)}%
            </p>
            <p className="text-[11px] text-slate-500">
              من أصل <Money value={summary.totalOutOfPocketCostSar} /> مدفوعة من مالك الخاص
            </p>
          </div>

          <div className="space-y-1 sm:border-r sm:border-stone-200 sm:pr-4">
            <label htmlFor="freedom-monthly-add" className="block text-xs text-slate-500">
              محاكاة إضافة شهرية (ر.س)
            </label>
            <input
              id="freedom-monthly-add"
              type="range"
              min="0"
              max="10000"
              step="500"
              value={monthlyExtraContribution}
              onChange={(e) => setMonthlyExtraContribution(Number(e.target.value))}
              className="mt-1 w-full accent-[#0F5132]"
            />
            <div className="flex justify-between text-[11px] font-mono text-slate-600 num-ltr">
              <span>0</span>
              <span className="font-bold text-[#0F5132]">
                {monthlyExtraContribution.toLocaleString('en-US')} SAR
              </span>
              <span>10,000</span>
            </div>
          </div>
        </div>
      </section>

      {/* Per-Stock Capital Payback Tracker */}
      <section className="rounded-2xl border border-stone-200 bg-white">
        <div className="border-b border-stone-200 px-5 py-4 sm:px-6">
          <h3 className="text-base font-bold text-slate-950">
            مقياس استرداد رأس المال لكل شركة ({report.holdingsPayback.length})
          </h3>
          <p className="text-xs text-slate-500">
            يحسب ما استردته الشركة من مالك الشخصي عبر التوزيعات النقدية المستلمة + القيمة السوقية لأسهمها المجانية.
          </p>
        </div>

        {report.holdingsPayback.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500">
            أضف شركاتك لعرض نسبة استرداد رأس المال لكل سهم.
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {report.holdingsPayback.map((item) => (
              <div key={item.symbol} className="space-y-2.5 px-5 py-4 sm:px-6">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-950">{item.name}</span>
                      <span className="font-mono text-xs text-slate-500 num-ltr">{item.symbol}</span>
                      {item.isFullyPaidBack && (
                        <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-[#0F5132]">
                          استردّت 100% من رأس المال
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      التكلفة من مالك: <Money value={item.outOfPocketCostSar} className="font-medium text-slate-800" /> ·
                      تم استرداد: <Money value={item.totalRecoveredSar} className="font-semibold text-[#0F5132]" />{' '}
                      (توزيعات <Money value={item.dividendsReceivedSar} /> + أسهم مجانية{' '}
                      <Money value={item.freeSharesMarketValueSar} />)
                    </p>
                  </div>
                  <div className="text-right sm:text-left">
                    <div className="font-mono text-base font-bold text-[#0F5132] num-ltr">
                      {item.paybackPercent.toFixed(1)}%
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {item.isFullyPaidBack
                        ? 'أصبح السهم ربحاً صافياً'
                        : item.estimatedYearsRemaining !== null
                        ? `متبقٍ ~${item.estimatedYearsRemaining} سنة للاسترداد`
                        : 'بدون توزيعات حالية'}
                    </div>
                  </div>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-stone-100">
                  <div
                    style={{ width: `${Math.min(100, item.paybackPercent)}%` }}
                    className={`h-full rounded-full transition-all ${
                      item.isFullyPaidBack ? 'bg-[#0F5132]' : 'bg-emerald-600'
                    }`}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

interface WatchlistPanelProps {
  watchlist: WatchlistItem[];
  onAddWatchlistItem: (item: WatchlistItem) => void;
  onUpdateWatchlistTarget: (symbol: string, targetPrice: number) => void;
  onUpdateWatchlistPrices: (pricesBySymbol: Record<string, number>) => void;
  onDeleteWatchlistItem: (symbol: string) => void;
  onBuyFromWatchlist: (item: WatchlistItem) => void;
}

export function WatchlistPanel({
  watchlist,
  onAddWatchlistItem,
  onUpdateWatchlistTarget,
  onUpdateWatchlistPrices,
  onDeleteWatchlistItem,
  onBuyFromWatchlist,
}: WatchlistPanelProps) {
  const [query, setQuery] = useState('');
  const [targetInput, setTargetInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const reachedCount = useMemo(
    () => watchlist.filter((w) => w.targetPrice > 0 && w.currentPrice <= w.targetPrice).length,
    [watchlist]
  );

  const handleAddStock = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (!clean) {
      setErrorMsg('اكتب اسم الشركة أو رمز السهم (مثل: سابك، المراعي، 2280، أو MSFT).');
      return;
    }
    setIsSearching(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const result = await lookupStockByQuery(clean);
      const customTarget = Number(targetInput);
      const computedTarget =
        Number.isFinite(customTarget) && customTarget > 0
          ? Math.round(customTarget * 100) / 100
          : Math.round(result.currentPrice * 0.92 * 100) / 100;

      const newItem: WatchlistItem = {
        symbol: result.symbol,
        name: result.name,
        sector: result.sector,
        market: result.market,
        currency: result.currency,
        currentPrice: result.currentPrice,
        targetPrice: computedTarget,
        dividendYieldPercent: result.dividendYieldPercent,
        peRatio: result.peRatio,
        zakatStatus: result.zakatStatus,
        zakatNote: result.zakatNote,
        note: noteInput.trim() || undefined,
        addedAt: new Date().toISOString(),
      };
      onAddWatchlistItem(newItem);
      setQuery('');
      setTargetInput('');
      setNoteInput('');
      setFeedback(`تمت إضافة ${result.name} (${result.symbol}) لقائمة المتابعة بسعر مستهدف ${computedTarget}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر البحث عن بيانات هذا السهم حالياً.');
    } finally {
      setIsSearching(false);
    }
  };

  const handleRefreshWatchlist = async () => {
    if (watchlist.length === 0 || isRefreshing) return;
    setIsRefreshing(true);
    setErrorMsg(null);
    try {
      const res = await refreshLivePrices(
        watchlist.map((w) => ({
          symbol: w.symbol,
          name: w.name,
          sector: w.sector,
          market: w.market,
          currency: w.currency,
          currentPrice: w.currentPrice,
          changePercent: 0,
          dividendYieldPercent: w.dividendYieldPercent,
        }))
      );
      const priceMap: Record<string, number> = {};
      for (const [sym, q] of Object.entries(res.prices)) {
        priceMap[sym.toUpperCase()] = q.price;
      }
      onUpdateWatchlistPrices(priceMap);
      setFeedback('تم تحديث أسعار قائمة المتابعة من المصادر الموثوقة.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحديث أسعار قائمة المتابعة حالياً.');
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Add to Watchlist Form */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F5132]">
              <Eye className="h-4 w-4" />
              <span>قائمة المتابعة الاستثمارية والسعر المستهدف (بدون مضاربة)</span>
            </div>
            <h2 className="mt-1 text-lg font-bold text-slate-950">
              راقب الشركات القوية وحدد سعرك الاستثماري العادل قبل الشراء
            </h2>
          </div>

          <button
            type="button"
            onClick={() => void handleRefreshWatchlist()}
            disabled={isRefreshing || watchlist.length === 0}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-3.5 text-xs font-semibold text-slate-800 hover:bg-stone-100 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>تحديث أسعار المتابعة</span>
          </button>
        </div>

        <form onSubmit={handleAddStock} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-5">
            <label htmlFor="watchlist-query" className="mb-1 block text-xs font-semibold text-slate-700">
              الشركة أو رمز السهم
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="watchlist-query"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="مثال: المراعي، سابك، 2280، MSFT"
                className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-stone-50 pr-9 pl-3 text-sm text-slate-900 focus:border-[#0F5132] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="sm:col-span-3">
            <label htmlFor="watchlist-target" className="mb-1 block text-xs font-semibold text-slate-700">
              السعر المستهدف (اختياري)
            </label>
            <input
              id="watchlist-target"
              type="number"
              step="0.01"
              min="0"
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              placeholder="مثال: 65.00"
              className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm font-mono num-ltr placeholder:font-sans placeholder:text-right focus:border-[#0F5132] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="watchlist-note" className="mb-1 block text-xs font-semibold text-slate-700">
              ملاحظة (اختياري)
            </label>
            <input
              id="watchlist-note"
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="سبب الاهتمام"
              className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm focus:border-[#0F5132] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              disabled={isSearching}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F5132] px-4 text-xs font-semibold text-white hover:bg-[#0B3D26] disabled:opacity-50 whitespace-nowrap"
            >
              {isSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              <span>إضافة للمتابعة</span>
            </button>
          </div>
        </form>

        {feedback && <p className="text-xs font-medium text-[#0F5132]">{feedback}</p>}
        {errorMsg && (
          <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800">
            {errorMsg}
          </p>
        )}
      </section>

      {/* Watchlist Items */}
      <section className="rounded-2xl border border-stone-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-5 py-4 sm:px-6">
          <div>
            <h3 className="text-base font-bold text-slate-950">
              الشركات تحت المراقبة ({watchlist.length})
            </h3>
            <p className="text-xs text-slate-500">
              يعرض السعر الحالي، السعر المستهدف، العائد التوزيعي، مكرر الربحية، وموقف الشركة من الزكاة.
            </p>
          </div>
          {reachedCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-bold text-[#0F5132]">
              <TrendingUp className="h-3.5 w-3.5" />
              <span>{reachedCount} شركة وصلت لسعرك المستهدف</span>
            </span>
          )}
        </div>

        {watchlist.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            قائمة المتابعة فارغة حالياً. ابحث عن أي شركة سعودية أو أمريكية أعلاه لإضافتها مع تحديد السعر المستهدف.
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {watchlist.map((item) => {
              const isTargetReached = item.targetPrice > 0 && item.currentPrice <= item.targetPrice;
              const diffPercent =
                item.targetPrice > 0
                  ? ((item.currentPrice - item.targetPrice) / item.targetPrice) * 100
                  : 0;

              return (
                <div
                  key={item.symbol}
                  className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-950">{item.name}</span>
                      <span className="font-mono text-xs text-slate-500 num-ltr">{item.symbol}</span>
                      <span className="text-xs text-slate-500">· {item.sector}</span>
                      {isTargetReached && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-[#0F5132]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>وصل للسعر المستهدف!</span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                      <span>
                        العائد التوزيعي:{' '}
                        <strong className="font-mono text-slate-900 num-ltr">
                          {item.dividendYieldPercent.toFixed(1)}%
                        </strong>
                      </span>
                      {typeof item.peRatio === 'number' && item.peRatio > 0 && (
                        <span>
                          مكرر الربحية (P/E):{' '}
                          <strong className="font-mono text-slate-900 num-ltr">
                            {item.peRatio.toFixed(1)}×
                          </strong>
                        </span>
                      )}
                      {item.zakatStatus && (
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            item.zakatStatus === 'company_pays'
                              ? 'text-[#0F5132]'
                              : 'text-amber-800'
                          }`}
                        >
                          {item.zakatStatus === 'company_pays' ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <ShieldAlert className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {item.zakatStatus === 'company_pays'
                              ? 'الشركة تدفع الزكاة'
                              : 'الشركة لا تدفع الزكاة'}
                          </span>
                        </span>
                      )}
                    </div>

                    {item.zakatNote && (
                      <p className="text-[11px] leading-relaxed text-slate-500">{item.zakatNote}</p>
                    )}
                    {item.note && (
                      <p className="text-xs font-medium text-slate-700">ملاحظتك: {item.note}</p>
                    )}
                  </div>

                  {/* Price, Editable Target & Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-4 border-t border-stone-100 pt-3 lg:border-t-0 lg:pt-0">
                    <div className="flex items-center gap-4">
                      <div>
                        <div className="text-[11px] text-slate-500">السعر الحالي</div>
                        <div className="text-sm font-bold text-slate-950">
                          <Money value={item.currentPrice} currency={item.currency} />
                        </div>
                        {!isTargetReached && diffPercent > 0 && (
                          <div className="text-[10px] text-slate-500">
                            أعلى من الهدف بـ{' '}
                            <span className="font-mono num-ltr">{diffPercent.toFixed(1)}%</span>
                          </div>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor={`target-${item.symbol}`}
                          className="block text-[11px] text-slate-500"
                        >
                          السعر المستهدف ({item.currency === 'USD' ? '$' : 'ر.س'})
                        </label>
                        <input
                          id={`target-${item.symbol}`}
                          type="number"
                          step="0.5"
                          min="0"
                          value={item.targetPrice}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            onUpdateWatchlistTarget(item.symbol, val);
                          }}
                          className="mt-0.5 min-h-[34px] w-24 rounded-lg border border-stone-200 bg-stone-50 px-2 text-xs font-mono font-semibold num-ltr text-slate-900 focus:border-[#0F5132] focus:bg-white focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onBuyFromWatchlist(item)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#0F5132] px-3.5 text-xs font-semibold text-white hover:bg-[#0B3D26] whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>شراء وإضافة للمحفظة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteWatchlistItem(item.symbol)}
                        aria-label={`حذف ${item.name} من قائمة المتابعة`}
                        className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
