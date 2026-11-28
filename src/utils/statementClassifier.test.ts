import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SAMPLE_BROKERAGE_CSV,
  classifyStatementEvents,
  tryParseStructuredCsv,
  type RawStatementEvent,
} from './statementClassifier';

test('chronological classifier reproduces user 100+50=150 scenario automatically from statement events', () => {
  const events: RawStatementEvent[] = [
    { date: '2026-01-01', type: 'deposit', totalAmountSar: 100 },
    {
      date: '2026-01-02',
      type: 'buy',
      symbol: '2222.SR',
      name: 'أرامكو السعودية',
      shares: 100,
      pricePerShare: 1,
      totalAmountSar: 100,
    },
    {
      date: '2026-03-01',
      type: 'dividend',
      symbol: '2222.SR',
      name: 'أرامكو السعودية',
      totalAmountSar: 50,
    },
    {
      date: '2026-03-05',
      type: 'buy',
      symbol: '1120.SR',
      name: 'مصرف الراجحي',
      shares: 50,
      pricePerShare: 1,
      totalAmountSar: 50,
    },
  ];

  const result = classifyStatementEvents(events);
  const buys = result.items.filter((i) => i.portfolioType === 'buy');
  assert.equal(buys.length, 2);

  // First buy: from own capital
  assert.equal(buys[0].fundingSource, 'capital');
  assert.equal(buys[0].capitalFundedAmountSar, 100);
  assert.equal(buys[0].profitFundedAmountSar, 0);

  // Second buy: 100% free from dividends
  assert.equal(buys[1].fundingSource, 'profits');
  assert.equal(buys[1].capitalFundedAmountSar, 0);
  assert.equal(buys[1].profitFundedAmountSar, 50);
  assert.equal(buys[1].profitFundedShares, 50);

  assert.equal(result.summary.buyFromCapitalTotalSar, 100);
  assert.equal(result.summary.buyFromProfitsTotalSar, 50);
  assert.equal(result.summary.endingProfitPoolSar, 0);
});

test('chronological classifier detects mixed funding when buy exceeds available profit pool', () => {
  const events: RawStatementEvent[] = [
    { date: '2025-01-01', type: 'buy', symbol: '2222.SR', shares: 100, pricePerShare: 50, totalAmountSar: 5000 },
    { date: '2025-06-01', type: 'dividend', symbol: '2222.SR', totalAmountSar: 600 },
    { date: '2025-06-05', type: 'buy', symbol: '7010.SR', shares: 25, pricePerShare: 40, totalAmountSar: 1000 },
  ];

  const result = classifyStatementEvents(events);
  const secondBuy = result.items.filter((i) => i.portfolioType === 'buy')[1];

  assert.equal(secondBuy.fundingSource, 'mixed');
  assert.equal(secondBuy.profitFundedAmountSar, 600);
  assert.equal(secondBuy.capitalFundedAmountSar, 400);
  assert.equal(secondBuy.profitFundedShares, 15);
  assert.equal(secondBuy.capitalShares, 10);
  assert.equal(result.summary.endingProfitPoolSar, 0);
});

test('realized gain from selling a stock enters profit pool and funds subsequent free shares', () => {
  const events: RawStatementEvent[] = [
    { date: '2025-01-01', type: 'buy', symbol: '1120.SR', shares: 100, pricePerShare: 10, totalAmountSar: 1000 },
    { date: '2025-05-01', type: 'sell', symbol: '1120.SR', shares: 100, pricePerShare: 15, totalAmountSar: 1500 },
    { date: '2025-05-02', type: 'buy', symbol: '1150.SR', shares: 50, pricePerShare: 10, totalAmountSar: 500 },
  ];

  const result = classifyStatementEvents(events);
  const sellItem = result.items.find((i) => i.portfolioType === 'sell');
  const secondBuy = result.items.filter((i) => i.portfolioType === 'buy')[1];

  assert.equal(sellItem?.realizedGainSar, 500);
  assert.equal(secondBuy.fundingSource, 'profits');
  assert.equal(secondBuy.capitalFundedAmountSar, 0);
  assert.equal(secondBuy.profitFundedAmountSar, 500);
});

test('structured Arabic brokerage CSV parses and classifies free, capital, and mixed buys accurately', () => {
  const parsed = tryParseStructuredCsv(SAMPLE_BROKERAGE_CSV);
  assert.ok(parsed);
  assert.equal(parsed.length, 8);

  const classified = classifyStatementEvents(parsed);
  // 2 initial capital buys (Aramco 14000, Rajhi 10800), 1 fully free buy (Alinma 1740 from 1800 dividends -> 60 left),
  // then 1200 dividend (pool = 1260), then stc buy 2000 -> mixed (1260 profits + 740 capital)!
  assert.equal(classified.summary.capitalBuyCount, 2);
  assert.equal(classified.summary.freeBuyCount, 1);
  assert.equal(classified.summary.mixedBuyCount, 1);
  assert.equal(classified.summary.buyFromProfitsTotalSar, 3000);
  assert.equal(classified.summary.buyFromCapitalTotalSar, 25540);
  assert.equal(classified.summary.endingProfitPoolSar, 0);
});
