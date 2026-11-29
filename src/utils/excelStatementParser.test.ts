import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  buildEventsFromManualMapping,
  extractWorkbookSheets,
  parseExcelWorkbookBuffer,
  parseSpreadsheetDate,
  parseSpreadsheetNumber,
} from './excelStatementParser.ts';

function createWorkbookBuffer(sheets: Record<string, unknown[][]>): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}

describe('parseExcelWorkbookBuffer', () => {
  it('parses a Saudi portfolio holdings Excel sheet with title rows, Arabic headers, and NO date/type columns', () => {
    const buf = createWorkbookBuffer({
      'ملخص المحفظة': [
        ['الراجحي المالية - ملخص محفظة الأسهم السعودية'],
        ['تاريخ التقرير: 2026-03-10'],
        [],
        ['رمز الشركة', 'اسم الشركة', 'الكمية', 'متوسط التكلفة', 'السعر الحالي', 'إجمالي التكلفة', 'القيمة السوقية'],
        [1120, 'مصرف الراجحي', 250, 82.0, 91.5, 20500, 22875],
        [2222, 'ارامكو', 1000, 28.0, 27.6, 28000, 27600],
        ['7010', 'الاتصالات السعودية', 300, 38.5, 41.2, 11550, 12360],
        ['الإجمالي', '', 1550, '', '', 60050, 62835],
      ],
    });

    const result = parseExcelWorkbookBuffer(buf);
    assert.ok(result.parsed, 'Expected holdings workbook to parse deterministically');
    assert.equal(result.parsed.statementKind, 'holdings_snapshot');
    assert.equal(result.parsed.events.length, 3);

    const rajhi = result.parsed.events[0];
    assert.equal(rajhi.symbol, '1120.SR');
    assert.equal(rajhi.name, 'الراجحي');
    assert.equal(rajhi.sector, 'المصارف');
    assert.equal(rajhi.shares, 250);
    assert.equal(rajhi.totalAmountSar, 20500);
    assert.equal(rajhi.currentMarketPrice, 91.5);

    const stc = result.parsed.events[2];
    assert.equal(stc.symbol, '7010.SR');
    assert.equal(stc.name, 'إس تي سي');
  });

  it('finds transactions on a second worksheet even when Sheet 1 is only a cover page', () => {
    const buf = createWorkbookBuffer({
      'معلومات الحساب': [
        ['شركة دراية المالية'],
        ['رقم المحفظة', '998877'],
      ],
      'سجل العمليات': [
        ['كشف العمليات الاستثمارية'],
        ['التاريخ', 'نوع العملية', 'الرمز', 'الشركة', 'الكمية', 'السعر', 'المبلغ'],
        [new Date(Date.UTC(2025, 0, 10)), 'شراء', 2222, 'أرامكو السعودية', 500, 28, 14000],
        ['20/03/2025', 'توزيعات أرباح', 2222, 'أرامكو السعودية', '', '', 1150],
        ['2025/04/05', 'شراء', 1150, 'الإنماء', 40, 28.5, 1140],
      ],
    });

    const result = parseExcelWorkbookBuffer(buf);
    assert.ok(result.parsed);
    assert.equal(result.parsed.statementKind, 'transaction_history');
    assert.equal(result.parsed.sheetName, 'سجل العمليات');
    assert.equal(result.parsed.events.length, 3);
    assert.equal(result.parsed.events[0].date, '2025-01-10');
    assert.equal(result.parsed.events[1].date, '2025-03-20');
    assert.equal(result.parsed.events[1].type, 'dividend');
    assert.equal(result.parsed.events[2].symbol, '1150.SR');
  });

  it('resolves Arabic company names with no ticker column into official Tadawul codes', () => {
    const buf = createWorkbookBuffer({
      Sheet1: [
        ['الشركة', 'عدد الأسهم', 'سعر الشراء'],
        ['أكوا باور', 10, 350],
        ['المراعي', 100, 55],
      ],
    });

    const result = parseExcelWorkbookBuffer(buf);
    assert.ok(result.parsed);
    assert.equal(result.parsed.events.length, 2);
    assert.equal(result.parsed.events[0].symbol, '2082.SR');
    assert.equal(result.parsed.events[0].name, 'أكوا باور');
    assert.equal(result.parsed.events[1].symbol, '2280.SR');
    assert.equal(result.parsed.events[1].totalAmountSar, 5500);
  });

  it('produces clean compact text without bloated empty columns for AI fallback on custom layouts', () => {
    const buf = createWorkbookBuffer({
      Custom: [
        ['مشترياتي الشخصية', '', '', '', ''],
        ['اشتريت 50 سهم الراجحي بسعر 85 ريال', '', '', '', ''],
      ],
    });

    const result = parseExcelWorkbookBuffer(buf);
    assert.equal(result.parsed, null);
    assert.ok(result.compactText.includes('اشتريت 50 سهم الراجحي'));
    assert.ok(!result.compactText.includes(',,,'));
  });
});

