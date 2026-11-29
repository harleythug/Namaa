import { AlertTriangle, CheckCircle2, RotateCcw, Sparkles, Table2, Trash2 } from 'lucide-react';
import {
  COLUMN_ROLE_OPTIONS,
  formatPreviewCell,
  getExcelColumnLetter,
  type ManualMappingExtractionResult,
  type SpreadsheetColumnRole,
  type SpreadsheetSheetPreview,
} from '../utils/excelStatementParser';

interface ExcelColumnMapperProps {
  fileName: string;
  sheets: SpreadsheetSheetPreview[];
  activeSheetIndex: number;
  headerRowIndex: number;
  statementKind: 'holdings_snapshot' | 'transaction_history';
  columnMapping: Record<number, SpreadsheetColumnRole>;
  extraction: ManualMappingExtractionResult;
  canUseAiFallback: boolean;
  isAiParsing: boolean;
  onSelectSheet: (sheetIdx: number) => void;
  onChangeHeaderRow: (rowIdx: number) => void;
  onChangeStatementKind: (kind: 'holdings_snapshot' | 'transaction_history') => void;
  onChangeColumnRole: (colIdx: number, role: SpreadsheetColumnRole) => void;
  onAutoDetect: () => void;
  onClearMapping: () => void;
  onChangeFile: () => void;
  onUseAiFallback: () => void;
}

const MAX_PREVIEW_ROWS = 8;
const MAX_HEADER_CANDIDATE_ROWS = 15;

