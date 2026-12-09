import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePortfolioSummary,
  compareSymbolsByCompanyNumber,
  computeBuySplit,
  extractAutoLookupCode,
  projectDividendSnowball,
  stripTadawulSuffix,
  updateTransactionTotalAmount,
} from './portfolioMath';
import type { PortfolioTransaction, StockAsset } from '../types/portfolio';

test('user exact example: 100 shares bought with own capital + 50 profit -> 50 free shares in company B = 150 shares, 100 cost, 150 market value', () => {
  const assets: StockAsset[] = [
    {
      symbol: 'COMP-A',
      name: 'الشركة الأولى',
      sector: 'الطاقة',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 1,
      changePercent: 0,
      dividendYieldPercent: 5,
    },
    {
      symbol: 'COMP-B',
      name: 'الشركة الثانية',
      sector: 'المصارف',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 1,
      changePercent: 0,
      dividendYieldPercent: 4,
    },
  ];

  const transactions: PortfolioTransaction[] = [
    {
      id: 'tx-1',
      date: '2026-01-01',
      type: 'buy',
      symbol: 'COMP-A',
      shares: 100,
      pricePerShare: 1,
      totalAmountSar: 100,
      fundingSource: 'capital',
      capitalFundedAmountSar: 100,
      profitFundedAmountSar: 0,
    },
    {
      id: 'tx-2',
      date: '2026-03-01',
      type: 'dividend',
      symbol: 'COMP-A',
      totalAmountSar: 50,
    },
    {
      id: 'tx-3',
      date: '2026-03-05',
      type: 'buy',
      symbol: 'COMP-B',
      shares: 50,
      pricePerShare: 1,
      totalAmountSar: 50,
      fundingSource: 'profits',
      capitalFundedAmountSar: 0,
      profitFundedAmountSar: 50,
    },
  ];

  const summary = calculatePortfolioSummary(assets, transactions);

  assert.equal(summary.totalSharesCount, 150);
  assert.equal(summary.totalCapitalSharesCount, 100);
  assert.equal(summary.totalProfitFundedSharesCount, 50);
  assert.equal(summary.totalOutOfPocketCostSar, 100);
  assert.equal(summary.totalMarketValueSar, 150);
  assert.equal(summary.totalFreeSharesMarketValueSar, 50);
  assert.equal(summary.availableProfitPoolSar, 0);
  assert.equal(summary.netGainSar, 50);
  assert.equal(summary.netGainPercent, 50);

  const compB = summary.holdings.find((h) => h.asset.symbol === 'COMP-B');
  assert.ok(compB);
  assert.equal(compB.outOfPocketCostSar, 0);
  assert.equal(compB.profitFundedShares, 50);
  assert.equal(compB.marketValueSar, 50);
  assert.equal(compB.effectiveCostPerShareSar, 0);
  assert.equal(compB.freeShareRatioPercent, 100);
  assert.equal(compB.returnOnOutOfPocketPercent, null);
});

test('reinvesting dividends into the same stock lowers effective out-of-pocket cost per share', () => {
  const assets: StockAsset[] = [
    {
      symbol: '2222.SR',
      name: 'أرامكو السعودية',
      sector: 'الطاقة',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 30,
      changePercent: 0.5,
      dividendYieldPercent: 6.2,
    },
  ];

  const transactions: PortfolioTransaction[] = [
    {
      id: '1',
      date: '2025-01-10',
      type: 'buy',
      symbol: '2222.SR',
      shares: 100,
      pricePerShare: 30,
      totalAmountSar: 3000,
      fundingSource: 'capital',
      capitalFundedAmountSar: 3000,
      profitFundedAmountSar: 0,
    },
    {
      id: '2',
      date: '2025-06-10',
      type: 'dividend',
      symbol: '2222.SR',
      totalAmountSar: 600,
    },
    {
      id: '3',
      date: '2025-06-12',
      type: 'buy',
      symbol: '2222.SR',
      shares: 20,
      pricePerShare: 30,
      totalAmountSar: 600,
      fundingSource: 'profits',
      capitalFundedAmountSar: 0,
      profitFundedAmountSar: 600,
    },
  ];

  const summary = calculatePortfolioSummary(assets, transactions);
  const aramco = summary.holdings[0];

  assert.equal(aramco.totalShares, 120);
  assert.equal(aramco.outOfPocketCostSar, 3000);
  assert.equal(aramco.effectiveCostPerShareSar, 25);
  assert.equal(aramco.marketValueSar, 3600);
  assert.equal(aramco.freeSharesMarketValueSar, 600);
});

