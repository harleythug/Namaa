export type MarketType = 'TADAWUL' | 'US';
export type CurrencyCode = 'SAR' | 'USD';
export type FundingSource = 'capital' | 'profits' | 'mixed';
export type TransactionType =
  | 'buy'
  | 'dividend'
  | 'sell'
  | 'bonus'
  | 'split'
  | 'withdrawal'
  | 'deposit';

export type ZakatStatus = 'company_pays' | 'investor_pays' | 'unknown';
export type ZakatBasis = 'zakatable_pool_25' | 'full_market_value';

export interface ZakatSettings {
  /** When true, companies that already pay Zakat (e.g., Saudi ZATCA-compliant companies) are excluded from personal Zakat due. */
  excludeCompanyPaidZakat: boolean;
  /** 'zakatable_pool_25' estimates 25% zakatable assets for long-term investors (0.625% of market value); 'full_market_value' applies 2.5% precautionarily. */
  zakatBasis: ZakatBasis;
}

export const DEFAULT_ZAKAT_SETTINGS: ZakatSettings = {
  excludeCompanyPaidZakat: true,
  zakatBasis: 'zakatable_pool_25',
};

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
  /** Whether the company pays Zakat itself or the investor must calculate Zakat personally. */
  zakatStatus?: ZakatStatus;
  /** Clear Arabic note explaining whether the company pays Zakat or not. */
  zakatNote?: string;
  /** Estimated Shariah purification percentage on dividends (0% if fully pure). */
  purificationRatioPercent?: number;
  /** Expected calendar payout months (1-12), e.g. [3, 6, 9, 12] for quarterly dividend payers. */
  dividendMonths?: number[];
}

export interface WatchlistItem {
  symbol: string;
  name: string;
  sector: string;
  market: MarketType;
  currency: CurrencyCode;
  currentPrice: number;
  targetPrice: number;
  dividendYieldPercent: number;
  peRatio?: number;
  zakatStatus?: ZakatStatus;
  zakatNote?: string;
  note?: string;
  addedAt: string;
}

export interface PortfolioTransaction {
  id: string;
  date: string;
  type: TransactionType;
  symbol: string;
  shares?: number;
  pricePerShare?: number;
  /** Multiplier for stock splits (e.g., 10 for a 10-for-1 stock split). */
  splitFactor?: number;
  totalAmountSar: number;
  fundingSource?: FundingSource;
  profitFundedAmountSar?: number;
  capitalFundedAmountSar?: number;
  note?: string;
}

export interface DividendAnnouncement {
  id: string;
  symbol: string;
  dividendPerShare: number;
  currency: CurrencyCode;
  /** Eligibility date (يوم الاستحقاق, YYYY-MM-DD) when the dividend is automatically credited. */
  eligibilityDate: string;
  /** Optional payout date (تاريخ الصرف, YYYY-MM-DD). */
  paymentDate?: string;
  note?: string;
  createdAt: string;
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
  totalCashDepositedSar: number;
  totalSaleProceedsSar: number;
  totalRealizedGainsSar: number;
  totalProfitsReinvestedSar: number;
  totalProfitsWithdrawnSar: number;
  availableProfitPoolSar: number;
  walletBalanceSar: number;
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
  officialName?: string;
  officialSector?: string;
  dividendYieldPercent?: number;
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
  peRatio?: number;
  zakatStatus: ZakatStatus;
  zakatNote: string;
  purificationRatioPercent: number;
  dividendMonths: number[];
  sourceName: string;
  sources: GroundedSource[];
}

export interface ZakatResearchItem {
  symbol: string;
  zakatStatus: ZakatStatus;
  zakatNote: string;
  purificationRatioPercent: number;
  dividendMonths: number[];
  dividendYieldPercent?: number;
}

export interface ZakatResearchResponse {
  results: Record<string, ZakatResearchItem>;
  sources: GroundedSource[];
  checkedAt: string;
}

export interface TasiDataPoint {
  date: string;
  close: number;
  indexedPercent: number;
}

export interface TasiBenchmarkResponse {
  symbol: string;
  name: string;
  currentValue: number;
  oneYearChangePercent: number;
  points: TasiDataPoint[];
  sourceName: string;
  sourceUrl: string;
  fetchedAt: string;
}

export type CompanyEventCategory = 'dividend' | 'earnings' | 'corporate_action' | 'zakat';

export interface CompanyEventItem {
  id: string;
  symbol: string;
  companyName: string;
  category: CompanyEventCategory;
  title: string;
  summary: string;
  date: string;
  sourceName: string;
  sourceUrl?: string;
}

export interface CompanyEventsResponse {
  events: CompanyEventItem[];
  sources: GroundedSource[];
  fetchedAt: string;
}

export interface FetchedDividendAnnouncement {
  symbol: string;
  companyName: string;
  dividendPerShare: number;
  currency: CurrencyCode;
  eligibilityDate: string;
  paymentDate?: string;
  note?: string;
  sourceName?: string;
  status?: 'upcoming' | 'due_today' | 'recent';
}

export interface DividendAnnouncementsLookupResponse {
  announcements: FetchedDividendAnnouncement[];
  sources: GroundedSource[];
  fetchedAt: string;
}

export type ActiveTab = 'overview' | 'analytics' | 'zakat' | 'ledger' | 'advisor';
