import type {
  CurrencyCode,
  FundingSource,
  HoldingPosition,
  PortfolioSummary,
  PortfolioTransaction,
  StockAsset,
} from '../types/portfolio';

export const USD_TO_SAR = 3.75;

const ARABIC_INDIC_DIGITS: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function normalizeArabicDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_INDIC_DIGITS[ch] ?? ch);
}

/**
 * Strips the Yahoo ".SR" suffix from Saudi Tadawul symbols (e.g. "2222.SR" -> "2222")
 * while keeping international symbols like "AAPL" untouched.
 */
export function stripTadawulSuffix(symbol: string): string {
  return normalizeArabicDigits(String(symbol ?? ''))
    .trim()
    .toUpperCase()
    .replace(/\.SR$/i, '');
}

/**
 * Canonical lookup key so legacy "2222.SR" and clean "2222" map to the exact same holding.
 */
export function canonicalSymbolKey(symbol: string): string {
  return stripTadawulSuffix(symbol);
}

/**
 * Extracts the numeric company code from a stock symbol (e.g. "2222.SR" -> 2222, "1120" -> 1120).
 * Returns null for purely alphabetic tickers like "AAPL" or "SCHD".
 */
export function extractCompanyNumber(symbol: string): number | null {
  const normalized = normalizeArabicDigits(String(symbol ?? '')).trim().toUpperCase();
  const match = normalized.match(/^(\d+)(?:\.[A-Z]+)?$/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) ? num : null;
}

/**
 * Sorts portfolio symbols by company number ascending (e.g. 1120.SR < 1150.SR < 2010.SR < 2222.SR < 7010.SR).
 * Numeric company codes appear first in ascending numeric order, followed by alphabetic tickers A-Z.
 */
export function compareSymbolsByCompanyNumber(aSymbol: string, bSymbol: string): number {
  const numA = extractCompanyNumber(aSymbol);
  const numB = extractCompanyNumber(bSymbol);

  if (numA !== null && numB !== null) {
    if (numA !== numB) return numA - numB;
    return aSymbol.localeCompare(bSymbol, 'en', { numeric: true, sensitivity: 'base' });
  }
  if (numA !== null) return -1;
  if (numB !== null) return 1;

  return aSymbol.localeCompare(bSymbol, 'en', { numeric: true, sensitivity: 'base' });
}

/**
 * Returns the 4-digit company code once the user completes the 4th digit (Western or Arabic-Indic),
 * or null if the input is not an exact 4-digit company number.
 */
export function extractAutoLookupCode(input: string): string | null {
  const normalized = normalizeArabicDigits(String(input ?? '')).trim();
  if (/^\d{4}$/.test(normalized)) {
    return normalized;
  }
  return null;
}

export function toSar(amount: number, currency: CurrencyCode): number {
  if (!Number.isFinite(amount)) return 0;
  return currency === 'USD' ? amount * USD_TO_SAR : amount;
}

export interface BuySplitResult {
  totalAmountSar: number;
  capitalFundedAmountSar: number;
  profitFundedAmountSar: number;
  capitalShares: number;
  profitFundedShares: number;
}

/**
 * Splits a stock purchase into out-of-pocket capital vs profit-funded (free) shares.
 * Shares acquired from profits carry 0 SAR out-of-pocket cost while adding full market value.
 */
export function computeBuySplit(params: {
  shares: number;
  pricePerShare: number;
  currency: CurrencyCode;
  fundingSource: FundingSource;
  customProfitAmountSar?: number;
}): BuySplitResult {
  const safeShares = Math.max(0, params.shares);
  const safePrice = Math.max(0, params.pricePerShare);
  const totalAmountSar = round2(toSar(safeShares * safePrice, params.currency));

  if (totalAmountSar <= 0 || safeShares <= 0) {
    return {
      totalAmountSar: 0,
      capitalFundedAmountSar: 0,
      profitFundedAmountSar: 0,
      capitalShares: 0,
      profitFundedShares: 0,
    };
  }

  let profitFundedAmountSar = 0;
  let capitalFundedAmountSar = totalAmountSar;

  if (params.fundingSource === 'profits') {
    profitFundedAmountSar = totalAmountSar;
    capitalFundedAmountSar = 0;
  } else if (params.fundingSource === 'mixed') {
    const requestedProfit = Math.max(0, params.customProfitAmountSar ?? 0);
    profitFundedAmountSar = round2(Math.min(totalAmountSar, requestedProfit));
    capitalFundedAmountSar = round2(Math.max(0, totalAmountSar - profitFundedAmountSar));
  }

  const profitRatio = totalAmountSar > 0 ? profitFundedAmountSar / totalAmountSar : 0;
  const profitFundedShares = round4(safeShares * profitRatio);
  const capitalShares = round4(Math.max(0, safeShares - profitFundedShares));

  return {
    totalAmountSar,
    capitalFundedAmountSar,
    profitFundedAmountSar,
    capitalShares,
    profitFundedShares,
  };
}