test('mixed funding splits shares proportionally between own capital and profits', () => {
  const split = computeBuySplit({
    shares: 100,
    pricePerShare: 10,
    currency: 'SAR',
    fundingSource: 'mixed',
    customProfitAmountSar: 400,
  });

  assert.equal(split.totalAmountSar, 1000);
  assert.equal(split.profitFundedAmountSar, 400);
  assert.equal(split.capitalFundedAmountSar, 600);
  assert.equal(split.profitFundedShares, 40);
  assert.equal(split.capitalShares, 60);
});

test('live price update changes market value without altering out-of-pocket cost', () => {
  const assets: StockAsset[] = [
    {
      symbol: '1120.SR',
      name: 'مصرف الراجحي',
      sector: 'المصارف',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 100,
      changePercent: 1.5,
      dividendYieldPercent: 3.1,
    },
  ];
  const transactions: PortfolioTransaction[] = [
    {
      id: '1',
      date: '2026-01-01',
      type: 'buy',
      symbol: '1120.SR',
      shares: 10,
      pricePerShare: 80,
      totalAmountSar: 800,
      fundingSource: 'capital',
      capitalFundedAmountSar: 800,
      profitFundedAmountSar: 0,
    },
  ];

  const before = calculatePortfolioSummary(assets, transactions);
  assert.equal(before.totalOutOfPocketCostSar, 800);
  assert.equal(before.totalMarketValueSar, 1000);

  const updatedAssets = [{ ...assets[0], currentPrice: 110 }];
  const after = calculatePortfolioSummary(updatedAssets, transactions);
  assert.equal(after.totalOutOfPocketCostSar, 800);
  assert.equal(after.totalMarketValueSar, 1100);
});

test('dividend snowball projection compounds free shares over years', () => {
  const points = projectDividendSnowball({
    initialOutOfPocketSar: 10000,
    initialMarketValueSar: 12000,
    initialFreeSharesValueSar: 2000,
    monthlyContributionSar: 500,
    dividendYieldPercent: 5,
    annualPriceGrowthPercent: 4,
    years: 5,
  });

  assert.equal(points.length, 6);
  assert.equal(points[0].outOfPocketCapital, 10000);
  assert.ok(points[5].freeSharesValue > points[0].freeSharesValue);
  assert.ok(points[5].totalPortfolioValue > points[5].outOfPocketCapital);
});

test('calculatePortfolioSummary sorts holdings by company number ascending (numeric codes first, then alphabetic tickers)', () => {
  const assets: StockAsset[] = [
    {
      symbol: '7010.SR',
      name: 'stc',
      sector: 'الاتصالات',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 40,
      changePercent: 0,
      dividendYieldPercent: 5,
    },
    {
      symbol: 'AAPL',
      name: 'Apple',
      sector: 'التقنية',
      market: 'US',
      currency: 'USD',
      currentPrice: 200,
      changePercent: 0,
      dividendYieldPercent: 0.5,
    },
    {
      symbol: '2222.SR',
      name: 'أرامكو',
      sector: 'الطاقة',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 27,
      changePercent: 0,
      dividendYieldPercent: 6,
    },
    {
      symbol: '1120.SR',
      name: 'الراجحي',
      sector: 'المصارف',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 90,
      changePercent: 0,
      dividendYieldPercent: 3,
    },
    {
      symbol: '2010.SR',
      name: 'سابك',
      sector: 'المواد الأساسية',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 65,
      changePercent: 0,
      dividendYieldPercent: 4.5,
    },
  ];

  const transactions: PortfolioTransaction[] = [
    { id: '1', date: '2026-01-01', type: 'buy', symbol: '7010.SR', shares: 100, pricePerShare: 40, totalAmountSar: 4000, fundingSource: 'capital' },
    { id: '2', date: '2026-01-01', type: 'buy', symbol: 'AAPL', shares: 100, pricePerShare: 200, totalAmountSar: 75000, fundingSource: 'capital' },
    { id: '3', date: '2026-01-01', type: 'buy', symbol: '2222.SR', shares: 1000, pricePerShare: 27, totalAmountSar: 27000, fundingSource: 'capital' },
    { id: '4', date: '2026-01-01', type: 'buy', symbol: '1120.SR', shares: 10, pricePerShare: 90, totalAmountSar: 900, fundingSource: 'capital' },
    { id: '5', date: '2026-01-01', type: 'buy', symbol: '2010.SR', shares: 20, pricePerShare: 65, totalAmountSar: 1300, fundingSource: 'capital' },
  ];

  const summary = calculatePortfolioSummary(assets, transactions);
  const orderedSymbols = summary.holdings.map((h) => h.asset.symbol);
  assert.deepEqual(orderedSymbols, ['1120.SR', '2010.SR', '2222.SR', '7010.SR', 'AAPL']);
  assert.ok(compareSymbolsByCompanyNumber('1150.SR', '2010.SR') < 0);
});

