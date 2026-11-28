export type MarketType = 'TADAWUL' | 'US';
export type CurrencyCode = 'SAR' | 'USD';
export type FundingSource = 'capital' | 'profits' | 'mixed';
export type TransactionType = 'buy' | 'dividend' | 'sell';

export interface StockAsset {
  symbol: string;
  name: string;
  sector: string;
  market: MarketType;
  currency: CurrencyCode;
  currentPrice: number;
  changePercent: number;
  dividendYieldPercent: number;
  lastUpdatedAt?: string;
  priceSource?: string;
}

export interface PortfolioTransaction {
  id: string;
  date: string;
  type: TransactionType;
  symbol: string;
  shares?: number;
  pricePerShare?: number;
  totalAmountSar: number;
  fundingSource?: FundingSource;
  profitFundedAmountSar?: number;
  capitalFundedAmountSar?: number;
  note?: string;
}

export interface GroundedSource {
  title: string;
  uri: string;
}

export interface HoldingPosition {
  asset: StockAsset;
  totalShares: number;
  capitalShares: number;
  profitFundedShares: number;
  outOfPocketCostSar: number;
  profitReinvestedCostSar: number;
  effectiveCostPerShareSar: number;
  marketPriceSar: number;
  marketValueSar: number;
  capitalSharesMarketValueSar: number;
  freeSharesMarketValueSar: number;
  dividendsReceivedSar: number;
  unrealizedGainVsOutOfPocketSar: number;
  returnOnOutOfPocketPercent: number | null;
  freeShareRatioPercent: number;
  weightPercent: number;
}

export interface PortfolioSummary {
  holdings: HoldingPosition[];
  totalSharesCount: number;
  totalCapitalSharesCount: number;
  totalProfitFundedSharesCount: number;
  totalOutOfPocketCostSar: number;
  totalMarketValueSar: number;
  totalFreeSharesMarketValueSar: number;
  totalCapitalSharesMarketValueSar: number;
  totalDividendsReceivedSar: number;
  totalRealizedGainsSar: number;
  totalProfitsReinvestedSar: number;
  availableProfitPoolSar: number;
  netWealthValueSar: number;
  netGainSar: number;
  netGainPercent: number;
  freePortfolioPercent: number;
  estimatedAnnualDividendSar: number;
}

export interface LivePriceUpdateItem {
  symbol: string;
  price: number;
  changePercent: number;
  currency: CurrencyCode;
  sourceName: string;
  asOf: string;
}

export interface LivePriceRefreshResponse {
  prices: Record<string, LivePriceUpdateItem>;
  sources: GroundedSource[];
  updatedAt: string;
}

export interface AiAnalysisResponse {
  answer: string;
  sources: GroundedSource[];
  generatedAt: string;
}

export interface StockLookupResponse {
  symbol: string;
  name: string;
  sector: string;
  market: MarketType;
  currency: CurrencyCode;
  currentPrice: number;
  changePercent: number;
  dividendYieldPercent: number;
  sourceName: string;
  sources: GroundedSource[];
}

export type ActiveTab = 'overview' | 'ledger' | 'advisor' | 'snowball';
