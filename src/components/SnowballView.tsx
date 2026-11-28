import { useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, RotateCcw, Upload } from 'lucide-react';
import type { PortfolioSummary } from '../types/portfolio';
import { formatSar, projectDividendSnowball } from '../utils/portfolioMath';
import { Money } from './Formatters';

interface SnowballViewProps {
  summary: PortfolioSummary;
  onLoadExample10050: () => void;
  onRestoreSeed: () => void;
  onClearPortfolio: () => void;
  onExportJson: () => void;
  onImportJson: (rawJson: string) => { ok: boolean; message: string };
}

export function SnowballView({
  summary,
  onLoadExample10050,
  onRestoreSeed,
  onClearPortfolio,
  onExportJson,
  onImportJson,
}: SnowballViewProps) {
  const [monthlyAddition, setMonthlyAddition] = useState(1000);
  const [dividendYield, setDividendYield] = useState(5.0);
  const [annualGrowth, setAnnualGrowth] = useState(4.0);
  const [years, setYears] = useState(15);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const projection = useMemo(() => {
    return projectDividendSnowball({
      initialOutOfPocketSar: summary.totalOutOfPocketCostSar,
      initialMarketValueSar: summary.totalMarketValueSar,
      initialFreeSharesValueSar: summary.totalFreeSharesMarketValueSar,
      monthlyContributionSar: monthlyAddition,
      dividendYieldPercent: dividendYield,
      annualPriceGrowthPercent: annualGrowth,
      years,
    });
  }, [summary, monthlyAddition, dividendYield, annualGrowth, years]);

  const finalPoint = projection[projection.length - 1];
  const freeShareFutureRatio =
    finalPoint && finalPoint.totalPortfolioValue > 0
      ? (finalPoint.freeSharesValue / finalPoint.totalPortfolioValue) * 100
      : 0;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = onImportJson(String(reader.result ?? ''));
      setImportStatus(result.message);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      {/* Snowball Compounding Simulator */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-950">
              محاكي كرة الثلج للأسهم المجانية (إعادة استثمار الأرباح)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              شاهد كيف تنمو قيمة الأسهم المجانية المشتراة من الأرباح مقارنةً بما تدفعه فعلياً من
              مالك الخاص خلال سنوات الاستثمار.
            </p>
          </div>
          {finalPoint && (
            <div className="text-right sm:text-left">
              <span className="block text-xs text-slate-500">القيمة المتوقعة بعد {years} سنة</span>
              <span className="text-2xl font-bold text-[#0F5132]">
                <Money value={finalPoint.totalPortfolioValue} showDecimals={false} />
              </span>
            </div>
          )}
        </div>

        {/* Sliders */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-y border-stone-200 py-5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="sim-monthly" className="font-medium text-slate-700">
                الإيداع الشهري من مالك
              </label>
              <span className="font-semibold text-slate-950">
                <Money value={monthlyAddition} showDecimals={false} />
              </span>
            </div>
            <input
              id="sim-monthly"
              type="range"
              min={0}
              max={10000}
              step={250}
              value={monthlyAddition}
              onChange={(e) => setMonthlyAddition(Number(e.target.value))}
              className="w-full accent-[#0F5132]"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="sim-yield" className="font-medium text-slate-700">
                عائد التوزيعات السنوي
              </label>
              <span className="font-mono font-semibold text-slate-950 num-ltr">
                {dividendYield.toFixed(1)}%
              </span>
            </div>
            <input
              id="sim-yield"
              type="range"
              min={1}
              max={10}
              step={0.5}
              value={dividendYield}
              onChange={(e) => setDividendYield(Number(e.target.value))}
              className="w-full accent-[#0F5132]"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="sim-growth" className="font-medium text-slate-700">
                نمو سعر السهم سنوياً
              </label>
              <span className="font-mono font-semibold text-slate-950 num-ltr">
                {annualGrowth.toFixed(1)}%
              </span>
            </div>
            <input
              id="sim-growth"
              type="range"
              min={0}
              max={12}
              step={0.5}
              value={annualGrowth}
              onChange={(e) => setAnnualGrowth(Number(e.target.value))}
              className="w-full accent-[#0F5132]"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="sim-years" className="font-medium text-slate-700">
                أفق الاستثمار (سنوات)
              </label>
              <span className="font-mono font-semibold text-slate-950 num-ltr">{years} سنة</span>
            </div>
            <input
              id="sim-years"
              type="range"
              min={5}
              max={25}
              step={1}
              value={years}
              onChange={(e) => setYears(Number(e.target.value))}
              className="w-full accent-[#0F5132]"
            />
          </div>
        </div>

        {/* Summary Projection KPIs */}
        {finalPoint && (
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="text-right">
              <span className="text-xs text-slate-500">إجمالي ما دفعته من مالك الخاص</span>
              <p className="mt-1 text-lg font-bold text-slate-900">
                <Money value={finalPoint.outOfPocketCapital} showDecimals={false} />
              </p>
            </div>
            <div className="text-right sm:border-r sm:border-stone-200 sm:pr-4">
              <span className="text-xs text-emerald-900">قيمة الأسهم المجانية (من الأرباح)</span>
              <p className="mt-1 text-lg font-bold text-[#0F5132]">
                <Money value={finalPoint.freeSharesValue} showDecimals={false} /> (
                <span className="font-mono num-ltr">{freeShareFutureRatio.toFixed(0)}%</span>)
              </p>
            </div>
            <div className="text-right sm:border-r sm:border-stone-200 sm:pr-4">
              <span className="text-xs text-slate-500">الدخل السنوي المتوقع من التوزيعات</span>
              <p className="mt-1 text-lg font-bold text-slate-950">
                <Money value={finalPoint.annualDividends} showDecimals={false} /> / سنة
              </p>
            </div>
          </div>
        )}

        {/* Stacked Area Chart */}
        <div className="mt-6 h-72 w-full" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={projection} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E7E5E4" />
              <XAxis
                dataKey="year"
                tick={{ fontSize: 11, fill: '#64748B' }}
                tickFormatter={(v) => `سنة ${v}`}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#64748B' }}
                tickFormatter={(v) => `${Math.round(v / 1000)}k`}
                width={48}
              />
              <Tooltip
                formatter={(val: unknown, name: unknown) => {
                  const num = typeof val === 'number' ? val : Number(val) || 0;
                  const labelMap: Record<string, string> = {
                    capitalSharesValue: 'أسهم رأس المال الشخصي',
                    freeSharesValue: 'الأسهم المجانية من الأرباح',
                    outOfPocketCapital: 'التكلفة من مالك الخاص',
                  };
                  return [`${formatSar(num, false)} ر.س`, labelMap[String(name)] ?? String(name)];
                }}
                labelFormatter={(label) => `السنة ${label}`}
              />
              <Area
                type="monotone"
                dataKey="capitalSharesValue"
                stackId="1"
                stroke="#334155"
                fill="#CBD5E1"
                strokeWidth={2}
              />
              <Area
                type="monotone"
                dataKey="freeSharesValue"
                stackId="1"
                stroke="#0F5132"
                fill="#0F5132"
                fillOpacity={0.25}
                strokeWidth={2}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Portfolio Scenarios & Device Transfer (Mobile <-> Laptop) */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-950">نماذج جاهزة لتجربة حساب الأسهم المجانية</h3>
            <p className="mt-1 text-xs text-slate-500">
              يمكنك اختبار مثال الـ 100 سهم + 50 ربح = 150 سهم بتكلفة 100 ريال، أو البدء بمحفظة
              فارغة لإدخال أسهمك الحقيقية.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={onLoadExample10050}
              className="min-h-[42px] rounded-xl border border-emerald-900/20 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-[#0F5132] hover:bg-emerald-100"
            >
              تطبيق مثال (100 + 50 = 150 ر.س)
            </button>
            <button
              type="button"
              onClick={onRestoreSeed}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-stone-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>المحفظة السعودية النموذجية</span>
            </button>
            <button
              type="button"
              onClick={onClearPortfolio}
              className="min-h-[42px] rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
            >
              تفريغ المحفظة للبدء من الصفر
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-950">نقل المحفظة بين الجوال واللابتوب</h3>
            <p className="mt-1 text-xs text-slate-500">
              بياناتك محفوظة تلقائياً على جهازك. يمكنك تصدير نسخة احتياطية واستيرادها في أي وقت على
              جهاز آخر.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onExportJson}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Download className="h-4 w-4" />
              <span>تصدير نسخة احتياطية</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-stone-50"
            >
              <Upload className="h-4 w-4" />
              <span>استيراد ملف محفظة</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleFileChange}
              className="hidden"
            />
          </div>
          {importStatus && <p className="text-xs font-semibold text-[#0F5132]">{importStatus}</p>}
        </div>
      </section>
    </div>
  );
}