test('extractAutoLookupCode triggers strictly on the 4th digit including Arabic-Indic digits', () => {
  assert.equal(extractAutoLookupCode('201'), null);
  assert.equal(extractAutoLookupCode('2010'), '2010');
  assert.equal(extractAutoLookupCode(' 2222 '), '2222');
  assert.equal(extractAutoLookupCode('٢٠١٠'), '2010');
  assert.equal(extractAutoLookupCode('20105'), null);
  assert.equal(extractAutoLookupCode('AAPL'), null);
  assert.equal(extractAutoLookupCode(''), null);
});

test('stripTadawulSuffix removes .SR case-insensitively and merges legacy 2222.SR with clean 2222 buys', () => {
  assert.equal(stripTadawulSuffix('2222.SR'), '2222');
  assert.equal(stripTadawulSuffix('2010.sr'), '2010');
  assert.equal(stripTadawulSuffix('1120'), '1120');
  assert.equal(stripTadawulSuffix('AAPL'), 'AAPL');

  const assets: StockAsset[] = [
    {
      symbol: '2222.SR',
      name: 'أرامكو السعودية',
      sector: 'الطاقة',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 27,
      changePercent: 0,
      dividendYieldPercent: 6,
    },
    {
      symbol: '1150',
      name: 'مصرف الإنماء',
      sector: 'المصارف',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 21.5,
      changePercent: 0,
      dividendYieldPercent: 3.9,
    },
  ];

  const transactions: PortfolioTransaction[] = [
    {
      id: 'legacy-1',
      date: '2025-01-01',
      type: 'buy',
      symbol: '2222.SR',
      shares: 100,
      pricePerShare: 26,
      totalAmountSar: 2600,
      fundingSource: 'capital',
    },
    {
      id: 'clean-2',
      date: '2026-01-01',
      type: 'buy',
      symbol: '2222',
      shares: 50,
      pricePerShare: 27,
      totalAmountSar: 1350,
      fundingSource: 'capital',
    },
    {
      id: 'clean-3',
      date: '2026-02-01',
      type: 'buy',
      symbol: '1150',
      shares: 40,
      pricePerShare: 21.5,
      totalAmountSar: 860,
      fundingSource: 'capital',
    },
  ];

  const summary = calculatePortfolioSummary(assets, transactions);
  assert.equal(summary.holdings.length, 2);
  assert.deepEqual(
    summary.holdings.map((h) => stripTadawulSuffix(h.asset.symbol)),
    ['1150', '2222']
  );
  const aramco = summary.holdings.find((h) => stripTadawulSuffix(h.asset.symbol) === '2222');
  assert.ok(aramco);
  assert.equal(aramco.totalShares, 150);
  assert.equal(aramco.outOfPocketCostSar, 3950);
});