interface HoldingAccumulator {
  totalShares: number;
  capitalShares: number;
  profitFundedShares: number;
  outOfPocketCostSar: number;
  profitReinvestedCostSar: number;
  dividendsReceivedSar: number;
}

/**
 * Computes complete long-term portfolio accounting with "Free Profit-Funded Shares" tracking:
 * - Out-of-pocket cost only increases when buying with investor's own capital.
 * - Buying shares using received dividends/profits adds 0 SAR to out-of-pocket cost,
 *   marks those shares as profit-funded (free), and adds their full market value to portfolio value.
 */
export function calculatePortfolioSummary(
  assets: StockAsset[],
  transactions: PortfolioTransaction[]
): PortfolioSummary {
  const assetMap = new Map<string, StockAsset>();
  for (const asset of assets) {
    const key = canonicalSymbolKey(asset.symbol);
    assetMap.set(key, asset);
  }

  const accumulators = new Map<string, HoldingAccumulator>();
  const getAcc = (symbol: string): HoldingAccumulator => {
    const key = canonicalSymbolKey(symbol);
    let acc = accumulators.get(key);
    if (!acc) {
      acc = {
        totalShares: 0,
        capitalShares: 0,
        profitFundedShares: 0,
        outOfPocketCostSar: 0,
        profitReinvestedCostSar: 0,
        dividendsReceivedSar: 0,
      };
      accumulators.set(key, acc);
    }
    return acc;
  };

  // Sort chronologically so sells reduce existing holdings accurately
  const orderedTx = [...transactions].sort((a, b) => a.date.localeCompare(b.date));

  let totalDividendsReceivedSar = 0;
  let totalCashDepositedSar = 0;
  let totalSaleProceedsSar = 0;
  let totalRealizedGainsSar = 0;
  let totalProfitsReinvestedSar = 0;
  let totalProfitsWithdrawnSar = 0;

  for (const tx of orderedTx) {
    if (tx.type === 'withdrawal') {
      const amount = Math.max(0, tx.totalAmountSar);
      totalProfitsWithdrawnSar = round2(totalProfitsWithdrawnSar + amount);
      continue;
    }

    if (tx.type === 'deposit') {
      const amount = Math.max(0, tx.totalAmountSar);
      totalCashDepositedSar = round2(totalCashDepositedSar + amount);
      continue;
    }

    const key = canonicalSymbolKey(tx.symbol);
    const acc = getAcc(key);

    if (tx.type === 'dividend') {
      const amount = Math.max(0, tx.totalAmountSar);
      acc.dividendsReceivedSar = round2(acc.dividendsReceivedSar + amount);
      totalDividendsReceivedSar = round2(totalDividendsReceivedSar + amount);
      continue;
    }

    if (tx.type === 'buy') {
      const shares = Math.max(0, tx.shares ?? 0);
      const totalSar = Math.max(0, tx.totalAmountSar);
      if (shares <= 0) continue;

      let profitAmount = 0;
      let capitalAmount = totalSar;

      if (tx.fundingSource === 'profits') {
        profitAmount = tx.profitFundedAmountSar ?? totalSar;
        capitalAmount = 0;
      } else if (tx.fundingSource === 'mixed') {
        profitAmount = Math.min(totalSar, Math.max(0, tx.profitFundedAmountSar ?? 0));
        capitalAmount =
          tx.capitalFundedAmountSar !== undefined
            ? Math.max(0, tx.capitalFundedAmountSar)
            : Math.max(0, totalSar - profitAmount);
      } else {
        capitalAmount = tx.capitalFundedAmountSar ?? totalSar;
        profitAmount = 0;
      }

      const profitRatio = totalSar > 0 ? Math.min(1, profitAmount / totalSar) : 0;
      const addedProfitShares = shares * profitRatio;
      const addedCapitalShares = Math.max(0, shares - addedProfitShares);

      acc.totalShares = round4(acc.totalShares + shares);
      acc.capitalShares = round4(acc.capitalShares + addedCapitalShares);
      acc.profitFundedShares = round4(acc.profitFundedShares + addedProfitShares);
      acc.outOfPocketCostSar = round2(acc.outOfPocketCostSar + capitalAmount);
      acc.profitReinvestedCostSar = round2(acc.profitReinvestedCostSar + profitAmount);

      totalProfitsReinvestedSar = round2(totalProfitsReinvestedSar + profitAmount);
      continue;
    }

    if (tx.type === 'sell') {
      const sharesToSell = Math.max(0, tx.shares ?? 0);
      if (sharesToSell <= 0 || acc.totalShares <= 0) continue;

      const actualSold = Math.min(sharesToSell, acc.totalShares);
      const sellFraction = actualSold / acc.totalShares;

      const costBasisReduced = round2(acc.outOfPocketCostSar * sellFraction);
      const profitBasisReduced = round2(acc.profitReinvestedCostSar * sellFraction);
      const proceedsSar = Math.max(0, tx.totalAmountSar);
      const realizedGain = Math.max(0, round2(proceedsSar - costBasisReduced));

      acc.totalShares = round4(Math.max(0, acc.totalShares - actualSold));
      acc.capitalShares = round4(Math.max(0, acc.capitalShares * (1 - sellFraction)));
      acc.profitFundedShares = round4(Math.max(0, acc.profitFundedShares * (1 - sellFraction)));
      acc.outOfPocketCostSar = round2(Math.max(0, acc.outOfPocketCostSar - costBasisReduced));
      acc.profitReinvestedCostSar = round2(
        Math.max(0, acc.profitReinvestedCostSar - profitBasisReduced)
      );

      totalSaleProceedsSar = round2(totalSaleProceedsSar + proceedsSar);
      totalRealizedGainsSar = round2(totalRealizedGainsSar + realizedGain);
      continue;
    }

    if (tx.type === 'bonus') {
      const bonusShares = Math.max(0, tx.shares ?? 0);
      if (bonusShares <= 0) continue;
      // Bonus shares granted by the company cost 0 SAR out-of-pocket and do NOT drain the cash profit pool!
      acc.totalShares = round4(acc.totalShares + bonusShares);
      acc.profitFundedShares = round4(acc.profitFundedShares + bonusShares);
      continue;
    }

    if (tx.type === 'split') {
      const factor = tx.splitFactor ?? 0;
      if (!Number.isFinite(factor) || factor <= 0 || acc.totalShares <= 0) continue;
      // Stock split multiplies share counts while keeping out-of-pocket cost identical
      acc.totalShares = round4(acc.totalShares * factor);
      acc.capitalShares = round4(acc.capitalShares * factor);
      acc.profitFundedShares = round4(acc.profitFundedShares * factor);
      continue;
    }
  }

  // Build holding positions for all assets with > 0 shares
  const rawHoldings: HoldingPosition[] = [];
  let totalMarketValueSar = 0;
  let totalOutOfPocketCostSar = 0;
  let totalFreeSharesMarketValueSar = 0;
  let totalCapitalSharesMarketValueSar = 0;
  let totalSharesCount = 0;
  let totalCapitalSharesCount = 0;
  let totalProfitFundedSharesCount = 0;
  let estimatedAnnualDividendSar = 0;

  for (const [key, acc] of accumulators.entries()) {
    if (acc.totalShares <= 0.00001) continue;
    const isSaudiCode = /^\d{4}$/.test(key);
    const asset: StockAsset = assetMap.get(key) ?? {
      symbol: key,
      name: key,
      sector: 'أخرى',
      market: isSaudiCode ? 'TADAWUL' : 'US',
      currency: isSaudiCode ? 'SAR' : 'USD',
      currentPrice: 0,
      changePercent: 0,
      dividendYieldPercent: 0,
    };

    const marketPriceSar = toSar(asset.currentPrice, asset.currency);
    const marketValueSar = round2(acc.totalShares * marketPriceSar);
    const capitalSharesMarketValueSar = round2(acc.capitalShares * marketPriceSar);
    const freeSharesMarketValueSar = round2(acc.profitFundedShares * marketPriceSar);
    const effectiveCostPerShareSar =
      acc.totalShares > 0 ? round2(acc.outOfPocketCostSar / acc.totalShares) : 0;
    const unrealizedGainVsOutOfPocketSar = round2(marketValueSar - acc.outOfPocketCostSar);
    const returnOnOutOfPocketPercent =
      acc.outOfPocketCostSar > 0
        ? round2((unrealizedGainVsOutOfPocketSar / acc.outOfPocketCostSar) * 100)
        : null;
    const freeShareRatioPercent =
      acc.totalShares > 0 ? round2((acc.profitFundedShares / acc.totalShares) * 100) : 0;

    totalMarketValueSar = round2(totalMarketValueSar + marketValueSar);
    totalOutOfPocketCostSar = round2(totalOutOfPocketCostSar + acc.outOfPocketCostSar);
    totalFreeSharesMarketValueSar = round2(
      totalFreeSharesMarketValueSar + freeSharesMarketValueSar
    );
    totalCapitalSharesMarketValueSar = round2(
      totalCapitalSharesMarketValueSar + capitalSharesMarketValueSar
    );
    totalSharesCount = round4(totalSharesCount + acc.totalShares);
    totalCapitalSharesCount = round4(totalCapitalSharesCount + acc.capitalShares);
    totalProfitFundedSharesCount = round4(
      totalProfitFundedSharesCount + acc.profitFundedShares
    );
    estimatedAnnualDividendSar = round2(
      estimatedAnnualDividendSar + marketValueSar * ((asset.dividendYieldPercent || 0) / 100)
    );

    rawHoldings.push({
      asset,
      totalShares: acc.totalShares,
      capitalShares: acc.capitalShares,
      profitFundedShares: acc.profitFundedShares,
      outOfPocketCostSar: acc.outOfPocketCostSar,
      profitReinvestedCostSar: acc.profitReinvestedCostSar,
      effectiveCostPerShareSar,
      marketPriceSar: round2(marketPriceSar),
      marketValueSar,
      capitalSharesMarketValueSar,
      freeSharesMarketValueSar,
      dividendsReceivedSar: acc.dividendsReceivedSar,
      unrealizedGainVsOutOfPocketSar,
      returnOnOutOfPocketPercent,
      freeShareRatioPercent,
      weightPercent: 0,
    });
  }

  const holdings = rawHoldings
    .map((h) => ({
      ...h,
      weightPercent:
        totalMarketValueSar > 0 ? round2((h.marketValueSar / totalMarketValueSar) * 100) : 0,
    }))
    .sort((a, b) => compareSymbolsByCompanyNumber(a.asset.symbol, b.asset.symbol));

  const totalProfitPoolInflow = round2(totalDividendsReceivedSar + totalRealizedGainsSar);
  const availableProfitPoolSar = round2(
    Math.max(0, totalProfitPoolInflow - totalProfitsReinvestedSar - totalProfitsWithdrawnSar)
  );

  const totalWalletInflowSar = round2(
    totalCashDepositedSar + totalSaleProceedsSar + totalDividendsReceivedSar
  );
  const walletBalanceSar = round2(
    Math.max(0, totalWalletInflowSar - totalProfitsReinvestedSar - totalProfitsWithdrawnSar)
  );

  const netWealthValueSar = round2(totalMarketValueSar + walletBalanceSar);
  const netGainSar = round2(
    totalMarketValueSar + availableProfitPoolSar + totalProfitsWithdrawnSar - totalOutOfPocketCostSar
  );
  const netGainPercent =
    totalOutOfPocketCostSar > 0
      ? round2((netGainSar / totalOutOfPocketCostSar) * 100)
      : 0;
  const freePortfolioPercent =
    totalMarketValueSar > 0
      ? round2((totalFreeSharesMarketValueSar / totalMarketValueSar) * 100)
      : 0;

  return {
    holdings,
    totalSharesCount,
    totalCapitalSharesCount,
    totalProfitFundedSharesCount,
    totalOutOfPocketCostSar,
    totalMarketValueSar,
    totalFreeSharesMarketValueSar,
    totalCapitalSharesMarketValueSar,
    totalDividendsReceivedSar,
    totalCashDepositedSar,
    totalSaleProceedsSar,
    totalRealizedGainsSar,
    totalProfitsReinvestedSar,
    totalProfitsWithdrawnSar,
    availableProfitPoolSar,
    walletBalanceSar,
    netWealthValueSar,
    netGainSar,
    netGainPercent,
    freePortfolioPercent,
    estimatedAnnualDividendSar,
  };
}

