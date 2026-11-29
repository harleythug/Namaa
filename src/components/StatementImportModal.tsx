import { useMemo, useRef, useState } from 'react';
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
import {
  buildEventsFromManualMapping,
  extractDelimitedSheet,
  extractWorkbookSheets,
  parseDelimitedTextFallback,
  suggestMappingForSheetHeader,
  type SpreadsheetColumnRole,
  type SpreadsheetSheetPreview,
} from '../utils/excelStatementParser';
import { parseStatementWithAi } from '../services/api';
import { ExcelColumnMapper } from './ExcelColumnMapper';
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

function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error('تعذر قراءة محتوى ملف الإكسل.'));
      }
    };
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الإكسل.'));
    reader.readAsArrayBuffer(file);
  });
}

function isExcelFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith('.xlsx') ||
    lower.endsWith('.xls') ||
    lower.endsWith('.xlsm') ||
    lower.endsWith('.xlsb') ||
    lower.endsWith('.ods') ||
    file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    file.type === 'application/vnd.ms-excel' ||
    file.type === 'application/vnd.ms-excel.sheet.macroEnabled.12'
  );
}

function isDelimitedTextFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith('.csv') ||
    lower.endsWith('.tsv') ||
    lower.endsWith('.txt') ||
    file.type === 'text/csv' ||
    file.type === 'text/tab-separated-values' ||
    file.type === 'text/plain'
  );
}

