import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { extractText } from 'unpdf';
import {
  isSnbCapitalStatement,
  mergeMultiMonthSnbStatements,
  parseSnbCapitalPages,
} from './snbParser';
import { buildImportPayload, classifyStatementEvents } from './statementClassifier';
import { calculatePortfolioSummary } from './portfolioMath';

const SAMPLE_SNB_PDF = 'public/assets/aistudio/853080_20251130_en_896e606d.pdf';

test('Parses real SNB Capital November 2025 PDF deterministically across all 40 holdings, 6 dividends, and 4 buys', async () => {
  const buf = new Uint8Array(fs.readFileSync(SAMPLE_SNB_PDF));
  const { text: pages } = await extractText(buf, { mergePages: false });

  assert.equal(isSnbCapitalStatement(pages), true);

  const parsed = parseSnbCapitalPages(pages, '853080_20251130_en.pdf');
  assert.ok(parsed, 'Should parse SNB Capital statement');
  assert.equal(parsed.startDate, '2025-11-01');
  assert.equal(parsed.endDate, '2025-11-30');
  assert.equal(parsed.invoiceNumber, '20251205110739853080001');

  // Verify all 40 holdings across both active sub-portfolios
  assert.equal(parsed.holdings.length, 40);
  const totalInvested = Math.round(
    parsed.holdings.reduce((s, h) => s + h.amountInvested, 0) * 100
  ) / 100;
  const totalMarketVal = Math.round(
    parsed.holdings.reduce((s, h) => s + h.marketValue, 0) * 100
  ) / 100;
  assert.equal(totalInvested, 157517.93);
  assert.equal(totalMarketVal, 140317.17);

  // Verify all 6 cash dividends totaling 967.37 SAR (954.37 + 13.00)
  const dividends = parsed.cashTransactions.filter((c) => c.type === 'dividend');
  assert.equal(dividends.length, 6);
  const totalDiv = Math.round(dividends.reduce((s, d) => s + d.amountSar, 0) * 100) / 100;
  assert.equal(totalDiv, 967.37);

  // Verify all 4 November securities purchases
  assert.equal(parsed.trades.length, 4);
  const totalPrincipal = Math.round(
    parsed.trades.reduce((s, t) => s + t.principalAmount, 0) * 100
  ) / 100;
  assert.equal(totalPrincipal, 956.33);
});

test('Classifies November 22-26 SNB purchases as 100% free profit-funded shares and reconciles total holdings to exact share counts', async () => {
  const buf = new Uint8Array(fs.readFileSync(SAMPLE_SNB_PDF));
  const { text: pages } = await extractText(buf, { mergePages: false });
  const parsed = parseSnbCapitalPages(pages, 'nov2025.pdf')!;

  // Passing the same statement 3 times should deduplicate 2 copies automatically
  const merged = mergeMultiMonthSnbStatements([parsed, parsed, parsed]);
  assert.equal(merged.duplicateFilesSkipped, 2);
  assert.equal(merged.uniqueStatementsCount, 1);
  assert.equal(merged.holdingsCount, 40);

  const classified = classifyStatementEvents(merged.events, {
    initialProfitPoolSar: 0,
    priority: 'profits_first',
  });

  // 3 of the 4 November buys happened AFTER dividends arrived -> 100% FREE profit-funded shares!
  // (23 Jarir + 6 stc + 16 Aramco = 45 free shares, costing 0 SAR out-of-pocket)
  assert.equal(classified.summary.dividendsTotalSar, 967.37);
  assert.equal(classified.summary.freeBuyCount, 3);
  assert.equal(classified.summary.mixedBuyCount, 0);
  // 40 opening balances + 1 Nov-11 AlSaif share bought before Nov dividends = 41 capital buys
  assert.equal(classified.summary.capitalBuyCount, 41);

  const freeItems = classified.items.filter((i) => i.fundingSource === 'profits');
  const freeSymbols = freeItems.map((i) => i.raw.symbol).sort();
  assert.deepEqual(freeSymbols, ['2222.SR', '4190.SR', '7010.SR']);

  const freeSharesTotal = freeItems.reduce((s, i) => s + i.profitFundedShares, 0);
  assert.equal(freeSharesTotal, 45);

  // Build full portfolio payload and verify total shares match SNB snapshot 100%
  const { newAssets, transactions } = buildImportPayload(classified.items, []);
  assert.equal(newAssets.length, 40, 'PORTFOLIO-DIV must NOT be added as a stock asset');

  const portfolioSummary = calculatePortfolioSummary(newAssets, transactions);
  assert.equal(portfolioSummary.holdings.length, 40);
  assert.equal(portfolioSummary.totalMarketValueSar, 140317.17);
  assert.equal(portfolioSummary.totalProfitFundedSharesCount, 45);

  // Verify exact final share counts for the 4 active stocks
  const bySym = new Map(portfolioSummary.holdings.map((h) => [h.asset.symbol, h]));
  assert.equal(bySym.get('2222.SR')?.totalShares, 1105);
  assert.equal(bySym.get('2222.SR')?.profitFundedShares, 16);
  assert.equal(bySym.get('4190.SR')?.totalShares, 1103);
  assert.equal(bySym.get('4190.SR')?.profitFundedShares, 23);
  assert.equal(bySym.get('7010.SR')?.totalShares, 458);
  assert.equal(bySym.get('7010.SR')?.profitFundedShares, 6);
  assert.equal(bySym.get('4192.SR')?.totalShares, 485);
  assert.equal(bySym.get('4192.SR')?.profitFundedShares, 0);

  // Out-of-pocket cost is reduced by the exact profit-funded purchases (~950.21 SAR less than SNB's 157,517.93!)
  assert.ok(portfolioSummary.totalOutOfPocketCostSar < 157517.93);
  assert.equal(
    Math.round((157517.93 - portfolioSummary.totalOutOfPocketCostSar) * 100) / 100,
    950.21
  );
});
