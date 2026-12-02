import type {
  AiAnalysisResponse,
  CompanyEventsResponse,
  DividendAnnouncementsLookupResponse,
  LivePriceRefreshResponse,
  PortfolioSummary,
  StockAsset,
  StockLookupResponse,
  TasiBenchmarkResponse,
  ZakatResearchResponse,
} from '../types/portfolio';
import type { ProfitRebalancePlan } from '../utils/wealthAnalytics';

async function postToGeminiProxy<T>(
  payload: Record<string, unknown>,
  fallbackError: string
): Promise<T> {
  const response = await fetch('/api/gemini', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((data as { error?: string }).error || fallbackError);
  }
  return data as T;
}

export async function refreshLivePrices(
  assets: StockAsset[]
): Promise<LivePriceRefreshResponse> {
  return postToGeminiProxy<LivePriceRefreshResponse>(
    {
      action: 'prices',
      symbols: assets.map((a) => ({
        symbol: a.symbol,
        name: a.name,
        market: a.market,
        currency: a.currency,
      })),
    },
    'تعذر تحديث الأسعار من المصادر الموثوقة حالياً.'
  );
}

export async function lookupStockByQuery(query: string): Promise<StockLookupResponse> {
  return postToGeminiProxy<StockLookupResponse>(
    { action: 'lookup', query },
    'تعذر العثور على بيانات هذا السهم.'
  );
}

export async function researchPortfolioZakat(
  assets: StockAsset[]
): Promise<ZakatResearchResponse> {
  return postToGeminiProxy<ZakatResearchResponse>(
    {
      action: 'zakat',
      symbols: assets.map((a) => ({
        symbol: a.symbol,
        name: a.name,
        market: a.market,
        sector: a.sector,
      })),
    },
    'تعذر فحص حالة الزكاة من المواقع الموثوقة حالياً.'
  );
}

export async function fetchTasiBenchmark(): Promise<TasiBenchmarkResponse> {
  return postToGeminiProxy<TasiBenchmarkResponse>(
    { action: 'tasi' },
    'تعذر جلب بيانات مؤشر تاسي (TASI) حالياً.'
  );
}

export async function fetchCompanyEvents(
  assets: StockAsset[]
): Promise<CompanyEventsResponse> {
  return postToGeminiProxy<CompanyEventsResponse>(
    {
      action: 'events',
      symbols: assets.map((a) => ({
        symbol: a.symbol,
        name: a.name,
        market: a.market,
      })),
    },
    'تعذر جلب إعلانات شركاتك من المصادر الموثوقة حالياً.'
  );
}

export async function fetchAnnouncedDividends(
  assets: StockAsset[]
): Promise<DividendAnnouncementsLookupResponse> {
  return postToGeminiProxy<DividendAnnouncementsLookupResponse>(
    {
      action: 'dividend_announcements',
      symbols: assets.map((a) => ({
        symbol: a.symbol,
        name: a.name,
        market: a.market,
        currency: a.currency,
      })),
    },
    'تعذر فحص إعلانات التوزيعات النقدية من تداول حالياً.'
  );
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

  return postToGeminiProxy<AiAnalysisResponse>(
    { action: 'analyze', question, portfolioContext },
    'تعذر الاتصال بالمستشار الاستثماري حالياً.'
  );
}

export async function askRebalanceRationale(
  plan: ProfitRebalancePlan,
  summary: PortfolioSummary
): Promise<AiAnalysisResponse> {
  return postToGeminiProxy<AiAnalysisResponse>(
    {
      action: 'rebalance',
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
    },
    'تعذر توليد التحليل الذكي لخطة إعادة التوازن.'
  );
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
  return postToGeminiProxy<StatementParseApiResponse>(
    { action: 'statement', ...payload },
    'تعذر تحليل كشف الحساب حالياً.'
  );
}
