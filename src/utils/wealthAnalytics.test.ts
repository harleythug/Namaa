import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePortfolioSummary } from './portfolioMath';
import {
  analyzeConcentration,
  buildDividendCalendar,
  calculateFreedomProgress,
  calculatePortfolioZakat,
  computeProfitRebalancePlan,
} from './wealthAnalytics';
import type { PortfolioTransaction, StockAsset } from '../types/portfolio';

const MIXED_ASSETS: StockAsset[] = [
  {
    symbol: '2222.SR',
    name: 'أرامكو السعودية',
    sector: 'الطاقة',
    market: 'TADAWUL',
    currency: 'SAR',
    currentPrice: 28,
    changePercent: 0.4,
    dividendYieldPercent: 6.4,
    zakatStatus: 'company_pays',
    zakatNote: 'شركة سعودية تدفع الزكاة لهيئة الزكاة والضريبة والجمارك.',
    purificationRatioPercent: 0,
    dividendMonths: [3, 6, 9, 12],
  },
  {
    symbol: '1120.SR',
    name: 'مصرف الراجحي',
    sector: 'المصارف',
    market: 'TADAWUL',
    currency: 'SAR',
    currentPrice: 90,
    changePercent: 0.5,
    dividendYieldPercent: 3.0,
    zakatStatus: 'company_pays',
    zakatNote: 'مصرف سعودي يدفع الزكاة سنوياً للهيئة.',
    purificationRatioPercent: 0,
    dividendMonths: [4, 10],
  },
  {
    symbol: 'AAPL',
    name: 'أبل (Apple)',
    sector: 'التقنية',
    market: 'US',
    currency: 'USD',
    currentPrice: 200, // 750 SAR per share
    changePercent: 0.2,
    dividendYieldPercent: 0.5,
    zakatStatus: 'investor_pays',
    zakatNote: 'شركة أمريكية لا تدفع الزكاة الشرعية ويجب على المستثمر حساب زكاتها.',
    purificationRatioPercent: 2.0,
    dividendMonths: [2, 5, 8, 11],
  },
];

const MIXED_TXS: PortfolioTransaction[] = [
  {
    id: 't1',
    date: '2025-01-01',
    type: 'buy',
    symbol: '2222.SR',
    shares: 1000,
    pricePerShare: 28,
    totalAmountSar: 28000,
    fundingSource: 'capital',
    capitalFundedAmountSar: 28000,
    profitFundedAmountSar: 0,
  },
  {
    id: 't2',
    date: '2025-02-01',
    type: 'buy',
    symbol: '1120.SR',
    shares: 100,
    pricePerShare: 90,
    totalAmountSar: 9000,
    fundingSource: 'capital',
    capitalFundedAmountSar: 9000,
    profitFundedAmountSar: 0,
  },
  {
    id: 't3',
    date: '2025-03-01',
    type: 'buy',
    symbol: 'AAPL',
    shares: 10,
    pricePerShare: 200,
    totalAmountSar: 7500,
    fundingSource: 'capital',
    capitalFundedAmountSar: 7500,
    profitFundedAmountSar: 0,
  },
];

test('Zakat calculator excludes company-paid Zakat stocks when excludeCompanyPaidZakat is true', () => {
  const summary = calculatePortfolioSummary(MIXED_ASSETS, MIXED_TXS);
  const report = calculatePortfolioZakat(summary, {
    excludeCompanyPaidZakat: true,
    zakatBasis: 'zakatable_pool_25',
  });

  assert.equal(report.companyPaidCount, 2);
  assert.equal(report.investorPaidCount, 1);
  assert.equal(report.excludedMarketValueSar, 37000); // 28000 + 9000

  const aramco = report.items.find((i) => i.symbol === '2222.SR')!;
  assert.equal(aramco.isExcludedBySetting, true);
  assert.equal(aramco.zakatDueSar, 0);

  const aapl = report.items.find((i) => i.symbol === 'AAPL')!;
  assert.equal(aapl.isExcludedBySetting, false);
  // 7500 * 0.25 = 1875 zakatable base -> * 0.025 = 46.88 SAR
  assert.equal(aapl.zakatableBaseSar, 1875);
  assert.equal(aapl.zakatDueSar, 46.88);
  assert.equal(report.totalZakatDueSar, 46.88);
  // Purification: 7500 * 0.5% = 37.5 SAR dividend -> 2% purification = 0.75 SAR
  assert.equal(aapl.purificationDueSar, 0.75);
  assert.equal(report.totalPurificationDueSar, 0.75);
});

test('Zakat calculator includes all stocks when excludeCompanyPaidZakat is false', () => {
  const summary = calculatePortfolioSummary(MIXED_ASSETS, MIXED_TXS);
  const report = calculatePortfolioZakat(summary, {
    excludeCompanyPaidZakat: false,
    zakatBasis: 'full_market_value',
  });

  assert.equal(report.excludedMarketValueSar, 0);
  // Total market value = 28000 + 9000 + 7500 = 44500 * 2.5% = 1112.50
  assert.equal(report.totalZakatDueSar, 1112.5);
});

test('Dividend calendar distributes expected payouts across 12 months accurately', () => {
  const summary = calculatePortfolioSummary(MIXED_ASSETS, MIXED_TXS);
  const cal = buildDividendCalendar(summary, new Date('2026-03-05'));

  assert.equal(cal.months.length, 12);
  // March (month 3) has Aramco quarterly payout: (28000 * 6.4%) / 4 = 448 SAR
  const march = cal.months[2];
  assert.equal(march.monthIndex, 3);
  assert.equal(march.isCurrentMonth, true);
  assert.equal(march.totalEstimatedSar, 448);

  // April (month 4) has Al Rajhi semi-annual payout: (9000 * 3.0%) / 2 = 135 SAR
  const april = cal.months[3];
  assert.equal(april.totalEstimatedSar, 135);

  assert.equal(cal.nextPayoutMonth?.monthIndex, 3);
  assert.ok(cal.annualTotalSar > 2000);
});

