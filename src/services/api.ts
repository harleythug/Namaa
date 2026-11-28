import type {
  AiAnalysisResponse,
  CompanyEventsResponse,
  LivePriceRefreshResponse,
  PortfolioSummary,
  StockAsset,
  StockLookupResponse,
  TasiBenchmarkResponse,
  ZakatResearchResponse,
} from '../types/portfolio';
import type { ProfitRebalancePlan } from '../utils/wealthAnalytics';

export async function refreshLivePrices(
  assets: StockAsset[]
): Promise<LivePriceRefreshResponse> {
  const response = await fetch('/api/prices/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      symbols: assets.map((a) => ({
        symbol: a.symbol,
        name: a.name,
        market: a.market,
        currency: a.currency,
      })),
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'تعذر تحديث الأسعار من المصادر الموثوقة حالياً.');
  }
  return data as LivePriceRefreshResponse;
}

export async function lookupStockByQuery(query: string): Promise<StockLookupResponse> {
  const response = await fetch('/api/stocks/lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'تعذر العثور على بيانات هذا السهم.');
  }
  return data as StockLookupResponse;
}

export async function researchPortfolioZakat(
  assets: StockAsset[]
): Promise<ZakatResearchResponse> {
  const response = await fetch('/api/stocks/zakat-research', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      symbols: assets.map((a) => ({
        symbol: a.symbol,
        name: a.name,
        market: a.market,
        sector: a.sector,
      })),
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'تعذر فحص حالة الزكاة من المواقع الموثوقة حالياً.');
  }
  return data as ZakatResearchResponse;
}

export async function fetchTasiBenchmark(): Promise<TasiBenchmarkResponse> {
  const response = await fetch('/api/market/tasi');
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'تعذر جلب بيانات مؤشر تاسي (TASI) حالياً.');
  }
  return data as TasiBenchmarkResponse;
}

export async function fetchCompanyEvents(
  assets: StockAsset[]
): Promise<CompanyEventsResponse> {
  const response = await fetch('/api/stocks/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      symbols: assets.map((a) => ({
        symbol: a.symbol,
        name: a.name,
        market: a.market,
      })),
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'تعذر جلب إعلانات شركاتك من المصادر الموثوقة حالياً.');
  }
  return data as CompanyEventsResponse;
}

export async function askInvestmentAdvisor(
  question: string,
  summary: PortfolioSummary
): Promise<AiAnalysisResponse> {
  const portfolioContext = {
    totalMarketValueSar: summary.totalMarketValueSar,
    totalOutOfPocketCostSar: summary.totalOutOfPocketCostSar,
    totalFreeSharesMarketValueSar: summary.totalFreeSharesMarketValueSar,
    freePortfolioPercent: summary.freePortfolioPercent,
    availableProfitPoolSar: summary.availableProfitPoolSar,
    totalDividendsReceivedSar: summary.totalDividendsReceivedSar,
    estimatedAnnualDividendSar: summary.estimatedAnnualDividendSar,
    netGainSar: summary.netGainSar,
    netGainPercent: summary.netGainPercent,
    holdings: summary.holdings.map((h) => ({
      symbol: h.asset.symbol,
      name: h.asset.name,
      sector: h.asset.sector,
      totalShares: h.totalShares,
      capitalShares: h.capitalShares,
      profitFundedFreeShares: h.profitFundedShares,
      outOfPocketCostSar: h.outOfPocketCostSar,
      effectiveCostPerShareSar: h.effectiveCostPerShareSar,
      currentPriceSar: h.marketPriceSar,
      marketValueSar: h.marketValueSar,
      weightPercent: h.weightPercent,
      dividendYieldPercent: h.asset.dividendYieldPercent,
      zakatStatus: h.asset.zakatStatus,
    })),
  };

  const response = await fetch('/api/ai/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, portfolioContext }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'تعذر الاتصال بالمستشار الاستثماري حالياً.');
  }
  return data as AiAnalysisResponse;
}

export async function askRebalanceRationale(
  plan: ProfitRebalancePlan,
  summary: PortfolioSummary
): Promise<AiAnalysisResponse> {
  const response = await fetch('/api/ai/rebalance', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      budgetSar: plan.budgetSar,
      strategy: plan.strategy,
      totalMarketValueSar: summary.totalMarketValueSar,
      freePortfolioPercent: summary.freePortfolioPercent,
      recommendations: plan.recommendations.map((r) => ({
        symbol: r.holding.asset.symbol,
        name: r.holding.asset.name,
        sector: r.holding.asset.sector,
        currentWeightPercent: r.currentWeightPercent,
        projectedWeightPercent: r.projectedWeightPercent,
        allocatedBudgetSar: r.allocatedBudgetSar,
        estimatedFreeShares: r.estimatedFreeShares,
        dividendYieldPercent: r.holding.asset.dividendYieldPercent,
      })),
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'تعذر توليد التحليل الذكي لخطة إعادة التوازن.');
  }
  return data as AiAnalysisResponse;
}

export interface StatementParseApiResponse {
  brokerName: string;
  statementKind: 'transaction_history' | 'holdings_snapshot';
  summaryNote: string;
  periodsCovered?: string[];
  duplicateFilesSkipped?: number;
  uniqueStatementsCount?: number;
  holdingsCount?: number;
  events: Array<{
    id?: string;
    date: string;
    type: 'deposit' | 'withdrawal' | 'dividend' | 'buy' | 'sell';
    symbol?: string;
    name?: string;
    sector?: string;
    market?: 'TADAWUL' | 'US';
    currency?: 'SAR' | 'USD';
    shares?: number;
    pricePerShare?: number;
    currentMarketPrice?: number;
    totalAmountSar: number;
    note?: string;
    isOpeningBalance?: boolean;
  }>;
}

export async function parseStatementWithAi(payload: {
  mode: 'files' | 'file' | 'text';
  fileName?: string;
  mimeType?: string;
  base64Data?: string;
  files?: Array<{ fileName: string; mimeType: string; base64Data: string }>;
  text?: string;
}): Promise<StatementParseApiResponse> {
  const response = await fetch('/api/statements/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'تعذر تحليل كشف الحساب حالياً.');
  }
  return data as StatementParseApiResponse;
}