export function StatementImportModal({
  isOpen,
  existingAssets,
  currentAvailableProfitPoolSar,
  onClose,
  onImportConfirm,
}: StatementImportModalProps) {
  const [step, setStep] = useState<'upload' | 'map_columns' | 'review'>('upload');
  const [inputTab, setInputTab] = useState<InputTab>('file');
  const [pastedText, setPastedText] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [parsingLabel, setParsingLabel] = useState(
    'جاري قراءة كشف الحساب وتحليل التدفق النقدي بالذكاء الاصطناعي...'
  );
  const [error, setError] = useState<string | null>(null);

  // Interactive Excel/CSV column mapping state (Step 1.5)
  const [mapperFileName, setMapperFileName] = useState('');
  const [mapperSheets, setMapperSheets] = useState<SpreadsheetSheetPreview[]>([]);
  const [mapperCompactText, setMapperCompactText] = useState('');
  const [activeSheetIndex, setActiveSheetIndex] = useState(0);
  const [headerRowIndex, setHeaderRowIndex] = useState(0);
  const [mapperStatementKind, setMapperStatementKind] = useState<
    'holdings_snapshot' | 'transaction_history'
  >('holdings_snapshot');
  const [columnMapping, setColumnMapping] = useState<Record<number, SpreadsheetColumnRole>>({});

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

  const mapperExtraction = useMemo(() => {
    const activeSheet = mapperSheets[activeSheetIndex];
    if (!activeSheet) {
      return {
        events: [] as RawStatementEvent[],
        statementKind: mapperStatementKind,
        sheetName: '',
        skippedRowCount: 0,
        missingRequirementsHint: null as string | null,
        summaryNote: '',
      };
    }
    return buildEventsFromManualMapping({
      rows: activeSheet.rows,
      sheetName: activeSheet.name,
      headerRowIndex,
      statementKind: mapperStatementKind,
      columnMapping,
    });
  }, [mapperSheets, activeSheetIndex, headerRowIndex, mapperStatementKind, columnMapping]);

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
    setMapperSheets([]);
    setMapperCompactText('');
    setMapperFileName('');
    setColumnMapping({});
    setDuplicateFilesSkipped(0);
    setShowOpeningBalances(false);
    setManualOverrides({});
    setExcludedIds({});
    onClose();
  };

  const applySheetDefaults = (sheet: SpreadsheetSheetPreview) => {
    setHeaderRowIndex(sheet.suggestedHeaderRowIndex);
    setMapperStatementKind(sheet.suggestedStatementKind);
    setColumnMapping({ ...sheet.suggestedMapping });
  };

  const handleSelectMapperSheet = (sheetIdx: number) => {
    const target = mapperSheets[sheetIdx];
    if (!target) return;
    setActiveSheetIndex(sheetIdx);
    applySheetDefaults(target);
    setError(null);
  };

  const handleChangeMapperHeaderRow = (nextHeaderRow: number) => {
    const activeSheet = mapperSheets[activeSheetIndex];
    setHeaderRowIndex(nextHeaderRow);
    if (activeSheet) {
      const suggestion = suggestMappingForSheetHeader(
        activeSheet.rows,
        nextHeaderRow,
        activeSheet.columnCount
      );
      if (Object.keys(suggestion.mapping).length > 0) {
        setColumnMapping(suggestion.mapping);
        setMapperStatementKind(suggestion.statementKind);
      }
    }
  };

  const handleChangeColumnRole = (colIdx: number, role: SpreadsheetColumnRole) => {
    setColumnMapping((prev) => {
      const next: Record<number, SpreadsheetColumnRole> = { ...prev };
      // Prevent duplicate assignments of the same role to two columns
      if (role !== 'ignore') {
        for (const [key, existingRole] of Object.entries(next)) {
          if (existingRole === role && Number(key) !== colIdx) {
            delete next[Number(key)];
          }
        }
        next[colIdx] = role;
      } else {
        delete next[colIdx];
      }
      return next;
    });
  };

  const handleProceedFromMapper = () => {
    if (mapperExtraction.events.length === 0) {
      setError(
        mapperExtraction.missingRequirementsHint ||
          'يرجى تحديد أعمدة البيانات المطلوبة أولاً للمتابعة.'
      );
      return;
    }
    enterReviewStep({
      events: mapperExtraction.events,
      broker: mapperFileName ? `ملف إكسل (${mapperFileName})` : 'ملف إكسل',
      kind: mapperExtraction.statementKind,
      note: mapperExtraction.summaryNote,
    });
  };

  const handleMapperAiFallback = async () => {
    if (mapperCompactText.trim().length < 10) {
      setError('لا يوجد نص كافٍ للتحليل بالذكاء الاصطناعي.');
      return;
    }
    setError(null);
    setIsParsing(true);
    setParsingLabel('جاري تحليل ملف الإكسل بالذكاء الاصطناعي...');
    try {
      const res = await parseStatementWithAi({
        mode: 'text',
        text: mapperCompactText.slice(0, 80000),
        fileName: mapperFileName || 'spreadsheet.xlsx',
      });
      if (!res.events || res.events.length === 0) {
        setError(
          'لم يتمكن الذكاء الاصطناعي من استخراج عمليات تلقائياً. يمكنك تحديد الأعمدة يدوياً من الجدول أعلاه بسهولة.'
        );
        return;
      }
      enterReviewStep({
        events: res.events,
        broker: res.brokerName || mapperFileName || 'ملف إكسل',
        kind: res.statementKind || 'transaction_history',
        note: res.summaryNote || 'تم تحليل ملف الإكسل بالذكاء الاصطناعي بنجاح.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحليل الملف بالذكاء الاصطناعي حالياً.');
    } finally {
      setIsParsing(false);
    }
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
    if (clean.length < 10) {
      setError('الملف أو النص فارغ ولا يحتوي على بيانات أسهم واضحة.');
      return;
    }

    setError(null);

    // 1) Try fast deterministic structured CSV parser (classic transaction tables)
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

    // 2) Try flexible delimited table parser (supports title rows & holdings snapshots)
    const flexible = parseDelimitedTextFallback(clean);
    if (flexible && flexible.events.length > 0) {
      enterReviewStep({
        events: flexible.events,
        broker: fileName ? `ملف كشف الحساب (${fileName})` : 'كشف حساب جدولي (CSV/Excel)',
        kind: flexible.statementKind,
        note: flexible.summaryNote,
      });
      return;
    }

    // 3) Fall back to server-side Gemini 2.5 Flash AI parser for custom/unstructured text
    setIsParsing(true);
    setParsingLabel('جاري تحليل جدول كشف الحساب بالذكاء الاصطناعي...');
    try {
      const res = await parseStatementWithAi({
        mode: 'text',
        text: clean.slice(0, 80000),
        fileName,
      });
      if (!res.events || res.events.length === 0) {
        setError(
          'لم يتم العثور على عمليات شراء أو أسهم واضحة داخل الملف. تأكد من وجود أعمدة الرمز/الشركة والكمية والسعر أو المبلغ.'
        );
        return;
      }
      enterReviewStep({
        events: res.events,
        broker: res.brokerName || fileName || 'كشف حساب استثماري',
        kind: res.statementKind || 'transaction_history',
        note: res.summaryNote || 'تم تحليل كشف الحساب بالذكاء الاصطناعي وفرز العمليات زمنياً.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحليل كشف الحساب حالياً.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleFilesSelect = async (incomingFiles: File[]) => {
    if (!incomingFiles || incomingFiles.length === 0) return;
    setError(null);

    if (incomingFiles.length > 24) {
      setError('يمكن رفع حتى 24 كشف حساب في المرة الواحدة.');
      return;
    }

    for (const file of incomingFiles) {
      if (file.size > 15 * 1024 * 1024) {
        setError(`حجم الملف "${file.name}" كبير جداً (الحد الأقصى 15 ميجابايت لكل ملف).`);
        return;
      }
    }

    const allSpreadsheets = incomingFiles.every((f) => isExcelFile(f) || isDelimitedTextFile(f));

    if (allSpreadsheets) {
      setIsParsing(true);
      setParsingLabel('جاري قراءة ملف الإكسل وتجهيز معاينة الأعمدة...');
      try {
        const collectedSheets: SpreadsheetSheetPreview[] = [];
        const fallbackTextChunks: string[] = [];
        let preferredIdx = 0;

        for (const file of incomingFiles) {
          const prefix = incomingFiles.length > 1 ? file.name : undefined;
          if (isExcelFile(file)) {
            const buffer = await readFileAsArrayBuffer(file);
            const inspection = extractWorkbookSheets(buffer, prefix);
            if (inspection.sheets.length > 0) {
              if (collectedSheets.length === 0) {
                preferredIdx = inspection.bestSheetIndex;
              }
              collectedSheets.push(...inspection.sheets);
            }
            if (inspection.compactText.trim().length > 0) {
              fallbackTextChunks.push(inspection.compactText);
            }
          } else {
            const text = await readFileAsText(file);
            const inspection = extractDelimitedSheet(text, prefix || file.name);
            if (inspection.sheets.length > 0) {
              collectedSheets.push(...inspection.sheets);
            }
            if (inspection.compactText.trim().length > 0) {
              fallbackTextChunks.push(inspection.compactText);
            }
          }
        }

        if (collectedSheets.length === 0) {
          setError(
            'ملف الإكسل فارغ أو لا يحتوي على خلايا مقروءة. تأكد أن الملف غير محمي بكلمة مرور ويحتوي على جدول بيانات.'
          );
          return;
        }

        const safeIdx = Math.min(preferredIdx, collectedSheets.length - 1);
        const initialSheet = collectedSheets[safeIdx];
        setMapperFileName(
          incomingFiles.length === 1
            ? incomingFiles[0].name
            : `${incomingFiles.length} ملفات إكسل / جداول`
        );
        setMapperSheets(collectedSheets);
        setMapperCompactText(fallbackTextChunks.join('\n\n').slice(0, 80000));
        setActiveSheetIndex(safeIdx);
        applySheetDefaults(initialSheet);
        setError(null);
        setStep('map_columns');
        return;
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'تعذر قراءة ملف الإكسل. تأكد من أن الملف غير تالف أو محمي بكلمة مرور.'
        );
        return;
      } finally {
        setIsParsing(false);
      }
    }

    // PDF / Image single or multi-month batch path
    try {
      const allowedMimes = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
      const encodedFiles: Array<{ fileName: string; mimeType: string; base64Data: string }> = [];

      setIsParsing(true);
      setParsingLabel('جاري قراءة كشف الحساب وتحليل التدفق النقدي بالذكاء الاصطناعي...');
      for (const file of incomingFiles) {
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
            `صيغة الملف "${file.name}" غير متوافقة مع الرفع المختلط. ارفع ملفات Excel/CSV معاً أو PDF/صور معاً.`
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
        broker: res.brokerName || incomingFiles[0].name,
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
        className={`flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl ${
          step === 'map_columns' ? 'sm:max-w-4xl' : 'sm:max-w-3xl'
        }`}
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

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                  <span>{error}</span>
                </div>
              )}

              {inputTab === 'file' ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!isParsing) setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    if (isParsing) return;
                    const dropped = Array.from(e.dataTransfer.files ?? []);
                    if (dropped.length > 0) {
                      void handleFilesSelect(dropped);
                    }
                  }}
                  className={`rounded-2xl border-2 border-dashed p-6 text-center space-y-4 transition-colors ${
                    isDragging
                      ? 'border-[#0F5132] bg-emerald-50/70'
                      : 'border-stone-300 bg-stone-50/60'
                  }`}
                >
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-[#0F5132]">
                    {isParsing ? (
                      <Loader2 className="h-6 w-6 animate-spin" />
                    ) : (
                      <Upload className="h-6 w-6" />
                    )}
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-slate-900">
                      {isParsing ? parsingLabel : 'اسحب الملف هنا أو اختر كشف حساب محفظتك'}
                    </p>
                    <p className="mx-auto max-w-md text-xs leading-relaxed text-slate-500">
                      يدعم ملفات Excel (.xlsx / .xls / .xlsm) و CSV سواء كانت سجل عمليات أو ملخص
                      محفظة أسهم، بالإضافة إلى كشوفات PDF وصور الشاشة من جميع الوسطاء السعوديين والعالميين.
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
                      <span>اختيار ملف Excel أو كشف حساب</span>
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
                    accept=".xlsx,.xls,.xlsm,.xlsb,.ods,.csv,.tsv,.txt,.pdf,.png,.jpg,.jpeg,.webp,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,application/pdf,image/*"
                    onChange={(e) => {
                      const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
                      e.target.value = '';
                      if (selectedFiles.length > 0) {
                        void handleFilesSelect(selectedFiles);
                      }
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
          ) : step === 'map_columns' ? (
            <>
              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                  <span>{error}</span>
                </div>
              )}
              <ExcelColumnMapper
                fileName={mapperFileName}
                sheets={mapperSheets}
                activeSheetIndex={activeSheetIndex}
                headerRowIndex={headerRowIndex}
                statementKind={mapperStatementKind}
                columnMapping={columnMapping}
                extraction={mapperExtraction}
                canUseAiFallback={mapperCompactText.trim().length >= 10}
                isAiParsing={isParsing}
                onSelectSheet={handleSelectMapperSheet}
                onChangeHeaderRow={handleChangeMapperHeaderRow}
                onChangeStatementKind={setMapperStatementKind}
                onChangeColumnRole={handleChangeColumnRole}
                onAutoDetect={() => {
                  const activeSheet = mapperSheets[activeSheetIndex];
                  if (activeSheet) applySheetDefaults(activeSheet);
                }}
                onClearMapping={() => setColumnMapping({})}
                onChangeFile={() => {
                  setStep('upload');
                  setError(null);
                }}
                onUseAiFallback={() => void handleMapperAiFallback()}
              />
            </>
          ) : (
            /* STEP 2: REVIEW & OVERRIDE CLASSIFIED TRANSACTIONS */
            <div className="space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-950">{brokerName}</h3>
                  <p className="text-xs text-slate-500">{summaryNote}</p>
                </div>
                <div className="flex items-center gap-3 self-start sm:self-auto">
                  {mapperSheets.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setStep('map_columns');
                        setError(null);
                      }}
                      className="text-xs font-semibold text-[#0F5132] hover:underline"
                    >
                      تعديل تعيين الأعمدة
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setStep('upload')}
                    className="text-xs font-semibold text-slate-600 hover:text-slate-900 hover:underline"
                  >
                    تغيير الملف
                  </button>
                </div>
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
                                    {item.raw.symbol.replace(/\.SR$/i, '')}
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

          {error && step === 'review' && (
            <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
              {error}
            </p>
          )}
        </div>

        {/* Sticky Modal Footer */}
        {step === 'map_columns' && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-white px-5 py-3.5 shrink-0">
            <span className="text-xs text-slate-600">
              {mapperExtraction.events.length > 0 ? (
                <>
                  تم تجهيز{' '}
                  <strong className="font-mono text-[#0F5132] num-ltr">
                    {mapperExtraction.events.length}
                  </strong>{' '}
                  سجل للمراجعة
                </>
              ) : (
                'حدّد الأعمدة أعلاه لاستخراج بيانات ملفك'
              )}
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
                data-testid="excel-mapper-continue"
                onClick={handleProceedFromMapper}
                disabled={mapperExtraction.events.length === 0 || isParsing}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#0F5132] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3D26] disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                <span>
                  متابعة ومراجعة البيانات (
                  <span className="font-mono num-ltr">{mapperExtraction.events.length}</span>)
                </span>
              </button>
            </div>
          </div>
        )}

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