test('Concentration analysis flags single stock > 25% and sector > 40%', () => {
  const summary = calculatePortfolioSummary(MIXED_ASSETS, MIXED_TXS);
  const report = analyzeConcentration(summary);

  // Aramco is 28000 / 44500 = 62.92% -> both stock & sector warning!
  assert.equal(report.sectors[0].sector, 'الطاقة');
  assert.equal(report.sectors[0].isConcentrated, true);
  assert.ok(report.alerts.some((a) => a.id === 'stock-2222.SR'));
  assert.ok(report.alerts.some((a) => a.id === 'sector-الطاقة'));
});

test('Smart profit rebalancing allocates budget to underweight stocks without selling', () => {
  const summary = calculatePortfolioSummary(MIXED_ASSETS, MIXED_TXS);
  const plan = computeProfitRebalancePlan(summary, 3000, 'balanced_weight');

  assert.equal(plan.budgetSar, 3000);
  assert.ok(plan.recommendations.length > 0);
  assert.ok(plan.totalAllocatedSar <= 3000);
  assert.ok(plan.totalNewFreeShares > 0);
  // AAPL (16.85%) and Al Rajhi (20.22%) are below equal weight (33.3%), so they rank above Aramco (62.9%)
  const topSymbol = plan.recommendations[0].holding.asset.symbol;
  assert.notEqual(topSymbol, '2222.SR');
});

test('Bonus shares add 0-cost free shares without draining available profit cash pool', () => {
  const txsWithBonus: PortfolioTransaction[] = [
    ...MIXED_TXS,
    {
      id: 'div-1',
      date: '2025-04-01',
      type: 'dividend',
      symbol: '2222.SR',
      totalAmountSar: 1000,
    },
    {
      id: 'bonus-1',
      date: '2025-05-01',
      type: 'bonus',
      symbol: '1120.SR',
      shares: 25,
      pricePerShare: 0,
      totalAmountSar: 0,
      note: 'أسهم منحة 1 لكل 4 أسهم',
    },
  ];
  const summary = calculatePortfolioSummary(MIXED_ASSETS, txsWithBonus);
  const rajhi = summary.holdings.find((h) => h.asset.symbol === '1120.SR')!;

  assert.equal(rajhi.capitalShares, 100);
  assert.equal(rajhi.profitFundedShares, 25);
  assert.equal(rajhi.totalShares, 125);
  // Out-of-pocket cost remains strictly 9000 SAR -> effective cost drops from 90 to 72 SAR/share
  assert.equal(rajhi.outOfPocketCostSar, 9000);
  assert.equal(rajhi.effectiveCostPerShareSar, 72);
  // Profit cash pool from Aramco dividend stays 1000 SAR untouched!
  assert.equal(summary.availableProfitPoolSar, 1000);
});

test('Stock split multiplies both capital and free shares while preserving out-of-pocket cost', () => {
  const txsWithSplit: PortfolioTransaction[] = [
    {
      id: 'b1',
      date: '2025-01-01',
      type: 'buy',
      symbol: '1120.SR',
      shares: 10,
      pricePerShare: 90,
      totalAmountSar: 900,
      fundingSource: 'capital',
      capitalFundedAmountSar: 900,
      profitFundedAmountSar: 0,
    },
    {
      id: 'bn1',
      date: '2025-02-01',
      type: 'bonus',
      symbol: '1120.SR',
      shares: 2,
      pricePerShare: 0,
      totalAmountSar: 0,
    },
    {
      id: 'sp1',
      date: '2025-03-01',
      type: 'split',
      symbol: '1120.SR',
      splitFactor: 10,
      totalAmountSar: 0,
      note: 'تجزئة السهم 10:1',
    },
  ];
  const splitAsset: StockAsset[] = [
    { ...MIXED_ASSETS[1], currentPrice: 9 },
  ];
  const summary = calculatePortfolioSummary(splitAsset, txsWithSplit);
  const rajhi = summary.holdings[0];

  assert.equal(rajhi.capitalShares, 100);
  assert.equal(rajhi.profitFundedShares, 20);
  assert.equal(rajhi.totalShares, 120);
  assert.equal(rajhi.outOfPocketCostSar, 900);
  assert.equal(rajhi.effectiveCostPerShareSar, 7.5);
  assert.equal(rajhi.marketValueSar, 1080);
});

test('Financial freedom progress calculates goal coverage, payback %, and ETA years accurately', () => {
  const txs: PortfolioTransaction[] = [
    ...MIXED_TXS,
    {
      id: 'div-aramco',
      date: '2025-06-01',
      type: 'dividend',
      symbol: '2222.SR',
      totalAmountSar: 2800,
    },
  ];
  const summary = calculatePortfolioSummary(MIXED_ASSETS, txs);
  const freedom = calculateFreedomProgress(summary, 1000, 500);

  assert.equal(freedom.monthlyGoalSar, 1000);
  assert.ok(freedom.currentMonthlyDividendSar > 150);
  assert.ok(freedom.progressPercent > 15 && freedom.progressPercent < 100);
  assert.ok(freedom.estimatedYearsToGoal !== null && freedom.estimatedYearsToGoal > 0);

  const aramcoPayback = freedom.holdingsPayback.find((h) => h.symbol === '2222.SR')!;
  // 2800 dividends / 28000 out-of-pocket = 10% payback
  assert.equal(aramcoPayback.dividendsReceivedSar, 2800);
  assert.equal(aramcoPayback.paybackPercent, 10);
});