export function ExcelColumnMapper({
  fileName,
  sheets,
  activeSheetIndex,
  headerRowIndex,
  statementKind,
  columnMapping,
  extraction,
  canUseAiFallback,
  isAiParsing,
  onSelectSheet,
  onChangeHeaderRow,
  onChangeStatementKind,
  onChangeColumnRole,
  onAutoDetect,
  onClearMapping,
  onChangeFile,
  onUseAiFallback,
}: ExcelColumnMapperProps) {
  const sheet = sheets[activeSheetIndex];
  if (!sheet) return null;

  const dataStartIndex = headerRowIndex >= 0 ? headerRowIndex + 1 : 0;
  const totalDataRows = Math.max(0, sheet.rows.length - dataStartIndex);
  const previewRows = sheet.rows.slice(dataStartIndex, dataStartIndex + MAX_PREVIEW_ROWS);
  const headerCandidateCount = Math.min(sheet.rows.length, MAX_HEADER_CANDIDATE_ROWS);

  const mappedRoles = new Set<SpreadsheetColumnRole>(
    Object.values(columnMapping).filter((r) => r !== 'ignore')
  );
  const hasAnyCostOrPrice =
    mappedRoles.has('avgCost') ||
    mappedRoles.has('totalCost') ||
    mappedRoles.has('currentPrice') ||
    mappedRoles.has('marketValue');

  return (
    <div className="space-y-4">
      {/* Header Row */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-[#0F5132]">
            <Table2 className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-950">
              حدّد وظيفة كل عمود في ملفك ({fileName})
            </h3>
            <p className="text-xs text-slate-500">
              اختر من القائمة أعلى كل عمود ما يمثّله (رمز الشركة، الكمية، التكلفة...) وستظهر البيانات
              المستخرجة فوراً.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={onAutoDetect}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-stone-50"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[#0F5132]" />
            <span>تعرّف تلقائي</span>
          </button>
          <button
            type="button"
            onClick={onClearMapping}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-stone-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>مسح التحديد</span>
          </button>
          <button
            type="button"
            onClick={onChangeFile}
            className="text-xs font-semibold text-[#0F5132] hover:underline px-1"
          >
            تغيير الملف
          </button>
        </div>
      </div>

      {/* Worksheet Tabs (only when workbook has multiple sheets) */}
      {sheets.length > 1 && (
        <div className="space-y-1.5">
          <span className="block text-[11px] font-semibold text-slate-600">
            اختر ورقة العمل (Sheet):
          </span>
          <div className="flex flex-wrap gap-1.5">
            {sheets.map((s, idx) => (
              <button
                key={`${s.name}-${idx}`}
                type="button"
                onClick={() => onSelectSheet(idx)}
                className={`min-h-[34px] rounded-lg border px-3 py-1 text-xs font-semibold transition-colors ${
                  idx === activeSheetIndex
                    ? 'border-[#0F5132] bg-emerald-50 text-[#0F5132]'
                    : 'border-stone-200 bg-white text-slate-700 hover:bg-stone-50'
                }`}
              >
                {s.name}
                <span className="mr-1.5 font-mono text-[10px] opacity-70 num-ltr">
                  ({s.rows.length})
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Sheet Mode & Header Row Controls */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <span className="block text-[11px] font-semibold text-slate-700">نوع جدول الإكسل</span>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-stone-200/70 p-1">
            <button
              type="button"
              onClick={() => onChangeStatementKind('holdings_snapshot')}
              className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                statementKind === 'holdings_snapshot'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ملخص المحفظة الحالية
            </button>
            <button
              type="button"
              onClick={() => onChangeStatementKind('transaction_history')}
              className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                statementKind === 'transaction_history'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              سجل عمليات تاريخي
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="excel-header-row-select"
            className="block text-[11px] font-semibold text-slate-700"
          >
            صف عناوين الأعمدة (تخطي الصفوف التمهيدية)
          </label>
          <select
            id="excel-header-row-select"
            value={headerRowIndex}
            onChange={(e) => onChangeHeaderRow(Number(e.target.value))}
            className="min-h-[42px] w-full rounded-lg border border-stone-200 bg-white px-3 text-xs font-semibold text-slate-800 focus:border-[#0F5132] focus:outline-none"
          >
            <option value={-1}>بدون صف عناوين — تبدأ البيانات من الصف 1</option>
            {Array.from({ length: headerCandidateCount }, (_, rIdx) => {
              const snippet = sheet.rows[rIdx]
                .map(formatPreviewCell)
                .filter(Boolean)
                .slice(0, 4)
                .join(' · ');
              return (
                <option key={rIdx} value={rIdx}>
                  الصف {rIdx + 1}: {snippet ? snippet.slice(0, 58) : '(صف فارغ)'}
                </option>
              );
            })}
          </select>
        </div>
      </div>

      {/* Interactive Column Mapping & Live Preview Table */}
      <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-right text-xs">
            <thead>
              <tr className="border-b border-stone-200 bg-stone-50">
                <th className="w-10 border-l border-stone-200 px-2.5 py-2.5 text-center font-mono text-[11px] font-semibold text-slate-400">
                  #
                </th>
                {Array.from({ length: sheet.columnCount }, (_, colIdx) => {
                  const colLetter = getExcelColumnLetter(colIdx);
                  const headerCellText =
                    headerRowIndex >= 0 && sheet.rows[headerRowIndex]
                      ? formatPreviewCell(sheet.rows[headerRowIndex][colIdx])
                      : '';
                  const selectedRole = columnMapping[colIdx] ?? 'ignore';
                  const isMapped = selectedRole !== 'ignore';

                  return (
                    <th
                      key={colIdx}
                      className={`min-w-[165px] border-l border-stone-200 p-2 align-top transition-colors last:border-l-0 ${
                        isMapped ? 'bg-emerald-50/75' : 'bg-stone-50'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate font-bold text-slate-800" title={headerCellText}>
                            {headerCellText || `العمود ${colLetter}`}
                          </span>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold num-ltr ${
                              isMapped
                                ? 'bg-[#0F5132] text-white'
                                : 'bg-stone-200/80 text-slate-600'
                            }`}
                          >
                            {colLetter}
                          </span>
                        </div>

                        <select
                          data-testid={`excel-col-role-${colIdx}`}
                          aria-label={`تحديد وظيفة العمود ${colLetter}${headerCellText ? ` (${headerCellText})` : ''}`}
                          value={selectedRole}
                          onChange={(e) =>
                            onChangeColumnRole(colIdx, e.target.value as SpreadsheetColumnRole)
                          }
                          className={`min-h-[36px] w-full rounded-lg border px-2 py-1 text-xs font-semibold focus:outline-none ${
                            isMapped
                              ? 'border-[#0F5132] bg-white text-[#0F5132]'
                              : 'border-stone-300 bg-white text-slate-600 focus:border-[#0F5132]'
                          }`}
                        >
                          {COLUMN_ROLE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {previewRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={sheet.columnCount + 1}
                    className="px-4 py-6 text-center text-xs text-slate-500"
                  >
                    لا توجد صفوف بيانات بعد صف العناوين المحدد. اختر صف عناوين أعلى أو «بدون صف
                    عناوين».
                  </td>
                </tr>
              ) : (
                previewRows.map((row, rOffset) => {
                  const excelRowNum = dataStartIndex + rOffset + 1;
                  return (
                    <tr key={excelRowNum} className="hover:bg-stone-50/70">
                      <td className="border-l border-stone-100 px-2.5 py-2 text-center font-mono text-[11px] text-slate-400 num-ltr">
                        {excelRowNum}
                      </td>
                      {Array.from({ length: sheet.columnCount }, (_, colIdx) => {
                        const isMapped = (columnMapping[colIdx] ?? 'ignore') !== 'ignore';
                        const cellText = formatPreviewCell(row[colIdx]);
                        return (
                          <td
                            key={colIdx}
                            className={`max-w-[200px] truncate border-l border-stone-100 px-2.5 py-2 last:border-l-0 ${
                              isMapped
                                ? 'bg-emerald-50/25 font-medium text-slate-900'
                                : 'text-slate-500'
                            }`}
                            title={cellText}
                          >
                            {cellText || <span className="text-slate-300">—</span>}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {totalDataRows > MAX_PREVIEW_ROWS && (
          <div className="border-t border-stone-200 bg-stone-50/70 px-3 py-2 text-[11px] text-slate-500">
            يتم عرض أول <strong className="font-mono num-ltr">{MAX_PREVIEW_ROWS}</strong> صفوف للمعاينة
            فقط — سيتم استيراد جميع الصفوف الصالحة من أصل{' '}
            <strong className="font-mono num-ltr">{totalDataRows}</strong> صف.
          </div>
        )}
      </div>

      {/* Live Extraction Status Banner */}
      {extraction.events.length > 0 ? (
        <div
          data-testid="excel-mapper-ready"
          className="rounded-xl border border-emerald-900/20 bg-emerald-50/70 p-3.5 text-xs text-emerald-950 space-y-2"
        >
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0F5132]" />
            <div className="space-y-1">
              <p className="font-bold text-[#0F5132]">
                جاهز للمراجعة: تم استخراج{' '}
                <span className="font-mono num-ltr">{extraction.events.length}</span> سجل بنجاح
                {extraction.skippedRowCount > 0 && (
                  <span className="font-normal text-emerald-900/80">
                    {' '}
                    (تم تخطي {extraction.skippedRowCount} صف فارغ أو صف إجمالي)
                  </span>
                )}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {extraction.events.slice(0, 5).map((ev, idx) => (
                  <span
                    key={`${ev.symbol}-${idx}`}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-900/15 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-800"
                  >
                    <span>{ev.name || ev.symbol?.replace(/\.SR$/i, '')}</span>
                    {ev.symbol && (
                      <span className="font-mono text-slate-500 num-ltr">
                        {ev.symbol.replace(/\.SR$/i, '')}
                      </span>
                    )}
                    {ev.shares && ev.shares > 0 && (
                      <span className="font-mono text-[#0F5132] num-ltr">({ev.shares})</span>
                    )}
                  </span>
                ))}
                {extraction.events.length > 5 && (
                  <span className="self-center text-[11px] font-semibold text-emerald-900">
                    +{extraction.events.length - 5} أخرى
                  </span>
                )}
              </div>
              {statementKind === 'holdings_snapshot' && !hasAnyCostOrPrice && (
                <p className="text-[11px] text-amber-900">
                  تنبيه: لم تحدد عمود «متوسط التكلفة» أو «إجمالي التكلفة» بعد — يمكنك تحديده الآن
                  لحساب تكلفتك بدقة، أو المتابعة ليتم جلب أسعار السوق الحالية تلقائياً.
                </p>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div
          data-testid="excel-mapper-hint"
          className="flex flex-col gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p className="font-semibold leading-relaxed">
              {extraction.missingRequirementsHint ||
                'حدّد وظيفة الأعمدة أعلاه (مثل رمز الشركة وعدد الأسهم) لاستخراج البيانات.'}
            </p>
          </div>
          {canUseAiFallback && (
            <button
              type="button"
              disabled={isAiParsing}
              onClick={onUseAiFallback}
              className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-amber-950 hover:bg-amber-100/60 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#0F5132]" />
              <span>{isAiParsing ? 'جاري التحليل...' : 'أو جرّب التحليل بالذكاء الاصطناعي'}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