/**
 * Updates the total SAR amount of a sell, dividend, or deposit transaction while keeping
 * per-share price or capital-funded fields consistent.
 */
export function updateTransactionTotalAmount(
  tx: PortfolioTransaction,
  nextTotalSar: number,
  assetCurrency: CurrencyCode = 'SAR'
): PortfolioTransaction {
  const safeTotal = round2(Math.max(0, Number.isFinite(nextTotalSar) ? nextTotalSar : 0));
  if (tx.type === 'deposit') {
    return {
      ...tx,
      totalAmountSar: safeTotal,
      capitalFundedAmountSar: safeTotal,
    };
  }
  if (tx.type === 'sell') {
    const shares = tx.shares ?? 0;
    const nextPricePerShare =
      shares > 0
        ? round4(assetCurrency === 'USD' ? safeTotal / USD_TO_SAR / shares : safeTotal / shares)
        : tx.pricePerShare;
    return {
      ...tx,
      totalAmountSar: safeTotal,
      pricePerShare: nextPricePerShare,
    };
  }
  if (tx.type === 'dividend') {
    const shares = tx.shares ?? 0;
    const nextPricePerShare =
      shares > 0
        ? round4(assetCurrency === 'USD' ? safeTotal / USD_TO_SAR / shares : safeTotal / shares)
        : tx.pricePerShare;
    return {
      ...tx,
      totalAmountSar: safeTotal,
      pricePerShare: nextPricePerShare,
    };
  }
  return tx;
}

