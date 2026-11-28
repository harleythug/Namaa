import { useMemo } from 'react';
import { Printer, X } from 'lucide-react';
import type { PortfolioSummary, ZakatSettings } from '../types/portfolio';
import { calculateFreedomProgress, calculatePortfolioZakat } from '../utils/wealthAnalytics';
import { formatShares } from '../utils/portfolioMath';
import { Money, SharesDisplay, SignedPercent } from './Formatters';

interface InvestorReportModalProps {
  isOpen: boolean;
  summary: PortfolioSummary;
  zakatSettings: ZakatSettings;
  monthlyDividendGoalSar: number;
  onClose: () => void;
}

export function InvestorReportModal({
  isOpen,
  summary,
  zakatSettings,
  monthlyDividendGoalSar,
  onClose,
}: InvestorReportModalProps) {
  const zakatReport = useMemo(
    () => calculatePortfolioZakat(summary, zakatSettings),
    [summary, zakatSettings]
  );

  const freedomReport = useMemo(
    () => calculateFreedomProgress(summary, monthlyDividendGoalSar, 0),
    [summary, monthlyDividendGoalSar]
  );

  const paybackBySymbol = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of freedomReport.holdingsPayback) {
      map.set(item.symbol.toUpperCase(), item.paybackPercent);
    }
    return map;
  }, [freedomReport.holdingsPayback]);

  if (!isOpen) return null;

  const todayFormatted = new Intl.DateTimeFormat('ar-SA', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date());

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="investor-report-title"
      className="print-report-shell fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs sm:p-6"
      onClick={onClose}
    >
      <div
        className="print-report-card flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Action Header (Hidden in Print) */}
        <div className="no-print flex items-center justify-between gap-3 border-b border-stone-200 bg-stone-50/80 px-5 py-3.5">
          <div>
            <h2 id="investor-report-title" className="text-base font-bold text-slate-950">
              معاينة تقرير المستثمر السنوي والزكوي (PDF)
            </h2>
            <p className="text-xs text-slate-500">
              اضغط «طباعة / حفظ كملف PDF» لحفظ نسخة رسمية مرتبة باللغة العربية.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#0F5132] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3D26] whitespace-nowrap"
            >
              <Printer className="h-4 w-4" />
              <span>طباعة / حفظ PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق معاينة التقرير"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-stone-200/70 hover:text-slate-950"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Printable Document Body */}
        <div
          id="printable-investor-report"
          className="flex-1 overflow-y-auto bg-white p-6 sm:p-8 space-y-7 text-slate-900"
        >
          {/* Letterhead */}
          <header className="flex flex-col gap-3 border-b-2 border-[#0F5132] pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-center gap-3">
              <img src="/icon.svg" alt="" aria-hidden="true" className="h-10 w-10 rounded-xl" />
              <div>
                <h1 className="text-xl font-bold text-slate-950">
                  نماء — تقرير المحفظة الاستثمارية والزكاة الشرعية
                </h1>
                <p className="text-xs text-slate-500">
                  ملخص رسمي للاستثمار طويل المدى · الأسهم المجانية من الأرباح · استرداد رأس المال · الزكاة والتطهير
                </p>
              </div>
            </div>
            <div className="text-xs text-slate-600 sm:text-left">
              <div>تاريخ الإصدار: <span className="font-semibold text-slate-900">{todayFormatted}</span></div>
              <div>عدد الشركات النشطة: <span className="font-mono font-semibold num-ltr">{summary.holdings.length}</span></div>
            </div>
          </header>

          {/* Section 1: Wealth & Free Shares Summary */}
          <section className="print-avoid-break space-y-3">
            <h3 className="text-sm font-bold text-[#0F5132] border-r-4 border-[#0F5132] pr-2.5">
              1. ملخص الثروة الاستثمارية والأسهم المجانية
            </h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-stone-200 bg-stone-50/50 p-3.5 space-y-1">
                <div className="text-[11px] text-slate-500">القيمة السوقية الإجمالية</div>
                <div className="text-base font-bold text-slate-950">
                  <Money value={summary.totalMarketValueSar} />
                </div>
                <div className="text-[11px]">
                  <SignedPercent percent={summary.netGainPercent} showIcon={false} />
                </div>
              </div>
              <div className="rounded-xl border border-stone-200 bg-stone-50/50 p-3.5 space-y-1">
                <div className="text-[11px] text-slate-500">التكلفة من مالك الخاص</div>
                <div className="text-base font-bold text-slate-950">
                  <Money value={summary.totalOutOfPocketCostSar} />
                </div>
                <div className="text-[11px] text-slate-500">
                  نسبة الاسترداد:{' '}
                  <span className="font-mono font-semibold num-ltr">
                    {freedomReport.portfolioPaybackPercent.toFixed(1)}%
                  </span>
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-1">
                <div className="text-[11px] text-emerald-900">قيمة الأسهم المجانية</div>
                <div className="text-base font-bold text-[#0F5132]">
                  <Money value={summary.totalFreeSharesMarketValueSar} />
                </div>
                <div className="text-[11px] text-emerald-900">
                  <SharesDisplay shares={summary.totalProfitFundedSharesCount} /> (
                  <span className="font-mono num-ltr">{summary.freePortfolioPercent.toFixed(1)}%</span>)
                </div>
              </div>
              <div className="rounded-xl border border-stone-200 bg-stone-50/50 p-3.5 space-y-1">
                <div className="text-[11px] text-slate-500">التوزيعات السنوية المقدرة</div>
                <div className="text-base font-bold text-slate-950">
                  <Money value={summary.estimatedAnnualDividendSar} />
                </div>
                <div className="text-[11px] text-slate-500">
                  هدف الحرية:{' '}
                  <span className="font-mono font-semibold num-ltr">
                    {freedomReport.progressPercent.toFixed(1)}%
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Section 2: Holdings & Capital Payback Table */}
          <section className="space-y-3">
            <h3 className="text-sm font-bold text-[#0F5132] border-r-4 border-[#0F5132] pr-2.5">
              2. تفاصيل الشركات المملوكة والأسهم المجانية ونسبة الاسترداد
            </h3>
            <div className="overflow-x-auto rounded-xl border border-stone-200">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50 font-semibold text-slate-600">
                    <th className="px-3 py-2.5">الشركة</th>
                    <th className="px-3 py-2.5">الأسهم (مالي / مجاني)</th>
                    <th className="px-3 py-2.5">التكلفة الشخصية</th>
                    <th className="px-3 py-2.5">متوسط التكلفة</th>
                    <th className="px-3 py-2.5">القيمة السوقية</th>
                    <th className="px-3 py-2.5">استرداد رأس المال</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {summary.holdings.map((h) => {
                    const payback = paybackBySymbol.get(h.asset.symbol.toUpperCase()) ?? 0;
                    return (
                      <tr key={h.asset.symbol}>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-950">{h.asset.name}</div>
                          <div className="font-mono text-[10px] text-slate-500 num-ltr">
                            {h.asset.symbol} · {h.asset.sector}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-900">
                            <SharesDisplay shares={h.totalShares} />
                          </div>
                          <div className="text-[10px] text-slate-500">
                            <span className="font-mono num-ltr">{formatShares(h.capitalShares)}</span> مالي ·{' '}
                            <span className="font-mono font-semibold text-[#0F5132] num-ltr">
                              {formatShares(h.profitFundedShares)}
                            </span>{' '}
                            مجاني
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-medium text-slate-900">
                          <Money value={h.outOfPocketCostSar} />
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">
                          <Money value={h.effectiveCostPerShareSar} />
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-950">
                          <Money value={h.marketValueSar} />
                        </td>
                        <td className="px-3 py-2.5 font-mono font-semibold text-[#0F5132] num-ltr">
                          {payback.toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Section 3: Zakat & Purification Breakdown */}
          <section className="print-avoid-break space-y-3">
            <h3 className="text-sm font-bold text-[#0F5132] border-r-4 border-[#0F5132] pr-2.5">
              3. بيان الزكاة الشرعية وتطهير التوزيعات
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
                <div className="text-[11px] text-emerald-900">الزكاة الشخصية المستحقة عليك</div>
                <div className="mt-0.5 text-lg font-bold text-[#0F5132]">
                  <Money value={zakatReport.totalZakatDueSar} />
                </div>
                <div className="text-[11px] text-slate-600">
                  {zakatSettings.excludeCompanyPaidZakat
                    ? 'تم استبعاد الشركات التي تدفع الزكاة بنفسها'
                    : 'شامل جميع شركات المحفظة'}
                </div>
              </div>
              <div className="rounded-xl border border-stone-200 bg-stone-50/50 p-3.5">
                <div className="text-[11px] text-slate-500">تطهير التوزيعات السنوي التقديري</div>
                <div className="mt-0.5 text-lg font-bold text-slate-950">
                  <Money value={zakatReport.totalPurificationDueSar} />
                </div>
                <div className="text-[11px] text-slate-500">
                  وفق نسب التطهير المسجلة لكل شركة
                </div>
              </div>
              <div className="rounded-xl border border-stone-200 bg-stone-50/50 p-3.5">
                <div className="text-[11px] text-slate-500">إجمالي الالتزام السنوي (زكاة + تطهير)</div>
                <div className="mt-0.5 text-lg font-bold text-slate-950">
                  <Money value={zakatReport.combinedObligationSar} />
                </div>
                <div className="text-[11px] text-slate-500">
                  {zakatReport.companyPaidCount} تدفع الزكاة · {zakatReport.investorPaidCount} لا تدفع الزكاة
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-stone-200">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50 font-semibold text-slate-600">
                    <th className="px-3 py-2">الشركة</th>
                    <th className="px-3 py-2">حالة زكاة الشركة وملاحظتها</th>
                    <th className="px-3 py-2">الزكاة عليك</th>
                    <th className="px-3 py-2">التطهير</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {zakatReport.items.map((item) => (
                    <tr key={item.symbol}>
                      <td className="px-3 py-2 font-semibold text-slate-900 whitespace-nowrap">
                        {item.name}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        <span
                          className={`font-semibold ${
                            item.zakatStatus === 'company_pays'
                              ? 'text-[#0F5132]'
                              : 'text-amber-800'
                          }`}
                        >
                          {item.zakatStatus === 'company_pays'
                            ? 'الشركة تدفع الزكاة'
                            : item.zakatStatus === 'investor_pays'
                            ? 'الشركة لا تدفع الزكاة'
                            : 'قيد التحقق'}
                        </span>{' '}
                        — {item.zakatNote}
                      </td>
                      <td className="px-3 py-2 font-semibold text-slate-900 whitespace-nowrap">
                        <Money value={item.zakatDueSar} />
                      </td>
                      <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                        <Money value={item.purificationDueSar} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <footer className="border-t border-stone-200 pt-4 text-[11px] leading-relaxed text-slate-500">
            تم إعداد هذا التقرير آلياً عبر تطبيق نماء للاستثمار طويل المدى بناءً على بيانات المحفظة
            المسجلة وآخر أسعار السوق الموثوقة. الأرقام إرشادية لمساعدة المستثمر ولا تغني عن مراجعة
            القوائم المالية الرسمية أو الجهة الشرعية عند تمام الحول.
          </footer>
        </div>
      </div>
    </div>
  );
}