describe('interactive Excel column mapping', () => {
  it('extracts custom-header workbook sheets and builds exact holdings from user column mapping', () => {
    const buf = createWorkbookBuffer({
      'جدولي الخاص': [
        ['ورقة متابعة استثماراتي 2026'],
        ['عمود أ', 'عمود ب', 'عمود ج', 'عمود د'],
        [1120, 'بنك الراجحي', 150, 12750],
        [2222, 'شركة الزيت', 500, 14000],
        [7010, 'الاتصالات', 200, 7800],
      ],
    });

    const inspection = extractWorkbookSheets(buf);
    assert.equal(inspection.sheets.length, 1);
    const sheet = inspection.sheets[0];
    assert.equal(sheet.columnCount, 4);
    // Data-pattern heuristic should even auto-suggest col 0 as symbol!
    assert.equal(sheet.suggestedMapping[0], 'symbol');

    // Before user picks shares column, returns helpful guidance
    const incomplete = buildEventsFromManualMapping({
      rows: sheet.rows,
      sheetName: sheet.name,
      headerRowIndex: 1,
      statementKind: 'holdings_snapshot',
      columnMapping: { 0: 'symbol', 1: 'name' },
    });
    assert.equal(incomplete.events.length, 0);
    assert.ok(incomplete.missingRequirementsHint?.includes('عدد الأسهم'));

    // Once user maps all columns, extracts all 3 holdings cleanly
    const mapped = buildEventsFromManualMapping({
      rows: sheet.rows,
      sheetName: sheet.name,
      headerRowIndex: 1,
      statementKind: 'holdings_snapshot',
      columnMapping: {
        0: 'symbol',
        1: 'name',
        2: 'shares',
        3: 'totalCost',
      },
    });
    assert.equal(mapped.missingRequirementsHint, null);
    assert.equal(mapped.events.length, 3);
    assert.equal(mapped.events[0].symbol, '1120.SR');
    assert.equal(mapped.events[0].name, 'الراجحي');
    assert.equal(mapped.events[0].shares, 150);
    assert.equal(mapped.events[0].totalAmountSar, 12750);
    assert.equal(mapped.events[0].pricePerShare, 85);
    assert.equal(mapped.events[2].symbol, '7010.SR');
    assert.equal(mapped.events[2].name, 'إس تي سي');
  });

  it('supports headerless Excel sheets when headerRowIndex is -1 and keeps custom company names', () => {
    const buf = createWorkbookBuffer({
      Sheet1: [
        ['الراجحي', 100, 80],
        ['شركة استثمارية خاصة', 50, 20],
      ],
    });

    const inspection = extractWorkbookSheets(buf);
    const sheet = inspection.sheets[0];
    const mapped = buildEventsFromManualMapping({
      rows: sheet.rows,
      sheetName: sheet.name,
      headerRowIndex: -1,
      statementKind: 'holdings_snapshot',
      columnMapping: {
        0: 'name',
        1: 'shares',
        2: 'avgCost',
      },
    });
    assert.equal(mapped.events.length, 2);
    assert.equal(mapped.events[0].symbol, '1120.SR');
    assert.equal(mapped.events[0].totalAmountSar, 8000);
    assert.equal(mapped.events[1].name, 'شركة استثمارية خاصة');
    assert.equal(mapped.events[1].totalAmountSar, 1000);
  });
});

describe('spreadsheet date & number helpers', () => {
  it('parses Excel serial dates, Arabic digits, and DD/MM/YYYY strings', () => {
    assert.equal(parseSpreadsheetDate(45667), '2025-01-10');
    assert.equal(parseSpreadsheetDate('١٥/٠٤/٢٠٢٥'), '2025-04-15');
    assert.equal(parseSpreadsheetDate('2025-09-22 14:15:00'), '2025-09-22');
  });

  it('parses Arabic-Indic numbers and currency-formatted cells cleanly', () => {
    assert.equal(parseSpreadsheetNumber('١٢,٣٤٥.٥٠ ر.س'), 12345.5);
    assert.equal(parseSpreadsheetNumber('(1,200.25)'), 1200.25);
  });
});