export interface SnowballProjectionPoint {
  year: number;
  outOfPocketCapital: number;
  capitalSharesValue: number;
  freeSharesValue: number;
  totalPortfolioValue: number;
  annualDividends: number;
}

/**
 * Projects long-term dividend compounding ("كرة الثلج") showing how out-of-pocket capital
 * stays disciplined while reinvested dividends accumulate free shares year after year.
 */
export function projectDividendSnowball(params: {
  initialOutOfPocketSar: number;
  initialMarketValueSar: number;
  initialFreeSharesValueSar: number;
  monthlyContributionSar: number;
  dividendYieldPercent: number;
  annualPriceGrowthPercent: number;
  years: number;
}): SnowballProjectionPoint[] {
  const points: SnowballProjectionPoint[] = [];
  let outOfPocket = Math.max(0, params.initialOutOfPocketSar);
  let capitalValue = Math.max(0, params.initialMarketValueSar - params.initialFreeSharesValueSar);
  let freeValue = Math.max(0, params.initialFreeSharesValueSar);

  const yieldRate = Math.max(0, params.dividendYieldPercent) / 100;
  const growthRate = Math.max(-0.2, params.annualPriceGrowthPercent) / 100;
  const annualContribution = Math.max(0, params.monthlyContributionSar) * 12;

  for (let y = 0; y <= params.years; y++) {
    const totalValue = round2(capitalValue + freeValue);
    const annualDividends = round2(totalValue * yieldRate);

    points.push({
      year: y,
      outOfPocketCapital: round2(outOfPocket),
      capitalSharesValue: round2(capitalValue),
      freeSharesValue: round2(freeValue),
      totalPortfolioValue: totalValue,
      annualDividends,
    });

    // Next year compounding: all dividends buy FREE shares (0 out-of-pocket cost!)
    const nextDividends = (capitalValue + freeValue) * yieldRate;
    outOfPocket += annualContribution;
    capitalValue = capitalValue * (1 + growthRate) + annualContribution;
    freeValue = freeValue * (1 + growthRate) + nextDividends;
  }

  return points;
}

export function formatSar(value: number, showDecimals = true): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(safe);
}

export function formatShares(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const isWhole = Math.abs(safe - Math.round(safe)) < 0.001;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  }).format(safe);
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}
