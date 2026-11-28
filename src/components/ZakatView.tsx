import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  Info,
  Loader2,
  Scale,
  SearchCheck,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  GroundedSource,
  PortfolioSummary,
  StockAsset,
  ZakatSettings,
  ZakatStatus,
} from '../types/portfolio';
import { calculatePortfolioZakat } from '../utils/wealthAnalytics';
import { Money } from './Formatters';

interface ZakatViewProps {
  summary: PortfolioSummary;
  zakatSettings: ZakatSettings;
  onChangeZakatSettings: (next: ZakatSettings) => void;
  onUpdateAssetZakat: (
    symbol: string,
    patch: Partial<Pick<StockAsset, 'zakatStatus' | 'zakatNote' | 'purificationRatioPercent'>>
  ) => void;
  onRunZakatResearch: () => Promise<void>;
  isResearchingZakat: boolean;
  zakatSources: GroundedSource[];
  zakatCheckedAt: string | null;
  zakatError: string | null;
  onOpenReport: () => void;
}

export function ZakatView({
  summary,
  zakatSettings,
  onChangeZakatSettings,
  onUpdateAssetZakat,
  onRunZakatResearch,
  isResearchingZakat,
  zakatSources,
  zakatCheckedAt,
  zakatError,
  onOpenReport,
}: ZakatViewProps) {
  const [filterMode, setFilterMode] = useState<'all' | 'company_pays' | 'investor_pays'>('all');

  const report = useMemo(
    () => calculatePortfolioZakat(summary, zakatSettings),
    [summary, zakatSettings]
  );

  const filteredItems = useMemo(() => {
    if (filterMode === 'all') return report.items;
    return report.items.filter((i) => i.zakatStatus === filterMode);
  }, [report.items, filterMode]);

  const checkedTimeLabel = useMemo(() => {
    if (!zakatCheckedAt) return null;
    try {
      return new Intl.DateTimeFormat('ar-SA', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(zakatCheckedAt));
    } catch {
      return 'تم الفحص';
    }
  }, [zakatCheckedAt]);

  return (
    <div className="space-y-6">
      {/* Header & Web Research Action */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F5132]">
              <Scale className="h-4 w-4" />
              <span>حاسبة الزكاة الشرعية وتطهير الأسهم للمستثمر طويل المدى</span>
            </div>
            <h2 className="text-xl font-bold text-slate-950">
              تقرير زكاة المحفظة وفحص التزام الشركات
            </h2>
            <p className="max-w-2xl text-xs leading-relaxed text-slate-600 sm:text-sm">
              يبحث التطبيق في المصادر الموثوقة لمعرفة هل كل شركة تدفع الزكاة بنفسها (مثل الشركات
              السعودية الخاضعة لهيئة الزكاة والضريبة والجمارك) أم لا تدفع الزكاة، مع إظهار ملاحظة
              واضحة لكل سهم وخيار استبعاد الشركات المزكّاة تلقائياً من حسبتك الشخصية.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenReport}
              disabled={summary.holdings.length === 0}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <FileText className="h-4 w-4 text-[#0F5132]" />
              <span>تصدير تقرير PDF</span>
            </button>
            <button
              type="button"
              onClick={() => void onRunZakatResearch()}
              disabled={isResearchingZakat || summary.holdings.length === 0}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0F5132] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0B3D26] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              {isResearchingZakat ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <SearchCheck className="h-4 w-4" />
              )}
              <span>
                {isResearchingZakat
                  ? 'جاري فحص الشركات من المصادر...'
                  : 'فحص حالة الزكاة من المواقع الموثوقة'}
              </span>
            </button>
          </div>
        </div>

        {(zakatSources.length > 0 || checkedTimeLabel) && (
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-stone-100 pt-3.5 text-xs text-slate-500">
            {checkedTimeLabel && <span>آخر فحص شرعي وزكوي: {checkedTimeLabel}</span>}
            {zakatSources.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>المصادر:</span>
                {zakatSources.slice(0, 4).map((src) => (
                  <a
                    key={src.uri}
                    href={src.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-800 hover:underline"
                  >
                    <span className="max-w-[180px] truncate">{src.title}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                ))}
              </div>
            )}
          </div>
        )}

        {zakatError && (
          <p role="alert" className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
            {zakatError}
          </p>
        )}
      </section>

      {/* Zakat Settings Panel (Explicit User Toggle for Excluding Zakat-Paying Companies) */}
      <section
        aria-label="إعدادات احتساب الزكاة"
        className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6 space-y-5"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-slate-950">
          <SlidersHorizontal className="h-4 w-4 text-[#0F5132]" />
          <span>إعدادات حسبة الزكاة</span>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Toggle 1: Exclude companies that pay Zakat */}
          <div className="flex items-start justify-between gap-4 rounded-xl border border-stone-200 bg-stone-50/70 p-4">
            <div className="space-y-1">
              <label
                htmlFor="exclude-zakat-paid-toggle"
                className="block text-sm font-bold text-slate-950 cursor-pointer"
              >
                استبعاد الشركات التي تدفع الزكاة من الحسبة
              </label>
              <p className="text-xs leading-relaxed text-slate-600">
                عند تفعيل هذا الخيار، فإن أي شركة تدفع الزكاة بنفسها (مثل الشركات السعودية الخاضعة
                لهيئة الزكاة) لن تُحسب عليك زكاتها وتُعرض بقيمة{' '}
                <span className="font-semibold text-[#0F5132]">0 ر.س</span> مع إبقاء ملاحظتها ظاهرة.
              </p>
            </div>
            <button
              id="exclude-zakat-paid-toggle"
              type="button"
              role="switch"
              aria-checked={zakatSettings.excludeCompanyPaidZakat}
              onClick={() =>
                onChangeZakatSettings({
                  ...zakatSettings,
                  excludeCompanyPaidZakat: !zakatSettings.excludeCompanyPaidZakat,
                })
              }
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-[#0F5132] focus:ring-offset-2 ${
                zakatSettings.excludeCompanyPaidZakat ? 'bg-[#0F5132]' : 'bg-stone-300'
              }`}
            >
              <span className="sr-only">استبعاد الشركات التي تدفع الزكاة من الحسبة</span>
              <span
                aria-hidden="true"
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                  zakatSettings.excludeCompanyPaidZakat ? '-translate-x-1' : '-translate-x-6'
                }`}
              />
            </button>
          </div>

          {/* Toggle 2: Calculation basis for included long-term investment stocks */}
          <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 space-y-2.5">
            <div className="text-sm font-bold text-slate-950">
              منهجية الاحتساب للأسهم التي لا تدفع الزكاة
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() =>
                  onChangeZakatSettings({
                    ...zakatSettings,
                    zakatBasis: 'zakatable_pool_25',
                  })
                }
                className={`min-h-[44px] rounded-xl border px-3 py-2 text-right transition-colors ${
                  zakatSettings.zakatBasis === 'zakatable_pool_25'
                    ? 'border-[#0F5132] bg-[#0F5132] text-white'
                    : 'border-stone-200 bg-white text-slate-700 hover:bg-stone-50'
                }`}
              >
                <div className="text-xs font-bold">وعاء المستثمر التقديري (25%)</div>
                <div
                  className={`text-[11px] ${
                    zakatSettings.zakatBasis === 'zakatable_pool_25'
                      ? 'text-emerald-100'
                      : 'text-slate-500'
                  }`}
                >
                  2.5% على ربع القيمة السوقية (للمستثمر طويل المدى)
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  onChangeZakatSettings({
                    ...zakatSettings,
                    zakatBasis: 'full_market_value',
                  })
                }
                className={`min-h-[44px] rounded-xl border px-3 py-2 text-right transition-colors ${
                  zakatSettings.zakatBasis === 'full_market_value'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-stone-200 bg-white text-slate-700 hover:bg-stone-50'
                }`}
              >
                <div className="text-xs font-bold">كامل القيمة السوقية (2.5%)</div>
                <div
                  className={`text-[11px] ${
                    zakatSettings.zakatBasis === 'full_market_value'
                      ? 'text-slate-300'
                      : 'text-slate-500'
                  }`}
                >
                  احتساب احتياطي على كامل القيمة السوقية للأسهم
                </div>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4-Column Zakat KPI Summary */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">الزكاة الشخصية المستحقة عليك</p>
          <p data-testid="total-zakat-due" className="text-2xl font-bold text-[#0F5132]">
            <Money value={report.totalZakatDueSar} unitClassName="text-sm font-sans text-emerald-800/70" />
          </p>
          <p className="text-xs text-slate-500">
            على وعاء زكوي قدره <Money value={report.zakatableBaseTotalSar} />
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">شركات مستبعدة (تدفع الزكاة بنفسها)</p>
          <p data-testid="excluded-zakat-value" className="text-2xl font-bold text-slate-950">
            <Money value={report.excludedMarketValueSar} unitClassName="text-sm font-sans text-slate-500" />
          </p>
          <p className="text-xs text-slate-500">
            {report.companyPaidCount} شركة تدفع الزكاة · {report.investorPaidCount} لا تدفع الزكاة
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">تطهير التوزيعات التقديري (سنوياً)</p>
          <p className="text-2xl font-bold text-slate-950">
            <Money value={report.totalPurificationDueSar} unitClassName="text-sm font-sans text-slate-500" />
          </p>
          <p className="text-xs text-slate-500">
            يُحتسب فقط على الشركات ذات النسبة المختلطة إن وُجدت
          </p>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">الإجمالي السنوي (زكاة + تطهير)</p>
          <p className="text-2xl font-bold text-slate-950">
            <Money value={report.combinedObligationSar} unitClassName="text-sm font-sans text-slate-500" />
          </p>
          <p className="text-xs text-slate-500">
            بافتراض مرور الحول الهجري الكامل على الأسهم
          </p>
        </div>
      </section>

      {/* Per-Stock Zakat Status & Explicit Notes List */}
      <section className="rounded-2xl border border-stone-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-stone-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <h3 className="text-base font-bold text-slate-950">
              تفاصيل حالة الزكاة لكل شركة في محفظتك ({report.items.length})
            </h3>
            <p className="text-xs text-slate-500">
              يمكنك تعديل حالة أي شركة أو نسبة تطهيرها يدوياً حسب قائمتك الشرعية المعتمدة.
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-xl bg-stone-100 p-1">
            {(
              [
                { id: 'all', label: 'الكل' },
                { id: 'company_pays', label: 'تدفع الزكاة' },
                { id: 'investor_pays', label: 'لا تدفع الزكاة' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  filterMode === tab.id
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredItems.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            لا توجد أسهم ضمن هذا التصنيف حالياً.
          </div>
        ) : (
          <div className="divide-y divide-stone-100">
            {filteredItems.map((item) => {
              const isCompanyPaid = item.zakatStatus === 'company_pays';
              const isInvestorPaid = item.zakatStatus === 'investor_pays';

              return (
                <div
                  key={item.symbol}
                  className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-950">{item.name}</span>
                      <span className="font-mono text-xs text-slate-500 num-ltr">{item.symbol}</span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 text-xs font-semibold ${
                          isCompanyPaid
                            ? 'bg-emerald-50 text-[#0F5132]'
                            : isInvestorPaid
                            ? 'bg-amber-50 text-amber-900'
                            : 'bg-stone-100 text-slate-700'
                        }`}
                      >
                        {isCompanyPaid ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <ShieldAlert className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {isCompanyPaid
                            ? 'الشركة تدفع الزكاة'
                            : isInvestorPaid
                            ? 'الشركة لا تدفع الزكاة'
                            : 'قيد التحقق'}
                        </span>
                      </span>
                      {item.isExcludedBySetting && (
                        <span className="rounded-lg bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          مستبعدة من الحسبة حسب إعدادك
                        </span>
                      )}
                    </div>

                    {/* Explicit Zakat Note per company */}
                    <p className="text-xs leading-relaxed text-slate-600">{item.zakatNote}</p>

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                        <span>حالة الشركة:</span>
                        <select
                          aria-label={`تعديل حالة الزكاة لسهم ${item.name}`}
                          value={item.zakatStatus}
                          onChange={(e) => {
                            const nextStatus = e.target.value as ZakatStatus;
                            onUpdateAssetZakat(item.symbol, {
                              zakatStatus: nextStatus,
                              zakatNote:
                                nextStatus === 'company_pays'
                                  ? 'الشركة تدفع الزكاة الشرعية بنفسها (محدّث يدوياً).'
                                  : nextStatus === 'investor_pays'
                                  ? 'الشركة لا تدفع الزكاة نيابةً عن المساهمين — يلزم المستثمر إخراجها (محدّث يدوياً).'
                                  : 'حالة الزكاة غير محددة — يرجى الفحص.',
                            });
                          }}
                          className="min-h-[34px] rounded-lg border border-stone-200 bg-white px-2 text-xs font-medium text-slate-800 focus:border-[#0F5132] focus:outline-none"
                        >
                          <option value="company_pays">الشركة تدفع الزكاة</option>
                          <option value="investor_pays">الشركة لا تدفع الزكاة</option>
                          <option value="unknown">غير محدد</option>
                        </select>
                      </label>

                      <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                        <span>نسبة التطهير %:</span>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.1"
                          aria-label={`نسبة تطهير أرباح سهم ${item.name}`}
                          value={item.purificationRatioPercent}
                          onChange={(e) => {
                            const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                            onUpdateAssetZakat(item.symbol, { purificationRatioPercent: val });
                          }}
                          className="min-h-[34px] w-20 rounded-lg border border-stone-200 bg-white px-2 text-xs font-mono num-ltr text-slate-900 focus:border-[#0F5132] focus:outline-none"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Numbers column */}
                  <div className="flex shrink-0 flex-row items-center justify-between gap-6 border-t border-stone-100 pt-3 lg:flex-col lg:items-end lg:border-t-0 lg:pt-0">
                    <div className="text-right lg:text-left">
                      <div className="text-[11px] text-slate-500">القيمة السوقية</div>
                      <div className="text-sm font-semibold text-slate-900">
                        <Money value={item.marketValueSar} />
                      </div>
                    </div>
                    <div className="text-left">
                      <div className="text-[11px] text-slate-500">الزكاة المستحقة عليك</div>
                      <div
                        className={`text-base font-bold ${
                          item.isExcludedBySetting ? 'text-slate-400' : 'text-[#0F5132]'
                        }`}
                      >
                        <Money value={item.zakatDueSar} />
                      </div>
                      {item.purificationDueSar > 0 && (
                        <div className="text-[11px] text-amber-800">
                          + تطهير <Money value={item.purificationDueSar} />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Calm Shariah Disclaimer */}
      <section className="flex items-start gap-3 rounded-2xl border border-stone-200 bg-white px-5 py-4 text-xs leading-relaxed text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5132]" />
        <p>
          تنبيه إرشادي: تُحسب الزكاة هنا تقديرياً لمساعدة المستثمر طويل المدى بناءً على بيانات السوق
          والمصادر المتاحة؛ وللدقة الشرعية التامة يُنصح بمراجعة القوائم المالية السنوية للشركة أو
          الهيئة الشرعية المعتمدة لديكم عند تمام الحول.
        </p>
      </section>
    </div>
  );
}
