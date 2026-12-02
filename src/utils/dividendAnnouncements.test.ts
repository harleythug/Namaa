import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  DividendAnnouncement,
  FetchedDividendAnnouncement,
  PortfolioTransaction,
  StockAsset,
} from '../types/portfolio';
import { calculatePortfolioSummary } from './portfolioMath';
import {
  ANNOUNCED_DIVIDEND_PREFIX,
  buildAutoDividendTxId,
  calculateAnnouncementPayoutSar,
  calculateEligibleSharesAsOf,
  decodeAnnouncementFromTxDoc,
  encodeAnnouncementAsTxRecord,
  mergeLiveFetchedAnnouncements,
  parseArabicNumber,
  reconcileDueDividendAnnouncements,
} from './dividendAnnouncements';

const SAMPLE_ASSETS: StockAsset[] = [
  {
    symbol: '2222',
    name: 'أرامكو السعودية',
    sector: 'الطاقة',
    market: 'TADAWUL',
    currency: 'SAR',
    currentPrice: 28,
    changePercent: 0.4,
    dividendYieldPercent: 5.5,
  },
  {
    symbol: 'AAPL',
    name: 'أبل',
    sector: 'التقنية',
    market: 'US',
    currency: 'USD',
    currentPrice: 220,
    changePercent: 0.5,
    dividendYieldPercent: 0.5,
  },
];

