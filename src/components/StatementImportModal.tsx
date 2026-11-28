import { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  FileText,
  Info,
  Loader2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { FundingSource, PortfolioTransaction, StockAsset } from '../types/portfolio';
import {
  SAMPLE_BROKERAGE_CSV,
  buildImportPayload,
  classifyStatementEvents,
  tryParseStructuredCsv,
  type RawStatementEvent,
} from '../utils/statementClassifier';
import { parseStatementWithAi } from '../services/api';
import { Money, SharesDisplay } from './Formatters';

interface StatementImportModalProps {
  isOpen: boolean;
  existingAssets: StockAsset[];
  currentAvailableProfitPoolSar: number;
  onClose: () => void;
  onImportConfirm: (payload: {
    mode: 'merge' | 'replace';
    newAssets: StockAsset[];
    transactions: PortfolioTransaction[];
  }) => void;
}

type InputTab = 'file' | 'paste';

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة الملف المرفوع.'));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('تعذر قراءة الملف النصي.'));
    reader.readAsText(file);
  });
}

function readExcelAsCsv(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = new Uint8Array(reader.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheet = workbook.SheetNames[0];
        if (!firstSheet) {
          reject(new Error('ملف الإكسل لا يحتوي على أي ورقة بيانات.'));
          return;
        }
        const csv = XLSX.utils.sheet_to_csv(workbook.Sheets[firstSheet]);
        resolve(csv);
      } catch {
        reject(new Error('تعذر قراءة ملف الإكسل. تأكد من سلامة الملف أو احفظه بصيغة CSV.'));
      }
    };
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الإكسل.'));
    reader.readAsArrayBuffer(file);
  });
}

