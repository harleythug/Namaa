import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  ExternalLink,
  Eye,
  Gift,
  Loader2,
  RefreshCw,
  Scale,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  PortfolioSummary,
  TasiBenchmarkResponse,
  TransactionType,
  WatchlistItem,
} from '../types/portfolio';
import {
  analyzeConcentration,
  buildDividendCalendar,
  computeProfitRebalancePlan,
  type RebalanceStrategy,
} from '../utils/wealthAnalytics';
import { askRebalanceRationale, fetchTasiBenchmark } from '../services/api';
import { formatSar, formatShares } from '../utils/portfolioMath';
import { Money, SharesDisplay, SignedPercent } from './Formatters';
import { SnowballView } from './SnowballView';
import { FinancialFreedomPanel, WatchlistPanel } from './FreedomAndWatchlistPanels';

type AnalyticsSubTab = 'calendar' | 'freedom' | 'watchlist' | 'benchmark' | 'rebalance' | 'snowball';

interface AnalyticsViewProps {
  summary: PortfolioSummary;
  monthlyDividendGoalSar: number;
  onChangeMonthlyGoal: (nextGoal: number) => void;
  watchlist: WatchlistItem[];
  onAddWatchlistItem: (item: WatchlistItem) => void;
  onUpdateWatchlistTarget: (id: string, targetPrice: number) => void;
  onUpdateWatchlistPrices: (pricesBySymbol: Record<string, number>) => void;
  onDeleteWatchlistItem: (id: string) => void;
  onBuyFromWatchlist: (item: WatchlistItem) => void;
  onOpenModal: (opts?: {
    type?: TransactionType;
    symbol?: string;
    preferProfits?: boolean;
  }) => void;
  onLoadExample10050: () => void;
  onRestoreSeed: () => void;
  onClearPortfolio: () => void;
  onExportJson: () => void;
  onImportJson: (rawJson: string) => { ok: boolean; message: string };
}