test('walletBalanceSar aggregates manual deposits, automatic sale proceeds, and dividends while excluding deposits from netGainSar', () => {
  const assets: StockAsset[] = [
    {
      symbol: '2222',
      name: 'أرامكو السعودية',
      sector: 'الطاقة',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 28,
      changePercent: 0,
      dividendYieldPercent: 5.03,
    },
  ];

  const txs: PortfolioTransaction[] = [
    {
      id: 'buy-1',
      date: '2026-01-01',
      type: 'buy',
      symbol: '2222',
      shares: 100,
      pricePerShare: 26,
      totalAmountSar: 2600,
      fundingSource: 'capital',
      capitalFundedAmountSar: 2600,
      profitFundedAmountSar: 0,
    },
    {
      id: 'dep-1',
      date: '2026-02-01',
      type: 'deposit',
      symbol: 'WALLET-DEPOSIT',
      totalAmountSar: 5000,
      fundingSource: 'capital',
      capitalFundedAmountSar: 5000,
    },
    {
      id: 'div-1',
      date: '2026-03-01',
      type: 'dividend',
      symbol: '2222',
      totalAmountSar: 300,
    },
    {
      id: 'sell-1',
      date: '2026-04-01',
      type: 'sell',
      symbol: '2222',
      shares: 50,
      pricePerShare: 28,
      totalAmountSar: 1400,
    },
    {
      id: 'wd-1',
      date: '2026-04-05',
      type: 'withdrawal',
      symbol: 'PROFIT-WITHDRAWAL',
      totalAmountSar: 200,
    },
  ];

  const summary = calculatePortfolioSummary(assets, txs);
  assert.equal(summary.totalCashDepositedSar, 5000);
  assert.equal(summary.totalSaleProceedsSar, 1400);
  assert.equal(summary.totalDividendsReceivedSar, 300);
  assert.equal(summary.totalProfitsWithdrawnSar, 200);
  // Wallet balance = 5000 (deposit) + 1400 (sell) + 300 (dividend) - 200 (withdrawal) = 6500
  assert.equal(summary.walletBalanceSar, 6500);
  // Remaining 50 shares * 28 = 1400 market value; remaining cost = 1300; realized gain = 1400 - 1300 = 100; div = 300
  // Net gain should NOT include the 5000 cash deposit! (1400 + 200 avail profits + 200 withdrawn - 1300 = 500)
  assert.equal(summary.netGainSar, 500);
});

test('updateTransactionTotalAmount edits sell, dividend, and deposit totals accurately and recalculates walletBalanceSar', () => {
  const assets: StockAsset[] = [
    {
      symbol: '1120',
      name: 'مصرف الراجحي',
      sector: 'المصارف',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 90,
      changePercent: 0,
      dividendYieldPercent: 3.1,
    },
  ];

  const initialTxs: PortfolioTransaction[] = [
    {
      id: 'buy-1',
      date: '2026-01-01',
      type: 'buy',
      symbol: '1120',
      shares: 100,
      pricePerShare: 80,
      totalAmountSar: 8000,
      fundingSource: 'capital',
    },
    {
      id: 'dep-1',
      date: '2026-02-01',
      type: 'deposit',
      symbol: 'WALLET-DEPOSIT',
      totalAmountSar: 1000,
    },
    {
      id: 'div-1',
      date: '2026-03-01',
      type: 'dividend',
      symbol: '1120',
      shares: 100,
      pricePerShare: 1.5,
      totalAmountSar: 150,
    },
    {
      id: 'sell-1',
      date: '2026-04-01',
      type: 'sell',
      symbol: '1120',
      shares: 20,
      pricePerShare: 90,
      totalAmountSar: 1800,
    },
  ];

  const editedTxs = initialTxs.map((tx) => {
    if (tx.id === 'dep-1') return updateTransactionTotalAmount(tx, 1500, 'SAR');
    if (tx.id === 'div-1') return updateTransactionTotalAmount(tx, 200, 'SAR');
    if (tx.id === 'sell-1') return updateTransactionTotalAmount(tx, 1900, 'SAR');
    return tx;
  });

  const editedSell = editedTxs.find((t) => t.id === 'sell-1')!;
  assert.equal(editedSell.totalAmountSar, 1900);
  assert.equal(editedSell.pricePerShare, 95);

  const summary = calculatePortfolioSummary(assets, editedTxs);
  assert.equal(summary.totalCashDepositedSar, 1500);
  assert.equal(summary.totalDividendsReceivedSar, 200);
  assert.equal(summary.totalSaleProceedsSar, 1900);
  assert.equal(summary.walletBalanceSar, 3600);
});



