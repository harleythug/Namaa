import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyDeleteScope, removeStockFromPortfolio } from './portfolioDeletion';
import { DEFAULT_ZAKAT_SETTINGS, type WatchlistItem } from '../types/portfolio';
import type { PortfolioState } from '../data/seedPortfolio';

const samplePortfolio: PortfolioState = {
  assets: [
    {
      symbol: '2222.SR',
      name: 'أرامكو السعودية',
      sector: 'الطاقة',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 28,
      changePercent: 0.5,
      dividendYieldPercent: 6.5,
    },
    {
      symbol: '1120.SR',
      name: 'مصرف الراجحي',
      sector: 'المصارف',
      market: 'TADAWUL',
      currency: 'SAR',
      currentPrice: 92,
      changePercent: 1.1,
      dividendYieldPercent: 3.1,
    },
  ],
  transactions: [
    {
      id: 'tx-1',
      date: '2025-01-01',
      type: 'buy',
      symbol: '2222.SR',
      shares: 100,
      pricePerShare: 28,
      totalAmountSar: 2800,
      fundingSource: 'capital',
      capitalFundedAmountSar: 2800,
      profitFundedAmountSar: 0,
    },
    {
      id: 'tx-2',
      date: '2025-02-01',
      type: 'dividend',
      symbol: '2222.sr',
      totalAmountSar: 150,
    },
    {
      id: 'tx-3',
      date: '2025-03-01',
      type: 'buy',
      symbol: '1120.SR',
      shares: 50,
      pricePerShare: 90,
      totalAmountSar: 4500,
      fundingSource: 'capital',
      capitalFundedAmountSar: 4500,
      profitFundedAmountSar: 0,
    },
  ],
};

const sampleWatchlist: WatchlistItem[] = [
  {
    symbol: '2010.SR',
    name: 'سابك',
    sector: 'المواد الأساسية',
    market: 'TADAWUL',
    currency: 'SAR',
    currentPrice: 64.5,
    targetPrice: 62,
    dividendYieldPercent: 4.8,
    addedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('portfolioDeletion helpers', () => {
  it('removes a stock and all its matching transactions case-insensitively', () => {
    const next = removeStockFromPortfolio(samplePortfolio, '2222.sr');
    assert.equal(next.assets.length, 1);
    assert.equal(next.assets[0].symbol, '1120.SR');
    assert.equal(next.transactions.length, 1);
    assert.equal(next.transactions[0].id, 'tx-3');
  });

  it('clears only portfolio assets and transactions for portfolio scope', () => {
    const next = applyDeleteScope(
      {
        portfolio: samplePortfolio,
        watchlist: sampleWatchlist,
        zakatSettings: { excludeCompanyPaidZakat: false, zakatBasis: 'full_market_value' },
        monthlyDividendGoalSar: 7500,
      },
      'portfolio'
    );
    assert.equal(next.portfolio.assets.length, 0);
    assert.equal(next.portfolio.transactions.length, 0);
    assert.equal(next.watchlist.length, 1);
    assert.equal(next.monthlyDividendGoalSar, 7500);
    assert.equal(next.zakatSettings.excludeCompanyPaidZakat, false);
  });

  it('clears only watchlist items for watchlist scope', () => {
    const next = applyDeleteScope(
      {
        portfolio: samplePortfolio,
        watchlist: sampleWatchlist,
        zakatSettings: DEFAULT_ZAKAT_SETTINGS,
        monthlyDividendGoalSar: 5000,
      },
      'watchlist'
    );
    assert.equal(next.watchlist.length, 0);
    assert.equal(next.portfolio.assets.length, 2);
    assert.equal(next.portfolio.transactions.length, 3);
  });

  it('resets portfolio, watchlist, zakat settings, and monthly goal for all scope', () => {
    const next = applyDeleteScope(
      {
        portfolio: samplePortfolio,
        watchlist: sampleWatchlist,
        zakatSettings: { excludeCompanyPaidZakat: false, zakatBasis: 'full_market_value' },
        monthlyDividendGoalSar: 9000,
      },
      'all'
    );
    assert.equal(next.portfolio.assets.length, 0);
    assert.equal(next.portfolio.transactions.length, 0);
    assert.equal(next.watchlist.length, 0);
    assert.deepEqual(next.zakatSettings, DEFAULT_ZAKAT_SETTINGS);
    assert.equal(next.monthlyDividendGoalSar, 3000);
  });
});