export function StatementImportModal({
  isOpen,
  existingAssets,
  currentAvailableProfitPoolSar,
  onClose,
  onImportConfirm,
}: StatementImportModalProps) {
  const [step, setStep] = useState<'upload' | 'review'>('upload');
  const [inputTab, setInputTab] = useState<InputTab>('file');
  const [pastedText, setPastedText] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Parsed state for Step 2
  const [rawEvents, setRawEvents] = useState<RawStatementEvent[]>([]);
  const [brokerName, setBrokerName] = useState('كشف حساب استثماري');
  const [statementKind, setStatementKind] = useState<'transaction_history' | 'holdings_snapshot'>(
    'transaction_history'
  );
  const [summaryNote, setSummaryNote] = useState('');
  const [duplicateFilesSkipped, setDuplicateFilesSkipped] = useState(0);
  const [showOpeningBalances, setShowOpeningBalances] = useState(false);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [priority, setPriority] = useState<'profits_first' | 'capital_first'>('profits_first');
  const [manualOverrides, setManualOverrides] = useState<Record<string, FundingSource>>({});
  const [excludedIds, setExcludedIds] = useState<Record<string, boolean>>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const classification = useMemo(() => {
    const initialPool = importMode === 'merge' ? currentAvailableProfitPoolSar : 0;
    const base = classifyStatementEvents(rawEvents, {
      initialProfitPoolSar: initialPool,
      priority,
      manualOverrides,
    });
    return {
      ...base,
      items: base.items.map((item) => ({
        ...item,
        include: !excludedIds[item.id],
      })),
    };
  }, [rawEvents, importMode, currentAvailableProfitPoolSar, priority, manualOverrides, excludedIds]);

  const { periodItems, openingItems, openingTotalSar } = useMemo(() => {
    const period = classification.items.filter((i) => !i.raw.isOpeningBalance);
    const opening = classification.items.filter((i) => i.raw.isOpeningBalance);
    const openingSum = opening.reduce((sum, item) => sum + item.capitalFundedAmountSar, 0);
    return { periodItems: period, openingItems: opening, openingTotalSar: openingSum };
  }, [classification.items]);

  const includedPortfolioCount = useMemo(
    () => classification.items.filter((i) => i.include && i.portfolioType !== null).length,
    [classification.items]
  );

  if (!isOpen) return null;

  const resetAndClose = () => {
    setStep('upload');
    setError(null);
    setIsParsing(false);
    setDuplicateFilesSkipped(0);
    setShowOpeningBalances(false);
    setManualOverrides({});
    setExcludedIds({});
    onClose();
  };

  const enterReviewStep = (params: {
    events: RawStatementEvent[];
    broker: string;
    kind: 'transaction_history' | 'holdings_snapshot';
    note: string;
    duplicatesSkipped?: number;
  }) => {
    const hasOpening = params.events.some((e) => e.isOpeningBalance);
    setRawEvents(params.events);
    setBrokerName(params.broker);
    setStatementKind(params.kind);
    setSummaryNote(params.note);
    setDuplicateFilesSkipped(params.duplicatesSkipped ?? 0);
    setShowOpeningBalances(false);
    setImportMode(hasOpening ? 'replace' : 'merge');
    setManualOverrides({});
    setExcludedIds({});
    setError(null);
    setStep('review');
  };

  const handleLoadSampleStatement = () => {
    const parsed = tryParseStructuredCsv(SAMPLE_BROKERAGE_CSV);
    if (!parsed) {
      setError('تعذر تحميل الكشف التجريبي.');
      return;
    }
    enterReviewStep({
      events: parsed,
      broker: 'كشف حساب استثماري تجريبي (السوق السعودي)',
      kind: 'transaction_history',
      note: 'تم ترتيب 8 عمليات زمنياً وفرزها تلقائياً بين الشراء من المال الشخصي والشراء المجاني من الأرباح والتمويل المختلط.',
    });
  };

  const handleProcessTextOrCsv = async (rawText: string, fileName?: string) => {
    const clean = rawText.trim();
    if (clean.length < 15) {
      setError('يرجى لصق نص كشف الحساب أو رفع ملف يحتوي على عمليات واضحة.');
      return;
    }

    setError(null);

    // Try fast deterministic CSV parser first for structured tables
    const structured = tryParseStructuredCsv(clean);
    if (structured && structured.length > 0) {
      enterReviewStep({
        events: structured,
        broker: fileName ? `ملف كشف الحساب (${fileName})` : 'كشف حساب جدولي (CSV/Excel)',
        kind: 'transaction_history',
        note: `تمت قراءة ${structured.length} عملية مباشرة وترتيبها زمنياً لفرز الأسهم الممولة من الأرباح عن المال الشخصي.`,
      });
      return;
    }

    // Otherwise invoke server-side Gemini AI parser
    setIsParsing(true);
    try {
      const res = await parseStatementWithAi({
        mode: 'text',
        text: clean,
        fileName,
      });
      if (!res.events || res.events.length === 0) {
        setError('لم نتمكن من العثور على عمليات شراء أو توزيعات أرباح في هذا النص.');
        return;
      }
      enterReviewStep({
        events: res.events,
        broker: res.brokerName || 'كشف حساب استثماري',
        kind: res.statementKind || 'transaction_history',
        note: res.summaryNote || 'تم تحليل كشف الحساب بالذكاء الاصطناعي وفرز العمليات زمنياً.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحليل كشف الحساب حالياً.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleFilesSelect = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setError(null);

    if (files.length > 24) {
      setError('يمكن رفع حتى 24 كشف حساب في المرة الواحدة.');
      return;
    }

    for (const file of files) {
      if (file.size > 15 * 1024 * 1024) {
        setError(`حجم الملف "${file.name}" كبير جداً (الحد الأقصى 15 ميجابايت لكل ملف).`);
        return;
      }
    }

    // Single spreadsheet / CSV / TXT file path
    if (files.length === 1) {
      const file = files[0];
      const lowerName = file.name.toLowerCase();
      try {
        if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
          const csv = await readExcelAsCsv(file);
          await handleProcessTextOrCsv(csv, file.name);
          return;
        }
        if (lowerName.endsWith('.csv') || lowerName.endsWith('.txt') || lowerName.endsWith('.tsv')) {
          const text = await readFileAsText(file);
          await handleProcessTextOrCsv(text, file.name);
          return;
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'تعذر قراءة الملف الجدولي.');
        return;
      }
    }

    // PDF / Image single or multi-month batch path
    try {
      const allowedMimes = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
      const encodedFiles: Array<{ fileName: string; mimeType: string; base64Data: string }> = [];

      setIsParsing(true);
      for (const file of files) {
        const lowerName = file.name.toLowerCase();
        const mimeType =
          file.type ||
          (lowerName.endsWith('.pdf')
            ? 'application/pdf'
            : lowerName.endsWith('.png')
            ? 'image/png'
            : lowerName.endsWith('.webp')
            ? 'image/webp'
            : 'image/jpeg');

        if (!allowedMimes.includes(mimeType)) {
          setError(
            `صيغة الملف "${file.name}" غير مدعومة ضمن الرفع المتعدد. استخدم PDF أو صور (PNG/JPG) أو ارفع ملف Excel/CSV منفرداً.`
          );
          return;
        }

        const base64Data = await readFileAsBase64(file);
        encodedFiles.push({ fileName: file.name, mimeType, base64Data });
      }

      const res = await parseStatementWithAi({
        mode: 'files',
        files: encodedFiles,
      });

      if (!res.events || res.events.length === 0) {
        setError('لم يتم العثور على عمليات استثمارية واضحة داخل الملفات المرفوعة.');
        return;
      }

      enterReviewStep({
        events: res.events,
        broker: res.brokerName || files[0].name,
        kind: res.statementKind || 'transaction_history',
        note: res.summaryNote || 'تمت قراءة كشف الحساب وفرز العمليات زمنياً.',
        duplicatesSkipped: res.duplicateFilesSkipped ?? 0,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر قراءة أو تحليل الملفات حالياً.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleConfirmImport = () => {
    const baseAssets = importMode === 'merge' ? existingAssets : [];
    const { newAssets, transactions } = buildImportPayload(classification.items, baseAssets);
    if (transactions.length === 0) {
      setError('يرجى تحديد عملية شراء أو توزيعات واحدة على الأقل لاعتمادها.');
      return;
    }
    onImportConfirm({
      mode: importMode,
      newAssets,
      transactions,
    });
    resetAndClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="stmt-import-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={resetAndClose}
    >
      <div
        className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-3xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile drag handle */}
        <div className="mx-auto my-2.5 h-1.5 w-10 shrink-0 rounded-full bg-stone-300 sm:hidden" />

        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4 shrink-0">
          <div className="space-y-0.5">
            <h2 id="stmt-import-title" className="text-base font-bold text-slate-950">
              استيراد وفرز كشف الحساب بالذكاء الاصطناعي
            </h2>
            <p className="text-xs text-slate-500">
              يقرأ كشف محفظتك زمنياً ويميز تلقائياً بين الأسهم المشتراة من مالك الخاص والأسهم المجانية
              الممولة من الأرباح.
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="إغلاق نافذة استيراد كشف الحساب"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-stone-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {step === 'upload' ? (
            <>
              {/* Mode Switcher: Upload File vs Paste Text */}
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setInputTab('file');
                    setError(null);
                  }}
                  className={`min-h-[40px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                    inputTab === 'file'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  رفع ملف (PDF / Excel / CSV / صورة)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInputTab('paste');
                    setError(null);
                  }}
                  className={`min-h-[40px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                    inputTab === 'paste'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  لصق نص كشف الحساب
                </button>
              </div>

              {inputTab === 'file' ? (
                <div className="rounded-2xl border-2 border-dashed border-stone-300 bg-stone-50/60 p-6 text-center space-y-4">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#0F5132]">
                    {isParsing ? (
                      <Loader2 className="h-6 w-6 animate-spin" />
                    ) : (
                      <Upload className="h-6 w-6" />
                    )}
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-slate-900">
                      {isParsing
                        ? 'جاري قراءة كشف الحساب وتحليل التدفق النقدي بالذكاء الاصطناعي...'
                        : 'اختر كشف حساب محفظتك الاستثمارية'}
                    </p>
                    <p className="mx-auto max-w-md text-xs leading-relaxed text-slate-500">
                      يدعم كشوفات الأهلي المالية (SNB Capital) الشهرية المتعددة، الراجحي المالية،
                      دراية، الإنماء، والوسطاء العالميين بصيغ PDF و Excel (.xlsx) و CSV وصور الشاشة.
                      يمكنك اختيار عدة أشهر معاً ويتم دمجها وحذف المكررات تلقائياً.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      disabled={isParsing}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F5132] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B3D26] disabled:opacity-50"
                    >
                      <FileSpreadsheet className="h-4 w-4" />
                      <span>اختيار ملف أو عدة كشوفات</span>
                    </button>

                    <button
                      type="button"
                      disabled={isParsing}
                      onClick={handleLoadSampleStatement}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-stone-50 disabled:opacity-50"
                    >
                      <FileText className="h-4 w-4 text-[#0F5132]" />
                      <span>تحميل كشف حساب تجريبي للمعاينة</span>
                    </button>
                  </div>

                  <input
                    ref={fileInputRef}
                    data-testid="statement-file-input"
                    type="file"
                    multiple
                    accept=".pdf,.xlsx,.xls,.csv,.txt,.png,.jpg,.jpeg,.webp"
                    onChange={(e) => {
                      const files = e.target.files;
                      void handleFilesSelect(files).finally(() => {
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      });
                    }}
                    className="hidden"
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <label htmlFor="paste-statement" className="block text-xs font-semibold text-slate-700">
                    الصق جدول العمليات من تطبيق البنك أو كشف الحساب هنا
                  </label>
                  <textarea
                    id="paste-statement"
                    rows={7}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    placeholder="مثال:
2025-01-05 | شراء | أرامكو 2222 | 100 سهم | 2800 ريال
2025-04-10 | توزيعات أرباح | أرامكو 2222 | 350 ريال
2025-04-15 | شراء | مصرف الإنماء 1150 | 12 سهم | 348 ريال"
                    className="w-full rounded-xl border border-stone-200 bg-stone-50 p-3.5 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-[#0F5132] focus:bg-white focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setPastedText(SAMPLE_BROKERAGE_CSV)}
                      className="text-xs font-semibold text-[#0F5132] hover:underline"
                    >
                      ملء بنص كشف حساب تجريبي
                    </button>
                    <button
                      type="button"
                      disabled={isParsing || !pastedText.trim()}
                      onClick={() => void handleProcessTextOrCsv(pastedText)}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F5132] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0B3D26] disabled:opacity-50"
                    >
                      {isParsing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                      <span>تحليل وفرز العمليات</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Honest Explanation Box */}
              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs leading-relaxed text-slate-600 space-y-1">
                <p className="font-bold text-slate-900">كيف نفرّق تلقائياً بين مالك الخاص والأرباح؟</p>
                <p>
                  نرتّب عمليات كشف الحساب زمنياً من الأقدم للأحدث؛ كل توزيع أرباح أو ربح بيع محقق
                  يُضاف إلى <strong>رصيد الأرباح</strong>، وعند ظهور عملية شراء لاحقة نخصمها أولاً من
                  رصيد الأرباح فتُصنَّف <strong>أسهماً مجانية بتكلفة صفر</strong>، وإذا كان مبلغ
                  الشراء أكبر من الأرباح يُحتسب الفارق فقط من <strong>مالك الخاص</strong>، مع إمكانية
                  تعديل أي سطر يدوياً قبل الحفظ.
                </p>
              </div>
            </>
          ) : (
            /* STEP 2: REVIEW & OVERRIDE CLASSIFIED TRANSACTIONS */
            <div className="space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-950">{brokerName}</h3>
                  <p className="text-xs text-slate-500">{summaryNote}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setStep('upload')}
                  className="self-start text-xs font-semibold text-[#0F5132] hover:underline sm:self-auto"
                >
                  تغيير الملف
                </button>
              </div>

              {duplicateFilesSkipped > 0 && (
                <div
                  data-testid="duplicate-files-notice"
                  className="flex items-start gap-2.5 rounded-xl border border-emerald-900/20 bg-emerald-50/70 p-3.5 text-xs text-emerald-950"
                >
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5132]" />
                  <p>
                    تم اكتشاف وتجاهل{' '}
                    <strong className="font-mono num-ltr">{duplicateFilesSkipped}</strong> ملفات
                    مطابقة لنفس الفترة تلقائياً لمنع تكرار العمليات. يمكنك أيضاً رفع كشوفات أشهر
                    أخرى معاً لتتبع الأسهم المجانية عبر كامل السنة.
                  </p>
                </div>
              )}

              {statementKind === 'holdings_snapshot' && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <p>
                    هذا الكشف يعرض الأرصدة النهائية الحالية فقط بدون سجل تاريخي للتوزيعات والإيداعات،
                    لذلك تم تصنيف الأسهم مبدئياً من رأس المال الشخصي. يمكنك تغيير تصنيف أي سهم أدناه
                    إلى «من أرباح الأسهم» قبل الاعتماد.
                  </p>
                </div>
              )}

              {/* Classification Summary Strip */}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5 sm:grid-cols-4">
                <div className="space-y-0.5">
                  <span className="text-[11px] text-slate-500">شراء من مالك الخاص</span>
                  <div className="text-sm font-bold text-slate-950">
                    <Money value={classification.summary.buyFromCapitalTotalSar} />
                  </div>
                </div>
                <div className="space-y-0.5">
                  <span className="text-[11px] text-emerald-900">أسهم مجانية (من الأرباح)</span>
                  <div
                    data-testid="statement-free-total"
                    className="text-sm font-bold text-[#0F5132]"
                  >
                    <Money value={classification.summary.buyFromProfitsTotalSar} />
                  </div>
                </div>
                <div className="space-y-0.5">
                  <span className="text-[11px] text-slate-500">توزيعات وأرباح مرصودة</span>
                  <div className="text-sm font-bold text-emerald-800">
                    <Money
                      value={
                        classification.summary.dividendsTotalSar +
                        classification.summary.realizedGainsTotalSar
                      }
                    />
                  </div>
                </div>
                <div className="space-y-0.5">
                  <span className="text-[11px] text-slate-500">رصيد الأرباح المتبقي</span>
                  <div className="text-sm font-bold text-slate-950">
                    <Money value={classification.summary.endingProfitPoolSar} />
                  </div>
                </div>
              </div>

              {/* Controls: Classification Priority & Merge vs Replace */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-1 rounded-xl bg-stone-100 p-1">
                  <button
                    type="button"
                    onClick={() => setPriority('profits_first')}
                    className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      priority === 'profits_first'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    أولوية التمويل من الأرباح
                  </button>
                  <button
                    type="button"
                    onClick={() => setPriority('capital_first')}
                    className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      priority === 'capital_first'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    احتساب الكل من مالي (تعديل يدوي)
                  </button>
                </div>

                <div className="flex items-center gap-1 rounded-xl bg-stone-100 p-1">
                  <button
                    type="button"
                    onClick={() => setImportMode('merge')}
                    className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      importMode === 'merge'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    دمج مع محفظتي الحالية
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('replace')}
                    className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      importMode === 'replace'
                        ? 'bg-white text-slate-950 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    استبدال المحفظة بالكشف
                  </button>
                </div>
              </div>

              {/* Section 1: Active Period Operations & Dividends (shown first so Free Shares stand out immediately) */}
              {periodItems.length > 0 && (
                <div className="space-y-2">
                  {openingItems.length > 0 && (
                    <div className="flex items-center justify-between text-xs">
                      <h4 className="font-bold text-slate-900">
                        العمليات والتوزيعات خلال فترة الكشف ({periodItems.length})
                      </h4>
                      <span className="font-semibold text-[#0F5132]">
                        {classification.summary.freeBuyCount > 0
                          ? `تم رصد ${classification.summary.freeBuyCount} عمليات شراء مجانية من الأرباح`
                          : 'مرتبة زمنياً'}
                      </span>
                    </div>
                  )}
                  <div className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
                    {periodItems.map((item) => {
                      const isBuy = item.portfolioType === 'buy';
                      const isCashOnly = item.portfolioType === null;

                      return (
                        <div
                          key={item.id}
                          className={`flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between ${
                            !item.include || isCashOnly
                              ? 'bg-stone-50/70 opacity-75'
                              : item.fundingSource === 'profits'
                              ? 'bg-emerald-50/40'
                              : ''
                          }`}
                        >
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            {!isCashOnly ? (
                              <input
                                type="checkbox"
                                checked={item.include}
                                onChange={(e) =>
                                  setExcludedIds((prev) => ({
                                    ...prev,
                                    [item.id]: !e.target.checked,
                                  }))
                                }
                                aria-label={`تضمين عملية ${item.raw.name || item.raw.symbol || item.raw.type} بتاريخ ${item.raw.date}`}
                                className="mt-1 h-4 w-4 rounded border-stone-300 accent-[#0F5132]"
                              />
                            ) : (
                              <span className="mt-1 inline-block h-4 w-4 shrink-0" aria-hidden="true" />
                            )}

                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                                <span className="font-mono text-slate-500 num-ltr">{item.raw.date}</span>
                                <span aria-hidden="true" className="text-slate-300">
                                  ·
                                </span>
                                <span className="font-bold text-slate-950">
                                  {item.raw.name ||
                                    item.raw.symbol ||
                                    (item.raw.type === 'deposit' ? 'إيداع نقدي' : 'سحب نقدي')}
                                </span>
                                {item.raw.symbol && item.raw.symbol !== 'PORTFOLIO-DIV' && (
                                  <span className="font-mono text-slate-500 num-ltr">
                                    {item.raw.symbol}
                                  </span>
                                )}
                                {item.raw.shares && item.raw.shares > 0 && (
                                  <>
                                    <span aria-hidden="true" className="text-slate-300">
                                      ·
                                    </span>
                                    <SharesDisplay
                                      shares={item.raw.shares}
                                      className="font-semibold text-slate-800"
                                    />
                                  </>
                                )}
                              </div>

                              <p
                                className={`text-[11px] leading-relaxed ${
                                  item.fundingSource === 'profits'
                                    ? 'font-semibold text-[#0F5132]'
                                    : item.fundingSource === 'mixed'
                                    ? 'font-semibold text-emerald-900'
                                    : 'text-slate-500'
                                }`}
                              >
                                {item.reasoning}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-3 sm:justify-end shrink-0">
                            <div className="text-right sm:text-left">
                              <div className="text-xs font-bold text-slate-950">
                                <Money
                                  value={item.raw.totalAmountSar}
                                  showPlus={item.portfolioType === 'dividend'}
                                />
                              </div>
                              {isBuy && (
                                <div className="text-[11px] text-slate-500">
                                  من مالك:{' '}
                                  <Money
                                    value={item.capitalFundedAmountSar}
                                    className={
                                      item.capitalFundedAmountSar === 0
                                        ? 'font-bold text-[#0F5132]'
                                        : 'font-semibold text-slate-800'
                                    }
                                  />
                                </div>
                              )}
                            </div>

                            {isBuy && (
                              <select
                                aria-label={`مصدر تمويل شراء ${item.raw.name || item.raw.symbol}`}
                                value={manualOverrides[item.id] ?? item.fundingSource ?? 'capital'}
                                onChange={(e) =>
                                  setManualOverrides((prev) => ({
                                    ...prev,
                                    [item.id]: e.target.value as FundingSource,
                                  }))
                                }
                                className="min-h-[36px] rounded-lg border border-stone-200 bg-white px-2 text-xs font-semibold text-slate-800 focus:border-[#0F5132] focus:outline-none"
                              >
                                <option value="capital">من مالي الخاص</option>
                                <option value="profits">من الأرباح (مجانية)</option>
                                <option value="mixed">تمويل مختلط</option>
                              </select>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Section 2: Collapsible Opening Balances from prior periods */}
              {openingItems.length > 0 && (
                <div className="rounded-xl border border-stone-200 bg-stone-50/50 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowOpeningBalances((prev) => !prev)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-right hover:bg-stone-100/70 transition-colors"
                  >
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-slate-900">
                        الأرصدة الافتتاحية السابقة لفترة الكشف ({openingItems.length} شركة)
                      </div>
                      <div className="text-[11px] text-slate-500">
                        مُضمّنة تلقائياً لمطابقة إجمالي عدد أسهمك الفعلي (بتكلفة{' '}
                        <Money value={openingTotalSar} className="font-semibold text-slate-700" />)
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F5132] shrink-0">
                      <span>{showOpeningBalances ? 'إخفاء' : 'عرض التفاصيل'}</span>
                      {showOpeningBalances ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </span>
                  </button>

                  {showOpeningBalances && (
                    <div className="divide-y divide-stone-200 border-t border-stone-200 bg-white max-h-72 overflow-y-auto">
                      {openingItems.map((item) => (
                        <div
                          key={item.id}
                          className={`flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between ${
                            !item.include ? 'bg-stone-50/70 opacity-60' : ''
                          }`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={item.include}
                              onChange={(e) =>
                                setExcludedIds((prev) => ({
                                  ...prev,
                                  [item.id]: !e.target.checked,
                                }))
                              }
                              aria-label={`تضمين رصيد ${item.raw.name || item.raw.symbol}`}
                              className="mt-1 h-4 w-4 rounded border-stone-300 accent-[#0F5132]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 text-xs">
                                <span className="font-bold text-slate-900">
                                  {item.raw.name || item.raw.symbol}
                                </span>
                                {item.raw.symbol && (
                                  <span className="font-mono text-slate-500 num-ltr">
                                    {item.raw.symbol}
                                  </span>
                                )}
                                {item.raw.shares && item.raw.shares > 0 && (
                                  <>
                                    <span aria-hidden="true" className="text-slate-300">
                                      ·
                                    </span>
                                    <SharesDisplay
                                      shares={item.raw.shares}
                                      className="font-semibold text-slate-700"
                                    />
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2.5 sm:justify-end shrink-0">
                            <div className="text-xs font-semibold text-slate-800">
                              <Money value={item.raw.totalAmountSar} />
                            </div>
                            <select
                              aria-label={`مصدر تمويل رصيد ${item.raw.name || item.raw.symbol}`}
                              value={manualOverrides[item.id] ?? item.fundingSource ?? 'capital'}
                              onChange={(e) =>
                                setManualOverrides((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.value as FundingSource,
                                }))
                              }
                              className="min-h-[34px] rounded-lg border border-stone-200 bg-white px-2 text-xs font-medium text-slate-800 focus:border-[#0F5132] focus:outline-none"
                            >
                              <option value="capital">من مالي الخاص</option>
                              <option value="profits">من الأرباح (مجانية)</option>
                              <option value="mixed">تمويل مختلط</option>
                            </select>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {error && (
            <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
              {error}
            </p>
          )}
        </div>

        {/* Sticky Modal Footer */}
        {step === 'review' && (
          <div className="flex items-center justify-between gap-3 border-t border-stone-200 bg-white px-5 py-3.5 shrink-0">
            <span className="text-xs text-slate-600">
              سيتم اعتماد <strong className="font-mono text-slate-950 num-ltr">{includedPortfolioCount}</strong> عملية في
              المحفظة
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetAndClose}
                className="min-h-[42px] rounded-xl border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-stone-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={includedPortfolioCount === 0}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#0F5132] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3D26] disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                <span>اعتماد وإضافة العمليات للمحفظة</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