export function AnalyticsView({
  summary,
  monthlyDividendGoalSar,
  onChangeMonthlyGoal,
  watchlist,
  onAddWatchlistItem,
  onUpdateWatchlistTarget,
  onUpdateWatchlistPrices,
  onDeleteWatchlistItem,
  onBuyFromWatchlist,
  onOpenModal,
  onLoadExample10050,
  onRestoreSeed,
  onClearPortfolio,
  onExportJson,
  onImportJson,
}: AnalyticsViewProps) {
  const [subTab, setSubTab] = useState<AnalyticsSubTab>('calendar');

  // TASI benchmark state
  const [tasiData, setTasiData] = useState<TasiBenchmarkResponse | null>(null);
  const [isLoadingTasi, setIsLoadingTasi] = useState(false);
  const [tasiError, setTasiError] = useState<string | null>(null);

  // Rebalance planner state
  const defaultBudget = useMemo(() => {
    if (summary.availableProfitPoolSar > 0) return Math.round(summary.availableProfitPoolSar);
    if (summary.estimatedAnnualDividendSar > 0) {
      return Math.max(500, Math.round(summary.estimatedAnnualDividendSar / 4));
    }
    return 1000;
  }, [summary.availableProfitPoolSar, summary.estimatedAnnualDividendSar]);

  const [rebalanceBudgetStr, setRebalanceBudgetStr] = useState(String(defaultBudget));
  const [strategy, setStrategy] = useState<RebalanceStrategy>('balanced_weight');
  const [aiRationale, setAiRationale] = useState<string | null>(null);
  const [isLoadingRationale, setIsLoadingRationale] = useState(false);
  const [rationaleError, setRationaleError] = useState<string | null>(null);

  useEffect(() => {
    if (summary.availableProfitPoolSar > 0) {
      setRebalanceBudgetStr(String(Math.round(summary.availableProfitPoolSar)));
    }
  }, [summary.availableProfitPoolSar]);

  const loadTasi = async () => {
    setIsLoadingTasi(true);
    setTasiError(null);
    try {
      const data = await fetchTasiBenchmark();
      setTasiData(data);
    } catch (err) {
      setTasiError(err instanceof Error ? err.message : 'تعذر جلب بيانات مؤشر تاسي حالياً.');
    } finally {
      setIsLoadingTasi(false);
    }
  };

  useEffect(() => {
    if (subTab === 'benchmark' && !tasiData && !isLoadingTasi) {
      void loadTasi();
    }
  }, [subTab, tasiData, isLoadingTasi]);

  const calendarReport = useMemo(() => buildDividendCalendar(summary), [summary]);
  const concentrationReport = useMemo(() => analyzeConcentration(summary), [summary]);
  const rebalancePlan = useMemo(
    () => computeProfitRebalancePlan(summary, Number(rebalanceBudgetStr) || 0, strategy),
    [summary, rebalanceBudgetStr, strategy]
  );

  const handleRequestAiRationale = async () => {
    if (rebalancePlan.recommendations.length === 0) return;
    setIsLoadingRationale(true);
    setRationaleError(null);
    try {
      const res = await askRebalanceRationale(rebalancePlan, summary);
      setAiRationale(res.answer);
    } catch (err) {
      setRationaleError(err instanceof Error ? err.message : 'تعذر تحليل الخطة حالياً.');
    } finally {
      setIsLoadingRationale(false);
    }
  };

  const SUB_TABS: Array<{ id: AnalyticsSubTab; label: string; icon: typeof CalendarDays }> = [
    { id: 'calendar', label: 'تقويم التوزيعات', icon: CalendarDays },
    { id: 'freedom', label: 'الحرية المالية', icon: Target },
    { id: 'watchlist', label: 'قائمة المتابعة', icon: Eye },
    { id: 'benchmark', label: 'تاسي والتركز', icon: BarChart3 },
    { id: 'rebalance', label: 'إعادة التوازن', icon: Scale },
    { id: 'snowball', label: 'الأثر التراكمي', icon: TrendingUp },
  ];

  return (
    <div className="space-y-6">
      {/* Sub-navigation Segmented Control */}
      <div
        role="tablist"
        aria-label="أقسام التحليلات والتخطيط"
        className="grid grid-cols-2 gap-1.5 rounded-2xl border border-stone-200 bg-white p-1.5 sm:grid-cols-3 lg:flex"
      >
        {SUB_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(tab.id)}
              className={`flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap lg:flex-1 sm:text-sm ${
                active
                  ? 'bg-[#0F5132] text-white'
                  : 'text-slate-600 hover:bg-stone-100 hover:text-slate-950'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. DIVIDEND CALENDAR */}
      {subTab === 'calendar' && (
        <div className="space-y-6">
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">التوزيعات السنوية المتوقعة</p>
              <p className="text-2xl font-bold text-[#0F5132]">
                <Money value={calendarReport.annualTotalSar} />
              </p>
              <p className="text-xs text-slate-500">تُضاف تلقائياً لرصيد شراء الأسهم المجانية</p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">متوسط الدخل الشهري السلبي</p>
              <p className="text-2xl font-bold text-slate-950">
                <Money value={calendarReport.monthlyAverageSar} />
              </p>
              <p className="text-xs text-slate-500">موزّع على 12 شهراً ميلادياً</p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">أقرب شهر لتدفق الأرباح</p>
              <p className="text-2xl font-bold text-slate-950">
                {calendarReport.nextPayoutMonth
                  ? calendarReport.nextPayoutMonth.monthName
                  : 'لا توجد توزيعات'}
              </p>
              <p className="text-xs text-emerald-800 font-medium">
                {calendarReport.nextPayoutMonth ? (
                  <>
                    توزيع متوقع بقيمة <Money value={calendarReport.nextPayoutMonth.totalEstimatedSar} />
                  </>
                ) : (
                  'أضف أسهم توزيعات لظهور الجدول'
                )}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">أقوى شهر في السنة</p>
              <p className="text-2xl font-bold text-slate-950">
                {calendarReport.peakMonth ? calendarReport.peakMonth.monthName : '—'}
              </p>
              <p className="text-xs text-slate-500">
                {calendarReport.peakMonth ? (
                  <Money value={calendarReport.peakMonth.totalEstimatedSar} />
                ) : (
                  'لا بيانات'
                )}
              </p>
            </div>
          </section>

          {/* 12-Month Bar Chart */}
          <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
            <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-950">
                  التدفقات النقدية المتوقعة شهرياً (12 شهراً)
                </h2>
                <p className="text-xs text-slate-500">
                  تقدير مبني على عدد أسهمك الحالية وعوائد ومواعيد التوزيع المعتادة لكل شركة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenModal({ type: 'dividend' })}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-emerald-900/20 bg-emerald-50 px-3.5 text-xs font-semibold text-[#0F5132] hover:bg-emerald-100 whitespace-nowrap"
              >
                <span>+ تسجيل ربح وصل فعلياً</span>
              </button>
            </div>

            <div className="h-64 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={calendarReport.months}
                  margin={{ top: 10, right: 10, left: 0, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E7E5E4" vertical={false} />
                  <XAxis
                    dataKey="monthName"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${v}`}
                  />
                  <Tooltip
                    formatter={(val: unknown) => [`${formatSar(Number(val))} ر.س`, 'توزيع متوقع']}
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #E7E5E4',
                      fontSize: '12px',
                      direction: 'rtl',
                    }}
                  />
                  <Bar dataKey="totalEstimatedSar" radius={[8, 8, 0, 0]}>
                    {calendarReport.months.map((entry) => (
                      <Cell
                        key={entry.monthIndex}
                        fill={entry.isCurrentMonth ? '#0F5132' : '#34D399'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Monthly Breakdown Cards */}
          <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {calendarReport.months
              .filter((m) => m.payouts.length > 0)
              .map((month) => (
                <div
                  key={month.monthIndex}
                  className={`rounded-2xl border bg-white p-4 space-y-3 ${
                    month.isCurrentMonth ? 'border-[#0F5132] ring-1 ring-[#0F5132]/20' : 'border-stone-200'
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-stone-100 pb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-950">{month.monthName}</span>
                      {month.isCurrentMonth && (
                        <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-[#0F5132]">
                          الشهر الحالي
                        </span>
                      )}
                    </div>
                    <Money
                      value={month.totalEstimatedSar}
                      className="text-sm font-bold text-[#0F5132]"
                    />
                  </div>
                  <ul className="space-y-2 text-xs">
                    {month.payouts.map((p) => (
                      <li
                        key={`${month.monthIndex}-${p.symbol}`}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="truncate text-slate-700">{p.name}</span>
                        <Money
                          value={p.estimatedPayoutSar}
                          className="shrink-0 font-semibold text-slate-900"
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
          </section>
        </div>
      )}

      {/* 2. TASI BENCHMARK & SECTOR CONCENTRATION */}
      {subTab === 'benchmark' && (
        <div className="space-y-6">
          {/* TASI Comparison Card */}
          <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-950">
                  مقارنة أداء محفظتك مع مؤشر السوق السعودي (تاسي TASI)
                </h2>
                <p className="text-xs text-slate-500">
                  قياس موضوعي طويل المدى لأداء محفظتك وعائد أسهمك المجانية مقارنةً بحركة السوق
                  العام خلال آخر 12 شهراً.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadTasi()}
                disabled={isLoadingTasi}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3.5 text-xs font-semibold text-slate-800 hover:bg-stone-100 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoadingTasi ? 'animate-spin' : ''}`} />
                <span>تحديث مؤشر تاسي</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 space-y-1">
                <p className="text-xs text-slate-500">عائد محفظتك على مالك الخاص</p>
                <p className="text-2xl font-bold text-[#0F5132]">
                  <SignedPercent percent={summary.netGainPercent} />
                </p>
                <p className="text-[11px] text-slate-500">
                  شامل الأسهم المجانية ({summary.freePortfolioPercent.toFixed(1)}% من المحفظة)
                </p>
              </div>

              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 space-y-1">
                <p className="text-xs text-slate-500">مؤشر تاسي (آخر سنة)</p>
                {tasiData ? (
                  <>
                    <p className="text-2xl font-bold text-slate-950">
                      <SignedPercent percent={tasiData.oneYearChangePercent} />
                    </p>
                    <p className="text-[11px] text-slate-500">
                      المستوى الحالي:{' '}
                      <span className="font-mono num-ltr font-semibold text-slate-800">
                        {tasiData.currentValue.toLocaleString('en-US', { maximumFractionDigits: 1 })}
                      </span>{' '}
                      نقطة
                    </p>
                  </>
                ) : (
                  <p className="text-sm font-medium text-slate-500">
                    {isLoadingTasi ? 'جاري جلب تاسي...' : 'غير متاح مؤقتاً'}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 space-y-1">
                <p className="text-xs text-slate-500">مؤشر تنويع المحفظة</p>
                <p className="text-2xl font-bold text-slate-950 font-mono num-ltr">
                  {concentrationReport.diversificationScore} / 100
                </p>
                <p className="text-[11px] text-slate-500">
                  موزعة على {concentrationReport.sectors.length} قطاعات و {summary.holdings.length}{' '}
                  شركات
                </p>
              </div>
            </div>

            {tasiError && (
              <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                {tasiError}
              </p>
            )}

            {tasiData && tasiData.points.length > 0 && (
              <div className="space-y-2">
                <div className="h-60 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={tasiData.points}
                      margin={{ top: 10, right: 12, left: 0, bottom: 5 }}
                    >
                      <defs>
                        <linearGradient id="tasiFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#0F5132" stopOpacity={0.22} />
                          <stop offset="95%" stopColor="#0F5132" stopOpacity={0.01} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E7E5E4" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        tickFormatter={(d: string) => d.slice(5)}
                        axisLine={false}
                        tickLine={false}
                        minTickGap={28}
                      />
                      <YAxis
                        domain={['auto', 'auto']}
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => `${Number(v) > 0 ? '+' : ''}${v}%`}
                      />
                      <Tooltip
                        formatter={(val: unknown) => {
                          const num = Number(val);
                          return [
                            `${num > 0 ? '+' : ''}${num.toFixed(2)}%`,
                            'أداء السوق السعودي (آخر 12 شهراً)',
                          ];
                        }}
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid #E7E5E4',
                          fontSize: '12px',
                          direction: 'rtl',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="indexedPercent"
                        stroke="#0F5132"
                        strokeWidth={2}
                        fill="url(#tasiFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex items-center justify-end text-[11px] text-slate-500">
                  <a
                    href={tasiData.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-800 hover:underline"
                  >
                    <span>المصدر: {tasiData.sourceName}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            )}
          </section>

          {/* Sector Allocation & Calm Concentration Alerts */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-950">التوزيع القطاعي للمحفظة</h3>
                <p className="text-xs text-slate-500">
                  توزيع القيمة السوقية الحالية على القطاعات الاقتصادية.
                </p>
              </div>
              <div className="space-y-3.5">
                {concentrationReport.sectors.map((s) => (
                  <div key={s.sector} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900">
                        {s.sector}{' '}
                        <span className="font-normal text-slate-500">({s.holdingsCount})</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <Money value={s.marketValueSar} className="text-slate-600" />
                        <span
                          className={`font-mono font-bold num-ltr ${
                            s.isConcentrated ? 'text-amber-800' : 'text-[#0F5132]'
                          }`}
                        >
                          {s.weightPercent.toFixed(1)}%
                        </span>
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-stone-100">
                      <div
                        style={{ width: `${Math.min(100, s.weightPercent)}%` }}
                        className={`h-full rounded-full ${
                          s.isConcentrated ? 'bg-amber-600' : 'bg-[#0F5132]'
                        }`}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 space-y-4">
              <div>
                <h3 className="text-base font-bold text-slate-950">تنبيهات التركّز والتنويع</h3>
                <p className="text-xs text-slate-500">
                  مراجعة هادئة لحماية المحفظة على المدى الطويل بدون ضغط أو توصيات بيع عشوائية.
                </p>
              </div>

              {concentrationReport.alerts.length === 0 ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-xs leading-relaxed text-emerald-950">
                  توزيع محفظتك متوازن بشكل جيد حالياً؛ لا يوجد سهم يتجاوز 25% ولا قطاع يتجاوز 40%.
                </div>
              ) : (
                <div className="space-y-3">
                  {concentrationReport.alerts.map((alert) => (
                    <div
                      key={alert.id}
                      className={`flex items-start gap-3 rounded-xl border p-3.5 ${
                        alert.severity === 'warning'
                          ? 'border-amber-200 bg-amber-50/70 text-amber-950'
                          : 'border-stone-200 bg-stone-50 text-slate-800'
                      }`}
                    >
                      <AlertTriangle
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          alert.severity === 'warning' ? 'text-amber-700' : 'text-[#0F5132]'
                        }`}
                      />
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold">{alert.title}</div>
                        <p className="text-xs leading-relaxed opacity-90">{alert.detail}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* 3. SMART PROFIT REBALANCING (WITHOUT SELLING!) */}
      {subTab === 'rebalance' && (
        <div className="space-y-6">
          <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 space-y-5">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F5132]">
                <Gift className="h-4 w-4" />
                <span>إعادة توازن المحفظة بالأرباح فقط — بدون بيع أي سهم</span>
              </div>
              <h2 className="text-lg font-bold text-slate-950">
                كيف تستثمر أرباحك القادمة لشراء أسهم مجانية وتوازن محفظتك؟
              </h2>
              <p className="max-w-3xl text-xs leading-relaxed text-slate-600 sm:text-sm">
                بدلاً من بيع أسهمك الرابحة، يوزّع المحرك رصيد أرباحك النقدية على الأسهم الأقل وزناً
                أو الأعلى عائداً لزيادة عدد أسهمك المجانية بتكلفة صفرية من مالك الخاص.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div>
                <label
                  htmlFor="rebalance-budget"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  ميزانية الأرباح المراد إعادة استثمارها (ر.س)
                </label>
                <input
                  id="rebalance-budget"
                  type="number"
                  min="100"
                  step="100"
                  value={rebalanceBudgetStr}
                  onChange={(e) => setRebalanceBudgetStr(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white px-3.5 text-sm font-mono num-ltr text-slate-950 focus:border-[#0F5132] focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  رصيد أرباحك المتاح حالياً:{' '}
                  <Money value={summary.availableProfitPoolSar} className="font-semibold text-[#0F5132]" />
                </p>
              </div>

              <div className="lg:col-span-2">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  هدف خطة إعادة التوازن (بدون بيع)
                </span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(
                    [
                      {
                        id: 'balanced_weight',
                        title: 'توازن الأوزان',
                        desc: 'تعزيز الأسهم الأقل وزناً لتقليل التركز',
                      },
                      {
                        id: 'income_boost',
                        title: 'تعظيم التوزيعات',
                        desc: 'توجيه الأرباح لأعلى الأسهم عائداً نقدياً',
                      },
                      {
                        id: 'lower_cost',
                        title: 'خفض متوسط التكلفة',
                        desc: 'التركيز على الأسهم ذات نسبة مجانية منخفضة',
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setStrategy(opt.id);
                        setAiRationale(null);
                      }}
                      className={`min-h-[54px] rounded-xl border p-2.5 text-right transition-colors ${
                        strategy === opt.id
                          ? 'border-[#0F5132] bg-[#0F5132] text-white'
                          : 'border-stone-200 bg-white text-slate-800 hover:bg-stone-50'
                      }`}
                    >
                      <div className="text-xs font-bold">{opt.title}</div>
                      <div
                        className={`text-[11px] leading-snug ${
                          strategy === opt.id ? 'text-emerald-100' : 'text-slate-500'
                        }`}
                      >
                        {opt.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Recommendations List */}
          <section className="rounded-2xl border border-stone-200 bg-white">
            <div className="flex flex-col gap-3 border-b border-stone-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div>
                <h3 className="text-base font-bold text-slate-950">
                  توزيع الأرباح المقترح ({rebalancePlan.recommendations.length} شركات)
                </h3>
                <p className="text-xs text-slate-500">
                  إجمالي المخصص: <Money value={rebalancePlan.totalAllocatedSar} className="font-semibold text-slate-900" />{' '}
                  · يُكسبك{' '}
                  <SharesDisplay
                    shares={rebalancePlan.totalNewFreeShares}
                    className="font-semibold text-[#0F5132]"
                  />{' '}
                  مجانية وتوزيعات سنوية إضافية بنحو{' '}
                  <Money value={rebalancePlan.totalExtraAnnualDividendSar} className="font-semibold text-[#0F5132]" />
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRequestAiRationale()}
                disabled={isLoadingRationale || rebalancePlan.recommendations.length === 0}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-emerald-900/20 bg-emerald-50 px-3.5 text-xs font-semibold text-[#0F5132] hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
              >
                {isLoadingRationale ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>رأي المستشار الذكي في الخطة</span>
              </button>
            </div>

            {rationaleError && (
              <div className="mx-5 mt-4 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                {rationaleError}
              </div>
            )}

            {aiRationale && (
              <div className="mx-5 mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-xs leading-relaxed text-emerald-950 whitespace-pre-line">
                {aiRationale}
              </div>
            )}

            {rebalancePlan.recommendations.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-slate-500">
                أدخل ميزانية أرباح أكبر لتغطية سعر سهم واحد على الأقل من شركات محفظتك.
              </div>
            ) : (
              <div className="divide-y divide-stone-100">
                {rebalancePlan.recommendations.map((rec) => (
                  <div
                    key={rec.holding.asset.symbol}
                    className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-950">
                          {rec.holding.asset.name}
                        </span>
                        <span className="font-mono text-xs text-slate-500 num-ltr">
                          {rec.holding.asset.symbol}
                        </span>
                        <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-[#0F5132]">
                          +{formatShares(rec.estimatedFreeShares)} سهم مجاني
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-slate-600">{rec.reason}</p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span>
                          الوزن:{' '}
                          <span className="font-mono num-ltr text-slate-800">
                            {rec.currentWeightPercent.toFixed(1)}% ← {rec.projectedWeightPercent.toFixed(1)}%
                          </span>
                        </span>
                        <span>
                          عائد سنوي إضافي متوقع:{' '}
                          <Money
                            value={rec.estimatedExtraAnnualDividendSar}
                            className="font-semibold text-[#0F5132]"
                          />
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-4 border-t border-stone-100 pt-3 lg:border-t-0 lg:pt-0">
                      <div className="text-right lg:text-left">
                        <div className="text-[11px] text-slate-500">المبلغ من الأرباح</div>
                        <div className="text-base font-bold text-slate-950">
                          <Money value={rec.allocatedBudgetSar} />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenModal({
                            type: 'buy',
                            symbol: rec.holding.asset.symbol,
                            preferProfits: true,
                          })
                        }
                        className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#0F5132] px-3.5 text-xs font-semibold text-white hover:bg-[#0B3D26] whitespace-nowrap"
                      >
                        <Gift className="h-3.5 w-3.5" />
                        <span>شراء من الأرباح</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* 4. FINANCIAL FREEDOM & CAPITAL PAYBACK */}
      {subTab === 'freedom' && (
        <FinancialFreedomPanel
          summary={summary}
          monthlyDividendGoalSar={monthlyDividendGoalSar}
          onChangeMonthlyGoal={onChangeMonthlyGoal}
        />
      )}

      {/* 5. INVESTMENT WATCHLIST */}
      {subTab === 'watchlist' && (
        <WatchlistPanel
          watchlist={watchlist}
          onAddWatchlistItem={onAddWatchlistItem}
          onUpdateWatchlistTarget={onUpdateWatchlistTarget}
          onUpdateWatchlistPrices={onUpdateWatchlistPrices}
          onDeleteWatchlistItem={onDeleteWatchlistItem}
          onBuyFromWatchlist={onBuyFromWatchlist}
        />
      )}

      {/* 6. SNOWBALL COMPOUNDING */}
      {subTab === 'snowball' && (
        <SnowballView
          summary={summary}
          onLoadExample10050={onLoadExample10050}
          onRestoreSeed={onRestoreSeed}
          onClearPortfolio={onClearPortfolio}
          onExportJson={onExportJson}
          onImportJson={onImportJson}
        />
      )}
    </div>
  );
}