const SAMPLE_TXS: PortfolioTransaction[] = [
  {
    id: 'tx-buy-1',
    date: '2026-01-10',
    type: 'buy',
    symbol: '2222',
    shares: 1000,
    pricePerShare: 28,
    totalAmountSar: 28000,
    fundingSource: 'capital',
    capitalFundedAmountSar: 28000,
    profitFundedAmountSar: 0,
  },
  {
    id: 'tx-buy-2',
    date: '2026-06-15',
    type: 'buy',
    symbol: '2222',
    shares: 200,
    pricePerShare: 27,
    totalAmountSar: 5400,
    fundingSource: 'capital',
    capitalFundedAmountSar: 5400,
    profitFundedAmountSar: 0,
  },
  {
    id: 'tx-us-1',
    date: '2026-02-01',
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

describe('dividendAnnouncements calculation and eligibility-date auto-credit', () => {
  it('calculates eligible shares accurately as of the eligibility date (excluding buys after eligibility)', () => {
    assert.equal(calculateEligibleSharesAsOf(SAMPLE_TXS, '2222', '2026-05-01'), 1000);
    assert.equal(calculateEligibleSharesAsOf(SAMPLE_TXS, '2222', '2026-06-15'), 1200);
    assert.equal(calculateEligibleSharesAsOf(SAMPLE_TXS, '2222.SR', '2026-12-01'), 1200);
  });

  it('calculates payout in SAR for both SAR and USD stocks', () => {
    const sarPayout = calculateAnnouncementPayoutSar(
      {
        symbol: '2222',
        dividendPerShare: 0.35,
        currency: 'SAR',
        eligibilityDate: '2026-12-10',
      },
      SAMPLE_TXS,
      SAMPLE_ASSETS
    );
    assert.equal(sarPayout.eligibleShares, 1200);
    assert.equal(sarPayout.payoutSar, 420);

    const usdPayout = calculateAnnouncementPayoutSar(
      {
        symbol: 'AAPL',
        dividendPerShare: 0.25,
        currency: 'USD',
        eligibilityDate: '2026-12-10',
      },
      SAMPLE_TXS,
      SAMPLE_ASSETS
    );
    assert.equal(usdPayout.eligibleShares, 10);
    // 10 * 0.25 USD * 3.75 SAR/USD = 9.375 -> 9.38 SAR
    assert.equal(usdPayout.payoutSar, 9.38);
  });

  it('keeps future announcements pending before eligibility date and auto-credits on exact eligibility date', () => {
    const pending: DividendAnnouncement[] = [
      {
        id: 'ann-2222-dec',
        symbol: '2222',
        dividendPerShare: 0.5,
        currency: 'SAR',
        eligibilityDate: '2026-12-15',
        createdAt: '2026-12-01T10:00:00.000Z',
      },
    ];

    // Before eligibility date -> stays pending, nothing credited yet
    const before = reconcileDueDividendAnnouncements({
      announcements: pending,
      transactions: SAMPLE_TXS,
      assets: SAMPLE_ASSETS,
      todayIso: '2026-12-14',
    });
    assert.equal(before.changed, false);
    assert.equal(before.addedTransactions.length, 0);
    assert.equal(before.remainingAnnouncements.length, 1);

    // On exact eligibility date -> auto-credits 1200 * 0.5 = 600 SAR!
    const onDay = reconcileDueDividendAnnouncements({
      announcements: pending,
      transactions: SAMPLE_TXS,
      assets: SAMPLE_ASSETS,
      todayIso: '2026-12-15',
    });
    assert.equal(onDay.changed, true);
    assert.equal(onDay.remainingAnnouncements.length, 0);
    assert.equal(onDay.addedTransactions.length, 1);
    assert.equal(onDay.addedTransactions[0].type, 'dividend');
    assert.equal(onDay.addedTransactions[0].totalAmountSar, 600);
    assert.equal(onDay.addedTransactions[0].date, '2026-12-15');
    assert.equal(
      onDay.addedTransactions[0].id,
      buildAutoDividendTxId('2222', '2026-12-15', 0.5)
    );

    // Idempotency check: re-running with the same announcement + already-added tx NEVER double-credits
    const rerun = reconcileDueDividendAnnouncements({
      announcements: pending,
      transactions: [...SAMPLE_TXS, ...onDay.addedTransactions],
      assets: SAMPLE_ASSETS,
      todayIso: '2026-12-15',
    });
    assert.equal(rerun.addedTransactions.length, 0);
    assert.equal(rerun.remainingAnnouncements.length, 0);
  });

  it('deducts from availableProfitPoolSar on free-share buy AND on profit withdrawal without altering out-of-pocket cost', () => {
    const txs: PortfolioTransaction[] = [
      {
        id: 'buy-cap',
        date: '2026-01-01',
        type: 'buy',
        symbol: '2222',
        shares: 1000,
        pricePerShare: 28,
        totalAmountSar: 28000,
        fundingSource: 'capital',
        capitalFundedAmountSar: 28000,
        profitFundedAmountSar: 0,
      },
      {
        id: 'div-auto-1',
        date: '2026-06-01',
        type: 'dividend',
        symbol: '2222',
        totalAmountSar: 1000,
      },
      {
        id: 'buy-free-1',
        date: '2026-06-02',
        type: 'buy',
        symbol: '2222',
        shares: 10,
        pricePerShare: 28,
        totalAmountSar: 280,
        fundingSource: 'profits',
        capitalFundedAmountSar: 0,
        profitFundedAmountSar: 280,
      },
      {
        id: 'withdraw-1',
        date: '2026-06-03',
        type: 'withdrawal',
        symbol: 'PROFIT-WITHDRAWAL',
        totalAmountSar: 300,
        note: 'سحب أرباح نقدية',
      },
    ];

    const summary = calculatePortfolioSummary(SAMPLE_ASSETS, txs);
    assert.equal(summary.totalOutOfPocketCostSar, 28000);
    assert.equal(summary.totalDividendsReceivedSar, 1000);
    assert.equal(summary.totalProfitsReinvestedSar, 280);
    assert.equal(summary.totalProfitsWithdrawnSar, 300);
    // 1000 received - 280 free shares buy - 300 withdrawn = 420 remaining
    assert.equal(summary.availableProfitPoolSar, 420);
    // Market value: 1010 shares * 28 = 28280. Net gain = 28280 + 420 + 300 - 28000 = 1000!
    assert.equal(summary.netGainSar, 1000);
  });

  it('round-trips pending announcements through Firestore-rules-compatible transaction payloads', () => {
    const ann: DividendAnnouncement = {
      id: 'ann_2222_20261220_ab12',
      symbol: '2222',
      dividendPerShare: 0.48,
      currency: 'SAR',
      eligibilityDate: '2026-12-20',
      paymentDate: '2026-12-30',
      note: 'توزيع الربع الرابع',
      createdAt: '2026-12-02T09:00:00.000Z',
    };

    const encoded = encodeAnnouncementAsTxRecord(ann, SAMPLE_TXS, SAMPLE_ASSETS);
    assert.equal(encoded.type, 'dividend');
    assert.equal(encoded.symbol, `${ANNOUNCED_DIVIDEND_PREFIX}2222`);
    assert.equal(encoded.date, '2026-12-20');
    assert.equal(encoded.pricePerShare, 0.48);

    const decoded = decodeAnnouncementFromTxDoc(encoded.id, encoded as unknown as Record<string, unknown>);
    assert.ok(decoded);
    assert.equal(decoded.id, ann.id);
    assert.equal(decoded.symbol, '2222');
    assert.equal(decoded.dividendPerShare, 0.48);
    assert.equal(decoded.currency, 'SAR');
    assert.equal(decoded.eligibilityDate, '2026-12-20');
    assert.equal(decoded.paymentDate, '2026-12-30');
    assert.equal(decoded.note, 'توزيع الربع الرابع');
  });

  it('parses Arabic-Indic digits and decimal separators reliably', () => {
    assert.equal(parseArabicNumber('٠.٣٥'), 0.35);
    assert.equal(parseArabicNumber('١٫٢٥'), 1.25);
    assert.equal(parseArabicNumber('0,48'), 0.48);
    assert.equal(parseArabicNumber('  250.5 '), 250.5);
  });

  it('merges live fetched upcoming & recent dividends cleanly while skipping already-recorded and dismissed items', () => {
    const fetched: FetchedDividendAnnouncement[] = [
      {
        symbol: '2222',
        companyName: 'أرامكو السعودية',
        dividendPerShare: 0.34,
        currency: 'SAR',
        eligibilityDate: '2026-12-18',
        status: 'upcoming',
      },
      {
        symbol: '2222',
        companyName: 'أرامكو السعودية',
        dividendPerShare: 0.3393,
        currency: 'SAR',
        eligibilityDate: '2026-11-17',
        status: 'recent',
      },
      {
        symbol: 'AAPL',
        companyName: 'أبل',
        dividendPerShare: 0.27,
        currency: 'USD',
        eligibilityDate: '2026-11-12',
        status: 'recent',
      },
    ];

    // AAPL already has a manual dividend recorded on 2026-11-15 (within 25 days) -> should be skipped!
    const txsWithAaplDiv: PortfolioTransaction[] = [
      ...SAMPLE_TXS,
      {
        id: 'manual-aapl-div',
        date: '2026-11-15',
        type: 'dividend',
        symbol: 'AAPL',
        totalAmountSar: 10.13,
      },
    ];

    const res = mergeLiveFetchedAnnouncements({
      fetched,
      existingAnnouncements: [],
      transactions: txsWithAaplDiv,
      assets: SAMPLE_ASSETS,
      dismissedKeys: new Set(),
      todayIso: '2026-12-02',
    });

    assert.equal(res.newUpcomingToTrack.length, 1);
    assert.equal(res.newUpcomingToTrack[0].symbol, '2222');
    assert.equal(res.newUpcomingToTrack[0].eligibilityDate, '2026-12-18');

    // Aramco 2026-11-17 is recent & unrecorded; AAPL was skipped due to nearby manual dividend
    assert.equal(res.unrecordedRecentDividends.length, 1);
    assert.equal(res.unrecordedRecentDividends[0].symbol, '2222');
    assert.equal(res.unrecordedRecentDividends[0].eligibilityDate, '2026-11-17');

    // Dismissing 2222|2026-12-18 prevents re-tracking it on subsequent scans
    const resAfterDismiss = mergeLiveFetchedAnnouncements({
      fetched,
      existingAnnouncements: [],
      transactions: txsWithAaplDiv,
      assets: SAMPLE_ASSETS,
      dismissedKeys: new Set(['2222|2026-12-18']),
      todayIso: '2026-12-02',
    });
    assert.equal(resAfterDismiss.newUpcomingToTrack.length, 0);
  });
});
